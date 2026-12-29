"""Adds the backing vocals that a well-timed lyrics source leaves out, taken from the "(...)" parts of another source."""
from __future__ import annotations

import re
from difflib import SequenceMatcher
from typing import Callable, Optional

DONORS = ("lrclib", "netease", "genius")   # sources that usually write backing vocals in brackets
_PAREN = re.compile(r"[(\uff08]([^()\uff08\uff09]{1,120})[)\uff09]")
_NOTE = re.compile(r"^\W*(x\s?\d+|\d+\s?x|\d+|repeat|chorus|verse|bridge|intro|outro|hook|instrumental|inst|music|explicit|feat.*|prod.*)\W*$", re.I)


def _nz(t: str) -> str:
    return re.sub(r"[\W_]", "", t.lower())


def _sim(a: str, b: str) -> float:
    if not a or not b:
        return 0
    if a == b:
        return 1
    if min(len(a), len(b)) >= 6 and (a in b or b in a):
        return .85
    return SequenceMatcher(None, a, b, autojunk=False).ratio()


def enough(res: dict) -> bool:
    """Plain text has no times to attach to; a source with many backing lines is already complete."""
    bg = sum(1 for l in res["lines"] if l["bg"])
    return res["sync"] == "plain" or bg >= .1 * len(res["lines"])


def _rows(res: dict) -> list[tuple[float, str, list[tuple[float, str]]]]:
    """(start, main text, [(share of the main text sung before it, backing text)])"""
    out = []
    for l in res["lines"]:
        t = l["text"]
        main = _nz(_PAREN.sub(" ", t))
        got = [(len(_nz(_PAREN.sub(" ", t[:m.start()]))) / max(1, len(main)), m.group(1).strip()) for m in _PAREN.finditer(t)]
        out.append((l["start"], main, [g for g in got if _nz(g[1]) and not _NOTE.match(g[1])]))
    return out


def _collect(res: dict, donor: dict, script: Callable[[str], str]) -> list[dict]:
    rows = _rows(donor)
    if not any(r[2] for r in rows):
        return []
    mains = [l for l in res["lines"] if not l["bg"]]
    norm = [_nz(l["text"]) for l in mains]
    has_bg = {l.get("main") for l in res["lines"] if l["bg"]}
    timed = donor["sync"] != "plain"
    pos, hits, total, foreign, last = -1, 0, 0, 0, None   # last = (row index, main index, row start)
    out: list[dict] = []
    for ri, (start, main, parens) in enumerate(rows):
        if main:
            total += 1
            cand = [i for i in range(len(mains)) if abs(mains[i]["start"] - start) < 8] if timed else range(max(0, pos), min(len(mains), pos + 10))
            best = max(cand, key=lambda i: (_sim(norm[i], main), -abs(i - pos - 1)), default=None)
            if best is None or _sim(norm[best], main) < .72:
                continue
            while best + 1 < len(mains) and len(norm[best + 1]) >= 6 and norm[best + 1] != main and norm[best] != main and norm[best + 1] in main:
                best += 1                      # the donor writes several of our lines as one
            hits, pos, last = hits + 1, best, (ri, best, start)
        elif not last or ri - last[0] > 2:
            continue
        i = last[1]
        m = mains[i]
        dur = (m["end"] - m["start"]) * (1 if m["words"] else .75)
        nxt = mains[i + 1]["start"] if i + 1 < len(mains) else m["end"] + 5
        for share, text in parens:
            if script(text) == "latin" and script(rows[ri][1]) not in ("latin", ""):
                foreign += 1
            t = _nz(text)
            if m["start"] in has_bg or (norm[i].count(t) > rows[last[0]][1].count(t)) or any(
                    _sim(norm[k], t) > .8 for k in (i - 1, i + 1) if 0 <= k < len(norm)):
                continue                       # this source already has it
            s = m["start"] + (dur * share if main else max(0, start - last[2]) if timed else dur)
            e = min(s + max(.6, min(3, .4 + .07 * len(text))), max(nxt, s) + 1.5)
            text = re.sub(r"\s*;\s*", ", ", text)
            if any(x["text"] == text and x["main"] == m["start"] for x in out):
                continue
            out.append({"start": round(s, 3), "end": round(e, 3), "text": text, "words": [], "bg": True, "main": m["start"]})
    # another version or language, or brackets that hold a translation of every line
    if total < 4 or hits < .6 * total or foreign > .5 * total:
        return []
    return out


def merge(res: dict, donors: dict[str, Optional[dict]], script: Callable[[str], str]) -> tuple[dict, Optional[str]]:
    """Returns (result with the missing backing vocals, donor id) or (res, None). Never changes `res`."""
    if enough(res):
        return res, None
    found = {pid: _collect(res, donors[pid], script) for pid in DONORS if donors.get(pid) and donors[pid] is not res}
    pid = max(found, key=lambda p: len(found[p]), default=None)
    if not pid or not found[pid]:
        return res, None
    lines = sorted(res["lines"] + found[pid], key=lambda l: (l["start"], l["bg"]))
    return {**res, "lines": lines}, pid
