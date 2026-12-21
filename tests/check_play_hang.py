"""Regression: playing a track whose /track-meta has an empty artist id froze the renderer (linkTrack microtask loop).
Usage: server on MUHAE_PORT, then `python tests/check_play_hang.py <port> <path to cdp.py dir>`; exits 1 if the page stops answering."""
import sys, time
sys.path.insert(0, sys.argv[2])
from cdp import B
b = B(port=9444)
try:
    b.nav(f"http://127.0.0.1:{sys.argv[1]}/", 4)
    b.ev("fetch('/api/muhae/search?q=loudaz%20comeback').then(r=>r.json()).then(r=>MH.player.playList([r.results[0]]))")
    time.sleep(4)
    assert b.ev("1+1") == 2, "renderer hung"
    print("ok")
finally:
    b.close()
