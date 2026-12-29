"""Run: .venv\\Scripts\\python.exe tests/test_categories.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from muhae import categories as c  # noqa: E402


def card(title, nav, thumb="t"):
    return {"musicTwoRowItemRenderer": {"title": {"runs": [{"text": title}]}, "subtitle": {"runs": [{"text": "Ado"}, {"text": " \u2022 "}, {"text": "9M views"}]}, "navigationEndpoint": nav,
            "thumbnailRenderer": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [{"url": "https://x/" + thumb, "width": 544, "height": 544}]}}}}}


def page(*items):
    shelf = {"musicCarouselShelfRenderer": {"header": {"musicCarouselShelfBasicHeaderRenderer": {"title": {"runs": [{"text": "Mix"}]}}}, "contents": list(items)}}
    return {"contents": {"singleColumnBrowseResultsRenderer": {"tabs": [{"tabRenderer": {"content": {"sectionListRenderer": {"contents": [shelf]}}}}]}}}


def browse(i):
    return {"browseEndpoint": {"browseId": i}}


got = c.parse_shelves(page(card("P", browse("VLPL1")), card("A", browse("MPRE1")), card("V", {"watchEndpoint": {"videoId": "v1"}}, "v"), card("no link", {}), {"odd": {}}))
assert [(i["kind"], i["id"]) for i in got[0]["items"]] == [("playlist", "PL1"), ("album", "MPRE1"), ("song", "v1")] and got[0]["title"] == "Mix"
assert got[0]["items"][2]["sub"] == "Ado"
assert c.parse_shelves({}) == [] and c.parse_shelves(page({"odd": {}})) == []
assert c.pick_artists({"One": ["a", "b"], "Two": ["a", "b"], "Three": ["a"], "None": []}) == {"One": "a", "Two": "b"}
song = {"musicResponsiveListItemRenderer": {"playlistItemData": {"videoId": "s1"}, "flexColumns": [
    {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Song"}]}}},
    {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Ado", "navigationEndpoint": browse("UC1")}, {"text": " \u2022 "}, {"text": "9M views"}]}}}]}}
one = c.parse_shelves(page(song))[0]["items"][0]
assert (one["kind"], one["id"], one["sub"], one["artist_id"]) == ("song", "s1", "Ado", "UC1")
print("ok")
