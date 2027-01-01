// The always-on-top mini player window. Shows a click at once, then takes the truth from the main window (static/js/miniwin.js).
(function () {
  'use strict';
  // Pure parts (tests/check_miniwin.js). The window is much bigger than the card, so a new shape never moves the window itself.
  const G = window.MiniGeo = {
    W: 1200, H: 440, CW: 372, CH: 126,
    // Next box: the edge nearest to the side of the screen stays where it is. scr = screen area in window coordinates, or null.
    // hold = which edges must stay instead (0 left / top, 1 right / bottom, 0.5 middle).
    anchor(b, scr) {
      const k = (at, size, lo, hi) => { const p = (at + size / 2 - lo) / (hi - lo); return p < 0.36 ? 0 : p > 0.64 ? 1 : 0.5; };
      return { kx: scr ? k(b.x, b.w, scr.l, scr.r) : 0.5, ky: scr ? (k(b.y, b.h, scr.t, scr.b) > 0.4 ? 1 : 0) : 0.5 };
    },
    // free: as if the window had no borders, to see whether the card still fits in it.
    place(b, w, h, scr, hold, free) {
      const { kx, ky } = hold || G.anchor(b, scr);
      const fit = (v, size, lo, hi, room) => { if (scr) v = Math.max(lo, Math.min(v, hi - size)); return Math.round(free ? v : Math.max(16, Math.min(v, room - size - 16))); };
      return { x: fit(b.x + (b.w - w) * kx, w, scr && scr.l, scr && scr.r, G.W), y: fit(b.y + (b.h - h) * ky, h, scr && scr.t, scr && scr.b, G.H), w, h };
    },
    union: (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; },
    pick: (items, t) => { let i = -1; while (i + 1 < items.length && items[i + 1].s <= t) i++; return i; },
  };
  if (!window.document) return;
  const $ = (id) => document.getElementById(id), root = document.documentElement, card = $('card'), ch = new BroadcastChannel('muhae-mini');
  const api = () => !PV && window.pywebview && window.pywebview.api, say = (m) => ch.postMessage(m);
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const icon = (b, n) => { const u = b.querySelector('use'), h = '#i-' + n; if (u.getAttribute('href') !== h) { u.setAttribute('href', h); b.classList.remove('swap'); void b.offsetWidth; b.classList.add('swap'); } };
  // ?preview: the same page inside Settings (static/js/minilook.js). It has no window of its own, so nothing here may talk to Python.
  const PV = location.search === '?preview', L = window.MiniLook, saved = () => { try { return JSON.parse(localStorage.getItem('muhae.settings')).miniWin; } catch (_) { return null; } };
  let c = L.of(saved()), Z = c.z;
  const glass = () => (c.bg === 'auto' ? s.glass : null);
  let s = {}, mode = localStorage.getItem('muhae.miniLy') === '1', lens = null, drag = null, settle = 0, cover = null, timer = 0;

  const pos = () => Math.min(s.d || 0, (s.t || 0) + (s.playing && !s.busy ? (Date.now() - s.at) / 1000 : 0));
  function clock() {
    const d = s.d || 0, t = drag == null ? pos() : drag * d, r = d ? t / d : 0;
    $('scrub').style.setProperty('--p', r); text($('cur'), fmt(t)); text($('dur'), fmt(d));
    $('scrub').setAttribute('aria-valuenow', Math.round(r * 100)); $('scrub').setAttribute('aria-valuetext', `${fmt(t)} of ${fmt(d)}`);
  }
  function setCover(url) {
    if (url === cover) return; cover = url;
    const put = () => {   // cross-fade once the new picture is decoded: never an empty frame between two songs
      if (cover !== url) return;
      for (const box of [$('art'), $('bg'), pic]) {
        if (!box) continue;
        const old = [...box.querySelectorAll('img')], im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.draggable = false;
        if (url) { im.src = url; box.append(im); }
        old.forEach((o) => { if (url) setTimeout(() => o.remove(), 420); else o.remove(); });
      }
      $('art').classList.toggle('has', !!url);
    };
    if (!url) return put();
    const pre = new Image(); pre.referrerPolicy = 'no-referrer'; pre.src = url; pre.decode().then(put, () => { if (cover === url) { url = ''; cover = ''; put(); } });
  }
  const pic = PV ? document.body.insertBefore(document.createElement('div'), $('box')) : null; if (PV) { pic.className = 'pv-pic'; root.classList.add('pv'); }
  const mat = () => ({ ...s.glass, blur: mode ? s.glass.blur * 0.4 : s.glass.blur });   // the capsule is small: with less blur the cover still reads as a picture bent by glass
  // see-through: the screen behind the window instead of the cover
  let seeOn = null, opened = false;             // not before the window is on screen: Python is still setting it up
  function see() {
    const want = !!(glass() && s.see), a = api(); if (PV) return card.classList.toggle('see', want); if (!a?.see || !opened) return;
    if (want) MiniSee.set(s.glass);
    if (want === seeOn) return; seeOn = want; if (!want) { MiniSee.stop(); look(); } a.see(want);
  }
  const look = () => { card.classList.toggle('see', MiniSee.ready); card.classList.toggle('light', MiniSee.ready && MiniSee.light); };
  MiniSee.onready = MiniSee.onlight = look;
  function paint() {
    const has = !!s.title || PV;
    card.classList.toggle('idle', !has); card.classList.toggle('busy', !!s.busy); card.classList.toggle('playing', !!s.playing);
    root.dataset.theme = s.theme || 'gray'; root.classList.toggle('lite', !!s.lite);
    root.classList.toggle('lg-on', !!glass());
    if (!glass()) { lens?.destroy(); lens = null; } else if (lens) lens.update(mat()); else lens = LGLive.attach($('bg'), mat());
    see();
    if (s.solid) root.style.setProperty('--solid', s.solid);
    const ti = s.title || (PV ? 'Song title' : 'Nothing playing'), ar = s.artist || (PV ? 'Artist' : 'Pick a song in MuHae');
    if ($('ti').textContent !== ti) { const t = $('txt'); t.classList.remove('in'); void t.offsetWidth; t.classList.add('in'); }
    text($('ti'), ti); text($('ar'), ar);
    $('txt').title = s.title ? `${s.title}\n${s.artist}` : '';
    [$('play'), $('lplay')].forEach((b) => { icon(b, s.playing ? 'pause' : 'play'); b.setAttribute('aria-label', s.playing ? 'Pause' : 'Play'); });
    const flag = (id, v) => { $(id).classList.toggle('on', !!v); $(id).setAttribute('aria-pressed', String(!!v)); };
    flag('like', s.liked); flag('shuffle', s.shuffle); flag('repeat', s.repeat && s.repeat !== 'off'); $('repeat').classList.toggle('one', s.repeat === 'one');
    document.querySelectorAll('[data-cmd]').forEach((b) => { b.disabled = !has; });
    icon($('mute'), s.vol ? 'vol' : 'mute'); if (!$('vol').matches(':active')) level(s.vol ?? 1);
    setCover(s.cover || ''); clock(); lyrics();
  }
  const level = (v) => { $('vol').value = v; $('vol').style.setProperty('--v', v * 100 + '%'); };
  // ---- shape and lyrics ----
  let box = { x: (G.W - G.CW) / 2, y: (G.H - G.CH) / 2, w: G.CW, h: G.CH }, ly = { items: [] }, over = false, hold = null, shown = '', line = null, last = '', tick = 0, cut = 0, leave = 0;
  const region = (b) => { const k = devicePixelRatio; api()?.shape?.(b.x * k, b.y * k, b.w * k, b.h * k); };
  const scr = () => { const l = screen.availLeft - window.screenX, t = screen.availTop - window.screenY; return window.screenX < -9000 ? null : { l, t, r: l + screen.availWidth, b: t + screen.availHeight }; };
  let moving = false;
  // No room left inside the window for the new shape: fade out, put the card in the middle and move the window the other way, fade in.
  function relocate(want, r) {
    const to = { ...want, x: Math.round((G.W - want.w) / 2), y: Math.round((G.H - want.h) / 2) }, seen = !document.hidden && card.classList.contains('open'), k = devicePixelRatio;
    moving = true; card.classList.remove('open');
    setTimeout(async () => {
      $('box').classList.add('still'); put(to, r);
      try { await api().shift((want.x - to.x) * k, (want.y - to.y) * k); } catch (_) { /* the window is closing */ }
      void card.offsetWidth; $('box').classList.remove('still'); moving = false; if (seen && !document.hidden) card.classList.add('open'); size();
    }, seen && !root.classList.contains('lite') ? 130 : 0);
  }
  function shape(w, h, r) {
    if (moving) return;
    if (PV) { Z = Math.min(c.z, (G.W - 32) / w, (G.H - 32) / h); w *= Z; h *= Z; } else { Z = c.z; w *= Z; h *= Z; }
    const sc = scr(), nb = G.place(box, Math.round(w), Math.round(h), sc, hold);
    if (PV) { nb.x = (G.W - nb.w) / 2; nb.y = (G.H - nb.h) / 2; }
    if (sc && !hold && api()?.shift) { const want = G.place(box, nb.w, nb.h, sc, null, true); if (want.x !== nb.x || want.y !== nb.y) return relocate(want, r); }
    put(nb, r);
  }
  function put(nb, r) {
    const key = [nb.x, nb.y, nb.w, nb.h, r, Z].join(), el = $('box').style; if (key === last) return; last = key;
    region(G.union(box, nb)); clearTimeout(cut);                                    // room for both shapes while it moves; then only the new one takes clicks
    lens?.update({ lens: false }); cut = setTimeout(() => { region(box); lens?.update({ lens: true }); }, 560);
    MiniSee.frame(); box = nb; el.left = nb.x + 'px'; el.top = nb.y + 'px'; el.width = nb.w + 'px'; el.height = nb.h + 'px'; el.setProperty('--r', r + 'px'); el.setProperty('--z', Z);
  }
  const DOTS = '\u2022\u2022\u2022';
  function now() {
    const has = ly.id === s.id && ly.items.length, it = has ? ly.items[G.pick(ly.items, pos() - (ly.off || 0))] : null;
    if (!it && PV && !has) return { x: 'The line being sung shows here', w: [] };
    if (!it && !mode) return { x: DOTS, w: [] };
    return it || { x: s.title || 'Nothing playing', r: s.artist || '', w: [], title: 1 };
  }
  function build(it) {
    const el = document.createElement('div'), put = (c, v) => { if (v) { const d = document.createElement('div'); d.className = c; d.textContent = v; el.append(d); return d; } };
    el.className = 'll' + (it.title ? ' ti' : '');
    const words = it.gap ? [...DOTS].map((c, i) => [it.s + (it.e - it.s) * i / 3, it.s + (it.e - it.s) * (i + 1) / 3, c]) : it.w, main = put('lt' + (it.gap ? ' gap' : ''), words.length ? ' ' : it.x);
    if (words.length) main.replaceChildren(...words.map(([a, b, x]) => { const w = document.createElement('span'); w.textContent = x; w.a = a; w.b = b; return w; }));
    put('ls', it.r); put('ls', it.tr); put('ls bv', it.b); return el;
  }
  function wipe() {
    const t = pos() - (ly.off || 0);
    if (line) for (const w of line.querySelectorAll('.lt > span')) {
      const p = Math.max(0, Math.min(1, (t - w.a) / Math.max(0.05, w.b - w.a))); if (w.p === p) continue; w.p = p;
      w.className = p >= 1 ? 'd' : p > 0 ? 'n' : ''; w.style.setProperty('--p', p);
    }
  }
  function size() {
    if (!mode) { const d = L.dims(c, sung()); root.style.setProperty('--sub', d.ln + 'px'); return shape(d.w, d.h, c.r); }
    if (!line) return;
    const z = line.offsetWidth ? line.getBoundingClientRect().width / line.offsetWidth || 1 : 1, r = document.createRange();
    let tw = 0; for (const d of line.children) { r.selectNodeContents(d); for (const q of r.getClientRects()) tw = Math.max(tw, q.right - line.getBoundingClientRect().left); }        // the widest row: a balanced text is narrower than its box
    let w = Math.max(over ? 236 : 112, tw / z + 78), th = Math.max(54, line.offsetHeight + 22);
    if (hold) { w = Math.max(w, box.w / Z); th = Math.max(th, box.h / Z - 42); } else if (over && !G.anchor(box, scr()).ky) th = Math.max(th, 79);   // at the top of the screen it can only grow down: room for three rows at once
    card.style.setProperty('--lh', th + 'px'); shape(w, th + (over ? 42 : 0), Math.min(c.r * 27 / 22, th / 2));
  }
  // While the pointer is on the capsule its buttons stay where they are: it only grows, away from them. Otherwise a new line (or Next) pulls them from under the pointer.
  function grab() {
    hold = null; size(); if (!over || !mode) return;
    hold = { kx: G.anchor(box, scr()).kx, ky: 1 };
    card.style.setProperty('--cw', box.w / Z - 16 + 'px'); $('toCard').parentNode.dataset.at = hold.kx;
  }
  const sung = () => !mode && c.line && (PV || (ly.id === s.id && ly.items.length > 0));   // the card has a lyrics line under it
  function lyrics() {
    cancelAnimationFrame(tick); card.classList.toggle('lyr', mode); $('lv').inert = !mode; $('col').inert = mode;
    const host = mode ? $('lines') : sung() ? $('sub') : null; card.classList.toggle('ln', host === $('sub'));
    if (!host) { size(); return; }
    if (line && line.parentNode !== host) { line.remove(); line = null; shown = ''; }
    const it = now(), k = it.title ? it.x + '\n' + it.r : it.k || (it.k = JSON.stringify(it));   // text key: the same line sent again does not animate again
    if (k !== shown) {
      const old = line; shown = k; line = build(it); host.append(line); if (!mode) line.style.setProperty('--k', Math.max(0.7, Math.min(1, host.clientWidth / (line.offsetWidth || 1))));
      if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 240); }
      size();
    }
    wipe(); if (s.playing && !s.busy && !document.hidden) tick = requestAnimationFrame(lyrics);
  }
  const setMode = (v) => { mode = v; localStorage.setItem('muhae.miniLy', v ? '1' : '0'); over = v && card.matches(':hover'); if (glass()) lens?.update(mat()); card.classList.toggle('over', over); hold = null; lyrics(); grab(); };
  const hover = (v) => { clearTimeout(leave); if (v === over || !mode) return; leave = setTimeout(() => { over = v; card.classList.toggle('over', v); grab(); }, v ? 90 : 380); };
  card.addEventListener('mouseenter', () => hover(true)); card.addEventListener('mouseleave', () => hover(false));
  $('lv').addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) hover(true); }); $('lv').addEventListener('focusout', () => { if (!card.matches(':hover')) hover(false); });
  // While the window is hidden nothing moves: it opens in its new shape.
  function still(fn) {
    if (!document.hidden && last) return fn();
    $('box').classList.add('still'); fn(); region(box); void card.offsetWidth; $('box').classList.remove('still');
  }
  // Choices from Settings.
  const choose = () => still(() => {
    const d = card.dataset, lay = d.lay;
    d.lay = c.lay; d.bg = c.bg; d.hide = ['pn', 'bar', 'vol', 'sh', 'rp', 'lk', 'ly'].filter((k) => !c[k]).join(' ');
    card.classList.toggle('hov', c.hov); card.classList.toggle('thin', c.op < 100);
    root.style.setProperty('--bo', c.op / 100); root.style.setProperty('--fs', c.fs / 100);
    if (lay && lay !== c.lay) $('col').animate({ opacity: [0, 1] }, { duration: root.classList.contains('lite') ? 1 : 320, easing: 'ease-out' });
    shown = ''; paint(); api()?.win?.(c.top, c.snap);
  });
  window.addEventListener('storage', (e) => {
    if (e.key === 'muhae.miniLy' && (e.newValue === '1') !== mode) still(() => setMode(!mode));
    if (e.key === 'muhae.settings') { const n = L.of(saved()); if (JSON.stringify(n) !== JSON.stringify(c)) { c = n; choose(); } }
  });
  if (PV) {
    const fit = () => { G.W = innerWidth; G.H = innerHeight; if (last) { last = ''; choose(); } }; fit(); window.addEventListener('resize', fit);
    window.addEventListener('pagehide', () => say({ bye: true }));
  }
  window.addEventListener('pywebviewready', () => { region(box); api()?.win?.(c.top, c.snap); });

  ch.onmessage = ({ data: m }) => {
    if (m.up && !document.hidden) say({ hello: true });
    if (m.state) { clearTimeout(settle); s = m.state; paint(); }
    if (m.ly) { ly = m.ly; lyrics(); }
  };
  function run(c) {
    if (!s.title) return;
    if (c === 'play') s = { ...s, t: pos(), at: Date.now(), playing: !s.playing };
    else if (c === 'like') s = { ...s, liked: !s.liked };
    else if (c === 'shuffle') s = { ...s, shuffle: !s.shuffle };
    else if (c === 'repeat') s = { ...s, repeat: { off: 'all', all: 'one', one: 'off' }[s.repeat] || 'all' };
    paint(); say({ cmd: c });
    clearTimeout(settle); settle = setTimeout(() => say({ hello: true }), 2500);   // no answer: go back to what is really playing
  }
  const seek = (t) => { s = { ...s, t: Math.max(0, Math.min(t, s.d || 0)), at: Date.now() }; clock(); say({ seek: s.t }); };

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.cmd) run(b.dataset.cmd); else if (b.id === 'close' || b.id === 'lclose') hide(); else if (b.id === 'toLy') setMode(true); else if (b.id === 'toCard') setMode(false); else if (b.id === 'art') api()?.show_main();
  });
  $('vol').addEventListener('input', (e) => { level(+e.target.value); icon($('mute'), +e.target.value ? 'vol' : 'mute'); say({ vol: +e.target.value }); });
  const bar = $('scrub'), at = (e) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  bar.addEventListener('pointerdown', (e) => { if (e.button || !s.d) return; bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); drag = at(e); clock(); });
  bar.addEventListener('pointermove', (e) => { if (drag != null) { drag = at(e); clock(); } });
  bar.addEventListener('pointerup', () => { if (drag == null) return; const t = drag * s.d; drag = null; bar.classList.remove('drag'); seek(t); });
  bar.addEventListener('pointercancel', () => { drag = null; bar.classList.remove('drag'); clock(); });
  // Moving the window: one call hands the drag to Windows, which then follows the mouse by itself.
  let down = null;
  card.addEventListener('mousedown', (e) => { down = e.button || e.target.closest('button:not(#art), .scrub, input') ? null : [e.screenX, e.screenY]; });
  window.addEventListener('mousemove', (e) => { if (down && e.buttons & 1 && Math.hypot(e.screenX - down[0], e.screenY - down[1]) > 3) { down = null; api()?.drag(); } });
  window.addEventListener('mouseup', () => { down = null; });
  document.addEventListener('dragstart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
    else if (e.key === ' ') { e.preventDefault(); if (!e.repeat) run('play'); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && s.d) { e.preventDefault(); if (e.ctrlKey) run(e.key === 'ArrowLeft' ? 'prev' : 'next'); else seek(pos() + (e.key === 'ArrowLeft' ? -5 : 5)); }
  });

  function hide() { if (PV) return; card.classList.remove('open'); setTimeout(() => api()?.hide(), root.classList.contains('lite') ? 0 : 130); }
  window.__hide = hide;
  window.__open = () => { card.classList.add('open'); opened = true; see(); };
  const vis = () => {   // hidden window: no clock, and the main window stops sending
    clearInterval(timer);
    if (document.hidden) { cancelAnimationFrame(tick); card.classList.remove('open'); say({ bye: true }); } else { say({ hello: true }); timer = setInterval(clock, 250); }
  };
  document.addEventListener('visibilitychange', vis); choose(); vis(); if (PV) card.classList.add('open');
})();
