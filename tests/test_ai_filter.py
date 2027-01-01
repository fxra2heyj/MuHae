"""Songs made with AI: what is hidden in each mode, and what never is. Offline.
Usage: python tests/test_ai_filter.py"""
import json
import os
import sys
import tempfile

os.environ["MUHAE_DATA"] = tempfile.mkdtemp(prefix="muhae-ai-")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from flask import Flask, jsonify

from muhae import ai_filter as F

AI, MAYBE, REAL = "UCai", "UCmaybe", "UCreal"
raw = {"artists": [{"channelId": f"UC{i}", "confidence": "confirmed"} for i in range(1000)] +
       [{"channelId": AI, "confidence": "confirmed", "name": "Rusty  Robot Band"}, {"channelId": "UCjob", "confidence": "confirmed", "name": "Job"}, {"channelId": MAYBE, "confidence": "heuristic", "name": "Maybe Real Person"}, {"channelId": None, "confidence": "confirmed"}]}
json.dump(F._pack(raw), open(F.LIST_FILE, "w", encoding="utf-8"))
try:
    F._pack({"artists": raw["artists"][:5]})
    raise SystemExit("a broken download must not replace the list")
except ValueError:
    pass
calls = []


class R:
    def __init__(self, text):
        self.text = text

    def raise_for_status(self):
        pass


def post(url, **kw):
    calls.append(kw["json"]["videoId"])
    return R("support.google.com/youtube/answer/15447836" if kw["json"]["videoId"] == "labelled" else "{}")


def offline(*a, **k):
    raise AssertionError("nothing may be downloaded here")


F.net = type("N", (), {"post": staticmethod(post), "get": staticmethod(offline)})
F._song_artists = lambda vid: [AI] if vid == "noartist" else []


def song(vid, *artists):
    return {"id": vid, "title": vid, "artists": [{"id": a, "name": a} for a in artists]}


SONGS = [song("song_real", REAL), song("song_ai", AI), song("song_duet", REAL, AI), song("song_maybe", MAYBE), {"id": "song_plain", "artist": "x"}, song("labelled", REAL)]
app = Flask(__name__)
for path in ("/api/muhae/home", "/api/muhae/search/all", "/api/muhae/playlist/tracks/<x>", "/api/library/recent"):
    app.add_url_rule(path, path, lambda x=None: jsonify({"success": True, "sections": [{"title": "t", "items": SONGS}], "artists": [{"id": AI, "name": "a"}, {"id": REAL, "name": "r"}]}))
F.register(app)


def get(path, mode=None):
    c = app.test_client()
    if mode:
        c.set_cookie("aiSongs", mode)
    j = c.get(path).get_json()
    return [x["id"] for x in j["sections"][0]["items"]], [a["id"] for a in j["artists"]]


def check(t, mode="standard"):
    c = app.test_client()
    c.set_cookie("aiSongs", mode)
    return c.post("/api/muhae/ai/check", json={"track": t}).get_json()


ALL = [s["id"] for s in SONGS]
for mode in (None, "off", "nonsense"):
    assert get("/api/muhae/home", mode) == (ALL, [AI, REAL]), mode
assert get("/api/muhae/home", "standard") == (["song_real", "song_maybe", "song_plain", "labelled"], [REAL])
assert get("/api/muhae/search/all", "strict") == (["song_real", "song_plain", "labelled"], [REAL])
for own in ("/api/muhae/playlist/tracks/pl-1", "/api/library/recent"):
    assert get(own, "strict")[0] == ALL, "the user's own music is never hidden"
assert check(song("labelled", REAL))["ai"] is True and calls == ["labelled"]
assert "labelled" not in get("/api/muhae/home", "standard")[0], "a label seen once is remembered"
assert check(song("song_ai", AI))["ai"] is True and check({"id": "noartist"})["ai"] is True and calls == ["labelled"], "a listed artist needs no request"
assert check(song("song_maybe", MAYBE))["ai"] is False and check(song("song_maybe", MAYBE), "strict")["ai"] is True
assert check(song("song_real", REAL))["ai"] is False and calls.count("song_real") == 1
check(song("song_real", REAL))
assert calls.count("song_real") == 1, "asked once per song"
for name, hit in (("rusty robot band", True), ("Job", False), ("Maybe Real Person", False), ("Rusty Robot", False)):
    assert check({"id": "name_" + name.replace(" ", "_")[:8], "artists": [{"id": "UCother", "name": name}]})["ai"] is hit, name
assert check(song("song_real", REAL), "off")["success"] is False
print("ok")
