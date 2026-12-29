(function () {
  'use strict';
  const MH = window.MH, a = document.getElementById('audio');
  const wrap = MH.$('#lyWrap'), box = MH.$('#lyBox'), modeBtn = MH.$('#lyMode');
  // Romanization / translation only make sense next to non-Latin text; Latin lines never repeat themselves.
  const NONLATIN = /(?!\p{Script=Latin})\p{L}/u;
  const roman_of = (l) => (l.roman && NONLATIN.test(l.text) && l.roman.trim().toLowerCase() !== l.text.trim().toLowerCase() ? l.roman : '');
  const tr_of = (l) => (l.tr && l.tr.trim().toLowerCase() !== l.text.trim().toLowerCase() ? l.tr : '');
  const RANK = { syllable: 4, word: 3, line: 2, plain: 1 };
  const L = MH.lyrics = { id: null, items: [], sync: 'plain', hasRoman: false, hasTr: false, status: 'idle', source: '' };
  const S = MH.settings, root = document.documentElement;
  const cache = new Map();          // key -> { p: Promise<result>, r: result|null, t: ms }
  let seq = 0, visible = false, last = 0, userUntil = 0, curScroll = 0, snap = true;
  let est = 0, idx = -1, win = [], els = [], builtKey = '', dirty = true, prefetched = '', upTimer = 0;
  let off = 0, only = false, pillOn = false, freeOn = false, busy = '';       // timing offset (s) of this track, lyrics-only mode, source switching
  const fsEl = document.getElementById('fs');
  const pickOf = (id) => (MH.store.get('lyPick', {}))[id] || '';
  const setPick = (id, pid) => { const m = MH.store.get('lyPick', {}); if (pid) m[id] = pid; else delete m[id]; const k = Object.keys(m); k.slice(0, Math.max(0, k.length - 300)).forEach((x) => delete m[x]); MH.store.set('lyPick', m); };
  const offOf = (id) => (L.cfg('offMem') ? (MH.store.get('lyOffs', {}))[id] || 0 : 0);
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const ALIGNS = ['left', 'center'];

  // ---------- provider settings ----------
  // Extra lyrics options live in S.lyx (clamped on read). [default] = boolean/string, [default, min, max] = number, [default, [allowed]] = choice.
  const LX = { sync: ['word', ['syllable', 'word', 'line', 'any']], strat: ['parallel', ['parallel', 'sequential']], min: ['any', ['any', 'line', 'word']],
    to: [4, 1.5, 15], total: [12, 4, 30], orig: [false], inst: [false], credit: [false], pre: [1, 1, 3], cache: [true], ttl: [7, 1, 90], cmax: [600, 50, 3000], dir: [''],
    sp: [9, 0, 24], scale: [100, 90, 120], blur: [0.9, 0, 2.5], dim: [52, 20, 80], wipe: ['fill', ['fill', 'glow', 'none']], speed: [100, 50, 200],
    showSrc: [true], offG: [0, -5, 5], offMem: [true], lift: [true], autoTr: [false],
    style: ['classic', ['classic', 'poster', 'kinetic', 'story', 'hand', 'type', 'karaoke', 'neon', 'chat']] };
  const ANCHOR = { poster: 0.46, kinetic: 0.46, karaoke: 0.5, chat: 0.64 };   // where the current line rests, as a share of the view height (0.38 elsewhere)
  L.LX = LX;
  L.cfg = (k) => {
    const d = LX[k], v = (S.lyx || {})[k];
    if (d.length === 1) return typeof v === typeof d[0] ? v : d[0];
    if (Array.isArray(d[1])) return d[1].includes(v) ? v : d[0];
    return typeof v === 'number' && isFinite(v) ? Math.max(d[1], Math.min(d[2], v)) : d[0];
  };
  L.setCfg = (k, v) => { S.lyx = Object.assign({}, S.lyx, { [k]: v }); MH.saveSettings(); };
  // What the backend needs to pick a winner; the same object goes into every lookup and prefetch so cache keys match.
  L.opts = () => ({ strat: L.cfg('strat'), to: L.cfg('to'), total: L.cfg('total'), min: L.cfg('min'), sync: L.cfg('sync'), prefer_synced: S.lyPrefer !== false,
    orig: L.cfg('orig'), cache: L.cfg('cache'), ttl: L.cfg('ttl'), max: L.cfg('cmax'), dir: L.cfg('dir') });
  // null = every provider in default order, [] = none enabled. Old settings (lyOrder/lyOff) keep working; unknown ids are dropped.
  const provList = () => {
    const off = S.lyOff || [], ord = Array.isArray(S.lyOrder) ? S.lyOrder : [];
    if (!ord.length && !off.length) return null;
    const ids = L.provs ? ordered().map((p) => p.id) : ord;
    return ids.filter((id) => !off.includes(id));
  };
  const cacheKey = (id) => id + '|' + (pickOf(id) || (provList() || ['auto']).join(',')) + '|' + JSON.stringify(L.opts()) + (L.cfg('inst') ? 'i' : '') + (L.cfg('credit') ? 'c' : '');
  const lite = () => root.dataset.fx === 'lite';

  // ---------- normalize payloads (new contract and the legacy shape) ----------
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  function mkWords(ws, s, e) {
    return (ws || []).map((w) => ({ s: num(w.start, s), e: num(w.end, e), t: w.text || '', pw: !!w.part_of_word, rb: w.ruby || null })).filter((w) => w.t !== '');
  }
  function mkItem(l, i) {
    const s = num(l.start, 0), words = mkWords(l.words, s, num(l.end, s + 3));
    const text = l.text || words.map((w) => w.t + (w.pw ? '' : ' ')).join('').trim();
    let e = num(l.end, 0); if (words.length) e = Math.max(e, words[words.length - 1].e);
    const bgs = Array.isArray(l.bg) ? l.bg.map((b) => mkItem(b, i)) : [];
    return { type: 'line', s, e, text, words, roman: l.roman || l.romaji || '', tr: l.translation || '', bgLine: l.bg === true, main: num(l.main, -1), bgs, agent: l.agent || '', rb: l.ruby || null };
  }
  const CREDIT = /^\s*[\[(]?\s*(lyrics?|words?|music|composed?|composer|written|writer|arrang\w*|produc\w*|mix(?:ed|ing)?|master(?:ed|ing)?|translat\w*|synced?|lrc|作词|作曲|编曲|作詞|編曲|歌詞|가사|작사|작곡|편곡|詞|曲)\s*(by|:|：|-)/i;
  const INSTR = /^[\s\[(（♪♫*~-]*(instrumental|inst\.?|interlude|intro|outro|solo|music|纯音乐[^\n]*|間奏|간주|♪+)?[\s\])）♪♫*~-]*$/i;
  const keepLine = (t) => !(L.cfg('credit') && CREDIT.test(t)) && !(L.cfg('inst') && INSTR.test(t));
  // Backing vocals belong to the line they are sung with: shown right under (or above) it and lit together with it.
  function attachBacking(lines) {
    const mains = lines.filter((l) => !l.bgLine), by = new Map(mains.map((l) => [l.s, l]));
    const alone = lines.filter((b) => {
      if (!b.bgLine) return false;
      const m = by.get(b.main); if (!m) return true;
      m.bgs.push(b); return false;
    });
    mains.forEach((m) => {
      if (!m.bgs.length) return;
      m.bgs.sort((x, y) => x.s - y.s); m.bgs.forEach((b) => { b.pre = b.s < m.s - 0.05; });
      m.s = Math.min(m.s, m.bgs[0].s); m.e = Math.max(m.e, ...m.bgs.map((b) => b.e));
    });
    return mains.concat(alone);
  }
  function normalize(j) {
    if (!j || j.success === false) return { status: 'none', items: [] };
    let lines = [], sync = 'plain', roman = false, tr = false;
    if (Array.isArray(j.lines) && j.lines.length) {
      sync = j.sync || 'line';
      lines = j.lines.map(mkItem).filter((l) => l.text || l.words.length);
      if (sync !== 'plain') lines = attachBacking(lines);
    } else if (j.lyrics && j.lyrics.found) {
      const d = j.lyrics;
      if (d.synced) { sync = 'line'; lines = d.lines.map((x) => ({ type: 'line', s: x.time, e: 0, text: x.text, words: [], roman: x.romaji || '', tr: '', bgs: [] })); }
      else lines = ((d.plain_lines && d.plain_lines.length ? d.plain_lines : d.lines) || []).map((x) => (typeof x === 'string' ? { type: 'line', text: x, words: [], bgs: [], roman: '' } : { type: 'line', text: x.text, words: [], bgs: [], roman: x.romaji || '' }));
    }
    lines = lines.filter((l) => keepLine((l.text || '').trim()));
    if (!lines.length) return { status: 'none', items: [] };
    if (sync === 'plain') return { status: 'ok', sync, items: lines, roman: lines.some((l) => roman_of(l)), tr: false, source: j.source || '' };
    lines.sort((x, y) => x.s - y.s);
    lines.forEach((l, i) => { if (!l.e || l.e <= l.s) l.e = i + 1 < lines.length ? Math.max(l.s + 0.5, Math.min(lines[i + 1].s, l.s + 8)) : l.s + 5; });
    roman = lines.some((l) => roman_of(l) || l.bgs.some(roman_of)); tr = lines.some((l) => l.tr);
    // Apple-style instrumental gaps (> 4 s) become their own timed item.
    const items = [], mk = (s, e) => ({ type: 'gap', s, e });
    if (lines[0].s > 4) items.push(mk(0.5, lines[0].s - 0.3));
    lines.forEach((l, i) => { items.push(l); const nx = lines[i + 1]; if (nx && nx.s - l.e > 4) items.push(mk(l.e + 0.3, nx.s - 0.3)); });
    return { status: 'ok', sync, items, roman, tr, source: j.source || '', pending: !!j.bg_pending, bgFrom: j.bg_source || '' };
  }

  // ---------- fetching + cache ----------
  async function fetchRaw(track, full) {
    const pick = pickOf(track.id);
    const offl = pick ? null : await MH.offline.lyrics(track.id).catch(() => null);
    if (offl) return offl;
    const body = { title: track.title, artist: track.artist, duration: Math.round(track.duration || 0), id: track.id, prefer_synced: S.lyPrefer !== false, opts: L.opts(), full: !!full };
    if (!pick && L.provs === null) await L.loadProviders();
    const pv = pick ? [pick] : provList(); if (pv) body.providers = pv;
    if (pv && !pv.length) return null;                       // every provider switched off
    return MH.api('/api/muhae/lyrics', body).catch(() => null);
  }
  function request(track, force, full) {
    const k = cacheKey(track.id); let c = cache.get(k);
    if (c && !force && L.cfg('cache')) return c;
    c = { r: null, t: Date.now() };
    c.p = fetchRaw(track, full).then((j) => { c.r = normalize(j); return c.r; });
    c.p.catch(() => { cache.delete(k); });
    cache.set(k, c);
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    return c;
  }

  function apply(r) {
    L.status = r.status; L.sync = r.sync || 'plain'; L.items = r.items; L.hasRoman = !!r.roman; L.trLang = (r.items && r.items.trLang) || ''; L.hasTr = !!r.tr || !!L.trLang; L.source = r.source || ''; L.bgFrom = r.bgFrom || '';
    dirty = true; if (visible) render();
    if (r.status === 'ok' && S.lyTr && !L.hasTr && L.cfg('autoTr')) setTimeout(() => translate(), 0);
  }

  // The lines are shown at once; lines and backing vocals found in a slower source slide in when they arrive.
  async function addBacking(track, my, r) {
    const n = await request(track, true, true).p.catch(() => null);
    if (my !== seq || L.items !== r.items || !n || n.status !== 'ok' || n.source !== r.source || !n.bgFrom) return;
    const byText = new Map(); r.items.forEach((x) => { if (x.type === 'line' && x.tr) byText.set(x.text, x.tr); });
    n.items.forEach((x) => { if (x.type !== 'line') return; if (!x.tr) x.tr = byText.get(x.text) || ''; });
    n.items.trLang = r.items.trLang;
    const had = new Set(); r.items.forEach((x) => { if (x.type !== 'line') return; had.add(x.text); (x.bgs || []).forEach((b) => had.add(x.text + '|' + b.text)); });
    grow = (el, i) => { const it = L.items[i]; if (!had.has(it.text)) return [...el.children]; return [...el.querySelectorAll('.ly-bg')].filter((_, k) => !had.has(it.text + '|' + it.bgs[k].text)); };
    apply(n); grow = null;
    if (n.items.trLang && S.lyTr) translate();
  }

  async function start(track, force) {
    const my = ++seq; clearTimeout(upTimer);
    L.id = track.id; L.items = []; L.status = 'loading'; L.sync = 'plain'; off = offOf(track.id); busy = ''; dirty = true; if (visible) render();
    const c = request(track, force);
    const r = c.r || await c.p.catch(() => ({ status: 'none', items: [] }));
    if (my !== seq) return;                                  // stale response
    apply(r);
    if (r.pending) addBacking(track, my, r);
    // The backend may upgrade a line-synced result to syllable later; keep it for the next open, never swap mid-song.
    if (r.status === 'ok' && (r.sync === 'line' || r.sync === 'plain') && !force) {
      upTimer = setTimeout(async () => {
        const n = await request(track, true).p.catch(() => null);
        if (n && n.status === 'ok' && RANK[n.sync] > RANK[r.sync]) L.upgrade = { id: track.id, r: n };
      }, 20000);
    }
  }

  // ---------- rendering ----------
  // one column per syllable: the original characters with their reading underneath
  const rubyHtml = (rb) => rb.map(([o, r]) => (r ? `<span class="ly-u">${MH.esc(o)}<small>${MH.esc(r)}</small></span>` : MH.esc(o))).join('');
  const colHtml = (rb) => rb.map(([o, r]) => (r || !o.trim() ? rubyHtml([[o, r]]) : `<span class="ly-u">${MH.esc(o.trimEnd())}</span>${/\s$/.test(o) ? ' ' : ''}`)).join('');   // inside a timed word every piece is a column
  const wordHtml = (words, ruby) => {
    let h = '', open = false;
    words.forEach((w, i) => {
      if (!open) { h += '<span class="ly-g">'; open = true; }
      h += `<span class="ly-w">${ruby && w.rb && w.rb.length ? (L.cfg('style') === 'classic' ? rubyHtml : colHtml)(w.rb).replace(/\s+$/, '') : MH.esc(w.t.replace(/\s+$/, ''))}</span>`;
      const sp = /\s$/.test(w.t) || (!w.pw && i < words.length - 1);
      if (!w.pw) { h += '</span>'; open = false; if (sp) h += ' '; }
    });
    return h + (open ? '</span>' : '');
  };
  // Timed pieces of a line. A styled line without word timing still enters word by word: a quick cascade at its start, not a guess at the singing.
  const cutter = new Intl.Segmenter(undefined, { granularity: 'word' });
  function parts(l) {
    const rm = roman_of(l), useRom = S.lyMode === 'romaji' && !!rm;
    if (l.words.length && !useRom) return l.words;
    if (L.cfg('style') === 'classic' || L.sync === 'plain' || (S.lyMode === 'both' && rm && l.rb && l.rb.length)) return null;
    const text = useRom ? rm : l.text, ts = /\s/.test(text.trim()) ? text.trim().split(/\s+/) : [...cutter.segment(text)].map((x) => x.segment);
    const step = Math.min(0.07, (l.e - l.s) / 2 / ts.length), joined = !/\s/.test(text.trim());
    return ts.map((t, i) => ({ s: l.s + i * step, e: l.s + i * step + 0.3, t, pw: joined && i < ts.length - 1, rb: null }));
  }
  function bodyHtml(l, rom) {
    const mode = S.lyMode, rm = roman_of(l), useRom = mode === 'romaji' && !!rm;
    const timed = L.sync !== 'plain';
    const ruby = mode === 'both' && !!rm && (l.words.length ? l.words.some((w) => w.rb && w.rb.length) : !!(l.rb && l.rb.length));
    const ps = parts(l);
    let main;
    if (!ps) { const x = ruby ? rubyHtml(l.rb) : MH.esc(useRom ? rm : l.text); main = timed ? `<span class="ly-w ly-ln">${x}</span>` : x; }
    else main = wordHtml(ps, ruby);
    let h = `<div class="ly-m">${main}</div>`;
    if (mode === 'both' && rm && !ruby) h += `<div class="ly-r">${MH.esc(rm)}</div>`;
    if (S.lyTr && tr_of(l)) h += `<div class="ly-tr">${MH.esc(tr_of(l))}</div>`;
    return h;
  }
  const lineHtml = (it) => {
    if (it.type === 'gap') return '<i></i><i></i><i></i>';
    const bg = (pre) => (it.bgs || []).filter((b) => !!b.pre === pre).map((b) => `<div class="ly-bg${pre ? ' pre' : ''}">${bodyHtml(b)}</div>`).join('');
    return bg(true) + bodyHtml(it) + bg(false);
  };
  const duo = (it) => !!it.agent && it.agent !== lead;         // sung by someone other than the first singer
  const dirOf = (it) => (RTL.test(it.text) ? 'rtl' : 'auto');
  const itemHtml = (it, i) => (it.type === 'gap' ? `<div class="ly-gap" data-i="${i}">${inner[i]}</div>`
    : `<div class="ly-line${it.bgLine ? ' bgl' : ''}${duo(it) ? ' duo' : ''}" data-i="${i}"${L.sync !== 'plain' ? ` data-t="${it.s}"` : ''} dir="${dirOf(it)}">${inner[i]}</div>`);
  // The word elements of a line and their times; progress already painted on them is kept.
  function collect(it, el) {
    const flat = []; (function walk(x) { if (x.type !== 'line') return; const b = x.bgs || []; b.filter((y) => y.pre).forEach(walk); const ps = parts(x); if (ps) ps.forEach((w) => flat.push(w)); else flat.push({ s: x.s, e: x.e }); b.filter((y) => !y.pre).forEach(walk); })(it);
    it.refs = [...el.querySelectorAll('.ly-w')].map((w, n) => { const v = w.style.getPropertyValue('--p'); return { el: w, s: (flat[n] || it).s, e: (flat[n] || it).e, p: v === '' ? -1 : +v, act: w.classList.contains('act'), sg: w.classList.contains('sung') }; });
    it.dots = it.type === 'gap' ? [...el.children] : null;
  }

  function render(folded) {
    L.applyDisplay(wrap, box);
    modeBtn.hidden = !L.hasRoman || L.status !== 'ok'; modeBtn.classList.toggle('on', S.lyMode !== 'orig'); modeBtn.setAttribute('aria-pressed', String(S.lyMode !== 'orig')); name(modeBtn, 'Romanized: ' + (S.lyMode === 'orig' ? 'off' : S.lyMode === 'both' ? 'on, under the lyrics' : 'only romanized lyrics'));
    tools();
    // Romanization, translation and late backing vocals open and close under their line instead of popping in.
    const now2 = { id: L.id, ok: L.status === 'ok', sync: L.sync, items: L.items, both: S.lyMode === 'both', tr: !!S.lyTr }, was = shown;
    const same = visible && was.ok && now2.ok && was.id === now2.id, soft = same && !MH.lite() && !calm.matches;
    const shut = soft && was.items === L.items ? [was.both && !now2.both && ROM, was.tr && !now2.tr && TRN].filter(Boolean) : [];
    folding.forEach((an, sel) => {                            // switched back on while closing: open again from where it is
      if (shut.includes(sel)) return;
      an.forEach((x) => { x.onfinish = () => x.cancel(); x.reverse(); }); folding.delete(sel); lock(FOLD);
    });
    if (!folded) {
      shut.forEach((sel) => {
        if (folding.has(sel)) return;
        const an = fold(near((el) => [...el.querySelectorAll(sel)]), true);
        if (an.length) { folding.set(sel, an); clearTimeout(foldTimer); foldTimer = setTimeout(() => render(true), FOLD); }
      });
      if (folding.size) return;                               // built when the closing has played
    }
    clearTimeout(foldTimer); folding.clear();
    const key = [L.id, L.status, L.sync, S.lyMode, !!S.lyTr, L.items.length, L.source, busy, L.trLang, L.cfg('style')].join('|');
    if (key === builtKey && !dirty) return;
    shown = now2;
    const pinned = same && idx >= 0 && !!els[idx] && els[idx] === geoEl, topWas = wrap.scrollTop, prev = inner;
    const sel = soft ? [was.both !== now2.both && ROM, (was.tr !== now2.tr || trNew) && TRN].filter(Boolean).join(', ') : '';
    builtKey = key; dirty = false; trNew = false;
    lead = (L.items.find((x) => x.agent) || {}).agent || '';
    inner = now2.ok ? L.items.map(lineHtml) : [];
    const foot = now2.ok ? footHtml() : '';
    if (same && was.sync === L.sync && els.length === L.items.length && L.items.every((it, i) => els[i].classList.contains('ly-gap') === (it.type === 'gap'))) {
      // Same lines: only what changed inside them is replaced, so nothing on screen starts over.
      L.items.forEach((it, i) => {
        const el = els[i];
        if (inner[i] !== prev[i]) el.innerHTML = inner[i];
        if (it.type !== 'gap') { el.classList.toggle('bgl', !!it.bgLine); el.classList.toggle('duo', duo(it)); el.dir = dirOf(it); if (L.sync !== 'plain') el.dataset.t = it.s; }
        collect(it, el);
      });
      if (foot !== footBuilt) { const f = MH.$('.ly-foot', box); if (f) f.remove(); box.insertAdjacentHTML('beforeend', foot); }
      paint(est, false); L.fit(box); paint(est, true);        // words first, before the second call reads the layout: new words must not animate from zero
    } else {
      if (same) still();
      box.classList.toggle('plain', now2.ok && L.sync === 'plain');
      if (L.status === 'loading') box.innerHTML = '<div class="ly-skel"><i></i><i></i><i></i><i></i><i></i></div>';
      else if (!now2.ok) box.innerHTML = emptyHtml();
      else box.innerHTML = L.items.map(itemHtml).join('') + foot;
      els = MH.$$('.ly-line, .ly-gap', box);
      L.items.forEach((it, i) => { if (els[i]) collect(it, els[i]); });
      idx = -2; win = []; snap = !same; est = a.currentTime || 0; paint(est, true); L.fit(box); paint(est, true);
    }
    footBuilt = foot;
    if (!visible) return;
    setY = -1;
    if (!same) { wrap.scrollTop = 0; return; }
    if (sel || grow) fold(near((el, i) => [...(sel ? el.querySelectorAll(sel) : []), ...(grow ? grow(el, i) : [])]), false);
    curScroll = topWas;
    if (pinned && idx >= 0 && els[idx]) { geoEl = els[idx]; follow(); geoY = centerY(geoEl); geoUntil = performance.now() + 900; }   // lines above changed height: keep the page still
    wrap.scrollTop = curScroll;
  }
  const FOLD = 340, ROM = '.ly-r, .ly-u small', TRN = '.ly-tr', calm = matchMedia('(prefers-reduced-motion: reduce)');
  const folding = new Map();                                  // part being closed -> its animations
  let lead = '', fitW = 0;
  let shown = {}, inner = [], footBuilt = '', foldTimer = 0, lockUntil = 0, grow = null, trNew = false;
  const still = () => { box.classList.add('snap'); requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('snap'))); };   // no transitions for one frame
  // Only lines around the visible part move; the rest change at once off screen.
  function near(pick) {
    const v = wrap.getBoundingClientRect(), out = [];
    els.forEach((el, i) => { const r = el.getBoundingClientRect(); if (el.classList.contains('ly-line') && r.bottom > v.top - 200 && r.top < v.bottom + 200) out.push(...pick(el, i)); });
    return out;
  }
  function fold(list, shut) {
    if (!list.length) return [];
    const m = list.map((el) => { const c = getComputedStyle(el); return { el, o: c.opacity, h: el.offsetHeight + 'px', w: el.offsetWidth + 'px', mt: c.marginTop, mb: c.marginBottom, sm: el.tagName === 'SMALL' }; });
    lock(shut ? FOLD : 460);
    return m.map(({ el, o, h, w, mt, mb, sm }) => {
      const a0 = Object.assign({ height: '0px', opacity: 0, marginTop: '0px', marginBottom: '0px', overflow: 'hidden' }, sm ? { width: '0px' } : {});
      const a1 = Object.assign({ height: h, opacity: o, marginTop: mt, marginBottom: mb, overflow: 'hidden' }, sm ? { width: w } : {});
      return el.animate(shut ? [a1, a0] : [a0, a1], { duration: shut ? FOLD : 460, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: shut ? 'forwards' : 'none' });
    });
  }

  // ---------- per-frame engine ----------
  function indexAt(t) {
    let lo = 0, hi = L.items.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (L.items[m].s <= t) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  const clearLine = (i) => {
    const it = L.items[i]; if (!it || !it.refs) return;
    it.refs.forEach((w) => { if (w.p !== -1) { w.el.style.removeProperty('--p'); w.p = -1; } if (w.act) { w.el.classList.remove('act'); w.act = false; } if (w.sg) { w.el.classList.remove('sung'); w.sg = false; } });
    if (it.dots) els[i].style.removeProperty('--p');
  };

  function paint(t, force) {
    t -= off + L.cfg('offG');
    const n = L.items.length; if (!n || L.sync === 'plain' || els.length !== n) return;
    const ni = indexAt(t + 0.12);
    if (ni !== idx || force) {
      const near = [];
      for (let i = Math.max(0, ni - 2); i <= Math.min(n - 1, ni + 1); i++) near.push(i);
      win.forEach((i) => { if (!near.includes(i)) clearLine(i); });
      win = near; idx = ni;
      const cur = els[Math.max(0, ni)], mid = cur.offsetTop, view = wrap.clientHeight * 1.2, tops = els.map((el) => el.offsetTop);
      els.forEach((el, i) => {
        const d = ni < 0 ? Math.min(i, 6) : Math.min(Math.abs(i - ni), 6);
        el.style.setProperty('--d', d);
        el.classList.toggle('past', ni >= 0 && i < ni);
        el.classList.toggle('on', i === ni);
        el.classList.toggle('far', Math.abs(i - ni) > 12 || (Math.abs(i - ni) > 3 && Math.abs(tops[i] - mid) > view));   // lines off screen are not painted (150 blurred layers are costly); shown again while the user scrolls
      });
    }
    win.forEach((i) => {
      const it = L.items[i], el = els[i];
      if (it.type === 'gap') {
        const on = t >= it.s && t < it.e; el.classList.toggle('on', on);
        if (on) el.style.setProperty('--p', Math.round(((t - it.s) / Math.max(0.1, it.e - it.s)) * 1000) / 1000);
        return;
      }
      const on = i === idx || (t >= it.s && t < it.e);
      if (el.classList.contains('on') !== on) { el.classList.toggle('on', on); el.classList.toggle('past', !on && i < idx); geoUntil = performance.now() + 900; }
      const lt = lite();
      it.refs.forEach((w) => {
        let p = (t - w.s) / Math.max(0.05, w.e - w.s); p = p < 0 ? 0 : p > 1 ? 1 : p;
        if (lt) p = t >= w.s ? 1 : 0;
        p = Math.round(p * 500) / 500;
        if (p !== w.p) { w.p = p; w.el.style.setProperty('--p', p); }
        const act = t >= w.s && t < w.e && !lt;
        if (act !== w.act) { w.act = act; w.el.classList.toggle('act', act); }
        const sg = t >= w.s; if (sg !== w.sg) { w.sg = sg; w.el.classList.toggle('sung', sg); }   // sung: styles start a word's entrance from this class
      });
    });
  }

  let geoEl = null, geoUntil = 0, geoY = 0, geoT = 0, setY = -1, pinRaf = 0;
  // During a fold the page moves with the current line, so its text stays put. On every screen frame: the shared loop may run slower than the fold.
  function follow() { const top = geoEl.offsetTop; curScroll += top - geoT; geoT = top; }
  function pin(now) {
    pinRaf = 0; if (!visible || now >= lockUntil) return;
    if (geoEl && geoEl === els[idx] && now >= userUntil) { follow(); wrap.scrollTop = curScroll; setY = curScroll; }
    pinRaf = requestAnimationFrame(pin);
  }
  function lock(ms) { lockUntil = performance.now() + ms + 60; if (!pinRaf) pinRaf = requestAnimationFrame(pin); }   // the current line keeps its place while its neighbours open
  const centerY = (el) => Math.max(0, el.offsetTop + el.offsetHeight / 2 - wrap.clientHeight * (ANCHOR[L.cfg('style')] || 0.38));
  const reread = new ResizeObserver(() => { if (visible && wrap.clientWidth !== fitW) { fitW = wrap.clientWidth; L.fit(box); } geoUntil = performance.now() + 900; }); reread.observe(box); reread.observe(wrap);
  // Frames come from the shared MH.frame loop (rate = Settings > Frame rate, lowered on Balanced/Lite); it stops while hidden.
  const loop = MH.frame.on('lyrics', (ms, now) => tick(now, Math.min(0.05, ms / 1000 || 0.016)));
  function tick(now, dt) {
    last = now;
    const ct = a.currentTime, playing = !a.paused && !a.ended;
    // Smooth the coarse media clock: advance with real time, pull gently toward the reported time.
    if (!playing || Math.abs(ct - est) > 0.35) est = ct; else est += dt * (a.playbackRate || 1) + (ct - est) * 0.12;
    paint(est, false);
    const live = L.sync !== 'plain' && L.items.length && idx >= 0, el = live && els[idx];
    // Positions only change around a line change, a fold or a resize; reading them every frame would force a layout.
    if (el !== geoEl) { geoEl = el; geoUntil = now + 900; if (el) geoT = el.offsetTop; }
    if (el && (now < geoUntil || now < lockUntil || snap)) { if (now < lockUntil) follow(); else geoT = el.offsetTop; geoY = centerY(el); }
    const target = el ? geoY : 0;
    const away = !!el && now < userUntil && Math.abs(target - wrap.scrollTop) > 90;
    if (away !== pillOn) { pillOn = away; pill.classList.toggle('on', away); }
    const free = now < userUntil; if (free !== freeOn) { freeOn = free; box.classList.toggle('free', free); }
    if (!el || now < userUntil) { curScroll = wrap.scrollTop; setY = -1; return; }
    curScroll = snap ? target : curScroll + (target - curScroll) * (1 - Math.exp(-dt * 5.5 * L.cfg('speed') / 100));
    if (Math.abs(target - curScroll) < 0.3) curScroll = target;
    snap = false; if (curScroll !== setY) { wrap.scrollTop = curScroll; setY = curScroll; }
  }

  const jump = () => {                                        // seek: no transitions for one frame, scroll snaps
    est = a.currentTime; snap = true; userUntil = 0; still();
    if (L.items.length) paint(est, true);
  };
  a.addEventListener('seeked', () => { if (visible) jump(); });

  // ---------- public hooks ----------
  L.setVisible = (v) => {
    const was = visible; visible = v;
    if (!v) { setOnly(false); loop.stop(); }
    if (v) {
      if (!was && L.upgrade && L.upgrade.id === L.id) { apply(L.upgrade.r); L.upgrade = null; }
      if (MH.player.cur && L.id !== MH.player.cur.id) start(MH.player.cur);
      render(); snap = true; est = a.currentTime || 0; paint(est, true);
      loop.start();
    }
  };
  L.reload = () => { if (MH.player.cur) start(MH.player.cur, true); };
  L.clearCache = () => { cache.clear(); L.upgrade = null; };
  L.providersChanged = () => { L.clearCache(); prefetched = ''; L.reload(); };
  L.applyDisplay = (host, el) => {
    const st = host.style;
    st.setProperty('--ly-fs', S.lyFs + 'px'); st.setProperty('--ly-sp', L.cfg('sp') + 'px'); st.setProperty('--ly-on', L.cfg('scale') / 100);
    st.setProperty('--ly-op', L.cfg('dim') / 100); st.setProperty('--ly-bl', L.cfg('blur') + 'px'); st.setProperty('--ly-k', 100 / L.cfg('speed'));
    el.dataset.align = ALIGNS.includes(S.lyAlign) ? S.lyAlign : 'left'; el.dataset.style = L.cfg('style'); el.dataset.wipe = L.cfg('wipe'); el.dataset.lift = L.cfg('lift') ? 'on' : 'off';
  };

  // Typography a stylesheet cannot do alone: poster rows stretched to the full width, and one key word picked per line.
  L.fit = (host) => {
    const st = host.dataset.style, ms = [...host.querySelectorAll('.ly-m')], jobs = [];
    host.querySelectorAll('.key').forEach((u) => u.classList.remove('key')); ms.forEach((m) => m.classList.remove('tall'));
    host.querySelectorAll('[data-fit]').forEach((u) => { u.style.fontSize = ''; delete u.dataset.fit; });
    if (st === 'classic') return;
    ms.forEach((m) => {
      const us = [...m.querySelectorAll('.ly-g')].flatMap((g) => (NONLATIN.test(g.textContent) && g.children.length > 3 ? [...g.children] : [g]));
      m.classList.toggle('tall', NONLATIN.test(m.textContent));
      m.querySelectorAll('.ly-w').forEach((w) => {
        const cols = [...w.querySelectorAll('.ly-u')], base = (u) => [...u.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('');
        if (cols.length) { delete w.dataset.w; cols.forEach((u, k) => { u.dataset.w = base(u); u.style.setProperty('--k', k); u.style.setProperty('--m', cols.length); }); }   // columns with a reading: each one is colored on its own
        else w.dataset.w = w.textContent;
        w.style.setProperty('--n', Math.max(1, cols.length || w.textContent.length));
      });
      if (!us.length) return;
      const len = us.map((u) => u.textContent.replace(/[^\p{L}\p{N}]/gu, '').length), top = Math.max(...len);
      if (us.length > 2 && top > 1) us[len.indexOf(top)].classList.add('key');
      jobs.push([m, us]);
    });
    if (st !== 'poster') return;
    const read = jobs.map(([m, us]) => [us, m.clientWidth * 0.98, us.map((u) => u.offsetWidth), parseFloat(getComputedStyle(m).fontSize) * 0.45]);
    read.forEach(([us, W, ws, sp]) => {
      if (W < 40) return;
      let row = [], sum = 0;
      const flush = () => { const k = Math.min(2.8, (W - sp * row.length) / sum); row.forEach((i) => { us[i].style.fontSize = k.toFixed(3) + 'em'; us[i].dataset.fit = '1'; }); row = []; sum = 0; };
      ws.forEach((w, i) => { if (row.length && (sum + w) * 1.7 > W) flush(); row.push(i); sum += w; });   // a new row before the words would get smaller than 1.7x
      if (row.length) flush();
    });
  };
  // The styles take one color from the cover, lightened until it reads on the dark background.
  const tint = () => {
    const p = MH.palette; let c = p && !p.neutral && p.accent ? p.accent.split(',').map(Number) : [255, 255, 255];
    while (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 < 165) c = c.map((v) => v + (255 - v) * 0.12);
    root.style.setProperty('--ly-ac', c.map(Math.round).join(','));
  };
  MH.on('palette', tint); tint();

  // ---------- Settings > Playback > Lyrics (rendered here, mounted by settings.js) ----------
  L.SYNC = { syllable: 'Syllable', word: 'Word', line: 'Line', plain: 'Plain' };
  L.provs = null;
  L.loadProviders = (fresh) => (!fresh && L.pp) || (L.pp = MH.api('/api/muhae/lyrics/providers').then((j) => (L.provs = (j && j.providers) || [])).catch(() => { L.pp = null; return []; }));
  const ordered = L.ordered = () => { const ps = L.provs || [], ord = S.lyOrder || []; return [...ord.map((id) => ps.find((p) => p.id === id)).filter(Boolean), ...ps.filter((p) => !ord.includes(p.id))]; };
  L.summary = () => { const f = ordered().find((p) => !(S.lyOff || []).includes(p.id)); return f ? `${f.label} first, ${L.cfg('sync') === 'any' ? 'any sync' : L.cfg('sync') + ' sync'}` : 'Automatic'; };
  L.loadProviders();

  // Lyrics are requested the moment a track starts, whether or not the panel is open.
  MH.on('track', () => { const t = MH.player.cur; if (t && (L.id !== t.id || L.status === 'none')) start(t); prefetched = ''; });
  MH.on('time', () => {
    const P = MH.player; if (S.lyPreload === false || !P.cur || prefetched === P.cur.id || !(a.duration > 0) || a.currentTime / a.duration < 0.2) return;
    prefetched = P.cur.id;
    if (P.shuffle) return;
    const pv = provList(), n = L.cfg('pre'); if (pv && !pv.length) return;
    for (let i = 1; i <= n; i++) {                           // next N tracks, same providers and options as a real lookup so the backend cache key matches
      const t = P.queue[P.index + i] || (P.repeat === 'all' ? P.queue[(P.index + i) % P.queue.length] : null);
      if (!t || t.id === P.cur.id || cache.has(cacheKey(t.id))) continue;
      const q = new URLSearchParams({ id: t.id, title: t.title || '', artist: t.artist || '', duration: Math.round(t.duration || 0), opts: JSON.stringify(L.opts()) });
      if (pv) q.set('providers', pv.join(','));
      fetch('/api/muhae/lyrics/prefetch?' + q).catch(() => {});
    }
  });
  MH.on('settings', () => { L.applyDisplay(wrap, box); if (visible) { render(); L.fit(box); } });

  ['wheel', 'touchstart', 'pointerdown'].forEach((ev) => wrap.addEventListener(ev, () => { userUntil = performance.now() + 4000; }, { passive: true }));
  box.addEventListener('click', (e) => {
    const el = e.target.closest('[data-t]'); if (!el) return;
    if (lpFired) { lpFired = false; return; }
    snap = false; userUntil = 0; MH.player.seek(Math.max(0, +el.dataset.t + off + L.cfg('offG')));
  });
  modeBtn.addEventListener('click', () => {
    S.lyMode = S.lyMode === 'orig' ? 'both' : 'orig'; S.romanDefault = S.lyMode === 'both'; MH.saveSettings(); MH.emit('settings');
  });

  // ---------- QoL: toolbar, offset, translate, sources, actions ----------
  const $ = (id) => document.getElementById(id);
  const trBtn = $('lyTr'), moreBtn = $('lyMore'), srcBtn = $('lySrc');
  const pill = document.createElement('button'); pill.className = 'ly-pill'; pill.textContent = 'Back to current line'; wrap.parentNode.appendChild(pill);
  pill.addEventListener('click', () => { userUntil = 0; snap = false; });
  let lpFired = false;
  L.LANGS = [['en', 'English'], ['id', 'Indonesian'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh-CN', 'Chinese (Simplified)'], ['ru', 'Russian'], ['ar', 'Arabic']];
  // icon-only toggles: the state is in the tooltip and the accessible name
  function name(b, text) { b.title = text; b.setAttribute('aria-label', text); }
  const lang = () => S.lyLang || 'en';
  const provLabel = (id) => { const p = (L.provs || []).find((x) => x.id === id); return p ? p.label : id || ''; };

  function tools() {
    const ok = L.status === 'ok' && L.items.length, timed = ok && L.sync !== 'plain';
    trBtn.hidden = !ok;
    const showTr = L.hasTr && (!L.trLang || L.trLang === lang());
    name(trBtn, busy === 'tr' ? 'Translating...' : showTr ? 'Translation: ' + (S.lyTr ? 'on' : 'off') : 'Translate to ' + (L.LANGS.find(([k]) => k === lang()) || ['', lang()])[1]);
    trBtn.classList.toggle('spin', busy === 'tr'); trBtn.setAttribute('aria-busy', String(busy === 'tr'));
    trBtn.classList.toggle('on', showTr && !!S.lyTr); trBtn.setAttribute('aria-pressed', showTr ? String(!!S.lyTr) : 'false');
    moreBtn.classList.toggle('on', only || off !== 0);
    L.timed = !!timed;
  }
  function setOffset(v) {
    off = Math.max(-10, Math.min(10, Math.round(v * 10) / 10));
    const m = MH.store.get('lyOffs', {}); if (off && L.cfg('offMem')) m[L.id] = off; else delete m[L.id];
    const k = Object.keys(m); k.slice(0, Math.max(0, k.length - 500)).forEach((x) => delete m[x]); MH.store.set('lyOffs', m);
    tools(); jump();
  }
  L.offset = () => off; L.setOffset = setOffset; L.isOnly = () => only;
  function setOnly(v) {
    if (v === only) return;
    only = v; fsEl.toggleAttribute('data-ly-only', v); snap = true; tools();
    if (v) MH.toast('Press Esc to exit lyrics only');
  }
  L.setOnly = setOnly;
  document.addEventListener('keydown', (e) => { if (only && e.key === 'Escape' && !document.querySelector('.menu:not(.out)')) { e.preventDefault(); e.stopImmediatePropagation(); setOnly(false); } }, true);

  // translation
  async function translate() {
    const id = L.id, items = L.items;
    if (busy || !items.length) return;
    const jobs = []; items.forEach((it) => { if (it.type !== 'line') return; if (it.text) jobs.push(it); (it.bgs || []).forEach((b) => b.text && jobs.push(b)); });
    if (!jobs.length) return;
    busy = 'tr'; tools(); const lg = lang();
    const j = await MH.api('/api/muhae/lyrics/translate', { lines: jobs.map((x) => x.text), lang: lg }).catch(() => null);
    busy = '';
    if (L.id !== id || L.items !== items) return;
    const tr = j && j.success && Array.isArray(j.translations) ? j.translations : [];
    let n = 0; jobs.forEach((x, i) => { const t = tr[i] || ''; x.tr = t && t.toLowerCase() !== x.text.toLowerCase() ? t : ''; if (x.tr) n++; });
    if (!n) { dirty = true; render(); return tr.some(Boolean) ? MH.toast('These lyrics are already in that language') : MH.toast('Translation is unavailable right now', 'err'); }
    trNew = !L.hasTr; items.trLang = L.trLang = lg; L.hasTr = true; S.lyTr = true; dirty = true; MH.saveSettings(); MH.emit('settings'); render();
  }
  L.translate = translate;
  trBtn.addEventListener('click', () => {
    if (L.hasTr && (!L.trLang || L.trLang === lang())) { S.lyTr = !S.lyTr; MH.saveSettings(); MH.emit('settings'); } else translate();
  });

  // lyrics source switching
  async function nextSource() {
    const t = MH.player.cur; if (!t || busy) return;
    busy = 'src'; render(); await L.loadProviders();
    const ids = ordered().filter((p) => p.available !== false).map((p) => p.id), at = ids.indexOf(L.source), was = pickOf(t.id);
    let tries = 0;
    for (let n = 1; n <= ids.length && tries < 5; n++) {
      const id = ids[((at < 0 ? -1 : at) + n) % ids.length]; if (id === L.source) continue;
      tries++; busy = 'src:' + provLabel(id); dirty = true; render();
      setPick(t.id, id);
      const r = await request(t, true).p.catch(() => null);
      if (MH.player.cur && MH.player.cur.id !== t.id) { busy = ''; return; }
      if (r && r.status === 'ok') { busy = ''; apply(r); return MH.toast('Lyrics from ' + provLabel(id)); }
    }
    setPick(t.id, was); busy = ''; dirty = true; render(); MH.toast('No other source has lyrics for this song', 'err');
  }
  function autoSource() { const t = MH.player.cur; if (!t) return; setPick(t.id, ''); start(t, true); }
  // Switch this song to one specific provider; keeps the old pick if that provider has nothing.
  async function useSource(id) {
    const t = MH.player.cur; if (!t || busy) return;
    const was = pickOf(t.id); busy = 'src:' + provLabel(id); dirty = true; render(); setPick(t.id, id);
    const r = await request(t, true).p.catch(() => null);
    if (!MH.player.cur || MH.player.cur.id !== t.id) { busy = ''; return; }
    busy = '';
    if (r && r.status === 'ok') { apply(r); return MH.toast('Lyrics from ' + provLabel(id)); }
    setPick(t.id, was); dirty = true; render(); MH.toast(provLabel(id) + ' has no lyrics for this song', 'err');
  }
  L.useSource = useSource; L.autoSource = autoSource; L.pickedSource = () => (MH.player.cur ? pickOf(MH.player.cur.id) : ''); L.provLabel = provLabel;
  L.busy = () => busy;

  function emptyHtml() {
    const t = MH.player.cur || {}, inst = /\b(instrumental|off vocal|karaoke)\b/i.test(t.title || '');
    const acts = `<div class="ly-act"><button class="ly-btn" data-ly="next"${busy ? ' disabled' : ''}>${busy.startsWith('src:') ? 'Trying ' + MH.esc(busy.slice(4)) + '...' : 'Try another source'}</button><button class="ly-btn" data-ly="add">Add lyrics</button></div>`;
    if (inst) return `<div class="ly-inst"><div class="dots"><i></i><i></i><i></i></div><b>Instrumental</b>${acts}</div>`;
    return `<div class="ly-empty"><b>No lyrics found</b><span>Nothing matched this song. Try another source, or paste your own lyrics.</span>${acts}</div>`;
  }
  function footHtml() {
    if (!L.source) return '';
    const picked = !!(MH.player.cur && pickOf(L.id));
    return `<div class="ly-foot">${L.cfg('showSrc') ? `<span>Lyrics source: ${MH.esc(provLabel(L.source))}${L.bgFrom ? `, missing parts: ${MH.esc(L.bgFrom.split(',').map(provLabel).join(', '))}` : ''}</span>` : ''}<button class="ly-btn" data-ly="next"${busy ? ' disabled' : ''}>${busy.startsWith('src:') ? 'Trying ' + MH.esc(busy.slice(4)) + '...' : 'Try another source'}</button>${picked ? '<button class="ly-btn" data-ly="auto">Auto</button>' : ''}</div>`;
  }
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ly]'); if (!b) return;
    e.stopPropagation(); const k = b.dataset.ly;
    if (k === 'next') nextSource(); else if (k === 'add') addLyrics(); else if (k === 'auto') autoSource();
  }, true);

  // add lyrics (paste LRC or plain text)
  function addLyrics() {
    const t = MH.player.cur; if (!t) return;
    MH.modal(`<h3>Add lyrics</h3><p class="ly-hint">Paste LRC (with [mm:ss.xx] times) or plain text. It is saved on this computer for "${MH.esc(t.title || 'this song')}".</p><textarea class="field ly-paste" id="lyPaste" spellcheck="false" placeholder="[00:12.30] First line..."></textarea><div class="modal-act"><button class="btn" data-v="">Cancel</button><button class="btn primary" data-v="ok">Save</button></div>`);
    const o = MH._modal, ta = o.querySelector('#lyPaste'); ta.focus();
    o.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      if (b.dataset.v !== 'ok') return o.done(null);
      const text = ta.value.trim(); if (!text) return MH.toast('Paste some lyrics first', 'err');
      b.disabled = true;
      const j = await MH.api('/api/muhae/lyrics/local', { id: t.id, text, title: t.title, artist: t.artist, opts: L.opts() }).catch(() => null);
      b.disabled = false;
      if (!j || !j.success) return MH.toast((j && j.error) || 'Could not save lyrics', 'err');
      o.done(true); setPick(t.id, 'local');
      if (MH.player.cur && MH.player.cur.id === t.id) { const r = normalize(j); if (r.status === 'ok') { cache.delete(cacheKey(t.id)); apply(r); MH.toast('Lyrics saved'); } }
    });
  }

  // actions: copy / report
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); } catch (_) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (__) { /* ignore */ } ta.remove();
    }
    MH.toast(msg);
  }
  const allText = () => L.items.filter((x) => x.type === 'line').map((x) => x.text).join('\n');
  function report() {
    const t = MH.player.cur || {};
    const body = `Track: ${t.title || ''}\nArtist: ${t.artist || ''}\nVideo ID: ${t.id || ''}\nLyrics source: ${L.source || 'none'}\nSync: ${L.status === 'ok' ? L.sync : 'none'}\n\nWhat is wrong with the lyrics?\n`;
    const a = document.createElement('a');
    a.href = 'https://github.com/fxra2heyj/MuHae/issues/new?title=' + encodeURIComponent('Wrong lyrics: ' + (t.title || '') + ' - ' + (t.artist || '')) + '&body=' + encodeURIComponent(body);
    a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  }
  function actionItems(line) {
    const ok = L.status === 'ok' && L.items.length;
    const items = [];
    if (line && line.text) items.push({ label: 'Copy line', fn: () => copy(line.text, 'Line copied') });
    if (ok) items.push({ label: 'Copy all lyrics', fn: () => copy(allText(), 'Lyrics copied') }, { label: 'Share lyric card...', fn: () => MH.lyricCard(line) });
    items.push({ label: ok ? 'Replace lyrics...' : 'Add lyrics...', fn: addLyrics }, { label: 'Try another source', fn: nextSource }, 'sep', { label: 'Report wrong lyrics', fn: report });
    return items;
  }
  L.actionItems = actionItems; L.romanOf = roman_of; L.trOf = tr_of;
  const menu = (line, x, y, anchor) => MH.menu(actionItems(line), x, y, anchor);
  moreBtn.addEventListener('click', () => L.openProps && L.openProps(moreBtn));
  srcBtn.addEventListener('click', () => L.openSources && L.openSources(srcBtn));
  const lineOf = (e) => { const el = e.target.closest('.ly-line'); return el ? L.items[+el.dataset.i] : null; };
  box.addEventListener('contextmenu', (e) => { const l = lineOf(e); if (!l) return; e.preventDefault(); menu(l, e.clientX, e.clientY); });
  let lp = 0, lx = 0, ly = 0;
  box.addEventListener('pointerdown', (e) => {
    const l = e.button === 0 && lineOf(e); if (!l) return;
    lx = e.clientX; ly = e.clientY; clearTimeout(lp); lp = setTimeout(() => { lpFired = true; menu(l, lx, ly); }, 550);
  });
  box.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - lx) + Math.abs(e.clientY - ly) > 10) clearTimeout(lp); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => box.addEventListener(ev, () => clearTimeout(lp)));
  tools();
  L.applyDisplay(wrap, box);
})();
