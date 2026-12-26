import os, sys, tempfile
os.environ["MUHAE_DATA"] = tempfile.mkdtemp()
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from muhae import meta as m


class FakeYtm:
    def __init__(self): self.calls = []
    def get_playlist(self, pid, limit=3):
        self.calls.append(pid)
        if pid == "BOOM": raise RuntimeError("net")
        if pid == "EMPTY": return {"thumbnails": None, "tracks": []}
        return {"thumbnails": [], "tracks": [{"thumbnails": None}, {"thumbnails": [{"url": "//i.ytimg.com/vi/x/hq.jpg", "width": 1, "height": 1}]}]}


def test_urls():
    assert m.norm_url("//a.b/c") == "https://a.b/c" and m.norm_url("http://a.b") == "https://a.b" and m.norm_url(None) == ""
    assert m.best_thumb([{"url": "https://s/a=w60-h60", "width": 60, "height": 60}, {"url": "https://s/a=w544-h544", "width": 544, "height": 544}]) == "https://s/a=w544-h544"
    assert m.best_thumb(None) == "" and m.best_thumb([]) == ""
    assert m.fit_width("https://yt3.googleusercontent.com/x=w2880-h1200-p-l90-rj", 1920).endswith("=w1920-h800-p-l90-rj")


def test_playlists():
    y = FakeYtm()
    rows = m.google_playlists(y, [
        {"playlistId": "A", "title": "ok", "thumbnails": [{"url": "//yt3.ggpht.com/a=s176", "width": 176, "height": 176}]},
        {"playlistId": "B", "title": "missing", "thumbnails": None},
        {"playlistId": "BOOM", "title": "err"}, {"playlistId": "EMPTY", "title": "empty", "thumbnails": []}, {"title": "no id"}])
    t = {r["id"]: r["thumbnail"] for r in rows}
    assert t["A"].startswith("https://yt3.ggpht.com/a=w544") and t["B"] == "https://i.ytimg.com/vi/x/hq.jpg" and t["BOOM"] == "" and t["EMPTY"] == ""
    m.google_playlists(y, [{"playlistId": "B"}])
    assert y.calls.count("B") == 1  # second lookup served from cache


if __name__ == "__main__":
    test_urls(); test_playlists(); print("ok")
