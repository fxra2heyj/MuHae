"""Shared helpers for artist/album/track metadata and playlist covers: URL normalising, memory + disk TTL cache."""
from __future__ import annotations

import json
import os
import re
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

from muhae import paths as muhae_paths



def norm_url(u: Any, size: int = 0) -> str:
    """'//x' -> 'https://x', http -> https, and (optionally) googleusercontent size token -> size."""
    if not isinstance(u, str) or not u.strip():
        return ""
    u = u.strip()
    if u.startswith("//"):
        u = "https:" + u
    elif u.startswith("http://"):
        u = "https://" + u[7:]
    if not u.startswith("https://"):
        return ""
    if size and ("googleusercontent.com" in u or "ggpht.com" in u):
        u = re.sub(r"=(w\d+-h\d+|s\d+)[^/]*$", f"=w{size}-h{size}-l90-rj", u) if re.search(r"=(w\d+-h\d+|s\d+)", u) else u
    return u


def fit_width(u: str, w: int) -> str:
    """Rescale a googleusercontent '=wW-hH...' token to width w, keeping the aspect ratio (for banners)."""
    m = re.search(r"=w(\d+)-h(\d+)", u or "")
    if not m or int(m.group(1)) <= 0:
        return u or ""
    return u[:m.start()] + f"=w{w}-h{max(1, round(w * int(m.group(2)) / int(m.group(1))))}" + u[m.end():]


def best_thumb(thumbs: Any, size: int = 0) -> str:
    """Largest usable url from a ytmusicapi thumbnails list (or a plain string / {'url'} dict)."""
    if isinstance(thumbs, str):
        return norm_url(thumbs, size)
    if isinstance(thumbs, dict):
        return norm_url(thumbs.get("url"), size)
    if isinstance(thumbs, list):
        ok = [t for t in thumbs if isinstance(t, (dict, str))]
        ok = [t for t in ok if (t.get("url") if isinstance(t, dict) else t)]
        if not ok:
            return ""
        ok.sort(key=lambda t: (t.get("width") or 0) * (t.get("height") or 0) if isinstance(t, dict) else 0)
        last = ok[-1]
        return norm_url(last.get("url") if isinstance(last, dict) else last, size)
    return ""


class Cache:
    """Memory LRU with TTL, persisted to DATA_DIR/<name>.json (failure tolerant)."""

    def __init__(self, name: str, ttl: float, cap: int = 200, disk: bool = True):
        self.path = os.path.join(muhae_paths.DATA_DIR, f"cache_{name}.json")
        self.ttl, self.cap, self.disk = ttl, cap, disk
        self.d: "OrderedDict[str, Any]" = OrderedDict()
        self.lock = threading.Lock()
        self._dirty_at = 0.0
        if disk:
            try:
                with open(self.path, "r", encoding="utf-8") as f:
                    for k, v in json.load(f).items():
                        self.d[k] = tuple(v)
            except Exception:
                pass

    def get(self, key: str, ttl: Optional[float] = None) -> Any:
        with self.lock:
            hit = self.d.get(key)
            if hit and time.time() - hit[0] < (ttl or self.ttl):
                self.d.move_to_end(key)
                return hit[1]
        return None

    def put(self, key: str, val: Any) -> None:
        with self.lock:
            self.d[key] = (time.time(), val)
            self.d.move_to_end(key)
            while len(self.d) > self.cap:
                self.d.popitem(last=False)
        self._save()

    def _save(self) -> None:
        if not self.disk or time.time() - self._dirty_at < 2:
            return
        self._dirty_at = time.time()
        try:
            with self.lock:
                snap = {k: list(v) for k, v in self.d.items()}
            tmp = self.path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(snap, f, ensure_ascii=False)
            os.replace(tmp, self.path)
        except Exception:
            pass


# ---- Google (YouTube Music) playlist covers ----
pl_cover_cache = Cache("plcovers", 3600, cap=300)


def playlist_cover(ytm: Any, pid: str, thumbs: Any, size: int = 544) -> str:
    """Cover for a library playlist: its own thumbnails, else (cached 1h) the first track's thumbnail. Never raises."""
    url = best_thumb(thumbs, size)
    if url or not pid:
        return url
    hit = pl_cover_cache.get(pid)
    if hit is not None:
        return hit
    url = ""
    try:
        data = ytm.get_playlist(pid, limit=3)
        url = best_thumb(data.get("thumbnails"), size)
        for t in data.get("tracks") or [] if not url else []:
            url = best_thumb(t.get("thumbnails"), size)
            if url:
                break
    except Exception:
        return ""
    pl_cover_cache.put(pid, url)   # empty string cached too: an empty playlist is not retried for an hour
    return url


def google_playlists(ytm: Any, items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Library items from ytmusicapi -> list rows with a resolved thumbnail (fallback lookups run in parallel, max 12)."""
    rows = []
    for p in items or []:
        pid = p.get("playlistId") or p.get("browseId")
        if pid:
            rows.append({"id": pid, "title": p.get("title") or "Playlist", "count": p.get("count") or "Playlist", "source": "google", "owned": bool(p.get("owned")),
                         "thumbnail": best_thumb(p.get("thumbnails"), 544), "_raw": p})
    missing = [r for r in rows if not r["thumbnail"]][:12]
    if missing and ytm is not None:
        with ThreadPoolExecutor(4) as ex:
            for r, url in zip(missing, ex.map(lambda r: playlist_cover(ytm, r["id"], None), missing)):
                r["thumbnail"] = url
    for r in rows:
        r.pop("_raw", None)
    return rows
