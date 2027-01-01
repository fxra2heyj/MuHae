"""Which artists you play most, from the YouTube Music history of the signed-in account plus what was played in MuHae. Read only, kept in memory."""
from __future__ import annotations

import logging
import threading
import time
from collections import Counter
from concurrent.futures import Future
from typing import Any, Dict, List

from muhae import account, hidden

logger = logging.getLogger(__name__)
_KEEP = 3600
_lock = threading.Lock()
_now: Dict[str, Any] = {"key": None, "at": 0.0, "plays": None}      # plays: Future[Counter]


def _main(it: Dict[str, Any]) -> str:
    who = hidden._credits(it)
    return who[0][1] if who else ""


def account_plays(ytm: Any) -> Future:
    """Plays per artist in the account's history (about the last 200 songs), fetched in the background once an hour. Empty when signed out."""
    key = account._key()
    with _lock:
        if _now["plays"] is not None and _now["key"] == key and time.time() - _now["at"] < _KEEP:
            return _now["plays"]
        out: Future = Future()
        _now.update(key=key, at=time.time(), plays=out)
    if not key or not ytm:
        out.set_result(Counter())
        return out

    def run():
        try:
            out.set_result(Counter(_main({"artists": t.get("artists") or []}) for t in ytm.get_history()))
        except Exception as e:
            logger.warning("YouTube Music history: %s", e)
            out.set_result(Counter())
            with _lock:
                if _now["plays"] is out:
                    _now["at"] = time.time() - _KEEP + 300      # again in 5 minutes
    threading.Thread(target=run, daemon=True).start()
    return out


def favorites(local: Dict[str, int], plays: Future) -> Dict[str, int]:
    """Plays per artist. Waits for the account only as long as a listener would not notice."""
    try:
        total = Counter(plays.result(timeout=2))
    except Exception:
        total = Counter()
    for name, n in local.items():
        total[_main({"artist": name})] += n
    hidden.active()
    return {a: w for a, n in total.items() if a and (w := hidden.weight(a, n)) > 1}      # one play is not a habit


def rank(tracks: List[Dict[str, Any]], fav: Dict[str, int]) -> List[Dict[str, Any]]:
    """The mix with artists you play often moved forward. Only songs of the mix, so it stays close to the song; at most two in a row by one artist."""
    if not fav:
        return tracks
    top = max(fav.values())
    score = {id(t): (1 + (fav.get(_main(t), 0) / top) ** 0.5) / (i + 10) for i, t in enumerate(tracks)}
    left, out = sorted(tracks, key=lambda t: -score[id(t)]), []
    while left:
        last = [_main(t) for t in out[-2:]]
        i = next((i for i, t in enumerate(left) if len(last) < 2 or last[0] != last[1] or _main(t) != last[1]), 0)
        out.append(left.pop(i))
    return out
