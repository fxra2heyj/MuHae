# Autoplay: one song = YouTube's mix as it is; several = a blend where shared songs lead; no mix = the same artist, never random hits.
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from muhae import account, engine, hidden, taste

MIX = {"a": "pqrs", "b": "xrya", "c": "zrxb"}


class Yt:
    def get_watch_playlist(self, videoId, limit):
        if videoId == "down": raise OSError("no network")
        return {"tracks": [{"videoId": i, "title": i, "artists": [{"name": "A"}]} for i in videoId + MIX.get(videoId, "")]}


engine.get_ytmusic_client = lambda *a, **k: Yt()
engine._load_user_taste = lambda: {"top_artists": {}}
account._key = lambda: None
asked = []
engine.search_youtube_music = lambda q, limit=0, **k: asked.append(q) or [{"id": "s1"}]
ids = lambda *a, **k: "".join(t["id"] for t in engine.get_radio_recommendations(*a, **k))
assert ids("a", 50) == "pqrs" and ids("a", 2) == "pq"
assert ids("a", 50, also=["b", "c"])[0] == "r" and not set(ids("a", 50, also=["b", "c"])) & set("abc")
assert not asked
assert ids("z", 50, artist="ILLIT") == "s1" and asked == ["ILLIT"]
assert ids("z", 50) == "" and ids("down", 50) == "" and asked == ["ILLIT"]

# artists played often in the account or in MuHae move forward, without taking over
ROWS = [{"id": str(i), "title": str(i), "artist": a} for i, a in enumerate(["X", "Y", "X", "IU", "Y", "Z", "IU", "IU", "IU", "W"])]


class Me:
    def get_history(self): return [{"artists": [{"name": "IU", "id": "UC1"}]}] * 30 + [{"artists": [{"name": "W", "id": "UC2"}]}]


account._key = lambda: ("me", 1)
fav = taste.favorites({"IU, Someone": 2, "Y": 1}, taste.account_plays(Me()))
assert fav == {"iu": 32}, fav
got = [t["artist"] for t in taste.rank(ROWS, fav)]
assert sorted(got) == sorted(t["artist"] for t in ROWS) and got[0] == "IU" and "IU IU IU" not in " ".join(got[:8]), got
assert taste.rank(ROWS, {}) == ROWS
assert taste.account_plays(None).result() == taste.account_plays(Me()).result()      # one request an hour
print("ok")
