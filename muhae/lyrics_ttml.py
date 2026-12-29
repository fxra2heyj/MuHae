from __future__ import annotations

import html
import json
import re
import threading
import time
import unicodedata
import xml.etree.ElementTree as ET
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from typing import Any, Callable, Optional
from unicodedata import normalize
from xml.sax.saxutils import escape

from muhae import net

HTTP_TIMEOUT = 6
TOTAL_BUDGET = 20.0
GAP_MS = 4000  # jeda >= ini memisah <div> (instrumental)
TAIL_MS = 800
_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; lyrics-client/1.0)", "Accept": "*/*"}

# Satu baris: start/end ms, teks, dan runs (start, end, raw) per kata/suku kata (kosong = hanya baris).
Line = dict[str, Any]


ERR = __import__("threading").local()  # last HTTP problem on this thread; the lyrics hub reads it for its health record


def _get(url: str, params: Optional[dict] = None) -> Optional[str]:
    """GET -> teks body atau None; tidak pernah melempar."""
    try:
        params = {k: v for k, v in (params or {}).items() if v not in (None, "", 0)}
        r = net.get(url, params=params, headers=_HEADERS, timeout=HTTP_TIMEOUT)
        if r.status_code != 200:
            ERR.v = f"HTTP {r.status_code}"
        return r.text if r.status_code == 200 and r.text.strip() else None
    except Exception as e:
        ERR.v = type(e).__name__
        return None


def _json(body: Optional[str]) -> Any:
    try:
        return json.loads(body) if body else None
    except Exception:
        return None


# ---------- Pembersihan judul/artis (sources.ts) ----------
_CREDITS = [
    re.compile(r"\s*[(\[]\s*(feat|ft|featuring|with)\b[^)\]]*[)\]]", re.I),
    re.compile(r"\s+(feat|ft|featuring)\.?\s+.*$", re.I),
    re.compile(r"\s*[(\[]\s*(official\s*)?(music\s*)?(video|audio|visuali[sz]er|lyrics?\s*video|lyrics?|m/?v|hd|hq|4k|full\s*song)\s*[)\]]", re.I),
    re.compile(r"\s*[(\[]\s*official\s*[)\]]", re.I),
]


def clean_title(title: str) -> str:
    name = title
    for p in _CREDITS:
        name = p.sub(" ", name)
    name = re.sub(r"\s+", " ", name).strip().rstrip(",-–— ").strip()
    return name or title.strip()


def clean_artist(artist: str) -> str:
    return re.sub(r" - Topic$", "", artist).strip() or artist.strip()


# ---------- Waktu & TTML ----------
def _fmt(ms: float) -> str:
    ms = max(0, int(round(ms)))
    h, rem = divmod(ms, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, milli = divmod(rem, 1000)
    return f"{h}:{m:02d}:{s:02d}.{milli:03d}" if h else f"{m}:{s:02d}.{milli:03d}"


_UNSPACED = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]")  # CJK/kana/hangul: tanpa spasi antar kata


def _line_xml(idx: int, ln: Line) -> str:
    runs = ln["runs"]
    if not runs:
        body = escape(ln["text"])
    else:
        glue = any(re.search(r"\s", r[2]) for r in runs)
        parts: list[str] = []
        for i, (s, e, raw) in enumerate(runs):
            text = raw.strip()
            if not text:
                continue
            parts.append(f'<span begin="{_fmt(s)}" end="{_fmt(max(s, e))}">{escape(text)}</span>')
            nxt = runs[i + 1][2] if i + 1 < len(runs) else ""
            spaced = (glue and (raw[-1:].isspace() or nxt[:1].isspace())) or (
                not glue and nxt.strip() and not (_UNSPACED.match(text[-1]) and _UNSPACED.match(nxt.strip()[0]))
            )
            if spaced and nxt.strip():
                parts.append(" ")
        body = "".join(parts)
    return f'<p begin="{_fmt(ln["start"])}" end="{_fmt(ln["end"])}" itunes:key="L{idx}">{body}</p>'


def build_ttml(lines: list[Line]) -> Optional[str]:
    lines = sorted((l for l in lines if l["text"].strip()), key=lambda l: l["start"])
    if not lines:
        return None
    divs: list[list[tuple[int, Line]]] = [[]]
    for i, ln in enumerate(lines, 1):
        if divs[-1] and ln["start"] - divs[-1][-1][1]["end"] >= GAP_MS:
            divs.append([])
        divs[-1].append((i, ln))
    out = []
    for d in divs:
        out.append(
            f'<div begin="{_fmt(d[0][1]["start"])}" end="{_fmt(d[-1][1]["end"])}">'
            + "".join(_line_xml(i, l) for i, l in d)
            + "</div>"
        )
    dur = _fmt(lines[-1]["end"])
    return (
        '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" '
        f'xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xml:lang="und" itunes:timing="{"Word" if any(l["runs"] for l in lines) else "Line"}">'
        f'<body dur="{dur}">' + "".join(out) + "</body></tt>"
    )


def _validate_ttml(text: str) -> Optional[tuple[str, bool]]:
    """TTML bawaan penyedia: harus XML valid dan punya <p begin>. Kembalikan (ttml, wordSynced)."""
    text = text.strip().lstrip("\ufeff")
    if re.search(r"&lt;tt[\s>]", text, re.I) and "<tt" not in text:
        text = html.unescape(text)
    text = re.sub(r"^\s*<\?xml[^>]*\?>", "", text)
    try:
        root = ET.fromstring(text.encode("utf-8"))
    except ET.ParseError:
        return None
    ps = [e for e in root.iter() if e.tag.rsplit("}", 1)[-1] == "p" and e.get("begin")]
    if not ps:
        return None
    word = any(e.tag.rsplit("}", 1)[-1] == "span" and e.get("begin") for e in root.iter())
    return text, word


# ---------- Parser LRC / enhanced LRC ----------
_LINE = re.compile(r"^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$")
_STAMP = re.compile(r"\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]")
_WORD = re.compile(r"<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)")


def _ms(m: str, s: str, f: Optional[str]) -> int:
    frac = int((f or "0").ljust(3, "0")[:3])
    return int(m) * 60_000 + int(s) * 1000 + frac


def parse_lrc(lrc: str) -> list[Line]:
    """LRC biasa atau enhanced (A2): `<mm:ss.xx>kata`. Baris kosong hanya jadi penanda akhir."""
    rows: list[tuple[int, str]] = []
    for raw in lrc.splitlines():
        m = _LINE.match(raw.strip())
        if not m:
            continue
        for st in _STAMP.finditer(m.group(1)):
            rows.append((_ms(*st.groups()), m.group(2)))
    rows.sort(key=lambda r: r[0])
    out: list[Line] = []
    for i, (start, body) in enumerate(rows):
        nxt = rows[i + 1][0] if i + 1 < len(rows) else None
        marks = list(_WORD.finditer(body))
        text = html.unescape(_WORD.sub(lambda m: m.group(4), body)).strip()
        if not text:
            continue
        runs: list[tuple[int, int, str]] = []
        for j, mk in enumerate(marks):
            s = _ms(*mk.groups()[:3])
            if j + 1 < len(marks):
                e = _ms(*marks[j + 1].groups()[:3])
            else:
                e = nxt if nxt and nxt > s else s + TAIL_MS
            runs.append((s, e, html.unescape(mk.group(4))))
        end = nxt if nxt and nxt > start else (runs[-1][1] if runs else start + 5000)
        if runs:
            start = min(start, runs[0][0])
            end = max(end, runs[-1][1]) if not nxt else end
        out.append({"start": start, "end": end, "text": text, "runs": runs})
    return out


# ---------- Penyedia ----------
Result = Optional[tuple[str, bool]]  # (ttml, wordSynced)


def _from_lines(lines: list[Line]) -> Result:
    ttml = build_ttml(lines)
    return (ttml, any(l["runs"] for l in lines)) if ttml else None


def _from_text(text: str) -> Result:
    """Isi tak dikenal: TTML -> validasi; lain -> (enhanced) LRC."""
    t = text.strip()
    if re.search(r"<tt[\s>]|&lt;tt[\s>]", t, re.I):
        return _validate_ttml(t)
    if t.startswith("<"):
        return None
    lines = parse_lrc(t)
    return _from_lines(lines) if lines else None


_CONTENT_KEYS = ["ttml", "ttmlContent", "lyrics", "lrc", "content", "text", "plainLyrics", "syncedLyrics",
                 "line", "lines", "lyric", "data", "result", "response"]


def _extract(v: Any) -> Optional[str]:
    """Bongkar amplop JSON penyedia sampai ketemu string lirik."""
    if isinstance(v, str):
        t = v.strip()
        if t[:1] in "{[":
            try:
                return _extract(json.loads(t))
            except Exception:
                pass
        return t or None
    if isinstance(v, list):
        return "\n".join(x for x in map(_extract, v) if x) or None
    if isinstance(v, dict):
        if v.get("isError") is True or v.get("ok") is False or v.get("error"):
            return None
        for k in _CONTENT_KEYS:
            if k in v and (f := _extract(v[k])):
                return f
        return _extract(v.get("metadata")) or _extract(v.get("words"))
    return None


def _parse_provider(body: Optional[str]) -> Result:
    if not body:
        return None
    body = body.lstrip("\ufeff").strip()
    if body.startswith("```"):
        body = "\n".join(body.split("\n")[1:]).rstrip("`").strip()
    try:
        text = _extract(json.loads(body))
    except Exception:
        text = body
    return _from_text(text) if text else None


def _secs(q: dict) -> Optional[int]:
    return int(q["duration_s"]) if q["duration_s"] > 0 else None


_ISRC = re.compile(r"^[A-Z]{2}[A-Z0-9]{3}\d{7}$")


def _norm(s: str) -> str:
    s = "".join(c for c in normalize("NFD", s) if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", re.sub(r"[^\w]", " ", s.lower())).strip()


_BRACKETS = re.compile(r"[(\[][^)\]]*[)\]]")
_ARTIST_SPLIT = re.compile(r"\s*(?:,|&|;|/|\s+and\s+|\s+x\s+|\s+with\s+|\s+feat\.?\s+|\s+ft\.?\s+)\s*", re.I)


def _core(title: str) -> str:
    return _norm(_BRACKETS.sub(" ", title).split(" - ")[0]) or _norm(title)


def _lrc_red(q: dict) -> Result:
    base = "https://lrc.red/"
    isrc = (q.get("isrc") or "").strip().upper()
    if _ISRC.match(isrc) and (r := _from_text(_get(f"{base}s/{isrc}.ttml") or "")):
        return r
    hits = (_json(_get(base + "search.json", {"q": f"{q['title']} {q['artist']}".strip()})) or {}).get("hits") or []
    want_t, want_a = _core(q["title"]), {_norm(a) for a in _ARTIST_SPLIT.split(q["artist"]) if a.strip()}

    def dist(h: dict) -> float:
        return abs(h["duration"] - q["duration_s"]) if q["duration_s"] > 0 and h.get("duration") is not None else 0

    ok = [h for h in hits if h.get("title") and _ISRC.match((h.get("isrc") or "").upper())
          and _core(h["title"]) == want_t and dist(h) <= 3
          and (not want_a or want_a & {_norm(a) for a in _ARTIST_SPLIT.split(h.get("artist") or "")})]
    if not ok:
        return None
    best = min(ok, key=dist)["isrc"].upper()
    return _from_text(_get(f"{base}s/{best}.ttml") or "") if best != isrc else None


def _bini(q: dict) -> Result:
    api = "https://lyrics-api.binimum.org/"
    params = {"isrc": q["isrc"]} if q.get("isrc") else {
        "track": q["title"], "artist": q["artist"], "album": q["album"], "duration": _secs(q)}
    res = (_json(_get(api, params)) or {}).get("results") or []
    url = res[0].get("lyricsUrl") if res else None
    return _from_text(_get(url) or "") if url else None


def _better(endpoint: str) -> Callable[[dict], Result]:
    def run(q: dict) -> Result:
        return _parse_provider(_get(endpoint, {"s": q["title"], "a": q["artist"], "d": _secs(q), "al": q["album"]}))
    return run


_MIRRORS = ["https://lyricsplus.prjktla.my.id", "https://lyricsplus.binimum.org"]


def _parse_lyrics_plus(data: dict) -> list[Line]:
    out: list[Line] = []
    for l in data.get("lyrics") or []:
        if not isinstance(l.get("time"), (int, float)):
            continue
        syl = [s for s in l.get("syllabus") or [] if isinstance(s.get("text"), str) and s["text"].strip() and isinstance(s.get("time"), (int, float))]
        main = None
        for bg in (False, True):   # backing syllables share the entry of their main line
            runs = [(s["time"], s["time"] + (s.get("duration") or 0), s["text"].strip("()") if bg else s["text"]) for s in syl if bool(s.get("isBackground")) == bg]
            runs = [r for r in runs if r[2].strip()]
            if bg and not runs:
                continue
            text = ("".join(r[2] for r in runs) if any(re.search(r"\s", r[2]) for r in runs) else " ".join(r[2] for r in runs)) if runs else "" if syl else (l.get("text") or "")
            text = re.sub(r"\s+", " ", text).strip()
            if not text:
                continue
            start = min([r[0] for r in runs] + ([] if bg else [l["time"]]))
            end = max(r[1] for r in runs) if runs else l["time"] + (l.get("duration") or 3000)
            out.append({"start": start, "end": end, "text": text, "runs": runs, "bg": bg, "main": main if bg else None})
            main = start
    return out


def _lyrics_plus(q: dict) -> Result:
    params = {"title": q["title"], "artist": q["artist"], "duration": _secs(q), "album": q["album"], "isrc": q.get("isrc")}
    for host in _MIRRORS:  # shortcut: berurutan, bukan serentak; cukup karena hanya 2 mirror
        data = _json(_get(f"{host}/v2/lyrics/get", params))
        if isinstance(data, dict) and (r := _from_lines(_parse_lyrics_plus(data))):
            return r
    return None


def _unison(q: dict) -> Result:
    body = _json(_get("https://unison.boidu.dev/lyrics", {
        "song": q["title"], "artist": q["artist"], "album": q["album"], "duration": _secs(q)}))
    data = body.get("data") if isinstance(body, dict) and body.get("success") else None
    text = ((data or {}).get("lyrics") or "").strip()
    if not text or (data.get("syncType") or "").lower() == "plain":
        return None
    return _validate_ttml(text) if (data.get("format") or "").lower() == "ttml" else _from_text(text)


_LRCLIB_NOISE = re.compile(
    r"\((?:from|feat\.?|official|lyrical|video|audio|remix)[^)]*\)|\[[^\]]*\]|\b(?:official (?:video|audio|music video)|lyrical|full song|4k video)\b", re.I)


def _lrclib_clean(s: str) -> str:
    return re.sub(r"\s+", " ", _LRCLIB_NOISE.sub(" ", s).split(" | ")[0]).strip() or s


def _lrclib(q: dict) -> Result:
    title, artist, secs = _lrclib_clean(q["title"]), _lrclib_clean(q["artist"]), int(q["duration_s"])
    api = "https://lrclib.net/api/"
    synced = (_json(_get(api + "get", {"track_name": title, "artist_name": artist, "duration": secs})) or {}).get("syncedLyrics")
    if not synced:
        hits = _json(_get(api + "search", {"track_name": title, "artist_name": artist})) or []
        hits = [h for h in hits if isinstance(h, dict) and (h.get("syncedLyrics") or "").strip()]
        if hits:
            synced = min(hits, key=lambda h: abs((h.get("duration") or 0) - secs))["syncedLyrics"]
    return _from_lines(parse_lrc(synced)) if synced else None


# Prioritas dari sources.ts (tanpa youtube/kugou/genius).
PROVIDERS: list[tuple[str, Callable[[dict], Result]]] = [
    ("lrc-red", _lrc_red),
    ("bini", _bini),
    ("better-lyrics", _better("https://lyrics-api.boidu.dev/getLyrics")),
    ("better-lyrics-portato", _better("https://lyrics-api.boidu.dev/qq/getLyrics")),
    ("lyrics-plus", _lyrics_plus),
    ("unison", _unison),
]


def _safe(fn: Callable[[dict], Result], q: dict) -> Result:
    try:
        return fn(q)
    except Exception:
        return None


# ---------- Cache LRU ----------
_CACHE: "OrderedDict[str, tuple[float, Optional[dict]]]" = OrderedDict()
_LOCK = threading.Lock()
_MAX, _TTL_HIT, _TTL_MISS = 200, 6 * 3600, 600


def _cache_get(key: str) -> tuple[bool, Optional[dict]]:
    with _LOCK:
        item = _CACHE.get(key)
        if item and item[0] > time.time():
            _CACHE.move_to_end(key)
            return True, item[1]
        _CACHE.pop(key, None)
        return False, None


def _cache_put(key: str, value: Optional[dict]) -> None:
    with _LOCK:
        _CACHE[key] = (time.time() + (_TTL_HIT if value else _TTL_MISS), value)
        _CACHE.move_to_end(key)
        while len(_CACHE) > _MAX:
            _CACHE.popitem(last=False)


# ---------- API publik ----------
def fetch_word_synced_lyrics(title: str, artist: str, album: str = "", duration_s: float = 0,
                             isrc: Optional[str] = None) -> Optional[dict]:
    """-> {"source", "wordSynced", "ttml"} atau None. Tidak pernah melempar."""
    try:
        q = {"title": clean_title(title or ""), "artist": clean_artist(artist or ""), "album": album or "",
             "duration_s": float(duration_s or 0), "isrc": isrc}
        if not q["title"]:
            return None
        key = f"{q['title'].lower()}|{q['artist'].lower()}|{int(q['duration_s'])}"
        hit, cached = _cache_get(key)
        if hit:
            return cached
        result = _lookup(q)
        _cache_put(key, result)
        return result
    except Exception:
        return None


def _lookup(q: dict) -> Optional[dict]:
    deadline = time.time() + TOTAL_BUDGET
    line_only: Optional[dict] = None
    pool = ThreadPoolExecutor(max_workers=3)
    try:
        futures = [(name, pool.submit(_safe, fn, q)) for name, fn in PROVIDERS]
        for name, fut in futures:  # urut prioritas; yang di bawah tetap berjalan paralel
            try:
                r = fut.result(timeout=max(0.1, deadline - time.time()))
            except FutureTimeout:
                break
            if not r:
                continue
            found = {"source": name, "wordSynced": r[1], "ttml": r[0]}
            if r[1]:
                return found
            line_only = line_only or found
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    if time.time() < deadline + 6 and (r := _safe(_lrclib, q)):
        # LRCLIB hanya jika tak ada hasil per-baris dari penyedia lain.
        return line_only or {"source": "lrclib", "wordSynced": False, "ttml": r[0]}
    return line_only


def register_routes(app) -> None:
    from flask import jsonify, request

    @app.route("/api/muhae/lyrics-ttml", methods=["GET"])
    def muhae_lyrics_ttml():
        title = (request.args.get("title") or "").strip()
        if not title:
            return jsonify({"success": False, "error": "title wajib"}), 400
        try:
            duration = float(request.args.get("duration") or 0)
        except ValueError:
            duration = 0
        res = fetch_word_synced_lyrics(title, request.args.get("artist", ""), request.args.get("album", ""), duration)
        if not res:
            return jsonify({"success": True, "found": False})
        return jsonify({"success": True, "found": True, **res})


if __name__ == "__main__":
    for t, a, d in [("Blinding Lights", "The Weeknd", 200), ("Crazy Form", "ATEEZ", 195), ("Shape of You", "Ed Sheeran", 233)]:
        t0 = time.time()
        r = fetch_word_synced_lyrics(t, a, duration_s=d)
        if not r:
            print(f"{t}: TIDAK ADA ({time.time() - t0:.1f}s)")
            continue
        ET.fromstring(r["ttml"].encode("utf-8"))  # assert valid
        print(f"{t}: source={r['source']} wordSynced={r['wordSynced']} len={len(r['ttml'])} ({time.time() - t0:.1f}s)")
        print(r["ttml"][:300], "\n")
    # Per penyedia (diagnostik hidup/mati)
    q = {"title": "Blinding Lights", "artist": "The Weeknd", "album": "", "duration_s": 200.0, "isrc": None}
    for name, fn in PROVIDERS + [("lrclib", _lrclib)]:
        r = _safe(fn, q)
        print(f"  {name}: {'OK word=' + str(r[1]) if r else 'kosong'}")
