"""Completes a well-timed lyrics source with what it leaves out: whole lines (often a spoken intro) and backing vocals."""
from __future__ import annotations

import re
from difflib import SequenceMatcher
from functools import lru_cache
from typing import Callable, Optional

DONORS = ("lrclib", "unison", "netease", "genius")   # sources that often have the missing parts; backing vocals in brackets
GAP = 2.5   # seconds without any line before another source is asked what is sung there
_CREDIT = re.compile(r"[:\uff1a\u266a]|\b(lyrics|written|composed|produced|arranged) by\b|\(\d{4}\)|contributors|you might also like|\d*embed$", re.I)
_PAREN = re.compile(r"[(\uff08]([^()\uff08\uff09]{1,120})[)\uff09]")
_NOTE = re.compile(r"^\W*(x\s?\d+|\d+\s?x|\d+|repeat|chorus|verse|bridge|intro|outro|hook|instrumental|inst|music|explicit|feat.*|prod.*)\W*$", re.I)


def _nz(t: str) -> str:
    return re.sub(r"[\W_]", "", t.lower())


@lru_cache(maxsize=20000)
def _sim(a: str, b: str) -> float:
    """Likeness 0..1; anything clearly under the .72 every caller asks for is 0, which skips the slow comparison."""
    if not a or not b:
        return 0
    if a == b:
        return 1
    if min(len(a), len(b)) >= 6 and (a in b or b in a):
        return .85
    m = SequenceMatcher(None, a, b, autojunk=False)
    return m.ratio() if m.real_quick_ratio() >= .7 and m.quick_ratio() >= .7 else 0


def enough(res: dict) -> bool:
    """Plain text has no times to attach to; a source with many backing lines is already complete."""
    bg = sum(1 for l in res["lines"] if l["bg"])
    return res["sync"] == "plain" or bg >= .1 * len(res["lines"])


def _gaps(res: dict) -> list[tuple[float, float]]:
    out, end = [], 0.0
    for l in sorted((l for l in res["lines"] if not l["bg"]), key=lambda l: l["start"]):
        if l["start"] - end >= GAP:
            out.append((end, l["start"]))
        end = max(end, l["end"])
    return out


def complete(res: dict) -> bool:
    return res["sync"] == "plain" or (enough(res) and not _gaps(res))


def _fill(res: dict, donor: dict) -> list[dict]:
    """Lines of a timed donor that are sung where `res` has nothing."""
    gaps = _gaps(res)
    if donor["sync"] == "plain" or not gaps:
        return []
    mains = [(l["start"], _nz(l["text"])) for l in res["lines"] if not l["bg"]]
    rows = [(l, _nz(_PAREN.sub(" ", l["text"]))) for l in donor["lines"]
            if not l["bg"] and not (l is donor["lines"][0] and " - " in l["text"])]   # some sources open with "Artist - Title"
    rows = [r for r in rows if r[1]]
    near = []   # time difference to the same line in `res`, None when it is not there
    for l, t in rows:
        d = [l["start"] - s for s, n in mains if abs(l["start"] - s) < 8 and _sim(n, t) >= .72]
        near.append(min(d, key=abs) if d else None)
    diffs = sorted(d for d in near if d is not None)
    if len(rows) < 4 or len(diffs) < .5 * len(rows):
        return []                              # another version or language
    shift, out = diffs[len(diffs) // 2], []
    for i, ((l, t), d) in enumerate(zip(rows, near)):
        if (d is not None and abs(d - shift) < 2) or _CREDIT.search(l["text"]) or _NOTE.match(l["text"]):
            continue
        s = max(0, l["start"] - shift)
        gap = next((g for g in gaps if g[0] - .3 <= s <= g[1] - .6), None)
        if gap:
            text = re.sub(r"\s+", " ", _PAREN.sub(" ", l["text"])).strip()
            e = min(gap[1], max(s + .6, min(l["end"] - shift, s + 8)))
            out.append({"start": round(s, 3), "end": round(e, 3), "text": text, "words": [], "bg": False})
    return out


def _fill_untimed(res: dict, donor: dict) -> list[dict]:
    """The same from plain text: lines written between two neighbouring lines of `res` go into the pause between them."""
    if donor["sync"] != "plain" or not _gaps(res):
        return []
    mains = sorted((l for l in res["lines"] if not l["bg"]), key=lambda l: l["start"])
    norm = [_nz(l["text"]) for l in mains]
    rows = [(re.sub(r"\s+", " ", _PAREN.sub(" ", l["text"])).strip(), _nz(_PAREN.sub(" ", l["text"]))) for l in donor["lines"]
            if not _CREDIT.search(l["text"]) and not _NOTE.match(l["text"])]
    rows = [r for r in rows if r[1]]
    out: list[dict] = []
    pos, hits, run = -1, 0, []                 # run = lines not found in `res` since the last match
    for text, t in rows:
        best = max(range(max(0, pos), min(len(mains), pos + 10)), key=lambda i: (_sim(norm[i], t), -abs(i - pos - 1)), default=None)
        if best is None or _sim(norm[best], t) < .72:
            run.append(text)
            continue
        a, b = (mains[best - 1]["end"] if best else 0), mains[best]["start"]
        if run and best == pos + 1 and b - a >= GAP:
            need = [max(.8, len(x) / (6 if re.search(r"[\u3040-\u9fff\uac00-\ud7af]", x) else 14)) for x in run]
            k = min(1.6, (b - a - .2) / sum(need))
            if k > .5:                         # shortcut: estimated times, right before the next known line; replace when a timed source has them
                s = b - .1 - k * sum(need)
                for x, n in zip(run, need):
                    out.append({"start": round(s, 3), "end": round(s + n * k, 3), "text": x, "words": [], "bg": False})
                    s += n * k
        run = []
        hits += 1
        pos = _span(norm, best, t)
    return out if len(rows) >= 4 and hits >= .6 * len(rows) else []


def _span(norm: list[str], i: int, text: str) -> int:
    """Last of our lines covered by a donor line that writes several of them as one."""
    size, last = len(norm[i]), i
    while norm[i] != text and last + 1 < len(norm) and norm[last + 1] in text and size + len(norm[last + 1]) <= 1.15 * len(text):
        last += 1
        size += len(norm[last])
    return last


def _rows(res: dict) -> list[tuple[float, str, list[tuple[float, str]]]]:
    """(start, main text, [(share of the main text sung before it, backing text)])"""
    out = []
    for l in res["lines"]:
        t = l["text"]
        if l["bg"]:
            out.append((l["start"], "", [(1, t.strip("() "))] if _nz(t) else []))
            continue
        main = _nz(_PAREN.sub(" ", t))
        got = [(len(_nz(_PAREN.sub(" ", t[:m.start()]))) / max(1, len(main)), m.group(1).strip()) for m in _PAREN.finditer(t)]
        out.append((l["start"], main, [g for g in got if _nz(g[1]) and not _NOTE.match(g[1])]))
    return out


def _collect(res: dict, donor: dict, script: Callable[[str], str], only: Optional[set] = None) -> list[dict]:
    """Backing vocals `res` lacks; `only` limits them to the lines with these start times."""
    rows = _rows(donor)
    if not any(r[2] for r in rows):
        return []
    mains = [l for l in res["lines"] if not l["bg"]]
    norm = [_nz(l["text"]) for l in mains]
    has_bg = {l.get("main") for l in res["lines"] if l["bg"]}
    mine = [(l["start"], _nz(l["text"])) for l in res["lines"] if l["bg"]]
    timed = donor["sync"] != "plain"
    pos, hits, total, foreign, last = -1, 0, 0, 0, None   # last = (row index, main index, row start)
    out: list[dict] = []
    for ri, (start, main, parens) in enumerate(rows):
        if main:
            total += 1
            cand = [i for i in range(len(mains)) if abs(mains[i]["start"] - start) < 8] if timed else range(max(0, pos), min(len(mains), pos + 10))
            best = max(cand, key=lambda i: (_sim(norm[i], main), -abs(mains[i]["start"] - start) if timed else -abs(i - pos - 1)), default=None)
            if best is None or _sim(norm[best], main) < .72:
                continue
            first, end = best, _span(norm, best, main)
            hits, pos, last = hits + 1, end, (ri, end, start)
        elif not last or ri - last[0] > 2:
            continue
        for share, text in parens:
            i = last[1]
            if main:                           # find the line of the span, and the place in it, where it is sung
                left = share * sum(len(norm[k]) for k in range(first, end + 1))
                i = first
                while i < end and left > len(norm[i]):
                    left -= len(norm[i])
                    i += 1
                share = min(1, left / max(1, len(norm[i])))
            m = mains[i]
            dur = (m["end"] - m["start"]) * (1 if m["words"] else .75)
            nxt = mains[i + 1]["start"] if i + 1 < len(mains) else m["end"] + 5
            if script(text) == "latin" and script(rows[ri][1]) not in ("latin", ""):
                foreign += 1
            t = _nz(text)
            if m["start"] in has_bg or (only is not None and m["start"] not in only) or (norm[i].count(t) > rows[last[0]][1].count(t)) or any(
                    _sim(norm[k], t) > .8 for k in (i - 1, i + 1) if 0 <= k < len(norm)):
                continue                       # this source already has it
            s = m["start"] + (dur * share if main else max(0, start - last[2]) if timed else dur)
            if any(abs(s - x) < 3 and _sim(t, y) > .8 for x, y in mine):
                continue                       # the same words, attached to a neighbouring line
            e = min(s + max(.6, min(3, .4 + .07 * len(text))), max(nxt, s) + 1.5)
            text = re.sub(r"\s*;\s*", ", ", text)
            if any(x["text"] == text and x["main"] == m["start"] for x in out):
                continue
            out.append({"start": round(s, 3), "end": round(e, 3), "text": text, "words": [], "bg": True, "main": m["start"]})
    # another version or language, or brackets that hold a translation of every line
    if total < 4 or hits < .6 * total or foreign > .5 * total:
        return []
    return out


def merge(res: dict, donors: dict[str, Optional[dict]], script: Callable[[str], str]) -> tuple[dict, str]:
    """Returns (completed result, comma separated donor ids) or (res, ""). Never changes `res`."""
    if res["sync"] == "plain":
        return res, ""
    ids = [p for p in DONORS if p in donors] + [p for p in donors if p not in DONORS]
    donors = {p: donors[p] for p in ids if donors[p] and donors[p] is not res}
    used: list[str] = []

    def add(pid: str, lines: list[dict]) -> None:
        nonlocal res
        if lines:
            res = {**res, "lines": sorted(res["lines"] + lines, key=lambda l: (l["start"], l["bg"]))}
            used.append(pid)

    had, full = {l["start"] for l in res["lines"]}, enough(res)
    for find in (_fill, _fill_untimed):
        found = {p: find(res, d) for p, d in donors.items()}
        pid = max(found, key=lambda p: len(found[p]), default="")
        add(pid, found.get(pid, []))
    # Every source marks other backing vocals: the richest goes first, the rest complete the lines it left empty.
    only = {l["start"] for l in res["lines"]} - had if full else None
    for pid in sorted(donors, key=lambda p: -len(_collect(res, donors[p], script, only))):
        add(pid, _collect(res, donors[pid], script, only))
    return res, ",".join(dict.fromkeys(used))
