from __future__ import annotations

import io
import re
import threading
import time
import unicodedata
from collections import OrderedDict
from typing import Any, Optional
from urllib.parse import quote, urljoin, urlparse

import requests

from muhae import net

_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
_TIMEOUT = 8
_AMP = "https://amp-api.music.apple.com/v1/catalog"
_PROXY_PATH = "/api/muhae/motion/proxy"
_MIN_SCORE = 12

# Hanya CDN Apple; skema https saja (cegah SSRF).
_ALLOWED_SUFFIXES = (".mzstatic.com", ".apple.com", ".cdn-apple.com", ".aaplimg.com")

_session = requests.Session()
_session.headers["User-Agent"] = _UA
_session.mount("https://", net.adapter)

# ---------------------------------------------------------------- token web

_token: Optional[str] = None
_token_exp = 0.0
_token_lock = threading.Lock()


def get_apple_web_token() -> Optional[str]:
    """Token web Apple Music dari skrip player-nya sendiri (cache 6 jam; gagal -> None)."""
    global _token, _token_exp
    with _token_lock:
        if _token and time.time() < _token_exp:
            return _token
        try:
            page = _session.get("https://music.apple.com/us/new", timeout=_TIMEOUT).text
            m = re.search(r'/assets/index~[^"]+\.js', page)
            if not m:
                return None
            src = _session.get("https://music.apple.com" + m.group(0), timeout=_TIMEOUT).text
            t = re.search(r"eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", src)
            if not t:
                return None
            _token, _token_exp = t.group(0), time.time() + 6 * 3600
            return _token
        except Exception:
            return None


def _catalog(path: str, params: dict[str, Any], storefront: str) -> Optional[dict]:
    global _token
    token = get_apple_web_token()
    if not token:
        return None
    try:
        r = _session.get(f"{_AMP}/{storefront}/{path}", params=params, timeout=_TIMEOUT,
                         headers={"Authorization": f"Bearer {token}", "Origin": "https://music.apple.com"})
        if r.status_code in (401, 403):  # token kedaluwarsa -> buang cache
            _token = None
            return None
        r.raise_for_status()
        return r.json()
    except Exception:
        return None


# ---------------------------------------------------------------- pencocokan (port motion.ts)

_EDITION = ("deluxe", "expanded", "remastered", "remix", "version", "edit", "mix", "bonus")
_COMPILATION = ("playlist", "set list", "essentials", "dj mix", "mixed", "apple music", "today's hits", "session")
_SEP = re.compile(r"(?:\s*,\s*|\s*&\s*|\s+×\s+|\s+x\s+|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b)", re.I)


def _norm(text: str) -> str:
    t = unicodedata.normalize("NFD", text or "")
    t = "".join(c for c in t if not unicodedata.combining(c)).lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", t)).strip()


def _album(name: str) -> str:
    """Apple calls it "X - EP" / "X - Single"; YouTube Music says just "X"."""
    return _norm(re.sub(r"\s+-\s+(?:single|ep)\s*$", "", name or "", flags=re.I))


def _artists(raw: str) -> list[str]:
    return [a for a in (_norm(p) for p in _SEP.split(raw or "") if p) if a]


def _is_compilation(name: str) -> bool:
    low = (name or "").lower()
    return any(m in low for m in _COMPILATION)


def _matches(f_title: Optional[str], f_artist: Optional[str], f_album: Optional[str],
             title: str, artist: str, album: str) -> bool:
    title_ok = f_title is None or not title.strip() or _norm(f_title) == _norm(title)
    wanted, ours = _artists(artist), _artists(f_artist or "")
    artist_ok = f_artist is None or not artist.strip() or (bool(wanted) and bool(ours) and all(w in ours for w in wanted))
    album_ok = not (f_album or "").strip() or not album.strip() or _album(f_album) == _album(album)
    return title_ok and artist_ok and album_ok


def _score(hit: dict, title: str, artist: str, album: str) -> Optional[int]:
    a = hit.get("attributes") or {}
    name, h_artist, h_album = a.get("name") or "", a.get("artistName") or "", a.get("albumName") or ""
    if _is_compilation(name) or _is_compilation(h_album):
        return None
    wanted, credited = _artists(artist), _artists(h_artist)
    if not wanted or not credited or not all(w in credited for w in wanted):
        return None
    total = 10
    wt, ht = _norm(title), _norm(name)
    if ht == wt:
        total += 15
    elif ht in wt or wt in ht:
        total += 7
    else:
        total -= 10
    if album and h_album:
        wa, ga = _album(album), _album(h_album)
        if ga == wa:
            total += 20
        elif ga in wa or wa in ga:
            total += 10
    for w in _EDITION:
        in_w, in_h = w in title.lower(), w in name.lower()
        if in_w and in_h:
            total += 5
        elif in_h:
            total -= 3
    return total


def _album_id(song: dict) -> Optional[str]:
    rel = (((song.get("relationships") or {}).get("albums") or {}).get("data") or [{}])[0] or {}
    rid = str(rel.get("id") or "")
    if rid:
        return None if rid.startswith("pl.") else rid
    tail = ((song.get("attributes") or {}).get("url") or "").split("/album/")[-1].split("?")[0].split("/")[-1]
    return tail if tail.isdigit() else None


def _song_term(title: str, artist: str, album: str) -> str:
    term = "" if artist.lower() in title.lower() else f"{artist} "
    term += title
    if album and album.lower() not in title.lower():
        term += f" {album}"
    return term


def _asset(video: dict, key: str) -> Optional[dict]:
    a = video.get(key)
    if isinstance(a, dict):
        for k in ("video", "videoUrl", "hlsUrl", "url"):
            if isinstance(a.get(k), str) and a[k]:
                return {"url": a[k], "poster": _poster(a.get("previewFrame"))}
    return None


def _poster(frame: Any) -> Optional[str]:
    url = frame.get("url") if isinstance(frame, dict) else None
    if not isinstance(url, str) or not url:
        return None
    return (url.replace("{w}", "600").replace("{h}", "600").replace("{c}", "bb").replace("{f}", "jpg"))


def _pick(video: Any) -> Optional[tuple[str, Optional[str], str]]:
    """(hls, poster, kind): persegi dulu, lalu raw, lalu tall."""
    if not isinstance(video, dict):
        return None
    square = _asset(video, "motionDetailSquare") or _asset(video, "motionSquareVideo1x1")
    raw = _asset(video, "motionDetailRaw")
    tall = _asset(video, "motionDetailTall") or _asset(video, "motionTallVideo3x4")
    for a, kind in ((square, "square"), (raw, "square"), (tall, "tall")):
        if a:
            return a["url"], a["poster"], kind
    return None


# ---------------------------------------------------------------- cache LRU

_cache: "OrderedDict[tuple, tuple[float, Optional[dict]]]" = OrderedDict()
_cache_lock = threading.Lock()


def _cache_get(key: tuple) -> tuple[bool, Optional[dict]]:
    with _cache_lock:
        item = _cache.get(key)
        if item and item[0] > time.time():
            _cache.move_to_end(key)
            return True, item[1]
        _cache.pop(key, None)
        return False, None


def _cache_put(key: tuple, val: Optional[dict]) -> None:
    ttl = 12 * 3600 if val else 30 * 60
    with _cache_lock:
        _cache[key] = (time.time() + ttl, val)
        _cache.move_to_end(key)
        while len(_cache) > 300:
            _cache.popitem(last=False)


def _lookup(title: str, artist: str, album: str, storefront: str) -> Optional[dict]:
    root = _catalog("search", {"term": _song_term(title, artist, album), "types": "songs", "limit": 10,
                               "extend": "editorialVideo", "include": "albums"}, storefront)
    if root is None:
        raise ConnectionError("Apple Music did not answer")   # not "no cover": must not be cached
    hits = (((root.get("results") or {}).get("songs") or {}).get("data")) or []
    scored = [(s, h) for h in hits if (s := _score(h, title, artist, album)) is not None and s >= _MIN_SCORE]
    for _, song in sorted(scored, key=lambda x: -x[0]):
        a = song.get("attributes") or {}
        found = (a.get("name") or None, a.get("artistName") or None, a.get("albumName") or None)
        aid = _album_id(song)
        pick = _pick(a.get("editorialVideo"))
        if pick and _matches(*found, title, artist, album):
            return {"hls": pick[0], "poster": pick[1] or _art(a), "kind": pick[2], "albumId": aid}
        if not aid:
            continue
        rec = ((_catalog(f"albums/{aid}", {"extend": "editorialVideo"}, storefront) or {}).get("data") or [None])[0]
        aa = (rec or {}).get("attributes") or {}
        name = aa.get("name") or ""
        if not aa or _is_compilation(name):
            continue
        pick = _pick(aa.get("editorialVideo"))
        if pick and _matches(found[0], found[1], name or found[2], title, artist, album):
            return {"hls": pick[0], "poster": pick[1] or _art(aa), "kind": pick[2], "albumId": aid}
    return None


def _art(attrs: dict) -> Optional[str]:
    return _poster(attrs.get("artwork"))


def find_motion_artwork(title: str, artist: str, album: str = "", quality: str = "auto",
                        storefront: str = "us") -> Optional[dict]:
    """Cari motion artwork; None bila tak ada, exception bila jaringan gagal (tidak di-cache). `quality` hanya ikut di kunci cache (dipakai proxy)."""
    title, artist, album = (title or "").strip(), (artist or "").strip(), (album or "").strip()
    if not title or not artist:
        return None
    key = (_norm(title), _norm(artist), _norm(album), storefront)
    hit, val = _cache_get(key)
    if not hit:
        val = _lookup(title, artist, album, storefront)
        _cache_put(key, val)
    return dict(val) if val else None


# ---------------------------------------------------------------- halaman artis: logo + video

def _wordmark_style(url: str) -> Optional[str]:
    """"color" (their own colours: keep), "light"/"dark" (one tone, recoloured only to stay readable) or None."""
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(_session.get(url, timeout=_TIMEOUT).content)).convert("RGBA")
        solid = im.getchannel("A").point(lambda v: 255 if v > 24 else 0)
        box = solid.getbbox()
        if not box or box[2] - box[0] < (box[3] - box[1]) * 1.3:   # no drawing, or a squarish symbol
            return None
        hist = im.convert("L").histogram(mask=solid)
        total = sum(hist) or 1
        dark, light = sum(hist[:90]) / total, sum(hist[170:]) / total
        saturated = sum(im.convert("RGB").convert("HSV").getchannel("S").histogram(mask=solid)[90:]) / total
        if saturated > 0.08 or (dark > 0.12 and light > 0.12):
            return "color"
        if total >= (box[2] - box[0]) * (box[3] - box[1]) * 0.8:
            return None   # a one-colour filled box is a slab, not lettering
        return "dark" if dark > light else "light"
    except Exception:
        return None


def _artist_id(name: str) -> Optional[str]:
    root = _catalog("search", {"term": name, "types": "artists", "limit": 3}, "us")
    if root is None:
        raise RuntimeError("Apple catalog unreachable")
    for a in ((root.get("results") or {}).get("artists") or {}).get("data") or []:
        if _norm((a.get("attributes") or {}).get("name") or "") == _norm(name):   # exact name only: never another artist
            return a.get("id")
    return None


def _logo_url(art: dict) -> Optional[str]:
    """Apple's trimmed colour wordmark as a transparent PNG."""
    w, h, url = art.get("width") or 0, art.get("height") or 0, art.get("url") or ""
    if not (w and h and url):
        return None
    url = url.replace("{w}", "900").replace("{h}", str(round(900 * h / w))).replace("{f}", "png").replace("{c}", "bb")
    return url.replace("bb.jpg", "bb.png")


def find_artist_visual(name: str) -> dict:
    """{"logo", "style", "video"} from Apple Music; all None when Apple has nothing. Cached."""
    key = ("artist", _norm(name))
    hit, val = _cache_get(key)
    if hit and val:
        return val
    val = {"logo": None, "style": None, "video": None}
    try:
        aid = _artist_id(name)
        # the logo is missing from some storefronts, so try the artist's home markets too
        for sf in ("us", "kr", "jp") if aid else ():
            data = (_catalog(f"artists/{aid}", {"extend": "editorialVideo,editorialArtwork"}, sf) or {}).get("data") or [{}]
            attrs = data[0].get("attributes") or {}
            video = attrs.get("editorialVideo") or {}
            val["video"] = val["video"] or _asset(video, "motionArtistWide16x9") or _asset(video, "motionArtistFullscreen16x9")
            url = _logo_url((attrs.get("editorialArtwork") or {}).get("musicContentColorLogoTrimmed") or {})
            val["style"] = _wordmark_style(url) if url else None
            if val["style"]:
                val["logo"] = url
                break
        _cache_put(key, val)
    except Exception:
        pass
    return val


# ---------------------------------------------------------------- proxy HLS

def _allowed(url: str) -> bool:
    try:
        p = urlparse(url)
        host = (p.hostname or "").lower()
        return p.scheme == "https" and p.port in (None, 443) and not p.username and any(
            host.endswith(s) for s in _ALLOWED_SUFFIXES)
    except Exception:
        return False


def _proxied(url: str, q: str = "") -> str:
    return f"{_PROXY_PATH}?u={quote(url, safe='')}" + (f"&q={q}" if q in ("high", "low") else "")


def rewrite_m3u8(text: str, base: str, quality: str = "auto") -> str:
    """Tulis ulang semua URI agar lewat proxy; 'low'/'high' menyisakan satu varian master."""
    lines = text.splitlines()
    # 'low'/'high': pilih varian master (piksel terkecil/terbesar), buang sisanya
    if quality in ("low", "high"):
        variants = [(i, int(m.group(1)) * int(m.group(2)) if (m := re.search(r"RESOLUTION=(\d+)x(\d+)", l)) else 0)
                    for i, l in enumerate(lines) if l.startswith("#EXT-X-STREAM-INF")]
        if len(variants) > 1:
            keep = (min if quality == "low" else max)(variants, key=lambda v: v[1])[0]
            drop = {i for i, _ in variants if i != keep}
            lines = [l for i, l in enumerate(lines) if i not in drop and not (i - 1 in drop)]
    sub = lambda m: m.group(1) + _proxied(urljoin(base, m.group(2))) + '"'  # noqa: E731
    out = []
    for line in lines:
        if line.startswith("#"):
            line = re.sub(r'(URI=")([^"]+)"', sub, line)
        elif line.strip():
            line = _proxied(urljoin(base, line.strip()))
        out.append(line)
    return "\n".join(out) + "\n"


def proxy_fetch(url: str, range_header: Optional[str] = None, quality: str = "auto") -> dict:
    """Ambil URL allowlist. Return {status, headers, body(bytes) | iter, error}. Tak pernah melempar."""
    if not _allowed(url):
        return {"status": 403, "headers": {}, "body": b"", "error": "host tidak diizinkan"}
    try:
        cur, r = url, None
        for _ in range(4):  # redirect manual: tiap hop harus lolos allowlist
            hdrs = {"Range": range_header} if range_header else {}
            r = _session.get(cur, headers=hdrs, timeout=_TIMEOUT, stream=True, allow_redirects=False)
            if r.is_redirect and r.headers.get("Location"):
                cur = urljoin(cur, r.headers["Location"])
                r.close()
                if not _allowed(cur):
                    return {"status": 403, "headers": {}, "body": b"", "error": "redirect ditolak"}
                continue
            break
        else:
            return {"status": 502, "headers": {}, "body": b"", "error": "redirect berlebih"}
        ctype = r.headers.get("Content-Type", "application/octet-stream")
        if cur.split("?")[0].lower().endswith(".m3u8") or "mpegurl" in ctype.lower():
            if int(r.headers.get("Content-Length") or 0) > 2_000_000:
                r.close()
                return {"status": 502, "headers": {}, "body": b"", "error": "playlist terlalu besar"}
            body = rewrite_m3u8(r.text, cur, quality).encode()
            return {"status": r.status_code, "body": body,
                    "headers": {"Content-Type": "application/vnd.apple.mpegurl", "Content-Length": str(len(body))}}
        headers = {k: r.headers[k] for k in ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges")
                   if k in r.headers}
        return {"status": r.status_code, "headers": headers, "body": r.iter_content(64 * 1024), "resp": r}
    except Exception as e:
        return {"status": 502, "headers": {}, "body": b"", "error": str(e)[:120]}


# ---------------------------------------------------------------- rute Flask

def register_routes(app: Any) -> None:
    from flask import Response, jsonify, request

    @app.get("/api/muhae/motion")
    def muhae_motion():  # type: ignore[no-untyped-def]
        try:
            q = request.args.get("quality", "auto")
            q = q if q in ("auto", "high", "low") else "auto"
            m = find_motion_artwork(request.args.get("title", ""), request.args.get("artist", ""),
                                    request.args.get("album", ""), q)
            if not m:
                return jsonify({"success": True, "found": False})
            return jsonify({"success": True, "found": True, "hls": _proxied(m["hls"], q),
                            "poster": m["poster"], "kind": m["kind"]})
        except Exception as e:
            return jsonify({"success": False, "found": False, "error": str(e)[:120]}), 500

    @app.get("/api/muhae/artist-visual")
    def muhae_artist_visual():  # type: ignore[no-untyped-def]
        name = (request.args.get("name", "") or "").strip()[:120]
        v = find_artist_visual(name) if name else {"logo": None, "video": None}
        return jsonify({"success": True, "logo": v["logo"], "style": v.get("style"),
                        "hls": _proxied(v["video"]["url"]) if v["video"] else None})

    @app.get(_PROXY_PATH)
    def muhae_motion_proxy():  # type: ignore[no-untyped-def]
        try:
            res = proxy_fetch(request.args.get("u", ""), request.headers.get("Range"), request.args.get("q", "auto"))
            body = res["body"]
            if res.get("error") or isinstance(body, bytes):
                return Response(body, status=res["status"], headers=res["headers"])
            r = res["resp"]

            def gen():  # type: ignore[no-untyped-def]
                try:
                    yield from body
                finally:
                    r.close()
            return Response(gen(), status=res["status"], headers=res["headers"])
        except Exception as e:
            return Response(str(e)[:120], status=502)


if __name__ == "__main__":
    print("token:", "ok" if get_apple_web_token() else "GAGAL")
    tests = [("Blinding Lights", "The Weeknd", ""), ("Anti-Hero", "Taylor Swift", ""),
             ("Crazy Form", "ATEEZ", ""), ("Levitating", "Dua Lipa", ""), ("As It Was", "Harry Styles", ""),
             ("Flowers", "Miley Cyrus", ""), ("Espresso", "Sabrina Carpenter", "")]
    ok = 0
    for t, a, al in tests:
        m = find_motion_artwork(t, a, al)
        print(f"\n{t} / {a}: found={bool(m)}", (m or {}).get("kind"))
        if not m:
            continue
        host = urlparse(m["hls"]).hostname
        res = proxy_fetch(m["hls"])
        body = res["body"] if isinstance(res["body"], bytes) else b""
        txt = body.decode(errors="replace")
        print(" host:", host, "| allowed:", _allowed(m["hls"]), "| poster:", (m["poster"] or "")[:80])
        print(" proxy status:", res["status"], res.get("error", ""))
        print(" m3u8:", txt[:120].replace("\n", " | "))
        print(" baris:", txt.splitlines()[:3])
        if res["status"] == 200 and txt.startswith("#EXTM3U"):
            ok += 1
            if ok >= 2:
                break
    assert not _allowed("http://a.mzstatic.com/x") and not _allowed("https://127.0.0.1/x") \
        and not _allowed("https://evil.com/?a.apple.com") and not _allowed("https://x.apple.com.evil.com/")
    print("\nplaylist OK:", ok)
