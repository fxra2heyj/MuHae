"""Self-check for "Not interested" (muhae/hidden.py): what is hidden where, other uploads, a damaged file. Needs no network.
Usage: python tests/test_hidden.py"""
import json
import os
import sys
import tempfile

D = os.environ["MUHAE_DATA"] = tempfile.mkdtemp()
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from flask import Flask, jsonify

from muhae import ai_filter, engine, hidden as H, recovery

A1, A2, A3 = ("UC" + c * 22 for c in "abc")


def song(vid, title, *artists):
    return {"id": vid.ljust(11, "_"), "title": title, "artist": ", ".join(n for _, n in artists), "artists": [{"id": i, "name": n} for i, n in artists]}


AESPA, IVE, NMIXX = (A1, "aespa"), (A2, "IVE"), (A3, "NMIXX")
ITEMS = [song("nova1", "Supernova", AESPA), song("nova2", "Supernova (Official MV)", AESPA), song("nova3", "Supernova (Live)", AESPA), song("nova4", "Supernova", IVE),
         song("ive1", "I AM", IVE), song("duo", "Duet", NMIXX, IVE), {"id": "plain______", "title": "x", "artist": "NMIXX, IVE"},
         {"id": "MPREb_album000000", "title": "Supernova", "type": "playlist", "artists": [{"id": A1, "name": "aespa"}]},
         {"id": "RDCLAK5uy_mix", "title": "K-pop mix", "type": "playlist", "artist": "IVE, aespa"}, {"id": A2, "kind": "artist", "title": "IVE", "sub": "1M"}, song("same", "Other", ("UC" + "z" * 22, "ive"))]
ALL = [x["id"] for x in ITEMS]
app = Flask(__name__)
OWN = ("/api/muhae/search", "/api/muhae/search/all", "/api/library/recent", "/api/library/songs", "/api/muhae/playlist/tracks/PLmine", "/api/muhae/playlist/tracks/fav-01")
SUGGEST = ("/api/muhae/home", "/api/muhae/algorithm/radio/x", "/api/muhae/category", "/api/library/new", "/api/muhae/playlist/tracks/RDmix", "/api/library/recent?home=1")
for p in {u.split("?")[0] for u in OWN + SUGGEST}:
    app.add_url_rule(p, p, lambda: jsonify({"sections": [{"title": "t", "items": ITEMS}]}))
app.add_url_rule("/api/muhae/artist/x", "art", lambda: jsonify({"songs": ITEMS, "related": [{"id": A2, "name": "IVE"}, {"id": A3, "name": "NMIXX"}]}))
ai_filter.register(app)
H.register(app)
c = app.test_client()


def gone(url):
    left = [x["id"] for x in c.get(url).get_json()["sections"][0]["items"]]
    return [i for i in ALL if i not in left]


def post(act, **body):
    return c.post("/api/muhae/hidden/" + act, json=body)


assert all(gone(u) == [] for u in OWN + SUGGEST)
j = post("add", kind="songs", item={**ITEMS[0], "thumbnail": "javascript:x"}, among=ITEMS).get_json()
SONG = [ALL[0], ALL[1]]
assert [ALL[i] for i in j["hit"]] == SONG, "the song and its other upload; not the live version, a namesake or the album"
assert j["entry"]["thumbnail"] == "" and j["entry"]["at"] > 0
for u in SUGGEST:
    assert gone(u) == SONG, u
for u in OWN:
    assert gone(u) == [], u

post("add", kind="artists", item={"id": A2, "name": "IVE"})
IVE_ALL = [ALL[3], ALL[4], ALL[5], ALL[6], A2]
assert gone("/api/muhae/home") == SONG + IVE_ALL, "by id, or by name where there is no id; a mix that only mentions them and a namesake stay"
art = c.get("/api/muhae/artist/x").get_json()
assert len(art["songs"]) == len(ITEMS) and [a["name"] for a in art["related"]] == ["NMIXX"]
lst = c.get("/api/muhae/hidden").get_json()
assert [x["key"] for x in lst["songs"]] == [ALL[0]] and [x["key"] for x in lst["artists"]] == [A2]

# local taste
assert H.weight("IVE", 50) == 0 and H.weight("aespa", 8) == 3 and H.weight("NMIXX", 8) == 8

# bad input changes nothing, and a plain form post from another site is refused
assert post("add", kind="songs", item={"title": "no id"}).status_code == 400 and post("add", kind="x", item=ITEMS[0]).status_code == 400
assert c.post("/api/muhae/hidden/clear", data="{}").status_code == 415 and H.active()

# kept in backups; a damaged file comes back from there
assert recovery.snapshot({}) and "muhae_hidden.json" in recovery.list_backups()[0]["files"]
for junk in ("{oops", "[1, 2]"):
    with open(H.FILE, "w") as f:
        f.write(junk)
    assert gone("/api/muhae/home") == SONG + IVE_ALL, junk
os.remove(H.FILE)
assert gone("/api/muhae/home") == []
recovery.do_action("restore_backup", recovery.list_backups()[0]["name"])
assert gone("/api/muhae/home") == SONG + IVE_ALL

post("remove", kind="artists", key=A2)
assert gone("/api/muhae/home") == SONG
assert post("clear").get_json()["success"] and gone("/api/muhae/home") == [] and json.load(open(H.FILE)) == {"songs": [], "artists": []}
print("OK")
