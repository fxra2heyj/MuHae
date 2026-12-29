from __future__ import annotations

import base64
import hashlib
import html
import json
import logging
import os
import re
import threading
import time
import xml.etree.ElementTree as ET
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from html.parser import HTMLParser
from typing import Any, Callable, Optional

from muhae import lyrics_backing as backing
from muhae import lyrics_ttml as T
from muhae.paths import DATA_DIR

logger = logging.getLogger("MuHae.lyrics")
T.HTTP_TIMEOUT = 4

FAST_CAP, HARD_CAP, TOTAL_BUDGET = 2.5, 8.0, 12.0
TTL_HIT, TTL_MISS, MEM_MAX, DISK_MAX = 7 * 86400, 30 * 60, 300, 600
CACHE_VERSION = "v6"
RANK = {"syllable": 3, "word": 3, "line": 2, "plain": 1}
CFG: dict = {}  # last applied user options (local folder, cache limits); set per request by apply_cfg
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"}


# ---------------------------------------------------------------- model (seconds)
_NOSPACE = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")  # kana/Han have no word spaces; Hangul does, so its blocks can join
def runs_to_words(runs: list[tuple[float, float, str]], explicit: bool = False) -> list[dict]:
    """Runs (start_ms, end_ms, raw) -> syllable entries; part_of_word=True on all but the last syllable of a word."""
    glue = explicit or any(re.search(r"\s", r[2]) for r in runs)
    out: list[dict] = []
    open_ = False  # the previous syllable continues into the next run
    for s, e, raw in runs:
        text = raw.strip()
        if not text:
            open_ = False
            continue
        joins = bool(out) and glue and open_ and not raw[:1].isspace() \
            and not (_NOSPACE.match(out[-1]["text"][-1]) or _NOSPACE.match(text[0]))
        if out:
            out[-1]["part_of_word"] = joins
        out.append({"start": round(s / 1000, 3), "end": round(max(s, e) / 1000, 3), "text": text, "part_of_word": False})
        open_ = glue and not raw[-1:].isspace()
    return out


def make_line(start: float, end: float, text: str, runs=(), explicit=False, bg=False, agent=None,
              roman=None, translation=None) -> dict:
    words = runs_to_words(list(runs), explicit) if runs else []
    if words:
        text = text or " ".join(w["text"] for w in words)
        start = min(start, words[0]["start"] * 1000)
    ln = {"start": round(start / 1000, 3), "end": round(max(end, start) / 1000, 3), "text": text.strip(),
          "words": words, "bg": bg}
    if agent:
        ln["agent"] = agent
    if roman:
        ln["roman"] = roman
    if translation:
        ln["translation"] = translation
    return ln


def conv_lines(lines: list[dict], explicit: bool = False) -> list[dict]:
    """muhae_lyrics_ttml Line dicts (ms) -> hub lines (s)."""
    out = []
    for l in lines:
        if l["text"].strip():
            ln = make_line(l["start"], l["end"], l["text"], l["runs"], explicit, bool(l.get("bg")))
            if l.get("main") is not None:
                ln["main"] = round(l["main"] / 1000, 3)
            out.append(ln)
    return out


def sync_of(lines: list[dict]) -> str:
    if any(w.get("part_of_word") for l in lines for w in l["words"]):
        return "syllable"
    return "word" if any(l["words"] for l in lines) else "line"


def result(lines: list[dict], sync: Optional[str] = None) -> Optional[dict]:
    lines = [l for l in lines if l["text"]]
    return {"sync": sync or sync_of(lines), "lines": lines} if lines else None


def plain_result(text: str) -> Optional[dict]:
    rows = [t.strip() for t in text.splitlines()]
    rows = [t for t in rows if t and not re.fullmatch(r"\[[^\]]*\]", t)]
    return result([{"start": 0, "end": 0, "text": t, "words": [], "bg": False} for t in rows], "plain")


# ---------------------------------------------------------------- TTML (Apple / Better Lyrics / lrc.red)
_TIME = re.compile(r"^(?:(\d+):)?(?:(\d+):)?(\d+(?:\.\d+)?)(s|ms)?$")


def ttml_ms(v: Optional[str]) -> Optional[float]:
    m = _TIME.match((v or "").strip())
    if not m:
        return None
    a, b, sec, unit = m.groups()
    if unit == "ms":
        return float(sec)
    h, mi = (int(a), int(b)) if b is not None else (0, int(a or 0))
    return (h * 3600 + mi * 60 + float(sec)) * 1000


def _name(el) -> str:
    return el.tag.rsplit("}", 1)[-1] if isinstance(el.tag, str) else ""


def _attr(el, key: str) -> Optional[str]:
    for k, v in el.attrib.items():
        if k.rsplit("}", 1)[-1] == key:
            return v
    return None


def _span_text(el) -> str:
    return "".join(el.itertext())


def _collect_runs(el, runs: list, extras: dict) -> None:
    """Depth-first over a <p>/<span>: timed spans become runs; the whitespace between spans is kept for word joining."""
    for ch in el:
        if _name(ch) != "span":
            continue
        role = _attr(ch, "role")
        if role in ("x-translation", "x-roman"):
            extras[role] = _span_text(ch).strip()
        elif role == "x-bg":
            sub: list = []
            own: dict = {}                       # its translation must not replace the main line's
            _collect_runs(ch, sub, own)
            extras.setdefault("bg", []).append((sub, own, "" if sub else _span_text(ch).strip()))
        elif _attr(ch, "begin") is not None and not any(_name(c) == "span" and _attr(c, "begin") is not None for c in ch):
            s = ttml_ms(ch.get("begin"))
            e = ttml_ms(ch.get("end"))
            if e is None and ttml_ms(_attr(ch, "dur")) is not None and s is not None:
                e = s + ttml_ms(_attr(ch, "dur"))
            if s is not None:
                runs.append([s, e if e is not None else s, _span_text(ch) + (ch.tail if ch.tail and ch.tail.isspace() else "")])
                continue
        else:
            _collect_runs(ch, runs, extras)
        if runs and ch.tail and ch.tail.isspace() and not runs[-1][2][-1:].isspace():
            runs[-1][2] += " "


def parse_ttml(text: str) -> list[dict]:
    text = re.sub(r"^\s*<\?xml[^>]*\?>", "", text.strip().lstrip("\ufeff"))
    if "<tt" not in text and "&lt;tt" in text:
        text = html.unescape(text)
    try:
        root = ET.fromstring(text.encode("utf-8"))
    except ET.ParseError:
        return []
    trans: dict[str, str] = {}
    roman: dict[str, str] = {}
    for grp, dst in (("translation", trans), ("transliteration", roman)):
        for g in root.iter():
            if _name(g) == grp:
                for t in g:
                    if _name(t) == "text" and t.get("for"):
                        dst.setdefault(t.get("for"), "".join(t.itertext()).strip())
    out: list[dict] = []
    glue = any(c.tail and c.tail.isspace() for c in root.iter() if _name(c) == "span")  # whitespace between spans marks word breaks
    for p in root.iter():
        if _name(p) != "p" or p.get("begin") is None:
            continue
        runs: list = []
        extras: dict = {}
        _collect_runs(p, runs, extras)
        key = _attr(p, "key")
        ps, pe = ttml_ms(p.get("begin")), ttml_ms(p.get("end"))
        if ps is None:
            continue
        if runs:
            body = "".join(r[2] for r in runs).strip()
        else:
            body = (p.text or "") + "".join(
                ("".join(c.itertext()) if _attr(c, "role") not in ("x-translation", "x-roman", "x-bg") else "") + (c.tail or "") for c in p)
        out.append(make_line(ps, pe if pe is not None else (runs[-1][1] if runs else ps + 4000), re.sub(r"\s+", " ", body),
                             runs, glue, False, _attr(p, "agent"), extras.get("x-roman") or roman.get(key or ""),
                             extras.get("x-translation") or trans.get(key or "")))
        main = out[-1] if out[-1]["text"] else None
        for sub, own, plain in extras.get("bg", []):
            bgt = re.sub(r"^\(|\)$", "", ("".join(r[2] for r in sub) if sub else plain).strip())
            if not bgt:
                continue
            bs, be = (sub[0][0], sub[-1][1]) if sub else (ps, pe if pe is not None else ps + 4000)   # line-synced sources give no times of its own
            ln = make_line(bs, be, re.sub(r"\s+", " ", bgt), sub, glue, True, _attr(p, "agent"), own.get("x-roman"), own.get("x-translation"))
            for x in ln["words"][:1] + ln["words"][-1:]:
                x["text"] = x["text"].strip("()") or x["text"]
            if main:
                ln["main"] = main["start"]
            out.append(ln)
    out.sort(key=lambda l: (l["start"], l["bg"]))
    return out


def from_ttml(ttml: Optional[str]) -> Optional[dict]:
    lines = parse_ttml(ttml) if ttml else []
    r = result(lines)
    return {**r, "ttml": ttml} if r else None


def from_T(r: "T.Result") -> Optional[dict]:
    return from_ttml(r[0]) if r else None


# ---------------------------------------------------------------- strict matching (port of lrc.red/BitChord rules)
_VERSION_WORDS = {"live", "remix", "remixed", "mix", "acoustic", "unplugged", "instrumental", "karaoke", "cappella",
                  "acapella", "demo", "edit", "version", "cover", "sped", "slowed", "reverb", "nightcore", "lofi",
                  "orchestral", "extended"}


def _version(title: str) -> frozenset:
    ctx = " ".join(T._BRACKETS.findall(title)) + " " + (title.split(" - ", 1)[1] if " - " in title else "")
    return frozenset(w for w in T._norm(ctx).split() if w in _VERSION_WORDS)


def _artists(a: str) -> set[str]:
    return {T._norm(x) for x in T._ARTIST_SPLIT.split(a or "") if T._norm(x)}


def same_song(h_title: str, h_artist: str, h_dur: Optional[float], q: dict, tol: float = 4) -> bool:
    if not h_title or T._core(h_title) != T._core(q["title"]) or _version(h_title) != _version(q["title"]):
        return False
    want, got = _artists(q["artist"]), _artists(h_artist)
    if want and not (want & got or any(len(w) >= 3 and (w in g or g in w) for w in want for g in got)):
        return False
    return not (q["duration_s"] > 0 and h_dur is not None and abs(h_dur - q["duration_s"]) > tol)


def _hget(url: str, params: Optional[dict] = None, headers: Optional[dict] = None, post: Optional[dict] = None) -> Optional[str]:
    import requests
    try:
        params = {k: v for k, v in (params or {}).items() if v not in (None, "")}
        h = {**UA, **(headers or {})}
        r = requests.post(url, json=post, params=params, headers=h, timeout=T.HTTP_TIMEOUT) if post is not None \
            else requests.get(url, params=params, headers=h, timeout=T.HTTP_TIMEOUT)
        if r.status_code != 200:
            T.ERR.v = f"HTTP {r.status_code}"
        return r.text if r.status_code == 200 and r.text.strip() else None
    except Exception as e:
        T.ERR.v = type(e).__name__
        return None


# ---------------------------------------------------------------- providers
def local_dir() -> str:
    d = CFG.get("dir") or ""
    return d if d and os.path.isdir(d) else os.path.join(DATA_DIR, "lyrics_local")


def p_local(q: dict) -> Optional[dict]:
    d = local_dir()
    names = [n for n in (q.get("video_id"), f"{q['artist']} - {q['title']}") if n]
    for n in names:
        n = re.sub(r'[\\/:*?"<>|]', "_", n)
        for ext in ("ttml", "lrc", "txt"):
            f = os.path.join(d, f"{n}.{ext}")
            if os.path.isfile(f):
                body = open(f, encoding="utf-8", errors="replace").read()
                if ext == "ttml":
                    return from_ttml(body)
                if ext == "lrc":
                    return result(conv_lines(T.parse_lrc(body)))
                return plain_result(body)
    return None


def p_apple(q: dict) -> Optional[dict]:
    tok = os.environ.get("MUHAE_APPLE_MUSIC_TOKEN")  # Apple only serves lyrics with a signed-in media-user-token
    if not tok:
        return None
    from muhae import motion as mm
    sf = os.environ.get("MUHAE_APPLE_STOREFRONT", "us")
    d = mm._catalog("search", {"term": f"{q['title']} {q['artist']}", "types": "songs", "limit": 8}, sf) or {}
    for s in (d.get("results", {}).get("songs", {}).get("data") or []):
        a = s.get("attributes") or {}
        if not same_song(a.get("name", ""), a.get("artistName", ""), (a.get("durationInMillis") or 0) / 1000 or None, q, 3):
            continue
        body = _hget(f"{mm._AMP}/{sf}/songs/{s['id']}/syllable-lyrics", {"l": "en-US"},
                     {"Authorization": f"Bearer {mm.get_apple_web_token()}", "media-user-token": tok, "Origin": "https://music.apple.com"})
        try:
            ttml = json.loads(body)["data"][0]["attributes"]["ttml"]
        except Exception:
            continue
        return from_ttml(ttml)
    return None


def p_lrc_red(q): return from_T(T._lrc_red(q))
def p_bini(q): return from_T(T._bini(q))
def p_unison(q): return from_T(T._unison(q))


def _better(endpoint: str):
    return lambda q: from_T(T._better(endpoint)(q))


def p_lyrics_plus(q: dict) -> Optional[dict]:
    params = {"title": q["title"], "artist": q["artist"], "duration": T._secs(q), "album": q["album"], "isrc": q.get("isrc")}
    for host in T._MIRRORS:
        data = T._json(T._get(f"{host}/v2/lyrics/get", params))
        if isinstance(data, dict):
            r = result(conv_lines(T._parse_lyrics_plus(data), explicit=True))
            if r:
                return r
    return None


_NE_CREDIT = re.compile(r"^\s*(作词|作曲|编曲|制作人?|监制|混音|母带|录音|吉他|贝斯|鼓|和声|企划|OP|SP|词|曲|Lyrics?|Composers?|Arrange(?:d|r)?|Produce[dr]?)\s*(by)?\s*[:：]", re.I)


def _parse_yrc(yrc: str) -> list[dict]:
    out = []
    for raw in yrc.splitlines():
        m = re.match(r"^\[(\d+),(\d+)\](.*)$", raw.strip())
        if not m:
            continue
        start, dur, body = int(m.group(1)), int(m.group(2)), m.group(3)
        runs = [(int(a), int(a) + int(b), t) for a, b, t in re.findall(r"\((\d+),(\d+),\d+\)([^(]*)", body)]
        text = "".join(r[2] for r in runs).strip()
        if text and not _NE_CREDIT.match(text):
            out.append({"start": start, "end": start + dur, "text": text, "runs": runs})
    return out


def p_netease(q: dict) -> Optional[dict]:
    d = T._json(_hget("https://music.163.com/api/search/get", {"s": f"{q['title']} {q['artist']}", "type": 1, "limit": 8},
                      {"Referer": "https://music.163.com"})) or {}
    songs = [s for s in (d.get("result") or {}).get("songs") or []
             if same_song(s.get("name", ""), " ".join(a.get("name", "") for a in s.get("artists") or []),
                          (s.get("duration") or 0) / 1000 or None, q)]
    for s in songs[:2]:
        j = T._json(_hget("https://music.163.com/api/song/lyric", {"id": s["id"], "lv": -1, "kv": -1, "tv": -1, "yv": -1})) or {}
        yrc = (j.get("yrc") or {}).get("lyric") or ""
        r = result(conv_lines(_parse_yrc(yrc))) if yrc else None
        if r:
            return r
        lrc = "\n".join(l for l in ((j.get("lrc") or {}).get("lyric") or "").splitlines() if not _NE_CREDIT.match(re.sub(r"^\[[^\]]*\]", "", l)))
        r = result(conv_lines(T.parse_lrc(lrc)))
        if r:
            return r
    return None


def p_qq(q: dict) -> Optional[dict]:
    h = {"Referer": "https://y.qq.com/"}
    d = T._json(_hget("https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg", {"key": f"{q['title']} {q['artist']}", "format": "json"}, h)) or {}
    for s in ((d.get("data") or {}).get("song") or {}).get("itemlist") or []:  # smartbox has no durations: title+artist only
        if not same_song(s.get("name", ""), s.get("singer", ""), None, q):
            continue
        j = T._json(_hget("https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg", {"songmid": s.get("mid"), "format": "json", "nobase64": 1}, h)) or {}
        lrc = "\n".join(l for l in html.unescape(j.get("lyric") or "").splitlines() if not _NE_CREDIT.match(re.sub(r"^\[[^\]]*\]", "", l)))
        if lrc and (r := result(conv_lines(T.parse_lrc(lrc)))):
            return r
    return None


_KG_STAMPED = re.compile(r"^\[\d{2}:\d{2}\.\d{2,3}\].*")


def p_kugou(q: dict) -> Optional[dict]:
    strip = lambda s: re.sub(r"[(（].*?[)）]", "", s).strip() or s
    kw = f"{strip(q['title'])} - {strip(q['artist'])}"
    songs = ((T._json(_hget("https://mobileservice.kugou.com/api/v3/search/song",
                            {"version": 9108, "plat": 0, "pagesize": 8, "showtype": 0, "keyword": kw})) or {}).get("data") or {}).get("info") or []
    for s in songs:
        if not same_song(s.get("songname", ""), s.get("singername", ""), s.get("duration"), q, 5):
            continue
        c = ((T._json(_hget("https://lyrics.kugou.com/search", {"ver": 1, "man": "yes", "client": "pc", "hash": s["hash"]})) or {}).get("candidates") or [None])[0]
        if not c:
            continue
        dl = T._json(_hget("https://lyrics.kugou.com/download", {"fmt": "lrc", "charset": "utf8", "client": "pc", "ver": 1, "id": c["id"], "accesskey": c["accesskey"]})) or {}
        try:
            lrc = base64.b64decode(dl["content"]).decode("utf-8", "replace")
        except Exception:
            continue
        rows = [l for l in lrc.splitlines() if _KG_STAMPED.match(l) and not re.search(r"\][^\[\]]{1,12}[:：]", l[:30])]
        if rows and not all(re.search(r"纯音乐", l) for l in rows) and (r := result(conv_lines(T.parse_lrc("\n".join(rows))))):
            return r
    return None


def p_ytmusic(q: dict) -> Optional[dict]:
    vid = q.get("video_id") or ""
    if not re.fullmatch(r"[\w-]{11}", vid):
        return None
    from ytmusicapi import YTMusic
    ytm = YTMusic()
    bid = (ytm.get_watch_playlist(videoId=vid, limit=1) or {}).get("lyrics")
    data = ytm.get_lyrics(bid, timestamps=True) if bid else None
    raw = (data or {}).get("lyrics")
    if isinstance(raw, list) and data.get("hasTimestamps"):
        lines = []
        for it in raw:
            g = (lambda k: it.get(k)) if isinstance(it, dict) else (lambda k: getattr(it, k, None))
            if str(g("text") or "").strip():
                lines.append(make_line(float(g("start_time") or 0), float(g("end_time") or g("start_time") or 0), str(g("text")).strip()))
        return result(lines, "line")
    return plain_result(raw) if isinstance(raw, str) else None


_LRCLIB_BASE = "https://lrclib.net/api/"


def _title_candidates(title: str) -> list[str]:
    cands = [T._lrclib_clean(title), re.sub(r"\s+", " ", T._BRACKETS.sub(" ", title)).strip(),
             re.sub(r"\s+", " ", re.sub(r"[^\x00-\x7F]+", " ", title)).strip(),
             re.sub(r"\s+", " ", re.sub(r"[A-Za-z0-9_\-()\[\]{}<>]+", " ", title)).strip()]
    return list(dict.fromkeys(c for c in cands if len(c) >= 2))


def p_lrclib(q: dict) -> Optional[dict]:
    secs, artist = int(q["duration_s"]), T._lrclib_clean(q["artist"])
    plain = None
    for title in _title_candidates(q["title"])[:3]:
        exact = T._json(T._get(_LRCLIB_BASE + "get", {"track_name": title, "artist_name": artist, "duration": secs})) or {}
        hits = [exact] if exact.get("id") else []
        if not hits:
            hits = [h for h in (T._json(T._get(_LRCLIB_BASE + "search", {"track_name": title, "artist_name": artist})) or [])
                    if isinstance(h, dict) and same_song(h.get("trackName", ""), h.get("artistName", ""), h.get("duration"), q, 3)]
            hits.sort(key=lambda h: abs((h.get("duration") or 0) - secs))
        for h in hits:
            if (h.get("syncedLyrics") or "").strip() and (r := result(conv_lines(T.parse_lrc(h["syncedLyrics"])))):
                return r
            plain = plain or (h.get("plainLyrics") or "").strip() or None
    return plain_result(plain) if plain else None


class _GeniusText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth, self.buf = 0, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if self.depth:
            self.depth += tag == "div"
            if tag == "br":
                self.buf.append("\n")
        elif tag == "div" and a.get("data-lyrics-container") == "true":
            self.depth = 1

    def handle_endtag(self, tag):
        if self.depth and tag == "div":
            self.depth -= 1
            if not self.depth:
                self.buf.append("\n")

    def handle_data(self, data):
        if self.depth:
            self.buf.append(data)


def p_genius(q: dict) -> Optional[dict]:
    for query in dict.fromkeys([f"{q['artist']} {q['title']}".strip(), q["title"]]):
        d = T._json(_hget("https://genius.com/api/search/song", {"q": query})) or {}
        for sec in (d.get("response") or {}).get("sections") or []:
            for hit in sec.get("hits") or []:
                r = hit.get("result") or {}
                if re.search(r"translation|tracklist|album-art", r.get("path") or "", re.I) \
                        or not same_song(r.get("title", ""), r.get("artist_names", ""), None, q):
                    continue
                page = _hget(r["url"])
                if not page:
                    continue
                p = _GeniusText()
                p.feed(page)
                text = html.unescape("".join(p.buf))
                text = re.sub(r"\d*You might also like|\d*Embed\s*$", "", text)
                if (res := plain_result(text)) and len(res["lines"]) >= 4:
                    return res
    return None


# id, label, sync capability, speed hint, requires auth, note, fn
PROVIDER_DEFS: list[tuple[str, str, str, str, bool, str, Callable[[dict], Optional[dict]]]] = [
    ("local", "Local files", "syllable", "instant", False, "Drop .ttml/.lrc/.txt named <videoId> or 'Artist - Title' in the lyrics_local folder.", p_local),
    ("apple", "Apple Music", "syllable", "fast", True, "Needs MUHAE_APPLE_MUSIC_TOKEN (media-user-token); skipped otherwise.", p_apple),
    ("lrc-red", "lrc.red", "syllable", "fast", False, "Apple-style word/syllable TTML by ISRC.", p_lrc_red),
    ("bini", "Bini Lyrics", "syllable", "fast", False, "Word/syllable TTML.", p_bini),
    ("better-lyrics", "Better Lyrics", "syllable", "fast", False, "Word-synced TTML.", _better("https://lyrics-api.boidu.dev/getLyrics")),
    ("better-lyrics-portato", "Better Lyrics (Portato)", "word", "medium", False, "Word-synced via QQ Music.", _better("https://lyrics-api.boidu.dev/qq/getLyrics")),
    ("lyrics-plus", "Lyrics+ (YouLy+)", "syllable", "medium", False, "Syllable-synced community lyrics.", p_lyrics_plus),
    ("unison", "Unison", "word", "fast", False, "Community word/line sync.", p_unison),
    ("netease", "NetEase Cloud Music", "word", "fast", False, "Word-synced (YRC) when available, else line.", p_netease),
    ("ytmusic", "YouTube Music", "line", "medium", False, "Lyrics tab of the exact video.", p_ytmusic),
    ("lrclib", "LRCLIB", "line", "fast", False, "Line-synced, plain as fallback.", p_lrclib),
    ("qq", "QQ Music", "line", "fast", False, "Line-synced; matched by title and artist only.", p_qq),
    ("kugou", "KuGou", "line", "medium", False, "Line-synced.", p_kugou),
    ("genius", "Genius", "plain", "slow", False, "Unsynced text.", p_genius),
]
DEFS = {d[0]: d for d in PROVIDER_DEFS}


# id -> (what it offers, languages, third party?) shown in Settings > Lyrics
META = {
    "local": ("Your own .ttml / .lrc / .txt files. Always instant and private.", "Any", False),
    "apple": ("Apple Music syllable lyrics. Needs your own media-user-token.", "Global catalog", True),
    "lrc-red": ("Apple-style syllable lyrics matched by ISRC.", "Mostly English, K-pop, J-pop", True),
    "bini": ("Community word and syllable lyrics.", "Mostly English and K-pop", True),
    "better-lyrics": ("Word-synced lyrics from the Better Lyrics service.", "Global", True),
    "better-lyrics-portato": ("Word-synced lyrics via QQ Music. Can be blocked on some networks.", "Chinese, Asian pop", True),
    "lyrics-plus": ("Syllable lyrics from the YouLy+ community, with background vocals.", "Global", True),
    "unison": ("Community lyrics with word or line sync.", "Global", True),
    "netease": ("Word-synced (YRC) lyrics when available, otherwise line sync.", "Chinese, Japanese, Korean, English", True),
    "ytmusic": ("The lyrics tab of the exact YouTube Music video. Reliable match, line sync.", "Global", True),
    "lrclib": ("Large open library of line-synced lyrics, plain text as a fallback.", "Global", True),
    "qq": ("Line-synced lyrics from QQ Music, matched by title and artist.", "Chinese, Asian pop", True),
    "kugou": ("Line-synced lyrics from KuGou.", "Chinese, Asian pop", True),
    "genius": ("Plain text only (no timing). Last resort. Often blocked.", "English, hip-hop", True),
}


def providers_info() -> list[dict]:
    h = health_snapshot()
    return [{"id": d[0], "label": d[1], "sync": d[2], "speed": d[3], "requires_auth": d[4],
             "available": not (d[4] and not os.environ.get("MUHAE_APPLE_MUSIC_TOKEN")), "note": d[5],
             "desc": META.get(d[0], ("", "", True))[0], "langs": META.get(d[0], ("", "", True))[1],
             "third_party": META.get(d[0], ("", "", True))[2], "health": h.get(d[0])} for d in PROVIDER_DEFS]


# ---------------------------------------------------------------- user options (clamped; unknown values fall back to safe defaults)
SYNC_PREF = {"syllable": 3, "word": 3, "line": 2, "any": 1}   # sync level the user is happy to stop at
MIN_Q = {"any": 1, "line": 2, "word": 3}                       # results below this are dropped
OPT_DEF = {"strat": "parallel", "to": 4.0, "total": 12.0, "min": "any", "sync": "word", "prefer_synced": True,
           "orig": False, "cache": True, "ttl": 7, "max": 600, "dir": ""}


def _clamp(v, lo, hi, d):
    try:
        return max(lo, min(hi, float(v)))
    except (TypeError, ValueError):
        return d


def opts_from(d: Optional[dict]) -> dict:
    d = d if isinstance(d, dict) else {}
    o = dict(OPT_DEF)
    o["strat"] = d.get("strat") if d.get("strat") in ("parallel", "sequential") else o["strat"]
    o["min"] = d.get("min") if d.get("min") in MIN_Q else o["min"]
    o["sync"] = d.get("sync") if d.get("sync") in SYNC_PREF else o["sync"]
    o["to"] = _clamp(d.get("to"), 1.5, 15, o["to"])
    o["total"] = _clamp(d.get("total"), 4, 30, o["total"])
    o["ttl"] = int(_clamp(d.get("ttl"), 1, 90, o["ttl"]))
    o["max"] = int(_clamp(d.get("max"), 50, 3000, o["max"]))
    for k in ("prefer_synced", "orig", "cache"):
        o[k] = d[k] if isinstance(d.get(k), bool) else o[k]
    o["dir"] = d["dir"][:260] if isinstance(d.get("dir"), str) else ""
    return o


def apply_cfg(o: dict) -> None:
    CFG.update(dir=o["dir"], ttl=o["ttl"], max=o["max"], cache=o["cache"])
    T.HTTP_TIMEOUT = o["to"]


def opts_key(o: dict) -> str:
    """Options that change WHICH result wins belong in the cache key; timeouts and cache limits do not."""
    return "{strat}{min}{sync}{ps}{orig}".format(strat=o["strat"][0], min=o["min"][0], sync=o["sync"][0], ps=int(o["prefer_synced"]), orig=int(o["orig"]))


def script_of(text: str) -> str:
    c = {"cjk": 0, "kana": 0, "hangul": 0, "cyr": 0, "latin": 0}
    for ch in text:
        n = ord(ch)
        if 0x3040 <= n <= 0x30ff: c["kana"] += 1
        elif 0x3400 <= n <= 0x9fff: c["cjk"] += 1
        elif 0xac00 <= n <= 0xd7af or 0x1100 <= n <= 0x11ff: c["hangul"] += 1
        elif 0x400 <= n <= 0x4ff: c["cyr"] += 1
        elif ch.isalpha(): c["latin"] += 1
    k = max(c, key=c.get)
    return k if c[k] else ""


def _res_script(res: dict) -> str:
    return script_of(" ".join(l["text"] for l in res["lines"][:30]))


class Picker:
    """Chooses the winning provider result by priority, sync level and the user's thresholds."""
    def __init__(self, ids: list[str], o: dict, qscript: str = ""):
        self.ids, self.o, self.qs = ids, o, qscript
        self.target = SYNC_PREF[o["sync"]] if o["prefer_synced"] else 1
        self.best: Optional[tuple] = None  # (key, idx, result)

    def eff(self, sync: str) -> int:
        return RANK[sync] if self.o["prefer_synced"] else 1

    def key(self, idx: int, res: dict) -> tuple:
        orig_ok = 0 if (self.o["orig"] and self.qs not in ("", "latin") and _res_script(res) == "latin") else 1
        return (orig_ok, self.eff(res["sync"]), 1 if res["sync"] == self.o["sync"] else 0, -idx)

    def accept(self, res: Optional[dict]) -> bool:
        return bool(res) and RANK[res["sync"]] >= MIN_Q[self.o["min"]]

    def offer(self, idx: int, res: Optional[dict]) -> bool:
        if not self.accept(res):
            return False
        k = self.key(idx, res)
        if not self.best or k > self.best[0]:
            self.best = (k, idx, res)
            return True
        return False

    def satisfied(self) -> bool:
        return bool(self.best) and self.best[0][0] == 1 and self.best[0][1] >= self.target

    def can_improve(self, pending: set[int]) -> bool:
        if not self.best:
            return bool(pending)
        rank, idx = self.best[0][1], self.best[1]
        if self.satisfied():
            return any(i < idx and self.eff(DEFS[self.ids[i]][2]) >= self.target for i in pending)
        return any(self.eff(DEFS[self.ids[i]][2]) > rank or (self.eff(DEFS[self.ids[i]][2]) == rank and i < idx) for i in pending)


# ---------------------------------------------------------------- provider health (last outcome of every provider; small JSON on disk)
_HEALTH: dict[str, dict] = {}
_HEALTH_FILE = os.path.join(DATA_DIR, "lyrics_health.json")
_health_saved = 0.0


def _health_load() -> None:
    try:
        with open(_HEALTH_FILE, encoding="utf-8") as fh:
            d = json.load(fh)
        _HEALTH.update({k: v for k, v in d.items() if k in DEFS and isinstance(v, dict)})
    except (OSError, ValueError):
        pass


def health_put(pid: str, status: str, ms: int, sync: Optional[str] = None, n: int = 0, err: str = "") -> None:
    """status: ok | miss | error | timeout"""
    global _health_saved
    h = _HEALTH.setdefault(pid, {"ok": 0, "fail": 0})
    h.update(status=status, ms=ms, ts=int(time.time()), sync=sync, lines=n, err=err[:120])
    if status in ("ok", "miss"):
        h["ok"] = h.get("ok", 0) + 1
        h["avg"] = int(ms if "avg" not in h else h["avg"] * 0.7 + ms * 0.3)
    else:
        h["fail"] = h.get("fail", 0) + 1
    if time.time() - _health_saved > 15:
        _health_saved = time.time()
        try:
            tmp = _HEALTH_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(_HEALTH, fh)
            os.replace(tmp, _HEALTH_FILE)
        except OSError:
            pass


def health_snapshot() -> dict:
    return {k: dict(v) for k, v in _HEALTH.items()}


def run_provider(pid: str, q: dict) -> tuple[Optional[dict], str, int, str]:
    """Run one provider and record its health. Returns (result, status, ms, error)."""
    T.ERR.v = ""
    t0 = time.time()
    try:
        r, status, err = DEFS[pid][6](q), "", ""
    except Exception as e:
        r, status, err = None, "error", type(e).__name__
    ms = int((time.time() - t0) * 1000)
    if not status:
        status = "ok" if r else "miss"
        err = "" if r else getattr(T.ERR, "v", "")
        if err == "HTTP 404":  # not found is a normal miss, not a failure
            err = ""
        if not r and err:
            status = "error"
    health_put(pid, status, ms, r["sync"] if r else None, len(r["lines"]) if r else 0, err)
    return r, status, ms, err


_health_load()


# ---------------------------------------------------------------- cache (memory LRU + disk) and in-flight dedupe
_MEM: "OrderedDict[str, tuple[float, dict]]" = OrderedDict()
_LOCK = threading.Lock()
_INFLIGHT: dict[str, "_Entry"] = {}
_CACHE_DIR = os.path.join(DATA_DIR, "lyrics_cache")
_pruned = False


class _Entry:
    def __init__(self):
        self.event = threading.Event()
        self.done = threading.Event()   # every provider has answered; backing vocals are merged
        self.payload: Optional[dict] = None


def _disk_path(key: str) -> str:
    return os.path.join(_CACHE_DIR, hashlib.sha1(key.encode()).hexdigest() + ".json")


def _prune() -> None:
    try:
        files = [os.path.join(_CACHE_DIR, f) for f in os.listdir(_CACHE_DIR) if f.endswith(".json")]
        files.sort(key=os.path.getmtime, reverse=True)
        mx, ttl = CFG.get("max", DISK_MAX), CFG.get("ttl", 7) * 86400
        for f in files[mx:] + [f for f in files[:mx] if time.time() - os.path.getmtime(f) > ttl]:
            os.remove(f)
    except OSError:
        pass


def cache_stats() -> dict:
    try:
        fs = [os.path.join(_CACHE_DIR, f) for f in os.listdir(_CACHE_DIR) if f.endswith(".json")]
        return {"items": len(fs), "bytes": sum(os.path.getsize(f) for f in fs), "memory": len(_MEM)}
    except OSError:
        return {"items": 0, "bytes": 0, "memory": len(_MEM)}


def cache_clear() -> int:
    n = cache_stats()["items"]
    with _LOCK:
        _MEM.clear()
    try:
        for f in os.listdir(_CACHE_DIR):
            if f.endswith(".json"):
                os.remove(os.path.join(_CACHE_DIR, f))
    except OSError:
        pass
    return n


def cache_get(key: str) -> Optional[dict]:
    global _pruned
    if CFG.get("cache") is False:
        return None
    now = time.time()
    with _LOCK:
        it = _MEM.get(key)
        if it and it[0] > now:
            _MEM.move_to_end(key)
            return it[1]
        _MEM.pop(key, None)
    try:
        with open(_disk_path(key), encoding="utf-8") as fh:
            d = json.load(fh)
        if d["exp"] > now:
            _mem_put(key, d["payload"], d["exp"])
            return d["payload"]
    except (OSError, ValueError, KeyError):
        pass
    if not _pruned:
        _pruned = True
        threading.Thread(target=_prune, daemon=True).start()
    return None


def _mem_put(key: str, payload: dict, exp: float) -> None:
    with _LOCK:
        _MEM[key] = (exp, payload)
        _MEM.move_to_end(key)
        while len(_MEM) > MEM_MAX:
            _MEM.popitem(last=False)


def cache_put(key: str, payload: dict) -> None:
    if CFG.get("cache") is False:
        return
    exp = time.time() + (CFG.get("ttl", 7) * 86400 if payload.get("lines") else TTL_MISS)
    _mem_put(key, payload, exp)
    if payload.get("lines"):  # negatives stay in memory only
        try:
            os.makedirs(_CACHE_DIR, exist_ok=True)
            tmp = _disk_path(key) + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump({"exp": exp, "payload": payload}, fh, ensure_ascii=False)
            os.replace(tmp, _disk_path(key))
        except OSError:
            pass


# ---------------------------------------------------------------- lookup
def _payload(res: Optional[dict], pid: Optional[str], bg_from: Optional[str] = None) -> dict:
    if not res:
        return {"source": None, "sync": None, "lines": [], "lyrics": {
            "found": False, "synced": False, "lines": [], "plain_lines": [], "has_romanization": False, "raw_synced": "", "raw_plain": ""}}
    from muhae import engine as muhae_engine
    lines, info = res["lines"], {}
    ja = muhae_engine.japanese_song(" ".join(l["text"] for l in lines))
    for l in lines:
        try:
            info[id(l)] = muhae_engine.romanize_text(l["text"], ja)
        except Exception:
            info[id(l)] = {"romaji": "", "lang": "other"}
        if not l.get("roman") and info[id(l)].get("romaji"):
            l["roman"] = info[id(l)]["romaji"]
        if info[id(l)].get("lang") in ("ko", "ja"):
            units = l["words"] or [l]
            for unit, ruby in zip(units, muhae_engine.ruby_words([u["text"] for u in units], ja)):
                unit["ruby"] = ruby
    main = [l for l in lines if not l["bg"]]
    synced = res["sync"] != "plain"
    row = lambda l: {"text": l["text"], "romaji": l.get("roman", ""), "lang": info[id(l)].get("lang", "other")}
    legacy = {
        "found": True, "synced": synced, "has_romanization": any(l.get("roman") for l in lines), "raw_synced": "", "raw_plain": "",
        "source": DEFS[pid][1] if pid in DEFS else pid,
        "lines": [{"time": l["start"], **row(l)} for l in main] if synced else [],
        "plain_lines": [] if synced else [row(l) for l in main],
    }
    out = {"source": pid, "sync": res["sync"], "lines": lines, "lyrics": legacy}
    if bg_from:
        out["bg_source"] = bg_from
    if res.get("ttml"):
        out["ttml"] = res["ttml"]
    return out


def make_query(title: str, artist: str, duration: float, video_id: str = "", album: str = "") -> dict:
    return {"title": T.clean_title(title or ""), "artist": T.clean_artist(artist or ""), "album": album or "",
            "duration_s": float(duration or 0), "isrc": None, "video_id": video_id or ""}


def _key(q: dict, ids: list[str], o: Optional[dict] = None) -> str:
    ident = q["video_id"] or "t:" + T._norm(q["title"]) + "|" + T._norm(q["artist"])
    return f"{CACHE_VERSION}|{ident}|{hashlib.sha1((','.join(ids) + '|' + opts_key(o or OPT_DEF)).encode()).hexdigest()[:8]}"


def _worker(entry: _Entry, key: str, q: dict, ids: list[str], o: dict) -> None:
    t0 = time.time()
    total = o["total"]
    hard, fast = min(HARD_CAP, total), min(FAST_CAP, total / 2)
    pk = Picker(ids, o, script_of(q["title"] + " " + q["artist"]))
    published = partial = False
    got: dict[str, Optional[dict]] = {}

    def publish(waiting=()) -> None:
        """`waiting`: providers still running; one of them may hold the lines or backing vocals the winner lacks."""
        nonlocal published, partial
        res, bg_from = pk.best[2] if pk.best else None, None
        partial = bool(res) and not backing.complete(res) and any(p in backing.DONORS for p in waiting)
        if res:
            res, bg_from = backing.merge(res, got, script_of)
        payload = _payload(res, ids[pk.best[1]] if pk.best else None, bg_from)
        if partial:
            payload["bg_pending"] = True
        else:
            cache_put(key, payload)
        entry.payload = payload
        entry.event.set()
        published = True

    pool = ThreadPoolExecutor(max_workers=max(1, len(ids)))
    try:
        if o["strat"] == "sequential":  # strictly in priority order; the first result that meets the target wins
            for i, pid in enumerate(ids):
                left = total - (time.time() - t0)
                if left <= 0:
                    break
                f = pool.submit(run_provider, pid, q)
                try:
                    got[pid] = f.result(timeout=min(o["to"], left))[0]
                    pk.offer(i, got[pid])
                except Exception:
                    health_put(pid, "timeout", int(o["to"] * 1000), err="timeout")
                if pk.satisfied():
                    break
            rest = [p for p in ids if p in backing.DONORS and p not in got]
            publish(rest)
            if partial:
                for p, f in [(p, pool.submit(run_provider, p, q)) for p in rest]:
                    try:
                        got[p] = f.result(timeout=o["to"])[0]
                    except Exception:
                        pass
                publish()
        else:
            futs = {pool.submit(run_provider, pid, q): i for i, pid in enumerate(ids)}
            pending = set(futs)
            while pending and time.time() - t0 < total:
                done, pending = wait(pending, timeout=0.1, return_when=FIRST_COMPLETED)
                improved = False
                for f in done:
                    got[ids[futs[f]]] = f.result()[0]
                    improved |= pk.offer(futs[f], got[ids[futs[f]]])
                elapsed = time.time() - t0
                if elapsed >= o["to"]:  # providers still running past their timeout are abandoned
                    for f in list(pending):
                        health_put(ids[futs[f]], "timeout", int(elapsed * 1000), err="timeout")
                        pending.discard(f)
                if pk.best and published and improved:
                    publish([ids[futs[f]] for f in pending])
                if pk.best and not published:
                    if not pk.can_improve({futs[f] for f in pending}) or (elapsed >= fast and pk.best[0][1] >= 2) or elapsed >= hard:
                        publish([ids[futs[f]] for f in pending])
                elif not pk.best and not published and elapsed >= hard:  # release waiters; a late hit still lands in the cache
                    entry.payload = _payload(None, None)
                    entry.event.set()
                    published = True
            if not pk.best or not published or partial:
                publish()
    except Exception:
        logger.exception("lyrics worker failed")
        if not published:
            entry.payload = _payload(None, None)
            entry.event.set()
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
        with _LOCK:
            _INFLIGHT.pop(key, None)
        entry.done.set()


def resolve_ids(wanted: Optional[list]) -> list[str]:
    """None means every provider in default order; an explicit list keeps only known ids (may be empty = nothing enabled)."""
    if wanted is None:
        return [d[0] for d in PROVIDER_DEFS]
    return [i for i in dict.fromkeys(wanted) if i in DEFS]


def lookup(q: dict, wanted: Optional[list] = None, wait_result: bool = True, o: Optional[dict] = None, full: bool = False) -> Optional[dict]:
    """`full` waits for every provider, so late backing vocals are included."""
    o = o or OPT_DEF
    apply_cfg(o)
    ids = resolve_ids(wanted)
    if not ids:
        return _payload(None, None)
    key = _key(q, ids, o)
    hit = cache_get(key)
    if hit is not None:
        return hit
    with _LOCK:
        entry = _INFLIGHT.get(key)
        fresh = entry is None
        if fresh:
            entry = _INFLIGHT[key] = _Entry()
    if fresh:
        threading.Thread(target=_worker, args=(entry, key, q, ids, o), daemon=True).start()
    if not wait_result:
        return None
    (entry.done if full else entry.event).wait(o["total"] + (o["to"] if full else 0) + 2)
    return entry.payload or _payload(None, None)


def test_provider(pid: str, q: dict, o: dict) -> dict:
    """Ask one provider directly (no cache) and report what it returned."""
    apply_cfg(o)
    pool = ThreadPoolExecutor(max_workers=1)
    t0 = time.time()
    f = pool.submit(run_provider, pid, q)
    try:
        r, status, ms, err = f.result(timeout=o["to"] + 1)
    except Exception:
        health_put(pid, "timeout", int((time.time() - t0) * 1000), err="timeout")
        r, status, ms, err = None, "timeout", int((time.time() - t0) * 1000), "timeout"
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    out = {"success": True, "provider": pid, "status": status, "ms": ms, "error": err}
    if r:
        rows = [l for l in r["lines"] if not l.get("bg")]
        out.update(sync=r["sync"], lines=len(rows), words=sum(len(l["words"]) for l in r["lines"]),
                   sample=[l["text"] for l in rows[:2]], script=_res_script(r))
    return out


def response(payload: dict, include_ttml: bool = False) -> dict:
    out = {"success": True, **{k: v for k, v in payload.items() if k != "ttml"}}
    if include_ttml and payload.get("ttml"):
        out["ttml"] = payload["ttml"]
    return out


# ---------------------------------------------------------------- on-demand translation (keyless Google endpoint, disk cache)
_TR_FILE = os.path.join(DATA_DIR, "lyrics_translate.json")
_TR: Optional[dict] = None
_TR_MAX = 20000


def _tr_cache() -> dict:
    global _TR
    if _TR is None:
        try:
            with open(_TR_FILE, encoding="utf-8") as fh:
                _TR = json.load(fh)
        except (OSError, ValueError):
            _TR = {}
    return _TR


def _gtx(texts: list[str], lang: str) -> Optional[list[str]]:
    """One batched request (newline separated); None if the answer cannot be split back line for line, [] if the service refused."""
    import requests
    try:
        r = requests.post("https://translate.googleapis.com/translate_a/single",
                          params={"client": "gtx", "sl": "auto", "tl": lang, "dt": "t"},
                          data={"q": "\n".join(texts)}, headers=UA, timeout=6)
        if r.status_code != 200:
            return []           # refused (429 = too many requests): asking again line by line would only make it worse
        joined = "".join(seg[0] or "" for seg in r.json()[0])
    except Exception:
        return None
    parts = joined.split("\n")
    return [p.strip() for p in parts] if len(parts) == len(texts) else None


def translate_lines(lines: list[str], lang: str) -> list[str]:
    """Per-line translation with a disk cache keyed by lang+text. Failed lines come back as ''."""
    cache = _tr_cache()
    out = [""] * len(lines)
    todo = []
    for i, t in enumerate(lines):
        t = " ".join(t.split())
        if not t or re.fullmatch(r"[\W\d_]+", t):
            continue
        hit = cache.get(f"{lang}|{t}")
        if hit is not None:
            out[i] = hit
        else:
            todo.append((i, t))
    for a in range(0, len(todo), 40):
        batch = todo[a:a + 40]
        res = _gtx([t for _, t in batch], lang)
        if res == []:
            break
        if res is None:  # mismatch: fall back to one request per line
            res = [(_gtx([t], lang) or [""])[0] for _, t in batch]
        for (i, t), r in zip(batch, res):
            if r:
                out[i] = r
                cache[f"{lang}|{t}"] = r
    if todo:
        try:
            if len(cache) > _TR_MAX:
                for k in list(cache)[: len(cache) - _TR_MAX]:
                    del cache[k]
            tmp = _TR_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(cache, fh, ensure_ascii=False)
            os.replace(tmp, _TR_FILE)
        except OSError:
            pass
    return out


def register_routes(app) -> None:
    from flask import jsonify, request

    @app.route("/api/muhae/lyrics/providers", methods=["GET"])
    def muhae_lyrics_providers():
        return jsonify({"success": True, "providers": providers_info()})

    @app.route("/api/muhae/lyrics/prefetch", methods=["GET"])
    def muhae_lyrics_prefetch():
        title = (request.args.get("title") or "").strip()
        if title:
            try:
                dur = float(request.args.get("duration") or 0)
            except ValueError:
                dur = 0
            try:
                o = opts_from(json.loads(request.args.get("opts") or "{}"))
            except ValueError:
                o = opts_from(None)
            pv = request.args.get("providers")
            lookup(make_query(title, request.args.get("artist", ""), dur, request.args.get("id", "")),
                   None if pv is None else [p for p in pv.split(",") if p], wait_result=False, o=o)
        return jsonify({"success": True, "queued": bool(title)})

    @app.route("/api/muhae/lyrics/test", methods=["POST"])
    def muhae_lyrics_test():
        d = request.get_json(silent=True) or {}
        pid, title = str(d.get("provider") or ""), str(d.get("title") or "").strip()
        if pid not in DEFS or not title:
            return jsonify({"success": False, "error": "Need a provider id and a song title."}), 400
        try:
            dur = float(d.get("duration") or 0)
        except (TypeError, ValueError):
            dur = 0
        o = opts_from(d.get("opts"))
        return jsonify(test_provider(pid, make_query(title, str(d.get("artist") or ""), dur, str(d.get("id") or "")), o))

    @app.route("/api/muhae/lyrics/cache", methods=["GET", "POST"])
    def muhae_lyrics_cache():
        d = request.get_json(silent=True) or {}
        cleared = cache_clear() if request.method == "POST" and d.get("action") == "clear" else None
        return jsonify({"success": True, "cleared": cleared, **cache_stats()})

    @app.route("/api/muhae/lyrics/folder", methods=["POST"])
    def muhae_lyrics_folder():
        d = request.get_json(silent=True) or {}
        p = str(d.get("dir") or "").strip()[:260]
        CFG["dir"] = p
        if p and not os.path.isdir(p):
            return jsonify({"success": False, "error": "That folder does not exist.", "dir": local_dir()})
        folder = local_dir()
        os.makedirs(folder, exist_ok=True)
        files = [f for f in os.listdir(folder) if f.lower().endswith((".ttml", ".lrc", ".txt"))]
        if d.get("action") == "open" and hasattr(os, "startfile"):
            os.startfile(folder)  # Windows only; the dev server runs on the same machine
        return jsonify({"success": True, "dir": folder, "files": len(files), "custom": bool(p)})

    @app.route("/api/muhae/lyrics/local", methods=["POST"])
    def muhae_lyrics_local():
        d = request.get_json(silent=True) or {}
        vid, text = str(d.get("id") or "").strip(), str(d.get("text") or "").strip()
        if not re.fullmatch(r"[\w-]{1,40}", vid) or not text or len(text) > 200_000:
            return jsonify({"success": False, "error": "Need a track id and lyrics text (max 200 KB)."}), 400
        o = opts_from(d.get("opts"))
        apply_cfg(o)
        ext = "lrc" if re.search(r"\[\d+:\d+(?:[.:]\d+)?\]", text) else "txt"
        folder = local_dir()
        os.makedirs(folder, exist_ok=True)
        for e in ("ttml", "lrc", "txt"):
            try:
                os.remove(os.path.join(folder, f"{vid}.{e}"))
            except OSError:
                pass
        with open(os.path.join(folder, f"{vid}.{ext}"), "w", encoding="utf-8") as fh:
            fh.write(text)
        q = make_query(d.get("title") or "x", d.get("artist") or "", 0, vid)
        key = _key(q, ["local"], o)
        with _LOCK:
            _MEM.pop(key, None)
        try:
            os.remove(_disk_path(key))
        except OSError:
            pass
        return jsonify(response(lookup(q, ["local"], o=o)))

    @app.route("/api/muhae/lyrics/translate", methods=["POST"])
    def muhae_lyrics_translate():
        d = request.get_json(silent=True) or {}
        lines = d.get("lines")
        lang = re.sub(r"[^A-Za-z-]", "", str(d.get("lang") or "en"))[:8] or "en"
        if not isinstance(lines, list) or not lines or len(lines) > 500:
            return jsonify({"success": False, "error": "Send 1-500 lines."}), 400
        out = translate_lines([str(x)[:500] for x in lines], lang)
        return jsonify({"success": any(out), "lang": lang, "translations": out})
