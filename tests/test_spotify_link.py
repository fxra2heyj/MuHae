# The "Listen on Spotify" button: the real song link when there is one, otherwise an honest YouTube Music button.
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from muhae import discord_rpc as D, spotify_link as L

ID, asked = "1aKvZDoLGkNMxoRYgkckZG", []


class R:
    def __init__(self, rows): self.rows = rows
    def raise_for_status(self): pass
    def json(self): return self.rows


def post(url, json=None, **_):
    time.sleep(.05)
    asked.append([(q["artist_name"], q["track_name"]) for q in json])
    if json[0]["track_name"] == "Offline": raise OSError("no network")
    return R([{"spotify_track_ids": [ID] if q["track_name"] in ("Magnetic", "Good Day") else []} for q in json])


L.net = type("N", (), {"post": staticmethod(post)})
assert L.find({"id": "a", "title": "Magnetic (Official MV)", "artist": "ILLIT"}) == "https://open.spotify.com/track/" + ID
assert L.find({"id": "a", "title": "Magnetic (Official MV)", "artist": "ILLIT"}) and len(asked) == 1      # remembered
assert L.find({"id": "b", "title": "좋은 날 (Good Day)", "artist": "아이유 (IU)"}) and ("IU", "Good Day") in asked[-1]
assert L.find({"id": "c", "title": "Magnetic (Live)", "artist": "ILLIT"}) == "" and asked[-1] == [("ILLIT", "Magnetic (Live)")]
assert L.find({"id": "d", "title": "Offline", "artist": "X"}) == "" and L.cached({"id": "d"}) is None      # asked again later

sp = {"enabled": True, "label": "Listen on Spotify", "url": "{spotify_url}"}
yt = {"enabled": True, "label": "YT", "url": "{music_url}"}
btn = lambda tid, *b: D.build_activity(D.sanitize_cfg({"buttons": list(b) + [{"enabled": False}] * (2 - len(b))}), {"id": tid, "title": "t", "artist": "a"}, True).get("buttons")
assert btn("a", sp) == [{"label": "Listen on Spotify", "url": "https://open.spotify.com/track/" + ID}]
assert btn("c", sp) == [{"label": "Listen on YouTube Music", "url": "https://music.youtube.com/watch?v=c"}]
assert [b["label"] for b in btn("c", sp, yt)] == ["YT"]
assert [b["label"] for b in btn("a", sp, yt)] == ["Listen on Spotify", "YT"]

# the status goes out at once and again when the link is known; with the button off nothing is looked up
c, sent = D.DiscordIPCClient(), []
c._save_cfg = lambda: None
c._update_presence_locked = lambda act, *_: sent.append(act["buttons"][0]["url"]) or True
n = len(asked)
c.cfg = D.sanitize_cfg({"enabled": True}); c.update_presence({"id": "e", "title": "Magnetic", "artist": "ILLIT"}, True); time.sleep(.1)
assert len(asked) == n
c.cfg = D.sanitize_cfg({"enabled": True, "buttons": [sp]}); c.update_presence({"id": "e", "title": "Magnetic", "artist": "ILLIT"}, True, 10, 100); time.sleep(.3)
assert sent[-2:] == ["https://music.youtube.com/watch?v=e", "https://open.spotify.com/track/" + ID], sent

# second button: on by default, given to saved settings that never touched it, and it stays off once turned off
import json, tempfile
GET = {"label": "Get MuHae Free", "url": "https://fxra2heyj.github.io/MuHae/"}
assert D.build_activity(D.sanitize_cfg({}), {"id": "x", "title": "t", "artist": "a"}, True)["buttons"][1] == GET
path = os.path.join(tempfile.mkdtemp(), "rpc.json")
def loaded(first, second):
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"buttons": [{"enabled": first}, second]}, f)
    c._cfg_path = lambda: path
    return c._load_cfg()["buttons"][1]
old = {"enabled": False, "label": "Open MuHae on GitHub", "url": "https://github.com/fxra2heyj/MuHae"}
assert loaded(True, old) == {"enabled": True, **GET}
assert loaded(False, old) == {"enabled": False, **GET}
assert loaded(True, {"enabled": False, **GET}) == {"enabled": False, **GET}
assert loaded(True, {**old, "enabled": True})["label"] == old["label"] and loaded(True, {**old, "label": "Mine"})["enabled"] is False
print("ok")
