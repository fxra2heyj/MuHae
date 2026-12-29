"""Search page categories: YouTube Music's genres and moods, one picture for each, and the shelves inside one."""
from __future__ import annotations

import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

from flask import jsonify, request

from muhae import engine
from muhae.meta import Cache, best_thumb

logger = logging.getLogger("MuHae.categories")

_lists = Cache("categories", 24 * 3600, cap=2)
_art = Cache("category_art", 7 * 24 * 3600, cap=2)
_shelves = Cache("category_shelves", 6 * 3600, cap=12, disk=False)
_art_lock = threading.Lock()


def _text(runs: Any) -> str:
    return "".join(r.get("text", "") for r in (runs or {}).get("runs", []))


def _item(raw: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """One shelf entry as {kind: song | album | playlist | artist, id, title, sub, thumbnail}; None if it cannot be opened."""
    row = raw.get("musicResponsiveListItemRenderer")
    if row:
        cols = [_text(c.get("musicResponsiveListItemFlexColumnRenderer", {}).get("text")) for c in row.get("flexColumns", [])]
        vid = (row.get("playlistItemData") or {}).get("videoId")
        thumbs = row.get("thumbnail", {}).get("musicThumbnailRenderer", {}).get("thumbnail", {}).get("thumbnails")
        if not vid or not cols:
            return None
        runs = [r for c in row["flexColumns"][1:2] for r in c["musicResponsiveListItemFlexColumnRenderer"].get("text", {}).get("runs", [])]
        ids = [i for i in ((r.get("navigationEndpoint") or {}).get("browseEndpoint", {}).get("browseId", "") for r in runs) if i.startswith("UC")]
        return {"kind": "song", "id": vid, "title": cols[0], "sub": cols[1].split(" \u2022 ")[0] if len(cols) > 1 else "", "thumbnail": best_thumb(thumbs, 544), "artist_id": ids[0] if ids else ""}
    card = raw.get("musicTwoRowItemRenderer")
    if not card:
        return None
    nav = card.get("navigationEndpoint") or {}
    out = {"title": _text(card.get("title")), "sub": _text(card.get("subtitle")),
           "thumbnail": best_thumb(card.get("thumbnailRenderer", {}).get("musicThumbnailRenderer", {}).get("thumbnail", {}).get("thumbnails"), 544)}
    vid, bid = (nav.get("watchEndpoint") or {}).get("videoId"), (nav.get("browseEndpoint") or {}).get("browseId", "")
    if vid:
        return {"kind": "song", "id": vid, **out, "sub": out["sub"].split(" \u2022 ")[0]}
    if bid.startswith("VL"):
        return {"kind": "playlist", "id": bid[2:], **out}
    if bid.startswith("MPRE"):
        return {"kind": "album", "id": bid, **out}
    if bid.startswith("UC"):
        return {"kind": "artist", "id": bid, **out}
    return None


def parse_shelves(raw: Dict[str, Any]) -> List[Dict[str, Any]]:
    try:
        parts = raw["contents"]["singleColumnBrowseResultsRenderer"]["tabs"][0]["tabRenderer"]["content"]["sectionListRenderer"]["contents"]
    except (KeyError, IndexError, TypeError):
        return []
    out = []
    for part in parts:
        shelf = part.get("musicCarouselShelfRenderer") or part.get("gridRenderer") or {}
        head = shelf.get("header") or {}
        head = head.get("musicCarouselShelfBasicHeaderRenderer") or head.get("gridHeaderRenderer") or {}
        items = [i for i in map(_item, shelf.get("contents") or shelf.get("items") or []) if i]
        if items:
            out.append({"title": _text(head.get("title")) or "Playlists", "items": items})
    return out


def _categories() -> List[Dict[str, Any]]:
    """[{title, params, mood}], genres first."""
    hit = _lists.get("all")
    if hit:
        return hit
    groups = engine.get_ytmusic_client().get_mood_categories() or {}
    # YouTube Music lists moods first and genres last; a signed-in account can get a "For you" group in front of them
    names = list(groups)
    out, seen = [], set()
    for name in reversed(names):
        for c in groups[name]:
            if c.get("title") and c.get("params") and c["title"] not in seen:
                seen.add(c["title"])
                out.append({"title": c["title"], "params": c["params"], "mood": name != names[-1]})
    if out:
        _lists.put("all", out)
    return out


def _load(cat: Dict[str, Any]) -> List[Dict[str, Any]]:
    hit = _shelves.get(cat["title"])
    if hit is None:
        hit = parse_shelves(engine.get_ytmusic_client()._send_request("browse", {"browseId": "FEmusic_moods_and_genres_category", "params": cat["params"]}))
        if hit:
            _shelves.put(cat["title"], hit)
    return hit


def pick_artists(wanted: Dict[str, List[str]]) -> Dict[str, str]:
    """The first artist of each category that no earlier category took."""
    used, out = set(), {}
    for name, ids in wanted.items():
        for a in ids:
            if a not in used:
                used.add(a)
                out[name] = a
                break
    return out


def _find_art(cats: List[Dict[str, Any]]) -> Dict[str, str]:
    """A clean photo of a top artist per category (video stills and playlist covers carry lettering); a playlist cover where that fails."""
    covers: Dict[str, str] = {}

    def artists(cat):
        try:
            items = [i for s in _load(cat) for i in s["items"]]
            ids = [i["artist_id"] for i in items if i.get("artist_id")]
            pl = next((i for i in items if i["kind"] == "playlist"), None)
            if pl:
                covers[cat["title"]] = pl["thumbnail"]
                tracks = engine.get_ytmusic_client().get_playlist(pl["id"], limit=20).get("tracks") or []      # a curated playlist first: known artists with real photos
                ids = [a["id"] for t in tracks for a in (t.get("artists") or [])[:1] if a.get("id")] + ids
            return ids
        except Exception as e:
            logger.warning("category %s: %s", cat["title"], e)
            return []

    def photo(artist_id):
        try:
            return best_thumb(engine.get_ytmusic_client().get_artist(artist_id).get("thumbnails"), 544)
        except Exception:
            return ""
    with ThreadPoolExecutor(8) as ex:
        chosen = pick_artists(dict(zip([c["title"] for c in cats], ex.map(artists, cats))))
        found = dict(zip(chosen, ex.map(photo, chosen.values())))
    return {c["title"]: found.get(c["title"]) or covers.get(c["title"], "") for c in cats}


def register(app) -> None:
    @app.route("/api/muhae/categories", methods=["GET"])
    def muhae_categories():
        try:
            cats = _categories()
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 502
        art = _art.get("all") or {}
        return jsonify({"success": True, "categories": [{"title": c["title"], "mood": c["mood"], "art": art.get(c["title"], "")} for c in cats]})

    @app.route("/api/muhae/categories/art", methods=["GET"])
    def muhae_category_art():
        """Looks inside every category once a week (about 115 small requests), so the page asks for it after the tiles are up."""
        with _art_lock:
            art = _art.get("all")
            if not art:
                try:
                    art = _find_art(_categories())
                except Exception as e:
                    return jsonify({"success": False, "error": str(e)}), 502
                if sum(map(bool, art.values())) > len(art) * 0.8:
                    _art.put("all", art)
        return jsonify({"success": True, "art": art})

    @app.route("/api/muhae/category", methods=["GET"])
    def muhae_category():
        name = request.args.get("name") or ""
        try:
            cat = next((c for c in _categories() if c["title"] == name), None)
            if not cat:
                return jsonify({"success": False, "error": "This category is no longer available."}), 404
            return jsonify({"success": True, "title": name, "shelves": _load(cat)})
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 502
