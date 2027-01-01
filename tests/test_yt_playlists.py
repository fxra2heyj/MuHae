"""Editing the signed-in user's YouTube Music playlists, offline with a stand-in client.
Usage: python tests/test_yt_playlists.py"""
import os
import sys
import tempfile

os.environ["MUHAE_DATA"] = tempfile.mkdtemp(prefix="muhae-ytpl-")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from flask import Flask

from muhae import engine, yt_playlists


class Fake:
    def __init__(self):
        self.pls, self.limit = {"PL1": ["a", "b"]}, 10 ** 6

    def add_playlist_items(self, pid, ids, duplicates=False):
        if len(self.pls[pid]) + len(ids) > self.limit or (not duplicates and set(ids) & set(self.pls[pid])):
            return {"status": "STATUS_FAILED"}
        self.pls[pid] += ids
        return {"status": "STATUS_SUCCEEDED", "playlistEditResults": []}

    def get_playlist(self, pid, limit=100):
        assert limit is None, "a long playlist must be read to the end"
        return {"tracks": [{"videoId": v, "setVideoId": f"s{i}"} for i, v in enumerate(self.pls[pid])]}

    def remove_playlist_items(self, pid, rows):
        gone = {r["setVideoId"] for r in rows}
        self.pls[pid] = [v for i, v in enumerate(self.pls[pid]) if f"s{i}" not in gone]
        return "STATUS_SUCCEEDED"

    def create_playlist(self, title, description, privacy_status="PRIVATE"):
        assert privacy_status == "PRIVATE" and "<" not in title
        self.pls["PL2"] = []
        return "PL2"


yt, signed = Fake(), {"logged_in": True}
engine.get_ytmusic_client = lambda: yt
engine.get_google_account_status = lambda: signed
app = Flask(__name__)
yt_playlists.register(app)
c = app.test_client()


def post(what, **d):
    return c.post("/api/muhae/yt/playlist/" + what, json=d).get_json()


def T(*ids):
    return [{"id": i} for i in ids]


assert post("add", playlist_id="PL1", tracks=T("c")) == {"success": True, "added": 1, "skipped": 0}
assert post("add", playlist_id="PL1", tracks=T("c")) == {"success": True, "added": 0, "skipped": 1}, "no second copy"
assert post("add", playlist_id="PL1", tracks=T("b", "d", "d", "e")) == {"success": True, "added": 2, "skipped": 1}
assert yt.pls["PL1"] == ["a", "b", "c", "d", "e"]
assert post("remove", playlist_id="PL1", tracks=T("b", "d"))["removed"] == 2 and yt.pls["PL1"] == ["a", "c", "e"]
assert not post("remove", playlist_id="PL1", tracks=T("zz"))["success"]
assert c.post("/api/muhae/yt/playlist/add", json={"playlist_id": "PL1"}).status_code == 400
assert c.post("/api/muhae/yt/playlist/add", data='{"playlist_id":"PL1","tracks":[{"id":"x"}]}', content_type="text/plain").status_code == 400, "another website cannot post here"

engine._save_local_playlists([{"id": "pl-9", "title": "Mine", "tracks": T(*[f"v{i}" for i in range(120)])}])
j = post("create", title="<Mine>", **{"from": "pl-9"})
assert j["added"] == j["total"] == 120 and yt.pls["PL2"][0] == "v0" and yt.pls["PL2"][-1] == "v119" and j["playlist"]["title"] == "Mine"
yt.limit = 60
j = post("create", title="Part", **{"from": "pl-9"})
assert (j["added"], j["total"]) == (50, 120), "a partial copy is reported, not hidden"
assert not post("create", title=" <> ")["success"]
signed["logged_in"] = False
assert "Sign in" in post("add", playlist_id="PL1", tracks=T("q"))["error"] and "q" not in yt.pls["PL1"]
print("ok")
