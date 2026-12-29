# A Discord that never answers must not hold up web requests, and only the newest song is sent afterwards.
import os, sys, threading, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from muhae.discord_rpc import DiscordIPCClient

c, gate, sent = DiscordIPCClient(), threading.Event(), []
c.update_presence = lambda **s: (gate.wait(5), sent.append(s["track"]))
t = time.time()
for i in range(10):
    c.queue_presence(track=i)
    time.sleep(0.01)
assert time.time() - t < 1
gate.set(); time.sleep(0.3)
assert sent == [0, 9], sent
c.queue_presence(track=10); time.sleep(0.2)
assert sent == [0, 9, 10], sent
print("ok")
