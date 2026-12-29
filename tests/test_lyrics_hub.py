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


def ln(text, start, end, bg=False, words=()):
    return {"text": text, "start": start, "end": end, "bg": bg, "words": list(words)}


def test_ttml_backing_vocals_without_their_own_times_are_kept():
    out = h.parse_ttml('<tt xmlns:ttm="x"><body><div><p begin="1.0" end="3.0">Fix on me <span ttm:role="x-bg">(fix on)</span></p></div></body></tt>')
    assert [(l["text"], l["bg"]) for l in out] == [("Fix on me", False), ("fix on", True)] and out[1]["main"] == 1.0


def test_lyrics_plus_backing_syllables_become_their_own_line():
    syl = lambda t, x, bg=False: {"time": t, "duration": 100, "text": x, "isBackground": bg}
    out = h.conv_lines(h.T._parse_lyrics_plus({"lyrics": [{"time": 1000, "syllabus": [syl(1000, "sit "), syl(1100, "down"), syl(1300, "(hold ", True), syl(1400, "up)", True)]}]}), True)
    assert [(l["text"], l["bg"], l.get("main")) for l in out] == [("sit down", False, None), ("hold up", True, 1.0)]


def test_missing_backing_vocals_are_merged_from_another_source():
    texts = ["walking down the road", "running to the sea", "never looking back", "calling out your name", "until the morning comes"]
    best = {"sync": "word", "lines": [ln(t, i * 4, i * 4 + 3, words=[{}]) for i, t in enumerate(texts)]}
    donor = {"sync": "plain", "lines": [ln(t, 0, 0) for t in [texts[0], texts[1] + " (to the sea)", texts[2], "(oh, no)", texts[3], texts[4] + " (x2)"]]}
    out, pid = h.backing.merge(best, {"genius": donor}, h.script_of)
    assert pid == "genius" and [(l["text"], l["main"]) for l in out["lines"] if l["bg"]] == [("to the sea", 4), ("oh, no", 8)]
    assert len(best["lines"]) == 5
    other = {"sync": "plain", "lines": [ln(f"something else entirely {i} (hey)", 0, 0) for i in range(6)]}
    assert h.backing.merge(best, {"genius": other}, h.script_of) == (best, "")      # lyrics of another song


def test_missing_intro_lines_are_filled_from_another_source():
    texts = ["walking down the road", "running to the sea", "never looking back", "calling out your name", "until the morning comes"]
    best = {"sync": "word", "lines": [ln(t, 12 + i * 3, 15 + i * 3, words=[{}]) for i, t in enumerate(texts)]}
    donor = {"sync": "line", "lines": [ln("Artist - Title", 0, 0.6), ln("Lyrics by: someone", 0.6, 1.5), ln("spoken words first (hey)", 2.5, 6.5), ln("and then some more", 6.5, 12.5)]
             + [ln(t, 12.5 + i * 3, 15.5 + i * 3) for i, t in enumerate(texts)]}      # 0.5 s late against `best`
    out, pid = h.backing.merge(best, {"lrclib": donor}, h.script_of)
    assert pid == "lrclib"
    assert [(l["text"], l["start"], l["bg"]) for l in out["lines"][:3]] == [("spoken words first", 2.0, False), ("hey", 5.0, True), ("and then some more", 6.0, False)]
    assert len(out["lines"]) == 8 and h.backing.complete(out)
    plain = {"sync": "plain", "lines": [ln(t, 0, 0) for t in ["12 ContributorsSong Lyrics", "spoken words first"] + texts]}
    out, pid = h.backing.merge(best, {"genius": plain}, h.script_of)              # only untimed text has it: placed in the pause
    assert pid == "genius" and out["lines"][0]["text"] == "spoken words first" and 0 <= out["lines"][0]["start"] < out["lines"][0]["end"] <= 12


def test_backing_vocals_are_combined_from_all_sources():
    texts = ["walking down the road", "running to the sea", "never looking back", "calling out your name", "until the morning comes"]
    best = {"sync": "word", "lines": [ln(t, i * 4, i * 4 + 3, words=[{}]) for i, t in enumerate(texts)]}
    a = {"sync": "plain", "lines": [ln(t, 0, 0) for t in [texts[0] + " (hey)", texts[1] + " (ho)"] + texts[2:]]}
    b = {"sync": "line", "lines": [ln(t, i * 4, i * 4 + 4) for i, t in enumerate([texts[0] + " (hey hey)", texts[1], "never (shut up) looking back (come on)"] + texts[3:])]}
    out, pid = h.backing.merge(best, {"genius": a, "lrclib": b}, h.script_of)
    assert sorted(l["text"] for l in out["lines"] if l["bg"]) in (["come on", "hey hey", "ho", "shut up"], ["come on", "hey", "ho", "shut up"])
    assert set(pid.split(",")) == {"genius", "lrclib"}


def test_kanji_always_gets_its_reading():
    from muhae import engine as e
    line = lambda text, *words: {"start": 0, "end": 1, "text": text, "bg": False, "words": [{"text": w} for w in words]}
    res = {"sync": "syllable", "lines": [line("\u5922\u3092\u898b\u3066", "\u5922", "\u3092", "\u898b", "\u3066"), line("\u8f2a\u5efb\u8ee2\u751f", "\u8f2a\u5efb", "\u8ee2\u751f")]}
    a, b = h._payload(res, "bini")["lines"]
    assert [w["ruby"][0][1] for w in a["words"]] == ["yume", "wo", "mi", "te"]
    assert b["roman"] == "rinnetensei" and all(w["ruby"][0][1] for w in b["words"])                 # a line of only kanji
    assert e.ruby_words(["\u541b", "\u3068"], True)[0] == [["\u541b", "kimi"]]
    zh = {"sync": "line", "lines": [line("\u6211\u611b\u4f60 \u5929\u9577\u5730\u4e45")]}
    assert not h._payload(zh, "bini")["lines"][0].get("roman")                                     # Chinese stays as it is


def test_romaji_is_spelled_across_word_borders():
    from muhae import engine as e
    say = lambda t: e.romanize_text(t, True)["romaji"]
    assert say("\u3042\u3063\u3066") == "atte" and say("\u307e\u3063\u3061\u3083") == "matcha"                 # small tsu doubles the next consonant
    assert say("\u884c\u3063\u3061\u3083\u3063\u305f") == "itchatta"
    assert say("\u611b\u3057\u3066").startswith("aishi") and say("\u5922\u306f") == "yume wa"
    ruby = lambda *u: [x[0][1] for x in e.ruby_words(list(u), True)]
    assert ruby("\u3042", "\u3063", "\u3066") == ["a", "t", "te"] and ruby("\u65b0", "\u6642", "\u4ee3") == ["shin", "ji", "dai"]
    assert ruby("2", "\u4eba") == ["futa", "ri"]


def test_health_record_roundtrip():
    h.health_put("lrclib", "ok", 120, "line", 40)
    h.health_put("lrclib", "error", 900, err="HTTP 403")
    s = h.health_snapshot()["lrclib"]
    assert s["status"] == "error" and s["err"] == "HTTP 403" and s["ok"] == 1 and s["fail"] == 1


def test_refused_translation_is_not_repeated_line_by_line():
    asked, gtx, cache = [], h._gtx, h._tr_cache
    h._gtx, h._tr_cache = lambda texts, lang: asked.append(texts) or [], dict
    try:
        assert h.translate_lines(["\u3042%d" % i for i in range(90)], "en") == [""] * 90 and len(asked) == 1
    finally:
        h._gtx, h._tr_cache = gtx, cache


if __name__ == "__main__":
    for k, v in list(globals().items()):
        if k.startswith("test_"):
            v()
    print("ok")
