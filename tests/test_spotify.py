"""Spotify import with stand-ins: reading the web player's answers, matching, local playlists. Usage: python tests/test_spotify.py"""
import os
import sys
import tempfile
import threading

os.environ["MUHAE_DATA"] = tempfile.mkdtemp(prefix="muhae-sp-")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from flask import Flask

from muhae import engine, spotify
from muhae import spotify_window as sw


# ---- answers of the web player ----
def item(name, *by, uri="spotify:track:x", kind="Track"):
    return {"itemV2": {"data": {"__typename": kind, "name": name, "uri": uri, "trackDuration": {"totalMilliseconds": 200400}, "albumOfTrack": {"name": "Album"}, "artists": {"items": [{"profile": {"name": n}} for n in by]}}}}


answer = {"data": {"playlistV2": {"name": "Mix", "members": {"items": [{"isOwner": True}], "totalCount": 1}, "content": {"items": [item("Ditto", "NewJeans"), item("Talk", kind="Episode")], "totalCount": 7}}}}
assert sw.rows(answer, sw.track) == ([{"uri": "spotify:track:x", "title": "Ditto", "artists": ["NewJeans"], "album": "Album", "duration": 200}, None], 7)
assert sw.rows({"data": {"playlistV2": {"content": {"items": [], "totalCount": 0}}}}, sw.track) == ([], 0)
liked = {"data": {"me": {"library": {"tracks": {"totalCount": 1, "items": [{"track": {"_uri": "spotify:track:y", "data": {"__typename": "Track", "name": "OMG", "duration": {"totalMilliseconds": 1000}, "artists": {"items": [{"profile": {"name": "NewJeans"}}]}}}}]}}}}}
assert sw.rows(liked, sw.track)[0][0]["uri"] == "spotify:track:y"
lib = {"data": {"me": {"libraryV3": {"totalCount": 2, "items": [{"item": {"_uri": "spotify:playlist:abcdefghij", "data": {"__typename": "Playlist", "name": "Gym"}}}, {"item": {"data": {"__typename": "Folder"}}}]}}}}
assert sw.rows(lib, sw.playlist)[0] == [{"uri": "spotify:playlist:abcdefghij", "name": "Gym", "owner": "", "image": ""}, None]


# ---- matching ----
def hit(title, artist, duration, album="", vid=None):
    return {"id": vid or title, "title": title, "artist": artist, "duration": duration, "album": album}


def song(title, *artists, duration=200, album=""):
    return {"title": title, "artists": list(artists), "duration": duration, "album": album}


def got(s, *hits):
    return (spotify.pick(s, list(hits)) or {}).get("id")


s = song("Spring Day", "BTS", duration=274)
assert got(s, hit("Spring Day (Live)", "BTS", 274), hit("Spring Day", "Karaoke Star", 274), hit("Spring Day", "BTS", 275, vid="ok")) == "ok"
for bad in (hit("Spring Day (Sped Up)", "BTS", 274), hit("Spring Day (Karaoke Version)", "BTS", 274), hit("Spring Day (Japanese Ver.)", "BTS", 274), hit("Spring Day (Instrumental)", "BTS", 274),
            hit("Spring Day", "BTS Karaoke", 274), hit("Spring Day", "BTS", 290), hit("Butterfly", "BTS", 274), hit("Spring Day - Remix", "BTS", 274)):
    assert got(s, bad) is None, bad
assert got(song("Spring Day - Live", "BTS"), hit("Spring Day", "BTS", 200)) is None
assert got(song("Spring Day - Live", "BTS"), hit("Spring Day (Live)", "BTS", 200))
assert got(song("Dynamite - Instrumental", "BTS"), hit("Dynamite (Instrumental)", "BTS", 200))
assert got(song("Spring Day", "BTS"), hit("\ubd04\ub0a0 (Spring Day)", "BTS", 200)), "translated title"
assert got(song("Hello (Remaster)", "IU"), hit("Goodbye (Remaster)", "IU", 200)) is None
assert got(song("Blueming - Single Version", "IU"), hit("Blueming", "IU", 200))
assert got(song("Seven (feat. Latto)", "Jung Kook", "Latto"), hit("Seven (feat. Latto)", "Jung Kook", 200))
assert got(song("Ditto", "NewJeans", album="OMG"), hit("Ditto", "NewJeans", 200, "Hits", "a"), hit("Ditto", "NewJeans", 200, "OMG", "b")) == "b"


# the same song under another spelling: found through the artist's page, never by title alone
def by(title, name, page, duration, vid="v"):
    return {"id": vid, "title": title, "artist": name, "artists": [{"name": name, "id": page}], "album": "", "duration": duration}


P = frozenset({"UC1"})
assert got(song("For You", "CHEN", duration=196), hit("너를 위해 For You", "첸 CHEN", 197, vid="v")) == "v"
assert got(song("INVITATION (Feat. Gaeko)", "JUNNY", duration=191), hit("INVITATION (Feat. Gaeko) (INVITATION (feat. Gaeko))", "JUNNY", 192, vid="v")) == "v"
assert got(song("Na Na Na", "A", duration=191), hit("Na", "A", 191, vid="v")) is None
venus = by("Venus", "신화", "UC1", 218)
assert spotify.pick(song("Venus", "SHINHWA", duration=217), [venus]) is None
assert spotify.pick(song("Venus", "SHINHWA", duration=217), [venus], P)["id"] == "v"
assert spotify.pick(song("Venus", "SHINHWA", duration=217), [by("Venus", "Bananarama", "UC2", 218)], P) is None
ost = by("Stand By Me", "Various Artists", "", 248)
assert spotify.pick(song("Stand By Me", "SHINee", duration=247), [ost], P) and not spotify.pick(song("Stand By Me", "SHINee", duration=240), [ost], P)
tr = lambda *h: spotify._translated(song("Future", "Red Velvet", duration=215), list(h), P)
assert tr(by("미래", "Red Velvet", "UC1", 216)) and not tr(by("미래", "Red Velvet", "UC1", 218)) and not tr(by("Psycho", "Red Velvet", "UC1", 215))
assert not tr(by("미래", "WOOZI", "UC2", 216)) and not tr(by("빨간 맛", "Red Velvet", "UC1", 192), by("미래", "Red Velvet", "UC1", 216))


# ---- the whole job ----
class Fake:
    calls, down = [], False

    def search(self, query, filter, limit):
        assert filter in ("songs", "artists")
        if self.down:
            raise ConnectionError("x")
        if filter == "artists":
            return [{"artist": query, "browseId": "UC" + query}]
        self.calls.append(query)
        name = query.rsplit(" ", 1)[0]
        return [] if "Lost" in query else [{"videoId": "v" + name, "title": name, "artists": [{"name": "aespa"}], "duration_seconds": 200, "duration": "3:20", "album": {"name": "A"}}]


engine.Client = Fake
spotify.BACKOFF = 0
app = Flask(__name__)
spotify.register(app)
c = app.test_client()


def post(what, **d):
    return c.post("/api/muhae/spotify/" + what, json=d, base_url="http://127.0.0.1").get_json()


def wait():
    for _ in range(400):
        j = c.get("/api/muhae/spotify/status", base_url="http://127.0.0.1").get_json()["job"]
        if j["state"] != "running":
            return j
        threading.Event().wait(0.02)
    raise AssertionError("timed out")


U = "spotify:playlist:abcdefghij"


def run(*titles, uri=U):
    assert post("import", lists=[{"uri": uri, "name": "Gym"}])["success"]
    assert post("import", lists=[{"uri": uri}])["error"] == "An import is already running."
    rows = [{**song(t, "aespa"), "uri": "spotify:track:" + t} for t in titles]
    assert post("feed", uri=uri, tracks=rows[:1], read=1, total=len(rows))["go"]
    post("feed", uri=uri, tracks=rows[1:], read=len(rows), total=len(rows), last=True)
    post("feed", end=True)
    return wait()


def saved(pid="sp-abcdefghij"):
    return [t["id"] for p in engine._load_local_playlists() if p["id"] == pid for t in p["tracks"]]


j = run("Drama", "Lost", "Whiplash")
row = j["lists"][0]
assert (row["found"], [m["title"] for m in row["missing"]], row["id"]) == (2, ["Lost"], "sp-abcdefghij"), j
assert saved() == ["vDrama", "vWhiplash"]
pls = engine._load_local_playlists()
next(p for p in pls if p["id"] == "sp-abcdefghij")["tracks"].append({"id": "mine", "title": "Mine"})
engine._save_local_playlists(pls)
Fake.calls.clear()
run("Supernova", "Whiplash")
assert saved() == ["vSupernova", "vWhiplash", "mine"], "updated in place: gone on Spotify is gone here, own songs stay"
assert Fake.calls == ["Supernova aespa"], "known songs are not searched again"
assert sum(p["id"] == "sp-abcdefghij" for p in engine._load_local_playlists()) == 1
assert run("Drama", uri="liked")["lists"][0]["name"] == "Liked on Spotify" and saved("sp-liked") == ["vDrama"] and saved("fav-01") == []
Fake.down = True
j = run("Armageddon", "Spicy")
assert j["error"] and j["lists"][0]["state"] == "stopped" and saved() == ["vSupernova", "vWhiplash", "mine"], "a lost connection changes nothing and is not 'not found'"
Fake.down = False
post("import", lists=[{"uri": U, "name": "Gym"}])
post("cancel")
assert post("feed", uri=U, tracks=[], read=0, total=9)["go"] is False
assert wait()["error"] == ""

assert post("link", link="https://example.com/x")["success"] is False
assert post("link", link="https://open.spotify.com/intl-id/playlist/37i9dQZF1DX9tPFwDMOaN1?si=abc")["uris"] == ["spotify:playlist:37i9dQZF1DX9tPFwDMOaN1"]
post("cancel"), wait()
assert post("account", user="tester", lists=[{"uri": U, "name": "Gym"}, {"uri": "javascript:x"}])["account"]["lists"] == [{"uri": U, "name": "Gym", "owner": "", "image": ""}]
assert c.post("/api/muhae/spotify/disconnect", json={}, base_url="http://127.0.0.1", headers={"Origin": "https://evil.example"}).status_code == 403
assert post("disconnect")["connected"] is False and not os.path.exists(spotify.ACCOUNT_FILE)
with open(engine.LOCAL_PLAYLISTS_FILE, "w") as f:
    f.write("{broken")
try:
    spotify.save(U, "Gym", [{"id": "a"}])
except OSError:
    print("ok")
else:
    raise AssertionError("must not overwrite an unreadable playlist file")
