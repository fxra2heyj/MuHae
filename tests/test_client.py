"""The shared YouTube Music client, offline: one visitor id for all guests, a signed-in request keeps its own cookie, and no cookie moves between clients.
Usage: python tests/test_client.py"""
import json
import os
import sys
import tempfile

os.environ["MUHAE_DATA"] = tempfile.mkdtemp(prefix="muhae-client-")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import requests

from muhae import engine, net

sent = []


class Fake(requests.adapters.BaseAdapter):
    def send(self, request, **kw):
        sent.append((request, kw))
        r = requests.Response()
        r.status_code, r.request, r.url = 200, request, request.url
        r.headers["Set-Cookie"] = "LEAK=1; Domain=.youtube.com; Path=/"
        r._content = b'ytcfg.set({"VISITOR_DATA": "VIS1"});' if request.method == "GET" else b"{}"
        return r

    def close(self):
        pass


net._s.mount("https://", Fake())
for _ in range(3):
    engine.get_ytmusic_client()._send_request("browse", {"browseId": "x"})
assert [r.method for r, _ in sent] == ["GET", "POST", "POST", "POST"], "the start page is fetched once"
assert all(r.headers["X-Goog-Visitor-Id"] == "VIS1" for r, _ in sent[1:]) and all("LEAK" not in r.headers.get("Cookie", "") for r, _ in sent)
assert all(k["timeout"] == 30 for _, k in sent)
engine._visitor["at"] -= 3601
engine.Client()._send_request("browse", {})
assert sent[-2][0].method == "GET", "a new visitor id after an hour"

path = os.path.join(os.environ["MUHAE_DATA"], "browser.json")
with open(path, "w", encoding="utf-8") as f:
    json.dump({"cookie": "__Secure-3PAPISID=abc/def; SID=mine", "authorization": "SAPISIDHASH 1_2", "origin": "https://music.youtube.com", "x-goog-authuser": "0"}, f)
engine._open_authed(path)._send_request("browse", {})
mine = sent[-1][0].headers
assert mine["Cookie"].startswith("__Secure-3PAPISID=abc/def; SID=mine") and mine["authorization"].startswith("SAPISIDHASH "), dict(mine)
engine.Client()._send_request("browse", {})
guest = sent[-1][0].headers
assert "SID" not in guest["Cookie"] and "authorization" not in guest, dict(guest)
print("PASS")
