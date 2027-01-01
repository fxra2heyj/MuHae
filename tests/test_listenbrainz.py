"""ListenBrainz against a stand-in server: token, play rule, offline queue, batches, rate limit, refused token, local route guard.
Usage: python tests/test_listenbrainz.py"""
import json
import os
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

os.environ["MUHAE_DATA"] = tempfile.mkdtemp(prefix="muhae-lb-")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from flask import Flask

from muhae import listenbrainz as lb

GOOD = "0a1b2c3d-1111-2222-3333-444455556666"
seen, mode = [], {"code": 200, "headers": {}, "bad": None}


class Server(BaseHTTPRequestHandler):
    def reply(self, code, body, headers=()):
        data = json.dumps(body).encode()
        self.send_response(code)
        for k, v in dict(headers).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        ok = self.headers["Authorization"] == "Token " + GOOD
        self.reply(200, {"code": 200, "valid": ok, **({"user_name": "tester"} if ok else {})})

    def do_POST(self):
        d = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        code = mode["code"]
        if code == 200 and any(p["track_metadata"]["track_name"] == mode["bad"] for p in d["payload"]):
            code = 400
        seen.append((code, d))
        self.reply(code, {}, mode["headers"])

    def log_message(self, *a):
        pass


srv = ThreadingHTTPServer(("127.0.0.1", 0), Server)
threading.Thread(target=srv.serve_forever, daemon=True).start()
lb.API = f"http://127.0.0.1:{srv.server_port}/1/"
lb.RETRY = (0.3, 1)
app = Flask(__name__)
lb.register(app)
c = app.test_client()


def post(what, headers=None, **d):
    return c.post("/api/muhae/listenbrainz/" + what, json=d, headers=headers, base_url="http://127.0.0.1")


def until(test, secs=6):
    end = time.time() + secs
    while not test():
        assert time.time() < end, "timed out"
        time.sleep(0.02)


def play(title="Spring Day", **kw):
    return post("scrobble", **{"track": {"id": "xEeFrLSkMm8", "title": title, "artist": "BTS", "album": "You Never Walk Alone"}, "started": time.time() - 200, "played": 140, "duration": 274, **kw}).get_json()


assert post("connect", token="nope").get_json()["success"] is False
assert "does not know" in post("connect", token=GOOD.replace("0", "1")).get_json()["error"]
assert play()["waiting"] == 0, "nothing is kept without an account"
assert post("connect", token=GOOD).get_json()["user"] == "tester"
assert GOOD not in open(lb.STATE_FILE, encoding="utf-8").read()
lb._st = None
assert lb._state()["token"] == GOOD, "readable after a restart"

# the rule: longer than 30 s, half of it or 4 minutes
assert [lb.counts(*x) for x in ((15, 30), (15.5, 31), (136, 274), (137, 274), (239, 900), (240, 900))] == [False, True, False, True, False, True]
play(played=100)
assert not seen

post("playing", track={"title": "Spring Day (Official Video)", "artist": "BTS"}, duration=274)
until(lambda: seen)
code, d = seen.pop()
assert d["listen_type"] == "playing_now" and "listened_at" not in d["payload"][0] and d["payload"][0]["track_metadata"]["track_name"] == "Spring Day"
play()
until(lambda: seen and not lb._queue)
d = seen.pop()[1]
info = d["payload"][0]["track_metadata"]["additional_info"]
assert d["listen_type"] == "single" and info["media_player"] == "MuHae" and info["duration_ms"] == 274000 and info["submission_client_version"] and info["origin_url"].endswith("xEeFrLSkMm8")

# server down: plays wait on disk and go out later in batches of 50, in order
mode["code"] = 503
for i in range(60):
    play(f"Song {i}")
assert len(json.load(open(lb.QUEUE_FILE, encoding="utf-8"))) == 60
mode["code"] = 200
until(lambda: not lb._queue)
sent = [d for code, d in seen if code == 200]
assert [(x["listen_type"], len(x["payload"])) for x in sent] == [("import", 50), ("import", 10)]
assert [p["track_metadata"]["track_name"] for x in sent for p in x["payload"]] == [f"Song {i}" for i in range(60)]

# one play the server does not accept does not block the others
seen.clear()
mode["code"] = 503
for t in ("Ditto", "Broken", "OMG"):
    play(t)
mode.update(code=200, bad="Broken")
until(lambda: not lb._queue)
assert [p["track_metadata"]["track_name"] for code, d in seen if code == 200 for p in d["payload"]] == ["Ditto", "OMG"]

# 429: not before the time the server names, also when another play is added meanwhile
seen.clear()
mode.update(code=429, headers={"X-RateLimit-Reset-In": "2"}, bad=None)
play("Hype Boy")
until(lambda: seen)
t0 = time.time()
time.sleep(0.2)
mode.update(code=200, headers={})
play("Super Shy")
until(lambda: not lb._queue)
assert time.time() - t0 > 1.5

# refused token: stop, keep the play, ask; a new sign-in sends it
mode["code"] = 401
play("Attention")
until(lambda: lb._state()["problem"])
n = len(seen)
assert play("Cookie")["waiting"] == 2
time.sleep(0.6)
assert len(seen) == n, "no more requests with a dead token"
mode["code"] = 200
post("connect", token=GOOD)
until(lambda: not lb._queue)

assert post("set", scrobble=False).get_json()["scrobble"] is False and play()["waiting"] == 0
assert post("set", headers={"Origin": "https://evil.example"}, scrobble=True).status_code == 403
assert c.get("/api/muhae/listenbrainz/status", base_url="http://evil.example").status_code == 403
assert post("disconnect", headers={"Origin": "http://127.0.0.1"}).get_json()["connected"] is False
assert not os.path.exists(lb.STATE_FILE) and not os.path.exists(lb.QUEUE_FILE)
print("ok")
