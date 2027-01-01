"""The Spotify page of a YouTube Music song, for the Discord button. Uses ListenBrainz's open lookup, so no Spotify sign-in is needed."""
import re
import threading
from collections import OrderedDict

from muhae import net

_API = "https://labs.api.listenbrainz.org/spotify-id-from-metadata/json"
_NOISE = re.compile(r"\s*[\[(][^\])]*\b(official|video|audio|m/?v|lyrics?|feat|ft)\b[^\])]*[\])]", re.I)
_PAIR = re.compile(r"^(.+?)\s*\(([^()]+)\)$")
_cache: "OrderedDict[str, str]" = OrderedDict()      # song id -> url, "" = not on Spotify
_lock = threading.Lock()


def _names(s: str) -> list:
    """The text, and both halves of a name in two scripts: "좋은 날 (Good Day)". "(Live)" stays, that is another recording."""
    s = _NOISE.sub("", s).strip()
    m = _PAIR.match(s)
    return [s, m[1], m[2]] if m and m[1].isascii() != m[2].isascii() else [s]


def _key(track: dict) -> str:
    return str(track.get("id") or f"{track.get('artist')}|{track.get('title')}")


def cached(track: dict):
    """The url, "" when Spotify does not have the song, None when it was not looked up yet."""
    with _lock:
        return _cache.get(_key(track))


def find(track: dict) -> str:
    """Looks the song up (one request). Network trouble is not remembered."""
    hit = cached(track)
    if hit is not None:
        return hit
    title, artist = str(track.get("title") or ""), re.sub(r" - Topic$", "", str(track.get("artist") or ""))
    url = ""
    if title and artist:
        try:
            r = net.post(_API, json=[{"artist_name": a, "release_name": "", "track_name": t} for t in _names(title) for a in _names(artist)], timeout=6)
            r.raise_for_status()
            ids = [i for row in r.json() for i in row.get("spotify_track_ids") or [] if re.fullmatch(r"[0-9A-Za-z]{22}", str(i))]
        except Exception:
            return ""
        url = f"https://open.spotify.com/track/{ids[0]}" if ids else ""
    with _lock:
        _cache[_key(track)] = url
        while len(_cache) > 300:
            _cache.popitem(last=False)
    return url
