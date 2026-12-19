(function () {
  'use strict';
  const MH = window.MH, a = document.getElementById('audio');
  const wrap = MH.$('#lyWrap'), box = MH.$('#lyBox'), modeBtn = MH.$('#lyMode');
  const MODES = ['orig', 'both', 'romaji'], MODE_LABEL = { orig: 'Original', both: 'Both', romaji: 'Romaji' };
  const RANK = { syllable: 4, word: 3, line: 2, plain: 1 };
  const L = MH.lyrics = { id: null, items: [], sync: 'plain', hasRoman: false, hasTr: false, status: 'idle', source: '' };
  const S = MH.settings, root = document.documentElement;
  const cache = new Map();          // key -> { p: Promise<result>, r: result|null, t: ms }
  let seq = 0, visible = false, raf = 0, last = 0, userUntil = 0, curScroll = 0, snap = true;
  let est = 0, idx = -1, win = [], els = [], builtKey = '', dirty = true, prefetched = '', upTimer = 0;

  // ---------- provider settings ----------
  const provList = () => (Array.isArray(S.lyOrder) && S.lyOrder.length ? S.lyOrder.filter((id) => !(S.lyOff || []).includes(id)) : null);
  const cacheKey = (id) => id + '|' + (provList() || ['auto']).join(',') + '|' + (S.lyPrefer !== false ? 's' : 'a');
  const lite = () => root.dataset.fx === 'lite';

  // ---------- normalize payloads (new contract and the legacy shape) ----------
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  function mkWords(ws, s, e) {
    return (ws || []).map((w) => ({ s: num(w.start, s), e: num(w.end, e), t: w.text || '', pw: !!w.part_of_word })).filter((w) => w.t !== '');
  }
  function mkItem(l, i) {
    const s = num(l.start, 0), words = mkWords(l.words, s, num(l.end, s + 3));
    const text = l.text || words.map((w) => w.t + (w.pw ? '' : ' ')).join('').trim();
    let e = num(l.end, 0); if (words.length) e = Math.max(e, words[words.length - 1].e);
    const bgs = Array.isArray(l.bg) ? l.bg.map((b) => mkItem(b, i)) : [];
    return { type: 'line', s, e, text, words, roman: l.roman || l.romaji || '', tr: l.translation || '', bgLine: l.bg === true, bgs, agent: l.agent || '' };
  }
  function normalize(j) {
    if (!j || j.success === false) return { status: 'none', items: [] };
    let lines = [], sync = 'plain', roman = false, tr = false;
    if (Array.isArray(j.lines) && j.lines.length) {
      sync = j.sync || 'line';
      lines = j.lines.map(mkItem).filter((l) => l.text || l.words.length);
    } else if (j.lyrics && j.lyrics.found) {
      const d = j.lyrics;
      if (d.synced) { sync = 'line'; lines = d.lines.map((x) => ({ type: 'line', s: x.time, e: 0, text: x.text, words: [], roman: x.romaji || '', tr: '', bgs: [] })); }
      else lines = ((d.plain_lines && d.plain_lines.length ? d.plain_lines : d.lines) || []).map((x) => (typeof x === 'string' ? { type: 'line', text: x, words: [], bgs: [], roman: '' } : { type: 'line', text: x.text, words: [], bgs: [], roman: x.romaji || '' }));
    }
    if (!lines.length) return { status: 'none', items: [] };
    if (sync === 'plain') return { status: 'ok', sync, items: lines, roman: lines.some((l) => l.roman), tr: false, source: j.source || '' };
    lines.sort((x, y) => x.s - y.s);
    lines.forEach((l, i) => { if (!l.e || l.e <= l.s) l.e = i + 1 < lines.length ? Math.max(l.s + 0.5, Math.min(lines[i + 1].s, l.s + 8)) : l.s + 5; });
    roman = lines.some((l) => l.roman); tr = lines.some((l) => l.tr);
    // Apple-style instrumental gaps (> 4 s) become their own timed item.
    const items = [], mk = (s, e) => ({ type: 'gap', s, e });
    if (lines[0].s > 4) items.push(mk(0.5, lines[0].s - 0.3));
    lines.forEach((l, i) => { items.push(l); const nx = lines[i + 1]; if (nx && nx.s - l.e > 4) items.push(mk(l.e + 0.3, nx.s - 0.3)); });
    return { status: 'ok', sync, items, roman, tr, source: j.source || '' };
  }

  // ---------- fetching + cache ----------
  async function fetchRaw(track) {
    const off = await MH.offline.lyrics(track.id).catch(() => null);
    if (off) return off;
    const body = { title: track.title, artist: track.artist, duration: Math.round(track.duration || 0), id: track.id, prefer_synced: S.lyPrefer !== false };
    const pv = provList(); if (pv) body.providers = pv;
    return MH.api('/api/muhae/lyrics', body).catch(() => null);
  }
  function request(track, force) {
    const k = cacheKey(track.id); let c = cache.get(k);
    if (c && !force) return c;
    c = { r: null, t: Date.now() };
    c.p = fetchRaw(track).then((j) => { c.r = normalize(j); return c.r; });
    c.p.catch(() => { cache.delete(k); });
    cache.set(k, c);
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    return c;
  }

  function apply(r) {
    L.status = r.status; L.sync = r.sync || 'plain'; L.items = r.items; L.hasRoman = !!r.roman; L.hasTr = !!r.tr; L.source = r.source || '';
    dirty = true; if (visible) render();
  }

  async function start(track, force) {
    const my = ++seq; clearTimeout(upTimer);
    L.id = track.id; L.items = []; L.status = 'loading'; L.sync = 'plain'; dirty = true; if (visible) render();
    const c = request(track, force);
    const r = c.r || await c.p.catch(() => ({ status: 'none', items: [] }));
    if (my !== seq) return;                                  // stale response
    apply(r);
    // The backend may upgrade a line-synced result to syllable later; keep it for the next open, never swap mid-song.
    if (r.status === 'ok' && (r.sync === 'line' || r.sync === 'plain') && !force) {
      upTimer = setTimeout(async () => {
        const n = await request(track, true).p.catch(() => null);
        if (n && n.status === 'ok' && RANK[n.sync] > RANK[r.sync]) L.upgrade = { id: track.id, r: n };
      }, 20000);
    }
  }

  // ---------- rendering ----------
  const wordHtml = (words) => {
    let h = '', open = false;
    words.forEach((w, i) => {
      if (!open) { h += '<span class="ly-g">'; open = true; }
      h += `<span class="ly-w">${MH.esc(w.t.replace(/\s+$/, ''))}</span>`;
      const sp = /\s$/.test(w.t) || (!w.pw && i < words.length - 1);
      if (!w.pw) { h += '</span>'; open = false; if (sp) h += ' '; }
    });
    return h + (open ? '</span>' : '');
  };
  function bodyHtml(l, rom) {
    const mode = S.lyMode, useRom = mode === 'romaji' && l.roman;
    const timed = L.sync !== 'plain';
    let main;
    if (useRom || !l.words.length) main = timed ? `<span class="ly-w ly-ln">${MH.esc(useRom ? l.roman : l.text)}</span>` : MH.esc(useRom ? l.roman : l.text);
    else main = wordHtml(l.words);
    let h = `<div class="ly-m">${main}</div>`;
    if (mode === 'both' && l.roman) h += `<div class="ly-r">${MH.esc(l.roman)}</div>`;
    if (S.lyTr && l.tr) h += `<div class="ly-tr">${MH.esc(l.tr)}</div>`;
    return h;
  }
  const itemHtml = (it, i) => {
    if (it.type === 'gap') return `<div class="ly-gap" data-i="${i}"><i></i><i></i><i></i></div>`;
    const bgs = (it.bgs || []).map((b) => `<div class="ly-bg">${bodyHtml(b)}</div>`).join('');
    return `<div class="ly-line${it.bgLine ? ' bgl' : ''}" data-i="${i}"${L.sync !== 'plain' ? ` data-t="${it.s}"` : ''} dir="auto">${bodyHtml(it)}${bgs}</div>`;
  };

  function render() {
    wrap.style.setProperty('--ly-fs', S.lyFs + 'px');
    modeBtn.hidden = !L.hasRoman; modeBtn.textContent = MODE_LABEL[S.lyMode];
    const key = [L.id, L.status, L.sync, S.lyMode, !!S.lyTr, L.items.length, L.source].join('|');
    if (key === builtKey && !dirty) return;
    builtKey = key; dirty = false;
    box.classList.toggle('plain', L.status === 'ok' && L.sync === 'plain');
    if (L.status === 'loading') box.innerHTML = '<div class="ly-skel"><i></i><i></i><i></i><i></i><i></i></div>';
    else if (L.status !== 'ok') box.innerHTML = '<p class="ly-msg">No lyrics found for this song.</p>';
    else box.innerHTML = L.items.map(itemHtml).join('');
    els = MH.$$('.ly-line, .ly-gap', box);
    L.items.forEach((it, i) => {                              // collect word refs once per render
      const el = els[i]; if (!el) return;
      const ws = [...el.querySelectorAll('.ly-w')];
      const flat = []; (function walk(x) { if (x.type !== 'line') return; if (x.words.length && !(S.lyMode === 'romaji' && x.roman)) x.words.forEach((w) => flat.push(w)); else flat.push({ s: x.s, e: x.e }); (x.bgs || []).forEach(walk); })(it);
      it.refs = ws.map((el2, n) => ({ el: el2, s: (flat[n] || it).s, e: (flat[n] || it).e, p: -1, act: false }));
      it.dots = it.type === 'gap' ? [...el.children] : null;
    });
    idx = -2; win = []; snap = true; est = a.currentTime || 0; paint(est, true);
    if (visible) wrap.scrollTop = 0;
  }

  // ---------- per-frame engine ----------
  function indexAt(t) {
    let lo = 0, hi = L.items.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (L.items[m].s <= t) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  const clearLine = (i) => {
    const it = L.items[i]; if (!it || !it.refs) return;
    it.refs.forEach((w) => { if (w.p !== -1) { w.el.style.removeProperty('--p'); w.p = -1; } if (w.act) { w.el.classList.remove('act'); w.act = false; } });
    if (it.dots) els[i].style.removeProperty('--p');
  };

  function paint(t, force) {
    const n = L.items.length; if (!n || L.sync === 'plain' || els.length !== n) return;
    const ni = indexAt(t + 0.12);
    if (ni !== idx || force) {
      const near = [];
      for (let i = Math.max(0, ni - 2); i <= Math.min(n - 1, ni + 1); i++) near.push(i);
      win.forEach((i) => { if (!near.includes(i)) clearLine(i); });
      win = near; idx = ni;
      els.forEach((el, i) => {
        const d = ni < 0 ? Math.min(i, 6) : Math.min(Math.abs(i - ni), 6);
        el.style.setProperty('--d', d);
        el.classList.toggle('past', ni >= 0 && i < ni);
        el.classList.toggle('on', i === ni);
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
      if (el.classList.contains('on') !== on) { el.classList.toggle('on', on); el.classList.toggle('past', !on && i < idx); }
      const lt = lite();
      it.refs.forEach((w) => {
        let p = (t - w.s) / Math.max(0.05, w.e - w.s); p = p < 0 ? 0 : p > 1 ? 1 : p;
        if (lt) p = t >= w.s ? 1 : 0;
        p = Math.round(p * 500) / 500;
        if (p !== w.p) { w.p = p; w.el.style.setProperty('--p', p); }
        const act = t >= w.s && t < w.e && !lt;
        if (act !== w.act) { w.act = act; w.el.classList.toggle('act', act); }
      });
    });
  }

  function tick(now) {
    raf = visible ? requestAnimationFrame(tick) : 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    const ct = a.currentTime, playing = !a.paused && !a.ended;
    // Smooth the coarse media clock: advance with real time, pull gently toward the reported time.
    if (!playing || Math.abs(ct - est) > 0.35) est = ct; else est += dt * (a.playbackRate || 1) + (ct - est) * 0.12;
    paint(est, false);
    if (L.sync === 'plain' || !L.items.length || idx < 0 || now < userUntil) { curScroll = wrap.scrollTop; return; }
    const el = els[idx]; if (!el) return;
    const target = Math.max(0, el.offsetTop + el.offsetHeight / 2 - wrap.clientHeight * 0.38);
    curScroll = snap ? target : curScroll + (target - curScroll) * (1 - Math.exp(-dt * 5.5));
    if (Math.abs(target - curScroll) < 0.3) curScroll = target;
    snap = false; wrap.scrollTop = curScroll;
  }

  const jump = () => {                                        // seek: no transitions for one frame, scroll snaps
    est = a.currentTime; snap = true; userUntil = 0; box.classList.add('snap');
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('snap')));
    if (L.items.length) paint(est, true);
  };
  a.addEventListener('seeked', () => { if (visible) jump(); });

  // ---------- public hooks ----------
  L.setVisible = (v) => {
    const was = visible; visible = v;
    if (v) {
      if (!was && L.upgrade && L.upgrade.id === L.id) { apply(L.upgrade.r); L.upgrade = null; }
      if (MH.player.cur && L.id !== MH.player.cur.id) start(MH.player.cur);
      render(); snap = true; est = a.currentTime || 0; paint(est, true);
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    }
  };
  L.reload = () => { if (MH.player.cur) start(MH.player.cur, true); };
  L.clearCache = () => { cache.clear(); L.upgrade = null; };
  L.providersChanged = () => { L.clearCache(); prefetched = ''; L.reload(); };

  // ---------- Settings > Playback > Lyrics (rendered here, mounted by settings.js) ----------
  const SYNC = { syllable: 'Syllable', word: 'Word', line: 'Line', plain: 'Plain' };
  L.provs = null;
  L.loadProviders = () => L.pp || (L.pp = MH.api('/api/muhae/lyrics/providers').then((j) => (L.provs = (j && j.providers) || [])).catch(() => { L.pp = null; return []; }));
  const ordered = () => { const ps = L.provs || [], ord = S.lyOrder || []; return [...ord.map((id) => ps.find((p) => p.id === id)).filter(Boolean), ...ps.filter((p) => !ord.includes(p.id))]; };
  L.summary = () => { const f = ordered().find((p) => !(S.lyOff || []).includes(p.id)); return f ? `${f.label}, ${SYNC[f.sync] || f.sync} first` : 'Automatic'; };
  let applyT = 0;
  const changed = () => { MH.saveSettings(); MH.emit('settings'); clearTimeout(applyT); applyT = setTimeout(L.providersChanged, 500); };
  const PRESETS = [['best', 'Best quality', 'Syllable first'], ['fast', 'Fastest', 'Line first'], ['synced', 'Synced only', 'No plain text']];
  L.html = (kind) => {
    if (kind === 'lyprov') return '<div class="lyprov" id="lyProv"><div class="srow"><div class="srow-t"><span>Loading providers...</span></div></div></div>';
    if (kind === 'lypreset') return `<div class="srow"><div class="srow-t"><b>Presets</b><span>Quick priority orders. You can still fine-tune below.</span></div><div class="srow-c lypre">${PRESETS.map(([k, t, s]) => `<button class="btn" data-lypre="${k}" title="${s}">${t}</button>`).join('')}</div></div>`;
    if (kind === 'lyclear') return '<div class="srow"><div class="srow-t"><b>Clear lyrics cache</b><span>Forget lyrics held in memory. They are fetched again when needed.</span></div><div class="srow-c"><button class="btn" id="lyClear">Clear</button></div></div>';
    return '';
  };
  function drawProviders() {
    const el = MH.$('#lyProv'); if (!el) return;
    const list = ordered(), off = S.lyOff || [];
    el.innerHTML = list.length ? list.map((p, i) => `<div class="srow lyp${off.includes(p.id) ? ' off' : ''}" data-id="${MH.esc(p.id)}">
      <span class="lymv"><button data-mv="-1" aria-label="Move up" ${i ? '' : 'disabled'}>${MH.ic('down')}</button><button data-mv="1" aria-label="Move down" ${i < list.length - 1 ? '' : 'disabled'}>${MH.ic('down')}</button></span>
      <div class="srow-t"><b>${MH.esc(p.label)} <em class="badge s-${p.sync}">${SYNC[p.sync] || p.sync}</em></b><span>${MH.esc(p.note || '')}</span></div>
      <div class="srow-c"><button class="switch ${off.includes(p.id) ? '' : 'on'}" data-pv="${MH.esc(p.id)}" role="switch" aria-checked="${!off.includes(p.id)}" aria-label="${MH.esc(p.label)}"><i></i></button></div></div>`).join('')
      : '<div class="srow"><div class="srow-t"><span>Could not load providers. Is the MuHae server up to date?</span></div></div>';
  }
  L.bindSettings = (page) => {
    L.loadProviders().then(drawProviders);
    page.addEventListener('click', (e) => {
      const mv = e.target.closest('[data-mv]'), pv = e.target.closest('[data-pv]'), pre = e.target.closest('[data-lypre]');
      if (mv) {
        const ids = ordered().map((p) => p.id), id = mv.closest('.lyp').dataset.id, i = ids.indexOf(id), j = i + (+mv.dataset.mv);
        if (j < 0 || j >= ids.length) return;
        ids.splice(j, 0, ids.splice(i, 1)[0]); S.lyOrder = ids; drawProviders(); changed();
      } else if (pv) {
        const off = new Set(S.lyOff || []); off.has(pv.dataset.pv) ? off.delete(pv.dataset.pv) : off.add(pv.dataset.pv);
        S.lyOff = [...off]; drawProviders(); changed();
      } else if (pre) {
        const ps = [...(L.provs || [])], k = pre.dataset.lypre, r = (p) => RANK[p.sync] || 0;
        ps.sort((x, y) => (k === 'fast' ? (x.sync === 'plain') - (y.sync === 'plain') || r(x) - r(y) : r(y) - r(x)));
        S.lyOrder = ps.map((p) => p.id); S.lyOff = k === 'synced' ? ps.filter((p) => p.sync === 'plain').map((p) => p.id) : [];
        if (k === 'synced') S.lyPrefer = true;
        drawProviders(); changed(); MH.toast('Lyrics order updated');
      } else if (e.target.closest('#lyClear')) { L.clearCache(); MH.toast('Lyrics cache cleared'); }
    });
  };
  L.loadProviders();

  // Lyrics are requested the moment a track starts, whether or not the panel is open.
  MH.on('track', () => { const t = MH.player.cur; if (t && (L.id !== t.id || L.status === 'none')) start(t); prefetched = ''; });
  MH.on('time', () => {
    const P = MH.player; if (S.lyPreload === false || !P.cur || prefetched === P.cur.id || !(a.duration > 0) || a.currentTime / a.duration < 0.2) return;
    prefetched = P.cur.id;
    const n = P.shuffle ? null : P.queue[P.index + 1] || (P.repeat === 'all' ? P.queue[0] : null);
    if (!n || n.id === P.cur.id || cache.has(cacheKey(n.id))) return;
    const q = new URLSearchParams({ id: n.id, title: n.title || '', artist: n.artist || '', duration: Math.round(n.duration || 0) });
    fetch('/api/muhae/lyrics/prefetch?' + q).catch(() => {});
  });
  MH.on('settings', () => { if (visible) render(); });

  ['wheel', 'touchstart', 'pointerdown'].forEach((ev) => wrap.addEventListener(ev, () => { userUntil = performance.now() + 3000; }, { passive: true }));
  box.addEventListener('click', (e) => {
    const el = e.target.closest('[data-t]'); if (!el) return;
    snap = false; userUntil = 0; MH.player.seek(+el.dataset.t);
  });
  modeBtn.addEventListener('click', () => {
    S.lyMode = MODES[(MODES.indexOf(S.lyMode) + 1) % 3]; MH.saveSettings(); render();
  });
  const size = (d) => { S.lyFs = Math.max(18, Math.min(52, S.lyFs + d)); MH.saveSettings(); wrap.style.setProperty('--ly-fs', S.lyFs + 'px'); };
  MH.$('#lyMinus').addEventListener('click', () => size(-4));
  MH.$('#lyPlus').addEventListener('click', () => size(4));
  wrap.style.setProperty('--ly-fs', S.lyFs + 'px');
})();
