from __future__ import annotations

import json
import os
import re
import threading
import time
from typing import Any, Optional

import muhae_engine

_TTL_OK, _TTL_FAIL = 600, 10
_lock = threading.Lock()
_cache: dict[str, Any] = {"key": None, "at": 0.0, "val": None}


def _key() -> Optional[tuple]:
    try:
        st = os.stat(muhae_engine.GOOGLE_AUTH_FILE)
        return (st.st_mtime_ns, st.st_size)
    except OSError:
        return None


def invalidate() -> None:
    with _lock:
        _cache.update(key=None, at=0.0, val=None)


def sized_avatar(url: str, size: int = 96) -> str:
    """Google photo URLs carry their size after '=' (s48-c-k...); ask for a crisp square."""
    if not url:
        return ""
    if url.startswith("//"):
        url = "https:" + url
    if "=" in url.rsplit("/", 1)[-1]:
        return re.sub(r"=[^/=]*$", f"=s{size}-c", url)
    return url + f"=s{size}-c"


def _find(node: Any, key: str) -> Any:
    """First value stored under `key` anywhere in a nested response."""
    if isinstance(node, dict):
        if key in node:
            return node[key]
        for v in node.values():
            r = _find(v, key)
            if r is not None:
                return r
    elif isinstance(node, list):
        for v in node:
            r = _find(v, key)
            if r is not None:
                return r
    return None


def _text(x: Any) -> str:
    if isinstance(x, dict):
        if x.get("simpleText"):
            return str(x["simpleText"])
        return "".join(str(r.get("text", "")) for r in x.get("runs") or [])
    return str(x or "")


def _from_header(h: Any) -> Optional[dict]:
    if not isinstance(h, dict):
        return None
    thumbs = (h.get("accountPhoto") or {}).get("thumbnails") or []
    name, handle = _text(h.get("accountName")), _text(h.get("channelHandle"))
    avatar = (thumbs[-1] if thumbs else {}).get("url") or ""
    return {"name": name or handle, "handle": handle, "avatar": sized_avatar(avatar)} if (name or handle or avatar) else None


def _from_account_menu(ytm: Any) -> Optional[dict]:
    """Same endpoint as get_account_info but tolerant: brand accounts / missing handle or photo do not raise."""
    return _from_header(_find(ytm._send_request("account/account_menu", {}), "activeAccountHeaderRenderer"))


_NAME_RE = re.compile(r'"accountName":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"')
_PHOTO_RE = re.compile(r'"accountPhoto":\{"thumbnails":\[\{"url":"((?:[^"\\]|\\.)*)"')


def _from_homepage(ytm: Any) -> Optional[dict]:
    """Last resort: read the signed-in header embedded in the music.youtube.com HTML."""
    import requests
    r = requests.get("https://music.youtube.com/", headers=dict(getattr(ytm, "headers", {}) or {}), timeout=15)
    html = r.text.replace("\\x22", '"').replace("\\x7b", "{").replace("\\x5b", "[").replace("\\/", "/")
    n, p = _NAME_RE.search(html), _PHOTO_RE.search(html)
    dec = lambda m: json.loads('"' + m.group(1) + '"') if m else ""  # noqa: E731
    name, avatar = dec(n), dec(p)
    return {"name": name, "handle": "", "avatar": sized_avatar(avatar)} if (name or avatar) else None


def extract_profile(ytm: Any) -> Optional[dict]:
    """get_account_info -> tolerant account menu parse -> homepage scrape. Returns first result with a name or avatar."""
    got: Optional[dict] = None
    for step in (lambda: ytm.get_account_info(), lambda: _from_account_menu(ytm), lambda: _from_homepage(ytm)):
        try:
            r = step()
        except Exception:
            continue
        if r and "accountName" in r:
            r = {"name": r.get("accountName") or r.get("channelHandle") or "", "handle": r.get("channelHandle") or "",
                 "avatar": sized_avatar(r.get("accountPhotoUrl") or "")}
        if r and (r.get("name") or r.get("avatar")):
            got = {**(got or {}), **{k: v for k, v in r.items() if v}}
            if got.get("name") and got.get("avatar"):
                break
    return got


def get_profile(force: bool = False, retries: int = 0, backoff: float = 0.6) -> Optional[dict]:
    """Cached per auth-file version. `retries` re-tries quickly (used right after sign-in)."""
    key = _key()
    if key is None:
        return None
    with _lock:
        c, age = _cache, time.time() - _cache["at"]
        if not force and c["key"] == key and age < (_TTL_OK if c["val"] else _TTL_FAIL):
            return c["val"]
    val = None
    for i in range(retries + 1):
        try:
            val = extract_profile(muhae_engine._open_authed(muhae_engine.GOOGLE_AUTH_FILE))
        except Exception:
            val = None
        if val and val.get("name") and val.get("avatar") or i == retries:
            break
        time.sleep(backoff * (i + 1))
    with _lock:
        _cache.update(key=key, at=time.time(), val=val)
    return val
