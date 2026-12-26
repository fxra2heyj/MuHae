import os, sys, tempfile
os.environ["MUHAE_DATA"] = tempfile.mkdtemp()
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from muhae import lyrics_hub as h

IDS = ["local", "lrc-red", "lrclib", "genius"]  # syllable, syllable, line, plain


def res(sync, text="hello world"):
    return {"sync": sync, "lines": [{"text": text, "words": [], "start": 0, "end": 1, "bg": False}]}


def test_opts_clamped_and_defaults():
    assert h.opts_from(None) == h.OPT_DEF | {"dir": ""}
    o = h.opts_from({"to": 999, "total": -5, "ttl": 0, "max": 1e9, "strat": "x", "min": "word", "sync": "line", "cache": "no"})
    assert (o["to"], o["total"], o["ttl"], o["max"]) == (15, 4, 1, 3000)
    assert o["strat"] == "parallel" and o["min"] == "word" and o["sync"] == "line" and o["cache"] is True


def test_resolve_ids():
    assert h.resolve_ids(None)[0] == "local" and len(h.resolve_ids(None)) == len(h.PROVIDER_DEFS)
    assert h.resolve_ids([]) == []
    assert h.resolve_ids(["lrclib", "nope", "lrclib", "local"]) == ["lrclib", "local"]


def test_priority_breaks_ties_and_rank_wins():
    p = h.Picker(IDS, h.opts_from(None))
    assert p.offer(2, res("line")) and p.best[1] == 2
    assert p.offer(1, res("syllable")) and p.best[1] == 1      # higher sync rank beats priority
    assert not p.offer(3, res("plain"))
    assert p.offer(0, res("syllable")) and p.best[1] == 0      # same rank, earlier priority wins


def test_min_quality_threshold_drops_results():
    p = h.Picker(IDS, h.opts_from({"min": "line"}))
    assert not p.offer(3, res("plain")) and p.best is None
    p = h.Picker(IDS, h.opts_from({"min": "word"}))
    assert not p.offer(2, res("line")) and p.offer(1, res("syllable"))


def test_prefer_synced_off_is_pure_priority():
    p = h.Picker(IDS, h.opts_from({"prefer_synced": False}))
    p.offer(3, res("plain"))
    assert p.satisfied()
    assert p.offer(2, res("line")) and p.best[1] == 2           # earlier provider wins even if less synced
    assert not p.offer(3, res("syllable"))


def test_can_improve_respects_target_level():
    p = h.Picker(IDS, h.opts_from({"sync": "word"}))
    p.offer(2, res("line"))
    assert not p.satisfied() and p.can_improve({1})            # a syllable provider could still beat a line result
    p = h.Picker(IDS, h.opts_from({"sync": "line"}))
    p.offer(2, res("line"))
    assert p.satisfied() and not p.can_improve({3}) and p.can_improve({0})


def test_original_language_prefers_native_script():
    o = h.opts_from({"orig": True})
    p = h.Picker(IDS, o, h.script_of("\uc548\ub155 \ub178\ub798"))
    p.offer(0, res("syllable", "annyeong norae"))              # romanized copy
    assert p.offer(2, res("line", "\uc548\ub155 \ub178\ub798"))
    assert p.best[1] == 2


def test_opts_key_changes_only_for_selection_options():
    a, b = h.opts_from(None), h.opts_from({"to": 9, "ttl": 3})
    assert h.opts_key(a) == h.opts_key(b)
    assert h.opts_key(a) != h.opts_key(h.opts_from({"min": "line"}))


def test_health_record_roundtrip():
    h.health_put("lrclib", "ok", 120, "line", 40)
    h.health_put("lrclib", "error", 900, err="HTTP 403")
    s = h.health_snapshot()["lrclib"]
    assert s["status"] == "error" and s["err"] == "HTTP 403" and s["ok"] == 1 and s["fail"] == 1


if __name__ == "__main__":
    for k, v in list(globals().items()):
        if k.startswith("test_"):
            v()
    print("ok")
