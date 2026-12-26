from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
from typing import Any, Optional

import logging

from muhae import engine as muhae_engine
from muhae import paths as muhae_paths

log = logging.getLogger("muhae_account")

_TTL_OK, _TTL_FAIL = 600, 10
_CHECK_EVERY = 600            # status() re-verifies in the background when the last check is older than this
_REFRESH_EVERY = 25 * 60      # background refresher period
_LOGOUT_FAILS, _LOGOUT_SPAN = 3, 30 * 60   # definitive rejections needed, spread over at least this long, before Guest
_PROFILE_MAX_AGE = 6 * 3600
STATE_FILE = os.path.join(muhae_paths.DATA_DIR, "account.json")
_lock = threading.Lock()
_cache: dict[str, Any] = {"key": None, "at": 0.0, "val": None}
_snap: Optional[dict] = None       # persisted: profile, state ok|degraded|logged_out|unknown, fails, first_fail, verified_at, checked_at, last_error, cookies_at
_loaded = False
_checking = threading.Lock()
_now = time.time                    # patched in tests


def _key() -> Optional[tuple]:
    try:
        st = os.stat(muhae_engine.GOOGLE_AUTH_FILE)
        return (st.st_mtime_ns, st.st_size)
    except OSError:
        return None


def _load() -> Optional[dict]:
    global _snap, _loaded
    if not _loaded:
        _loaded = True
        try:
            with open(STATE_FILE, encoding="utf-8") as f:
                d = json.load(f)
            _snap = d if isinstance(d, dict) else None
        except (OSError, ValueError):
            _snap = None
    return _snap


def _save() -> None:
    try:
        tmp = STATE_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(_snap, f)
        os.replace(tmp, STATE_FILE)
    except OSError as e:
        log.warning("account.json not saved: %s", e)


def invalidate() -> None:
    """New credentials were written: forget the verdict so the next status() verifies them (profile kept as a fallback)."""
    global _snap
    with _lock:
        _cache.update(key=None, at=0.0, val=None)
        if _load():
            _snap = {"profile": _snap.get("profile"), "profile_at": 0, "state": "unknown", "fails": 0, "checked_at": 0}


def reset() -> None:
    """Explicit sign-out."""
    global _snap, _loaded
    with _lock:
        _cache.update(key=None, at=0.0, val=None)
        _snap, _loaded = None, True
        for p in (STATE_FILE, STATE_FILE + ".tmp"):
            try:
                os.remove(p)
            except OSError:
                pass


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
            return c["val"] or (_load() or {}).get("profile")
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
        if val and _load() is not None and (val.get("name") or val.get("avatar")):
            _snap["profile"], _snap["profile_at"] = {**(_snap.get("profile") or {}), **val}, _now()
            _save()
    return val or (_load() or {}).get("profile")      # a failed fetch never blanks the last known profile


def _auth_header_cookies() -> tuple[dict, str]:
    try:
        with open(muhae_engine.GOOGLE_AUTH_FILE, encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return {}, ""
    raw = d.get("cookie") or d.get("Cookie") or ""
    return {k.strip(): v for k, _, v in (p.partition("=") for p in raw.split(";") if "=" in p)}, raw


def write_auth_atomic(d: dict) -> None:
    """Replace the auth file in place: temp + os.replace, previous version kept as .bak."""
    path = muhae_engine.GOOGLE_AUTH_FILE
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=True, indent=4, sort_keys=True)
    if os.path.isfile(path):
        shutil.copyfile(path, path + ".bak")
    os.replace(tmp, path)


def merge_rotated_cookies(ytm: Any) -> bool:
    """Google rotates __Secure-*PSIDTS/SIDCC via Set-Cookie; keep what the verified session received so the stored cookie never goes stale."""
    jar = getattr(getattr(ytm, "_session", None), "cookies", None)
    cur, _ = _auth_header_cookies()
    if jar is None or not cur:
        return False
    new = {c.name: c.value for c in jar if c.value and c.name in cur and cur[c.name] != c.value and c.name.startswith(("__Secure-", "SIDCC", "SID", "HSID", "SSID", "APISID", "SAPISID"))}
    if not new:
        return False
    try:
        with open(muhae_engine.GOOGLE_AUTH_FILE, encoding="utf-8") as f:
            d = json.load(f)
        key = "cookie" if "cookie" in d else "Cookie"
        d[key] = "; ".join(f"{k}={new.get(k, v)}" for k, v in cur.items())
        write_auth_atomic(d)
        log.info("account: stored %d rotated cookie(s): %s", len(new), ",".join(sorted(new)))
        return True
    except (OSError, ValueError) as e:
        log.warning("account: rotated cookies not stored: %s", e)
        return False


def check(why: str = "") -> dict:
    """One live verification; folds the verdict into the persisted state. Transient errors keep the previous state."""
    global _snap
    if not os.path.isfile(muhae_engine.GOOGLE_AUTH_FILE):
        reset()
        return status()
    ytm = None
    try:
        ytm = muhae_engine._open_authed(muhae_engine.GOOGLE_AUTH_FILE)
        verdict, msg = muhae_engine.probe_google_auth(ytm)
    except Exception as e:
        verdict, msg = "error", f"{type(e).__name__}: {str(e)[:120]}"
    t = _now()
    with _lock:
        s = _load() or _snap or {"state": "unknown", "fails": 0}
        _snap = s
        s["checked_at"], s["last_error"] = t, "" if verdict == "ok" else msg
        if verdict == "ok":
            s.update(state="ok", fails=0, first_fail=0, verified_at=t)
        elif verdict == "invalid":
            s["fails"] = s.get("fails", 0) + 1
            s["first_fail"] = s.get("first_fail") or t
            s["state"] = "logged_out" if s["fails"] >= _LOGOUT_FAILS and t - s["first_fail"] >= _LOGOUT_SPAN else "degraded"
        # 'error': state untouched
        _save()
    log.info("account check (%s): %s -> state=%s fails=%s %s", why, verdict, s["state"], s.get("fails"), "" if verdict == "ok" else msg[:100])
    if verdict == "ok":
        try:
            merge_rotated_cookies(ytm)
        except Exception:
            pass
        if t - (s.get("profile_at") or 0) > _PROFILE_MAX_AGE or not s.get("profile"):
            get_profile(force=True, retries=1)
    return status(_no_check=True)


def status(_no_check: bool = False) -> dict:
    """Never blocks on YouTube once a verdict exists. Shape is a superset of the old {logged_in, user} payload."""
    if _key() is None:
        if _load() or os.path.isfile(STATE_FILE):
            reset()
        return {"logged_in": False, "configured": False, "state": "out", "user": None}
    s = _load()
    if (s is None or not s.get("checked_at")) and not _no_check:
        check("first")                  # first run / right after sign-in: verify synchronously once
        s = _snap
    elif not _no_check and _now() - (s.get("checked_at") or 0) > _CHECK_EVERY and _checking.acquire(blocking=False):
        def _bg():
            try:
                check("stale")
            finally:
                _checking.release()
        threading.Thread(target=_bg, daemon=True).start()
    s = s or {}
    state = s.get("state", "unknown")
    prof = s.get("profile") if state != "logged_out" else None
    last_err = s.get("last_error") or ""
    return {"logged_in": state != "logged_out", "configured": True, "state": state,
            "degraded": state == "degraded", "reconnecting": bool(last_err) and state != "degraded",
            "verified_at": s.get("verified_at") or 0, "checked_at": s.get("checked_at") or 0,
            "error": last_err, "user": prof or {"name": ""}}


def start_refresher() -> None:
    """Verify shortly after launch, then every ~25 min while the app runs."""
    if getattr(start_refresher, "t", None):
        return

    def _loop():
        time.sleep(3)
        while True:
            try:
                if _key() is not None and _checking.acquire(blocking=False):
                    try:
                        check("timer")
                    finally:
                        _checking.release()
            except Exception as e:
                log.warning("account refresher: %s", e)
            time.sleep(_REFRESH_EVERY)
    start_refresher.t = threading.Thread(target=_loop, daemon=True, name="muhae-account")
    start_refresher.t.start()
