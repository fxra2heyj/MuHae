
import os
import re
import time
import threading
import json
import shutil
import logging
from functools import cached_property, lru_cache
from typing import Dict, Any, List, Optional, Tuple
from muhae import net

try:
    from ytmusicapi import YTMusic
    from ytmusicapi.setup import setup_browser
except Exception:
    YTMusic = None
    setup_browser = None

try:
    import kroman
except Exception:
    kroman = None

logger = logging.getLogger("muhae_engine")
logger.setLevel(logging.INFO)


def _ydl(opts: dict):
    """yt-dlp is the slowest import of the server, so it loads after launch (warm_up) or at the first song."""
    from muhae import ytdlp_compat  # noqa: F401  (matikan runtime JS otomatis yt-dlp)
    import yt_dlp
    return yt_dlp.YoutubeDL(opts)


@lru_cache(maxsize=1)
def _kakasi():
    """The Japanese dictionary takes about 90 MB, so it loads (0.3 s) with the first Japanese text and not at launch. None if it is missing."""
    try:
        import pykakasi
        return pykakasi.kakasi()
    except Exception:
        return None


def warm_up() -> None:
    t = threading.Timer(3, lambda: _ydl({"quiet": True}))
    t.daemon = True
    t.start()

# File paths
from muhae.paths import DATA_DIR as BASE_DIR
GOOGLE_AUTH_FILE = os.path.join(BASE_DIR, "muhae_google_auth.json")
LOCAL_PLAYLISTS_FILE = os.path.join(BASE_DIR, "muhae_local_playlists.json")
USER_TASTE_FILE = os.path.join(BASE_DIR, "muhae_user_taste.json")

# In-memory caches
STREAM_CACHE: Dict[str, Dict[str, Any]] = {}
LYRICS_CACHE: Dict[str, Dict[str, Any]] = {}
HOME_CACHE: Dict[str, Any] = {"data": None, "expires": 0}
STREAM_CACHE_TTL = 3600 * 3  # 3 hours

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
}


_visitor: Dict[str, Any] = {"id": "", "at": 0.0}
_visitor_lock = threading.Lock()

if YTMusic:
    from ytmusicapi.auth.types import AuthType
    from ytmusicapi.helpers import get_visitor_id, initialize_headers

    class Client(YTMusic):
        """YTMusic on the shared connections. A plain one loads the root certificates and YouTube Music's whole start page (for a visitor id) again every time it is made."""

        def __init__(self, *a, **kw):
            kw.setdefault("requests_session", net.session(30))
            super().__init__(*a, **kw)

        @cached_property
        def base_headers(self):
            own = self.auth_type in (AuthType.BROWSER, AuthType.OAUTH_CUSTOM_FULL)
            headers = self._auth_headers if own else initialize_headers()
            if "X-Goog-Visitor-Id" not in headers:
                with _visitor_lock:
                    if not _visitor["id"] or time.time() - _visitor["at"] > 3600:
                        got = get_visitor_id(lambda url: self._send_get_request(url, use_base_headers=True))
                        _visitor.update(id=got["X-Goog-Visitor-Id"] or "", at=time.time())
                    headers["X-Goog-Visitor-Id"] = _visitor["id"]
            return headers
else:
    Client = None


def _open_authed(path: str) -> Any:
    """YTMusic dari file auth: format OAuth (authorize Google) atau header browser (cookie)."""
    from muhae import google_oauth as muhae_google_oauth
    if muhae_google_oauth.is_oauth_file(path):
        return Client(path, oauth_credentials=muhae_google_oauth.saved_credentials())
    return Client(path)
def get_ytmusic_client() -> Optional[Any]:
    """Returns an authenticated or guest YTMusic instance."""
    if not YTMusic:
        return None
    try:
        if os.path.isfile(GOOGLE_AUTH_FILE):
            return _open_authed(GOOGLE_AUTH_FILE)
        return Client()
    except Exception as e:
        logger.warning(f"Error creating YTMusic client: {e}")
        try:
            return Client()
        except Exception:
            return None


def probe_google_auth(ytm: Any, path: Optional[str] = None) -> Tuple[str, str]:
    """Live check. 'ok' | 'invalid' (YouTube answered: logged out / 401 / 403 / revoked grant) | 'error' (transient: offline, timeout, 5xx, 429)."""
    if not ytm:
        return "error", "YTMusic client tidak tersedia"
    try:
        from muhae import google_oauth as muhae_google_oauth
        if muhae_google_oauth.is_oauth_file(path or GOOGLE_AUTH_FILE):  # OAuth: uji dengan permintaan terautentikasi
            ytm.get_library_playlists(limit=1)
            return "ok", "Google Connected (OAuth)"
        r = ytm._send_request("browse", {"browseId": "FEmusic_home"})
        for s in r.get("responseContext", {}).get("serviceTrackingParams", []):
            for p in s.get("params", []):
                if p.get("key") in ("logged_in", "yt_li") and str(p.get("value")) == "1":
                    return "ok", "Google Connected"
        return "invalid", "Sesi Google telah kedaluwarsa atau belum login."
    except Exception as e:
        msg = str(e)
        if re.search(r"HTTP 40[13]\b|invalid_grant|Unauthorized|UNAUTHENTICATED", msg):
            return "invalid", f"Sesi ditolak YouTube: {msg[:160]}"
        return "error", f"Gagal memverifikasi sesi ke server YouTube: {msg[:160]}"


def _check_ytmusic_authenticated(ytm: Any, path: Optional[str] = None) -> Tuple[bool, Optional[str]]:
    verdict, msg = probe_google_auth(ytm, path)
    return verdict == "ok", msg


def get_google_account_status() -> Dict[str, Any]:
    """Cached/persisted status (see muhae_account): never flips to logged out on a single failed live check."""
    from muhae import account as muhae_account
    return muhae_account.status()


def parse_raw_auth_input(raw: str) -> Dict[str, str]:
    raw_str = raw.strip()
    headers_dict: Dict[str, str] = {}

    # 1. Try JSON parsing (Extension export, Cookie-Editor, etc.)
    try:
        data = json.loads(raw_str)
        if isinstance(data, dict):
            if "headers" in data and isinstance(data["headers"], dict):
                headers_dict = {str(k).lower(): str(v) for k, v in data["headers"].items()}
            elif any(k.lower() == "cookie" for k in data.keys()):
                headers_dict = {str(k).lower(): str(v) for k, v in data.items()}
            elif "cookies" in data and isinstance(data["cookies"], list):
                cookie_str = "; ".join(f"{c['name']}={c['value']}" for c in data["cookies"] if isinstance(c, dict) and "name" in c and "value" in c)
                headers_dict = {"cookie": cookie_str}
        elif isinstance(data, list):
            # Array of cookie objects [{name: ..., value: ...}]
            cookie_str = "; ".join(f"{c['name']}={c['value']}" for c in data if isinstance(c, dict) and "name" in c and "value" in c)
            if cookie_str:
                headers_dict = {"cookie": cookie_str}
    except Exception:
        pass

    # 2. Check if input is a cURL command
    if not headers_dict and ("curl" in raw_str.lower() and ("-h" in raw_str.lower() or "--header" in raw_str.lower())):
        import re
        curl_headers = re.findall(r'(?:-H|--header)\s+[\'"]([^\'"]+)[\'"]', raw_str, re.IGNORECASE)
        for h in curl_headers:
            if ":" in h:
                k, v = h.split(":", 1)
                headers_dict[k.strip().lower()] = v.strip()

    # 3. Plain text line-by-line fallback (DevTools format or multiline)
    if not headers_dict:
        lines = [line.strip() for line in raw_str.splitlines() if line.strip()]
        last_key = None
        for line in lines:
            if line.startswith(":"):
                continue
            if line.endswith(":") and len(line) < 50:
                last_key = line[:-1].strip().lower()
                continue
            if last_key:
                headers_dict[last_key] = line
                last_key = None
                continue
            if ": " in line:
                k, v = line.split(": ", 1)
                headers_dict[k.strip().lower()] = v.strip()
            elif "=" in line and "cookie" not in headers_dict:
                cookie_candidate = line
                if cookie_candidate.lower().startswith("cookie:"):
                    cookie_candidate = cookie_candidate[7:].strip()
                headers_dict["cookie"] = cookie_candidate

    # 4. If still no cookie, check if whole raw string is a cookie string
    if not headers_dict.get("cookie") and "=" in raw_str:
        cookie_candidate = raw_str
        if cookie_candidate.lower().startswith("cookie:"):
            cookie_candidate = cookie_candidate[7:].strip()
        headers_dict["cookie"] = cookie_candidate

    cookie_val = headers_dict.get("cookie", "")
    if not cookie_val or "=" not in cookie_val:
        raise ValueError("Cookie tidak ditemukan di data yang dimasukkan. Pastikan kamu menyalin Cookie atau request headers lengkap.")

    # Tanpa SAPISID, ytmusicapi salah mengira ini auth OAuth dan memberi galat yang menyesatkan.
    if "SAPISID=" not in cookie_val and "__Secure-3PAPISID=" not in cookie_val:
        raise ValueError(
            "Cookie tidak memuat SAPISID. Salin dari DevTools -> Network -> klik request 'browse' di music.youtube.com "
            "-> Request Headers (bukan document.cookie, karena cookie HttpOnly tidak ikut tersalin), dan pastikan kamu sudah login."
        )

    # Ensure __Secure-3PAPISID is present if SAPISID is present
    if "SAPISID=" in cookie_val and "__Secure-3PAPISID=" not in cookie_val:
        import re
        m = re.search(r'SAPISID=([^;]+)', cookie_val)
        if m:
            headers_dict["cookie"] = f"{cookie_val}; __Secure-3PAPISID={m.group(1).strip()}"

    if "x-goog-authuser" not in headers_dict:
        headers_dict["x-goog-authuser"] = "0"
    if "origin" not in headers_dict:
        headers_dict["origin"] = "https://music.youtube.com"

    # Ensure authorization header is present for ytmusicapi BROWSER auth
    if not headers_dict.get("authorization") or "SAPISIDHASH" not in headers_dict.get("authorization", ""):
        try:
            from ytmusicapi.auth.browser import get_authorization, sapisid_from_cookie
            origin_val = headers_dict.get("origin") or "https://music.youtube.com"
            sapisid_val = sapisid_from_cookie(headers_dict["cookie"])
            headers_dict["authorization"] = get_authorization(f"{sapisid_val} {origin_val}")
        except Exception:
            pass

    try:
        from ytmusicapi.auth.browser import initialize_headers
        init_headers = initialize_headers()
        for k, v in init_headers.items():
            if k not in headers_dict:
                headers_dict[k] = v
    except Exception:
        pass

    ignore_headers = {"host", "content-length", "accept-encoding"}
    for k in list(headers_dict.keys()):
        if k.startswith("sec") or k in ignore_headers:
            headers_dict.pop(k, None)

    return headers_dict


def save_google_auth_headers(headers_raw: str) -> Dict[str, Any]:
    temp_file = GOOGLE_AUTH_FILE + ".tmp"
    try:
        headers_dict = parse_raw_auth_input(headers_raw)
        with open(temp_file, "w", encoding="utf-8") as f:
            json.dump(headers_dict, f, ensure_ascii=True, indent=4, sort_keys=True)

        # Validate with live YouTube Music server
        if not YTMusic:
            raise RuntimeError("Library ytmusicapi tidak terpasang di server.")

        ytm_test = YTMusic(temp_file)
        is_ok, msg = _check_ytmusic_authenticated(ytm_test, temp_file)
        if not is_ok:
            if os.path.exists(temp_file):
                try:
                    os.remove(temp_file)
                except Exception:
                    pass
            return {
                "success": False,
                "error": "Cookie/Header Google yang kamu masukkan belum login atau sudah kedaluwarsa. Pastikan kamu membuka music.youtube.com dalam keadaan login, lalu salin request header terbaru (Network -> salah satu request seperti 'browse' -> Request Headers)."
            }

        # Validated! Move temp file to actual auth file
        if os.path.exists(temp_file):
            if os.path.exists(GOOGLE_AUTH_FILE):
                shutil.copyfile(GOOGLE_AUTH_FILE, GOOGLE_AUTH_FILE + ".bak")
            os.replace(temp_file, GOOGLE_AUTH_FILE)      # atomic: never a moment without a valid auth file

        return {"success": True, "message": "Akun Google YouTube Music berhasil terhubung dan diverifikasi!"}
    except Exception as e:
        logger.error(f"Failed to setup Google auth: {e}")
        if os.path.exists(temp_file):
            try:
                os.remove(temp_file)
            except Exception:
                pass
        return {"success": False, "error": f"Format cookie / header tidak valid: {str(e)}"}


def logout_google_account() -> bool:
    """Explicit sign-out: the only path (besides replacing it with a validated file) that removes the auth file."""
    ok = True
    for p in (GOOGLE_AUTH_FILE, GOOGLE_AUTH_FILE + ".bak", GOOGLE_AUTH_FILE + ".tmp"):
        try:
            if os.path.isfile(p):
                os.remove(p)
        except Exception as e:
            logger.error(f"Error removing auth file: {e}")
            ok = False
    from muhae import account as muhae_account
    muhae_account.reset()
    return ok


def is_korean(text: str) -> bool:
    """Checks if text contains Korean Hangul characters."""
    return bool(re.search(r"[\uAC00-\uD7AF\u1100-\u11FF]", text))


def is_japanese(text: str) -> bool:
    """Checks if text contains Japanese Hiragana or Katakana."""
    return bool(re.search(r"[\u3040-\u309F\u30A0-\u30FF]", text))


def romanize_korean(text: str) -> str:
    """Romanizes Korean text using kroman."""
    if not kroman:
        return text
    try:
        parsed = kroman.parse(text)
        cleaned = re.sub(r"-", "", parsed)
        return cleaned.strip()
    except Exception as e:
        logger.warning(f"Error romanizing Korean: {e}")
        return text


def japanese_song(text: str) -> bool:
    """Whole lyrics: enough kana next to the Han characters means a kanji-only line is Japanese too, not Chinese."""
    kana, han = len(re.findall(r"[\u3040-\u30ff]", text)), len(_HAN.findall(text))
    return kana > 0 and kana * 8 >= han


_HAN = re.compile(r"[\u3400-\u9fff\uf900-\ufaff\U00020000-\U0003ffff]")
# kimi, hito, hi, kane: standing alone the dictionary reads these as in a compound (kun, nin, nichi, kin)
_READING = {"\u541b": "\u304d\u307f", "\u4eba": "\u3072\u3068", "\u65e5": "\u3072", "\u91d1": "\u304b\u306d"}
_PARTICLE = {"\u306f": "\u308f", "\u3078": "\u3048",      # the particles ha and he are said wa and e
             "\u3053\u3093\u306b\u3061\u306f": "\u3053\u3093\u306b\u3061\u308f", "\u3053\u3093\u3070\u3093\u306f": "\u3053\u3093\u3070\u3093\u308f"}
_PEOPLE = {"1": "\u3072\u3068", "2": "\u3075\u305f", "\uff11": "\u3072\u3068", "\uff12": "\u3075\u305f"}
_MORA = re.compile(r"([\u3063\u30c3]+)|(\u30fc+)|([\u3041-\u3096\u30a1-\u30fa][\u3083\u3085\u3087\u3041\u3043\u3045\u3047\u3049\u30e3\u30e5\u30e7\u30a1\u30a3\u30a5\u30a7\u30a9]?)|([^\u3041-\u3096\u30a1-\u30fa\u30fc]+)")


@lru_cache(maxsize=4096)
def _ja_sound(kana: str) -> str:
    return "".join(i.get("hepburn", "") for i in _kakasi().convert(kana))


def _ja_spell(kana: list) -> list:
    """Romaji for consecutive kana readings, spelled across their borders: a|tsu(small)|te -> a|t|te, ki|ya(small) -> k|ya, a long-vowel mark repeats the vowel."""
    text, owner, out = "".join(kana), [i for i, k in enumerate(kana) for _ in k], [""] * len(kana)
    double, vowel = [], ""
    for m in _MORA.finditer(text):
        first, last = owner[m.start()], owner[m.end() - 1]
        if m[1]:
            double = [owner[i] for i in range(m.start(), m.end())][:1]
            continue
        r = vowel * len(m[2]) if m[2] else _ja_sound(m[0])
        if double and m[3] and r[:1] not in ("", "a", "i", "u", "e", "o", "n"):
            out[double[0]] += "t" if r.startswith("ch") else r[0]
        double = []
        if first != last and m[3]:
            out[first] += r[:-1]
            out[last] += r[-1:]
        elif first != last:                 # punctuation or long marks shared by several pieces
            for i in range(first, last + 1):
                part = "".join(text[k] for k in range(m.start(), m.end()) if owner[k] == i)
                out[i] += vowel * len(part) if m[2] else _ja_sound(part)
        else:
            out[first] += r
        vowel = r[-1] if r[-1:] in tuple("aiueo") else vowel if m[2] else ""
    return out


def _ja_segments(text: str) -> list:
    """[(start, end, reading in kana)] in order; characters the dictionary skips are simply not covered."""
    out, at = [], 0
    for i in _kakasi().convert(text):
        o = i["orig"]
        k = text.find(o, at) if o else -1
        if k < 0:
            continue
        at = k + len(o)
        joined = k and (text[k - 1].isdigit() or _HAN.match(text[k - 1]))
        kana = _PARTICLE.get(o) or (not joined and _READING.get(o)) or i.get("hira", "")
        if o == "\u611b\u3057" and text[at:at + 1] not in tuple("\u3044\u304f\u304d\u3055\u3052"):
            kana = "\u3042\u3044\u3057"                     # aishi(te), not the adjective itoshi(i)
        if o == "\u4eba" and out and out[-1][1] == k and text[k - 1] in _PEOPLE and not text[:k - 1][-1:].isdigit():      # 1, 2 + person: hitori, futari
            out[-1] = (*out[-1][:2], out[-1][2][:-1] + _PEOPLE[text[k - 1]])
            kana = "\u308a"
        out.append((k, at, kana))
    return out


def romanize_japanese(text: str) -> str:
    """Romanizes Japanese text (Kanji + Kana) into Hepburn Romaji using pykakasi."""
    if not _kakasi():
        return text
    try:
        segs = _ja_segments(text)
        out = ""
        for (a, _, kana), r in zip(segs, _ja_spell([s[2] for s in segs])):
            small = a and ((text[a] == "\u4eba" and kana == "\u308a") or (text[a - 1] in "\u3063\u30c3" and (is_japanese(text[a]) or _HAN.match(text[a]))) or text[a] in "\u3083\u3085\u3087\u3063\u30e3\u30e5\u30e7\u30c3\u30fc")       # a|tte is one word
            out += r.strip() if small or not out else " " + r.strip()
        return re.sub(r" +", " ", out).strip()
    except Exception as e:
        logger.warning(f"Error romanizing Japanese: {e}")
        return text


_ONYOMI = "[^\u3083\u3085\u3087\u3093\u3063][\u3083\u3085\u3087]?[\u3044\u3046\u3093\u304f\u304d\u3064\u3061\u3063]?"   # shape of one kanji's reading inside a compound: shi, shin, jou ...


def _ja_split(pieces: list, kana: str) -> list:
    """Kana reading for each piece of one dictionary word that the lyrics cut in several timed units (\u884c|\u304f -> i|ku, \u65b0|\u6642|\u4ee3 -> shin|ji|dai)."""
    own = ["".join(s[2] for s in _ja_segments(p)) for p in pieces]
    if "".join(own) == kana:
        return own
    hira = lambda ch: re.escape(chr(ord(ch) - 0x60) if "\u30a1" <= ch <= "\u30f6" else ch)
    han = lambda ch: _HAN.match(ch) or ch == "\u3005"
    compound = any(han(x[-1]) and han(y[0]) for x, y in zip(pieces, pieces[1:]))      # two kanji side by side: only their reading's shape tells where to cut
    m = re.fullmatch("".join("(" + "".join((_ONYOMI if compound else ".+?") if han(ch) else hira(ch) for ch in p) + ")" for p in pieces), kana)
    if m:
        return list(m.groups())
    return [kana] + [""] * (len(pieces) - 1)      # \u660e|\u65e5 (ashita) belongs to the pair: keep it whole on the first


def ruby_words(units: list, ja: bool = False) -> list:
    """ruby_parts for every timed unit of a line; Japanese is read as a whole line, so each unit gets the reading it has in that sentence."""
    text = "".join(units)
    if is_korean(text) or not (ja or is_japanese(text)) or not _kakasi():
        return [ruby_parts(u) for u in units]
    parts, edges, at = [[] for _ in units], [], 0
    for u in units:
        edges.append((at, at + len(u)))
        at += len(u)

    def add(a, b, kana):
        cut = [(i, text[max(a, x):min(b, y)]) for i, (x, y) in enumerate(edges) if max(a, x) < min(b, y)]
        said = [""] * len(cut) if not kana or (text[a:b].isascii() and kana == text[a:b]) else [kana] if len(cut) == 1 else _ja_split([c[1] for c in cut], kana)
        for (i, t), r in zip(cut, said):
            parts[i].append([t, r])
    at = 0
    for a, b, kana in _ja_segments(text):
        add(at, a, "")                      # what the dictionary skipped still has to be shown
        add(a, b, kana)
        at = b
    add(at, len(text), "")
    flat = [p for unit in parts for p in unit]
    for p, r in zip(flat, _ja_spell([p[1] for p in flat])):
        p[1] = r.strip()
    return parts


def ruby_parts(text: str) -> list:
    """[[original, roman], ...] so each syllable's reading can sit under its own characters; roman is "" where none is needed."""
    if is_korean(text):
        return [[c, romanize_korean(c) if "\uAC00" <= c <= "\uD7A3" else ""] for c in text]
    if is_japanese(text) and _kakasi():
        return ruby_words([text])[0]
    return []


def romanize_text(text: str, ja: bool = False) -> Dict[str, Any]:
    """`ja`: the text belongs to a Japanese song, so kanji without any kana is read as Japanese."""
    text_clean = text.strip()
    if not text_clean:
        return {"text": "", "romaji": "", "lang": "empty"}

    if is_korean(text_clean):
        return {
            "text": text_clean,
            "romaji": romanize_korean(text_clean),
            "lang": "ko"
        }
    elif is_japanese(text_clean) or (ja and _HAN.search(text_clean)):
        return {
            "text": text_clean,
            "romaji": romanize_japanese(text_clean),
            "lang": "ja"
        }
    else:
        return {
            "text": text_clean,
            "romaji": "",
            "lang": "other"
        }


def _clean_track_title(raw_title: str) -> str:
    """Removes video clutter like [Official Music Video], (Audio), etc."""
    cleaned = re.sub(r"\[.*?\]|\(.*?(official|video|audio|mv|lyrics|feat|ft).*?\)", "", raw_title, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned or raw_title


def _format_duration(sec: Optional[float]) -> str:
    if not sec or sec <= 0:
        return "--:--"
    s = int(sec)
    m = s // 60
    rem = s % 60
    return f"{m}:{rem:02d}"


def _extract_thumbnail(item: Any, default_vid: str = "") -> str:
    """Extracts ultra-high resolution thumbnail URL (up to 800x800 HD) with reliable fallbacks."""
    raw_url = ""
    if isinstance(item, dict):
        for key in ["thumbnail", "thumbnails"]:
            val = item.get(key)
            if isinstance(val, str) and val.strip():
                raw_url = val.strip()
                break
            if isinstance(val, list) and val:
                for el in reversed(val):
                    if isinstance(el, dict) and el.get("url"):
                        raw_url = el["url"]
                        break
                    elif isinstance(el, str) and el.strip():
                        raw_url = el.strip()
                        break
                if raw_url:
                    break

    if not raw_url:
        v_id = default_vid or (item.get("videoId") if isinstance(item, dict) else "") or (item.get("id") if isinstance(item, dict) else "")
        if v_id:
            raw_url = f"https://i.ytimg.com/vi/{v_id}/maxresdefault.jpg"
        else:
            return "https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?auto=format&fit=crop&w=600&q=80"

    # Upgrade Google usercontent / YouTube Music thumbnails to 800x800 HD
    if "googleusercontent.com" in raw_url:
        raw_url = re.sub(r'=(w\d+-h\d+|s\d+).*', '=w800-h800-l90-rj', raw_url)
    elif "i.ytimg.com" in raw_url and "/hqdefault.jpg" in raw_url:
        raw_url = raw_url.replace("/hqdefault.jpg", "/maxresdefault.jpg")

    return raw_url


def _credits(item: Dict[str, Any]) -> List[Dict[str, str]]:
    return [{"id": a.get("id") or "", "name": a["name"]} for a in item.get("artists") or [] if isinstance(a, dict) and a.get("name")]


def search_youtube_music(query: str, limit: int = 20) -> List[Dict[str, Any]]:
    """Searches YouTube Music for official audio tracks."""
    query = query.strip()
    if not query:
        return []

    # 1. Prefer Official Audio via YTMusic API (filter="songs" guarantees album/single studio tracks)
    ytm = get_ytmusic_client()
    if ytm and not ("youtube.com" in query or "youtu.be/" in query):
        try:
            songs = ytm.search(query, filter="songs", limit=limit)
            if songs:
                results = []
                for s in songs:
                    v_id = s.get("videoId")
                    if not v_id:
                        continue
                    artists = [a.get("name") for a in s.get("artists", []) if isinstance(a, dict)]
                    artist_name = ", ".join(artists) if artists else (s.get("artists") or "Artist")
                    thumb = _extract_thumbnail(s, v_id)
                    title = s.get("title") or "Unknown Track"
                    duration_str = s.get("duration") or "--:--"
                    alb = s.get("album")
                    album_name = (alb.get("name") if isinstance(alb, dict) else alb) if alb else ""
                    results.append({
                        "id": v_id,
                        "title": title,
                        "raw_title": title,
                        "artist": artist_name,
                        "artists": _credits(s),
                        "album": album_name,
                        "duration": s.get("duration_seconds") or 0,
                        "duration_str": str(duration_str).strip(),
                        "thumbnail": thumb,
                        "url": f"https://music.youtube.com/watch?v={v_id}",
                        "official_audio": True
                    })
                if results:
                    return results
        except Exception as e:
            logger.warning(f"Official song search error: {e}")

    # 2. Fallback to yt-dlp search prioritizing audio
    if "youtube.com/watch" in query or "youtu.be/" in query:
        search_target = query
    else:
        search_target = f"ytsearch{limit}:{query} audio"

    ydl_opts = {
        "quiet": True,
        "extract_flat": True,
        "no_warnings": True,
        "skip_download": True
    }

    results = []
    try:
        with _ydl(ydl_opts) as ydl:
            data = ydl.extract_info(search_target, download=False)
            entries = data.get("entries", []) if "entries" in data else [data]

            for entry in entries:
                if not entry:
                    continue
                v_id = entry.get("id") or ""
                raw_title = entry.get("title") or "Unknown Track"
                uploader = entry.get("uploader") or entry.get("channel") or entry.get("artist") or "Unknown Artist"
                duration = entry.get("duration") or 0
                thumb_url = _extract_thumbnail(entry, v_id)

                display_title = _clean_track_title(raw_title)
                display_artist = uploader

                if " - " in display_title:
                    parts = display_title.split(" - ", 1)
                    display_artist = parts[0].strip()
                    display_title = parts[1].strip()

                results.append({
                    "id": v_id,
                    "title": display_title,
                    "raw_title": raw_title,
                    "artist": display_artist,
                    "duration": duration,
                    "duration_str": _format_duration(duration),
                    "thumbnail": thumb_url,
                    "url": f"https://music.youtube.com/watch?v={v_id}"
                })
    except Exception as e:
        logger.error(f"Error in search_youtube_music: {e}")

    return results


# Kualitas streaming -> selector format yt-dlp. "high" = perilaku asli (kompatibel dengan cache offline lama).
# YouTube tidak menyediakan audio lossless: "lossless" berarti format terbaik yang tersedia.
STREAM_QUALITY_FORMATS = {
    "low": "bestaudio[abr<=70]/worstaudio/bestaudio",
    "normal": "bestaudio[acodec=opus][abr<=140]/bestaudio[abr<=140]/bestaudio",  # utamakan Opus: semua browser memutarnya, AAC tidak di semua build
    "high": "bestaudio[acodec!=none]/bestaudio/best",
    "lossless": "bestaudio/best",
}


def normalize_quality(quality: Optional[str]) -> str:
    q = (quality or "high").strip().lower()
    return q if q in STREAM_QUALITY_FORMATS else "high"


def invalidate_stream(video_id: str) -> None:
    """Buang semua entri cache stream (semua kualitas) untuk satu lagu."""
    for k in [k for k in STREAM_CACHE if k == video_id or k.startswith(video_id + "|")]:
        STREAM_CACHE.pop(k, None)


def _norm_text(t: str) -> str:
    return re.sub(r"[^\w]+", " ", (t or "").lower()).strip()


def _strict_search_fallback(video_id: str, query: str, extract) -> Optional[Dict[str, Any]]:
    try:
        ytm = get_ytmusic_client()
        hits = ytm.search(query, filter="songs", limit=5) if ytm else []
    except Exception as e:
        logger.debug(f"fallback search failed: {e}")
        return None
    want = _norm_text(query)
    for h in hits:
        vid, title = h.get("videoId"), _norm_text(_clean_track_title(h.get("title", "")))
        if vid and title and want.startswith(title + " ") and vid != video_id:
            # the query is "<title> <artist>"; title must match exactly, artist must be in the remainder
            artist = " ".join(_norm_text(a.get("name", "")) for a in (h.get("artists") or []))
            if artist and _norm_text(artist) in want:
                info = extract(f"https://music.youtube.com/watch?v={vid}")
                if info:
                    logger.warning(f"stream fallback: {video_id} -> {vid} ({title})")
                    return info
    logger.warning(f"stream fallback rejected for {video_id}: no exact title+artist match for {query!r}")
    return None

_STREAM_LOCKS: Dict[str, threading.Lock] = {}
_STREAM_LOCKS_GUARD = threading.Lock()


def get_stream_info(video_id: str, fallback_query: str = "", quality: str = "high") -> Optional[Dict[str, Any]]:
    q = normalize_quality(quality)
    key = video_id + ("" if q == "high" else f"|{q}")
    with _STREAM_LOCKS_GUARD:
        lock = _STREAM_LOCKS.setdefault(key, threading.Lock())
    with lock:
        return _get_stream_info_impl(video_id, fallback_query, q)


def _get_stream_info_impl(video_id: str, fallback_query: str = "", quality: str = "high") -> Optional[Dict[str, Any]]:
    """Extracts direct streaming audio URL, strictly preferring official studio audio over music videos."""
    quality = normalize_quality(quality)
    suffix = "" if quality == "high" else f"|{quality}"
    now = time.time()
    cached = STREAM_CACHE.get(video_id + suffix)
    if cached and cached.get("expires", 0) > now:
        return cached

    # The requested videoId is authoritative: never swap it for a text-search result (that played the wrong song).
    target_id = video_id
    base_opts = {
        "format": STREAM_QUALITY_FORMATS[quality],
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "nocheckcertificate": True,
        "socket_timeout": 15,
        "retries": 2,
        "extractor_retries": 2,
    }

    def _extract(url: str, clients: Optional[List[str]] = None) -> Optional[Dict[str, Any]]:
        opts = dict(base_opts)
        if clients:
            opts["extractor_args"] = {"youtube": {"player_client": clients}}
        try:
            with _ydl(opts) as ydl:
                return ydl.extract_info(url, download=False)
        except Exception as e:
            logger.warning(f"Stream extract failed for {video_id} ({url}, clients={clients}): {e}")
            return None

    # Same videoId, different URL / yt-dlp client; only then consider a strictly matched search.
    info = None
    for url, clients in (
        (f"https://music.youtube.com/watch?v={target_id}", None),
        (f"https://www.youtube.com/watch?v={target_id}", None),
        (f"https://www.youtube.com/watch?v={target_id}", ["android_vr"]),
        (f"https://www.youtube.com/watch?v={target_id}", ["tv"]),
        (f"https://www.youtube.com/watch?v={target_id}", ["ios"]),
    ):
        info = _extract(url, clients)
        if info and info.get("id") == video_id:
            break
        info = None

    if not info and fallback_query:
        info = _strict_search_fallback(video_id, fallback_query, _extract)
        if info:
            target_id = info.get("id") or target_id

    if not info:
        return None

    stream_url = info.get("url")
    if not stream_url:
        formats = info.get("formats", [])
        audio_formats = [f for f in formats if f.get("acodec") != "none" and f.get("url")]
        if audio_formats:
            stream_url = audio_formats[-1]["url"]

    if not stream_url:
        return None

    thumb = _extract_thumbnail(info, target_id)
    entry_info = {
        "id": info.get("id") or target_id,
        "stream_url": stream_url,
        "title": info.get("title", ""),
        "artist": info.get("artist") or info.get("uploader", ""),
        "thumbnail": thumb,
        "duration": info.get("duration", 0),
        "codec": _short_codec(info.get("acodec") or info.get("ext")),
        "bitrate": int(round(info.get("abr") or 0)) or None,
        "quality": quality,
        "expires": now + STREAM_CACHE_TTL
    }
    STREAM_CACHE[video_id + suffix] = entry_info
    STREAM_CACHE[target_id + suffix] = entry_info
    return entry_info


def _short_codec(raw: Optional[str]) -> str:
    """Nama codec ringkas untuk lencana kualitas (OPUS, AAC, ...)."""
    r = (raw or "").lower()
    if "opus" in r or r == "webm":
        return "OPUS"
    if "mp4a" in r or r in ("m4a", "aac", "mp4"):
        return "AAC"
    if "flac" in r:
        return "FLAC"
    if "vorbis" in r:
        return "VORBIS"
    return (raw or "AUDIO").split(".")[0].upper()[:6] or "AUDIO"


def get_home_feed(force: bool = False) -> Dict[str, Any]:
    now = time.time()
    if not force and HOME_CACHE.get("data") and HOME_CACHE.get("expires", 0) > now:
        return HOME_CACHE["data"]

    sections = []

    # 1. Personalized: Lanjutkan Mendengarkan (From user's listening history)
    taste = _load_user_taste()
    history = taste.get("history", [])
    top_artists = taste.get("top_artists", {})

    if history:
        recent_items = []
        for h in history[:14]:
            recent_items.append({
                "id": h["id"],
                "title": h.get("title") or "Unknown Title",
                "artist": h.get("artist") or "YouTube Music",
                "thumbnail": _extract_thumbnail(h, h["id"]),
                "type": "track"
            })
        sections.append({
            "title": "Lanjutkan Mendengarkan (Riwayat Kamu)",
            "items": recent_items
        })

    # 2. Personalized: Sering Kamu Putar (User's top artists)
    if top_artists:
        sorted_artists = sorted(top_artists.items(), key=lambda x: x[1], reverse=True)
        top_name = sorted_artists[0][0]
        fav_items = [
            {
                "id": h["id"],
                "title": h.get("title") or "Track",
                "artist": h.get("artist") or top_name,
                "thumbnail": _extract_thumbnail(h, h["id"]),
                "type": "track"
            }
            for h in history if top_name.lower() in (h.get("artist") or "").lower()
        ][:8]
        if fav_items:
            sections.append({
                "title": f"Sering Kamu Putar • {top_name}",
                "items": fav_items
            })

    # 3. YouTube Music feeds
    ytm = get_ytmusic_client()
    if ytm:
        try:
            home = ytm.get_home(limit=4)
            for sec in home:
                sec_title = sec.get("title") or "Rekomendasi"
                items = []
                for c in sec.get("contents", [])[:8]:
                    v_id = c.get("videoId")
                    p_id = c.get("browseId") or c.get("playlistId")
                    t_title = c.get("title") or ""
                    artists = [a.get("name") for a in c.get("artists", []) if isinstance(a, dict)]
                    thumb = _extract_thumbnail(c, v_id or p_id)

                    if v_id or p_id:
                        items.append({
                            "title": t_title,
                            "id": v_id or p_id,
                            "type": "track" if v_id else "playlist",
                            "artist": ", ".join(artists) if artists else (c.get("description") or "YouTube Music"),
                            "artists": _credits(c),
                            "thumbnail": thumb
                        })
                if items:
                    sections.append({
                        "title": sec_title,
                        "items": items
                    })
        except Exception as e:
            logger.warning(f"Error fetching YTMusic home: {e}")

    # Fallback / Starter default curated list
    if not sections:
        sections = [
            {
                "title": "Pilihan Populer (Starter Hits)",
                "items": [
                    {
                        "id": x["id"],
                        "title": x["title"],
                        "artist": x["artist"],
                        "type": "track",
                        "thumbnail": x["thumbnail"],
                        "duration_str": x.get("duration_str", "")
                    }
                    for x in get_curated_playlist()
                ]
            }
        ]

    result = {"success": True, "sections": sections}
    HOME_CACHE["data"] = result
    HOME_CACHE["expires"] = now + 600  # 10 minutes TTL
    return result


def _load_user_taste() -> Dict[str, Any]:
    """Loads history and liked song patterns."""
    if not os.path.isfile(USER_TASTE_FILE):
        return {"history": [], "liked_ids": [], "top_artists": {}}
    try:
        with open(USER_TASTE_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"history": [], "liked_ids": [], "top_artists": {}}


def _save_user_taste(data: Dict[str, Any]) -> bool:
    try:
        with open(USER_TASTE_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        return True
    except Exception:
        return False


def record_song_play(track: Dict[str, Any]) -> None:
    """Records track playback to train smart auto-play algorithm."""
    if not track or not track.get("id"):
        return
    data = _load_user_taste()
    history = data.get("history", [])
    # Append or bump
    v_id = track.get("id")
    title = track.get("title", "")
    artist = track.get("artist", "")

    history = [h for h in history if h.get("id") != v_id]
    history.insert(0, {
        "id": v_id,
        "title": title,
        "artist": artist,
        "thumbnail": track.get("thumbnail", ""),
        "timestamp": int(time.time())
    })
    data["history"] = history[:100]  # Keep last 100

    # Top artists weight
    top_artists = data.get("top_artists", {})
    if artist:
        top_artists[artist] = top_artists.get(artist, 0) + 1
    data["top_artists"] = top_artists

    _save_user_taste(data)


def toggle_liked_track(track: Dict[str, Any]) -> Dict[str, Any]:
    """Toggles liked status and syncs with favorite playlist & taste algorithm."""
    if not track or not track.get("id"):
        return {"success": False, "error": "Invalid track"}
    data = _load_user_taste()
    liked = set(data.get("liked_ids", []))
    v_id = track["id"]

    is_liked = False
    if v_id in liked:
        liked.remove(v_id)
        is_liked = False
        remove_track_from_local_playlist("fav-01", v_id)
    else:
        liked.add(v_id)
        is_liked = True
        add_track_to_local_playlist("fav-01", track)

    data["liked_ids"] = list(liked)
    _save_user_taste(data)
    return {"success": True, "liked": is_liked}


def get_radio_recommendations(video_id: str, limit: int = 15) -> List[Dict[str, Any]]:
    if not video_id:
        return []

    ytm = get_ytmusic_client()
    tracks = []

    if ytm:
        try:
            watch = ytm.get_watch_playlist(videoId=video_id, limit=limit)
            for t in watch.get("tracks", []):
                t_id = t.get("videoId")
                if not t_id or t_id == video_id:
                    continue
                artists = [a.get("name") for a in t.get("artists", []) if isinstance(a, dict)]
                thumb = _extract_thumbnail(t, t_id)

                tracks.append({
                    "id": t_id,
                    "title": t.get("title") or "Track",
                    "artist": ", ".join(artists) if artists else "Artist",
                    "artists": _credits(t),
                    "duration_str": t.get("length") or "--:--",
                    "thumbnail": thumb,
                    "type": "track"
                })
                if len(tracks) >= limit:
                    break
        except Exception as e:
            logger.warning(f"Error fetching watch playlist radio for {video_id}: {e}")

    # Fallback to search if radio returned nothing
    if not tracks:
        tracks = search_youtube_music("pop radio hits", limit=limit)

    return tracks


def get_smart_autoplay_next(current_track: Dict[str, Any], excluded_ids: List[str] = None) -> Optional[Dict[str, Any]]:
    excluded = set(excluded_ids or [])
    if current_track and current_track.get("id"):
        excluded.add(current_track["id"])

    # 1. Fetch algorithm radio candidates from YouTube Music
    candidates = []
    if current_track and current_track.get("id"):
        from muhae import ai_filter
        candidates = [c for c in get_radio_recommendations(current_track["id"], limit=12) if not ai_filter.blocked(c)]

    # Filter out already played
    fresh = [c for c in candidates if c.get("id") not in excluded]

    # 2. Score candidates by user's top artists if available
    data = _load_user_taste()
    top_artists = data.get("top_artists", {})

    if fresh:
        def score(item):
            art = item.get("artist", "")
            return top_artists.get(art, 0)

        # Sort highest taste weight first
        fresh.sort(key=score, reverse=True)
        return fresh[0]

    # 3. Fallback: pick from top artists or curated
    if candidates:
        return candidates[0]

    curated = get_curated_playlist()
    for c in curated:
        if c.get("id") not in excluded:
            return c

    return curated[0] if curated else None


def _load_local_playlists() -> List[Dict[str, Any]]:
    if not os.path.isfile(LOCAL_PLAYLISTS_FILE):
        default_data = [
            {
                "id": "fav-01",
                "title": "Lagu Favorit Saya",
                "description": "Koleksi lagu favorit di MuHae",
                "tracks": []
            }
        ]
        _save_local_playlists(default_data)
        return default_data
    try:
        with open(LOCAL_PLAYLISTS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return []


def _save_local_playlists(playlists: List[Dict[str, Any]]) -> bool:
    try:
        with open(LOCAL_PLAYLISTS_FILE, "w", encoding="utf-8") as f:
            json.dump(playlists, f, ensure_ascii=False, indent=2)
        return True
    except Exception as e:
        logger.error(f"Error saving local playlists: {e}")
        return False


def get_all_playlists() -> Dict[str, Any]:
    """Returns both user local playlists and remote Google/YouTube Music library playlists."""
    local_pls = _load_local_playlists()
    taste = _load_user_taste()
    history = taste.get("history", [])

    # Ensure "Riwayat Putar" is dynamically populated as a playlist card
    if history:
        hist_idx = next((i for i, p in enumerate(local_pls) if p["id"] == "history-01"), None)
        first_thumb = _extract_thumbnail(history[0], history[0].get("id", ""))
        hist_pl = {
            "id": "history-01",
            "title": "Riwayat Terakhir Didengar",
            "description": f"{len(history)} lagu yang terakhir kamu putar",
            "tracks": history,
            "thumbnail": first_thumb,
            "badge": "Riwayat"
        }
        if hist_idx is not None:
            local_pls[hist_idx] = hist_pl
        else:
            local_pls.insert(0, hist_pl)

    # Attach thumbnail for each local playlist if missing
    for p in local_pls:
        if not p.get("thumbnail") and p.get("tracks"):
            t0 = p["tracks"][0]
            p["thumbnail"] = _extract_thumbnail(t0, t0.get("id", ""))
        elif not p.get("thumbnail"):
            p["thumbnail"] = "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80"

    remote_pls = []
    google_status = get_google_account_status()

    # Check Google library (MUHAE_FAKE_PLAYLISTS=<json file of ytmusicapi-shaped library items> is a test fixture)
    from muhae import meta as muhae_meta
    fake = os.environ.get("MUHAE_FAKE_PLAYLISTS")
    if fake and os.path.isfile(fake):
        try:
            with open(fake, "r", encoding="utf-8") as f:
                remote_pls = muhae_meta.google_playlists(None, json.load(f))
        except Exception as e:
            logger.warning(f"Bad MUHAE_FAKE_PLAYLISTS: {e}")
    elif google_status.get("logged_in") and os.path.isfile(GOOGLE_AUTH_FILE):
        ytm = get_ytmusic_client()
        if ytm:
            try:
                remote_pls = muhae_meta.google_playlists(ytm, ytm.get_library_playlists(limit=100))
            except Exception as e:
                logger.warning(f"Error fetching Google library playlists: {e}")

    return {
        "success": True,
        "local": local_pls,
        "google": remote_pls,
        "google_status": google_status
    }


def create_local_playlist(title: str, description: str = "", tracks: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """Creates a new user playlist."""
    pls = _load_local_playlists()
    p_id = f"pl-{int(time.time())}"
    new_pl = {
        "id": p_id,
        "title": title.strip() or "Playlist Baru",
        "description": description.strip(),
        "tracks": [t for t in (tracks or []) if isinstance(t, dict) and t.get("id")][:500]
    }
    pls.append(new_pl)
    _save_local_playlists(pls)
    return {"success": True, "playlist": new_pl}


def add_track_to_local_playlist(playlist_id: str, track: Dict[str, Any]) -> Dict[str, Any]:
    """Adds a track to local playlist."""
    pls = _load_local_playlists()
    found = False
    for p in pls:
        if p["id"] == playlist_id:
            # Check duplicate
            if not any(t.get("id") == track.get("id") for t in p["tracks"]):
                p["tracks"].append(track)
            found = True
            break
    if found:
        _save_local_playlists(pls)
        return {"success": True}
    return {"success": False, "error": "Playlist tidak ditemukan."}


def remove_track_from_local_playlist(playlist_id: str, track_id: str) -> Dict[str, Any]:
    """Removes a track from a local playlist."""
    pls = _load_local_playlists()
    for p in pls:
        if p["id"] == playlist_id:
            p["tracks"] = [t for t in p["tracks"] if t.get("id") != track_id]
            _save_local_playlists(pls)
            return {"success": True}
    return {"success": False, "error": "Playlist tidak ditemukan."}


def delete_local_playlist(playlist_id: str) -> Dict[str, Any]:
    """Deletes an entire local playlist."""
    pls = _load_local_playlists()
    new_pls = [p for p in pls if p["id"] != playlist_id]
    _save_local_playlists(new_pls)
    return {"success": True}


def get_playlist_tracks(playlist_id: str) -> Dict[str, Any]:
    """Returns tracks of either local playlist or YouTube Music remote playlist."""
    if playlist_id == "history-01":
        taste = _load_user_taste()
        history = taste.get("history", [])
        return {
            "success": True,
            "title": "Riwayat Terakhir Didengar",
            "tracks": history,
            "source": "local"
        }

    # Check local first
    pls = _load_local_playlists()
    for p in pls:
        if p["id"] == playlist_id:
            return {
                "success": True,
                "title": p.get("title"),
                "tracks": p.get("tracks", []),
                "source": "local"
            }

    # Fetch from YouTube Music
    ytm = get_ytmusic_client()
    if ytm:
        try:
            pl_data = ytm.get_playlist(playlist_id, limit=500)
            tracks = []
            for t in pl_data.get("tracks", []):
                v_id = t.get("videoId")
                if not v_id:
                    continue
                artists = [a.get("name") for a in t.get("artists", []) if isinstance(a, dict)]
                thumb = _extract_thumbnail(t, v_id)
                tracks.append({
                    "id": v_id,
                    "title": t.get("title") or "Track",
                    "artist": ", ".join(artists) if artists else "Artist",
                    "duration_str": t.get("duration") or "--:--",
                    "thumbnail": thumb
                })
            from muhae import meta as muhae_meta
            return {
                "success": True,
                "title": pl_data.get("title") or "Playlist",
                "tracks": tracks,
                "thumbnail": muhae_meta.best_thumb(pl_data.get("thumbnails"), 544) or (tracks[0]["thumbnail"] if tracks else ""),
                "owned": bool(pl_data.get("owned")),
                "source": "youtube"
            }
        except Exception as e:
            logger.warning(f"Error fetching YT playlist {playlist_id}: {e}")

    return {"success": False, "error": "Gagal memuat playlist."}


def _parse_lrc(lrc_text: str) -> List[Dict[str, Any]]:
    """Parses LRC text timestamps [mm:ss.xx] and produces romanized dual lines."""
    lines = []
    pattern = re.compile(r"\[(\d{2}):(\d{2}(?:\.\d+)?)\](.*)")

    for raw_line in lrc_text.splitlines():
        match = pattern.match(raw_line.strip())
        if match:
            minutes = int(match.group(1))
            seconds = float(match.group(2))
            text = match.group(3).strip()

            timestamp = round(minutes * 60 + seconds, 2)
            rom_info = romanize_text(text)

            lines.append({
                "time": timestamp,
                "text": text,
                "romaji": rom_info["romaji"],
                "lang": rom_info["lang"]
            })

    lines.sort(key=lambda x: x["time"])
    return lines


def _generate_title_candidates(raw_title: str) -> List[str]:
    """Generates clean title variations for LRCLIB search (handles bilingual Korean/English titles)."""
    candidates = []
    t = raw_title.strip()
    if t:
        candidates.append(t)

    # 1. Strip brackets and parentheses: [MV], (Official Audio), (Feat. X)
    no_brackets = re.sub(r"[\(\[\{].*?[\)\]\}]", " ", t).strip()
    no_brackets = re.sub(r"\s+", " ", no_brackets).strip()
    if no_brackets and no_brackets not in candidates:
        candidates.append(no_brackets)

    # 2. Extract Latin/English text portion only
    latin_only = re.sub(r"[^\x00-\x7F]+", " ", t).strip()
    latin_only = re.sub(r"\s+", " ", latin_only).strip()
    if len(latin_only) >= 2 and latin_only not in candidates:
        candidates.append(latin_only)

    # 3. Extract non-Latin (Hangul/Kanji/Hiragana) text portion only
    non_latin = re.sub(r"[a-zA-Z0-9_\-\(\)\[\]\{\}\<\>]+", " ", t).strip()
    non_latin = re.sub(r"\s+", " ", non_latin).strip()
    if len(non_latin) >= 2 and non_latin not in candidates:
        candidates.append(non_latin)

    # 4. Extract common delimiter splits
    for delim in [" - ", " / ", " | "]:
        if delim in t:
            for part in t.split(delim):
                clean_part = part.strip()
                if len(clean_part) >= 2 and clean_part not in candidates:
                    candidates.append(clean_part)

    return candidates


def _get_lyrics_from_ytmusic(video_id: str) -> Optional[Dict[str, Any]]:
    """Fetches timed lyrics directly from YouTube Music using ytmusicapi."""
    if not video_id:
        return None
    try:
        ytm = Client()
        watch_playlist = ytm.get_watch_playlist(videoId=video_id)
        lyrics_browse_id = watch_playlist.get("lyrics")
        if not lyrics_browse_id:
            return None

        data = ytm.get_lyrics(lyrics_browse_id, timestamps=True)
        if not data:
            return None

        # Check if timestamps are available
        has_timestamps = bool(data.get("hasTimestamps"))
        raw_lyrics = data.get("lyrics", [])

        if has_timestamps and isinstance(raw_lyrics, list) and raw_lyrics:
            parsed_lines = []
            for item in raw_lyrics:
                text = getattr(item, "text", "") or ""
                if isinstance(item, dict):
                    text = item.get("text", "")
                    start_ms = item.get("start_time", 0)
                else:
                    start_ms = getattr(item, "start_time", 0)

                text = str(text).strip()
                if not text:
                    continue

                sec = round(float(start_ms) / 1000.0, 2)
                r_info = romanize_text(text)
                parsed_lines.append({
                    "time": sec,
                    "text": text,
                    "romaji": r_info["romaji"],
                    "lang": r_info["lang"],
                })

            if parsed_lines:
                return {
                    "found": True,
                    "synced": True,
                    "lines": parsed_lines,
                    "plain_lines": [],
                    "has_romanization": any(bool(l.get("romaji")) for l in parsed_lines),
                    "raw_synced": "",
                    "raw_plain": "",
                    "source": data.get("source") or "YouTube Music"
                }

        # Fallback to plain lyrics from YouTube Music
        if isinstance(raw_lyrics, str) and raw_lyrics.strip():
            plain_lines = []
            for line in raw_lyrics.splitlines():
                line_str = line.strip()
                if line_str:
                    r_info = romanize_text(line_str)
                    plain_lines.append({
                        "text": line_str,
                        "romaji": r_info["romaji"],
                        "lang": r_info["lang"],
                    })
            if plain_lines:
                return {
                    "found": True,
                    "synced": False,
                    "lines": [],
                    "plain_lines": plain_lines,
                    "has_romanization": any(bool(l.get("romaji")) for l in plain_lines),
                    "raw_synced": "",
                    "raw_plain": raw_lyrics,
                    "source": data.get("source") or "YouTube Music"
                }
    except Exception as e:
        logger.warning(f"Error fetching YouTube Music lyrics for video {video_id}: {e}")
    return None


def get_lyrics_with_romanization(title: str, artist: str, duration: int = 0, video_id: str = "") -> Dict[str, Any]:
    """Fetches synced and plain lyrics from YouTube Music or LRCLIB and returns lines with Romanization."""
    cache_key = f"{artist.lower().strip()}_{title.lower().strip()}_{video_id}"
    if cache_key in LYRICS_CACHE:
        return LYRICS_CACHE[cache_key]

    # 1. Primary: Try YouTube Music timed lyrics directly
    if video_id:
        ytm_lyrics = _get_lyrics_from_ytmusic(video_id)
        if ytm_lyrics and ytm_lyrics.get("found"):
            LYRICS_CACHE[cache_key] = ytm_lyrics
            return ytm_lyrics

    # 2. Secondary: Search LRCLIB with title candidates
    title_candidates = _generate_title_candidates(title)
    synced_raw = ""
    plain_raw = ""
    found = False

    for cand in title_candidates:
        try:
            params = {
                "track_name": cand,
                "artist_name": artist
            }
            if duration > 0:
                params["duration"] = duration

            r = net.get("https://lrclib.net/api/get", params=params, headers=HEADERS, timeout=5)
            if r.status_code == 200:
                data = r.json()
                synced_raw = data.get("syncedLyrics") or ""
                plain_raw = data.get("plainLyrics") or ""
                if synced_raw or plain_raw:
                    found = True
                    break

            # Search endpoint fallback
            r2 = net.get("https://lrclib.net/api/search", params={"q": f"{artist} {cand}"}, headers=HEADERS, timeout=5)
            if r2.status_code == 200:
                items = r2.json()
                if items and isinstance(items, list):
                    # Prefer synced result
                    best_match = next((it for it in items if it.get("syncedLyrics")), items[0])
                    synced_raw = best_match.get("syncedLyrics") or ""
                    plain_raw = best_match.get("plainLyrics") or ""
                    if synced_raw or plain_raw:
                        found = True
                        break
        except Exception as e:
            logger.warning(f"LRCLIB lookup failed for candidate '{cand}': {e}")
            continue

    parsed_lines = []
    has_romanization = False

    if synced_raw:
        parsed_lines = _parse_lrc(synced_raw)
        has_romanization = any(bool(l.get("romaji")) for l in parsed_lines)

    plain_lines = []
    if plain_raw and not parsed_lines:
        for p_line in plain_raw.splitlines():
            p_strip = p_line.strip()
            if p_strip:
                r_info = romanize_text(p_strip)
                plain_lines.append({
                    "text": p_strip,
                    "romaji": r_info["romaji"],
                    "lang": r_info["lang"]
                })
        has_romanization = any(bool(l.get("romaji")) for l in plain_lines)

    result = {
        "found": found,
        "synced": bool(parsed_lines),
        "lines": parsed_lines,
        "plain_lines": plain_lines,
        "has_romanization": has_romanization,
        "raw_synced": synced_raw,
        "raw_plain": plain_raw
    }

    LYRICS_CACHE[cache_key] = result
    return result


def get_curated_playlist() -> List[Dict[str, Any]]:
    """Returns starter hits playlist for MuHae."""
    return [
        {
            "id": "by4SYYWlhEs",
            "title": "夜に駆ける (Racing into the Night)",
            "artist": "YOASOBI",
            "duration": 262,
            "duration_str": "4:22",
            "thumbnail": "https://i.ytimg.com/vi/by4SYYWlhEs/hqdefault.jpg",
            "tag": "J-Pop"
        },
        {
            "id": "V9PVRfjEBTI",
            "title": "Ditto",
            "artist": "NewJeans",
            "duration": 186,
            "duration_str": "3:06",
            "thumbnail": "https://i.ytimg.com/vi/V9PVRfjEBTI/hqdefault.jpg",
            "tag": "K-Pop"
        },
        {
            "id": "Qdf5cEox_Ww",
            "title": "Idol (アイドル)",
            "artist": "YOASOBI",
            "duration": 213,
            "duration_str": "3:33",
            "thumbnail": "https://i.ytimg.com/vi/Qdf5cEox_Ww/hqdefault.jpg",
            "tag": "J-Pop"
        },
        {
            "id": "gdZLi9oWNZg",
            "title": "Dynamite",
            "artist": "BTS",
            "duration": 224,
            "duration_str": "3:44",
            "thumbnail": "https://i.ytimg.com/vi/gdZLi9oWNZg/hqdefault.jpg",
            "tag": "K-Pop"
        },
        {
            "id": "kXYiU_JCYtU",
            "title": "Numb",
            "artist": "Linkin Park",
            "duration": 187,
            "duration_str": "3:07",
            "thumbnail": "https://i.ytimg.com/vi/kXYiU_JCYtU/hqdefault.jpg",
            "tag": "Rock"
        },
        {
            "id": "fJ9rUzIMcZQ",
            "title": "Bohemian Rhapsody",
            "artist": "Queen",
            "duration": 360,
            "duration_str": "6:00",
            "thumbnail": "https://i.ytimg.com/vi/fJ9rUzIMcZQ/hqdefault.jpg",
            "tag": "Classic"
        }
    ]
