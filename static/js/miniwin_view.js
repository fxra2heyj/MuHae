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
    place(b, w, h, scr, hold) {
      const { kx, ky } = hold || G.anchor(b, scr);
      const fit = (v, size, lo, hi, room) => { if (scr) v = Math.max(lo, Math.min(v, hi - size)); return Math.round(Math.max(16, Math.min(v, room - size - 16))); };
      return { x: fit(b.x + (b.w - w) * kx, w, scr && scr.l, scr && scr.r, G.W), y: fit(b.y + (b.h - h) * ky, h, scr && scr.t, scr && scr.b, G.H), w, h };
    },
    union: (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; },
    pick: (items, t) => { let i = -1; while (i + 1 < items.length && items[i + 1].s <= t) i++; return i; },
  };
  if (!window.document) return;
  const $ = (id) => document.getElementById(id), root = document.documentElement, card = $('card'), ch = new BroadcastChannel('muhae-mini');
  const api = () => window.pywebview && window.pywebview.api, say = (m) => ch.postMessage(m);
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const icon = (b, n) => { const u = b.querySelector('use'), h = '#i-' + n; if (u.getAttribute('href') !== h) { u.setAttribute('href', h); b.classList.remove('swap'); void b.offsetWidth; b.classList.add('swap'); } };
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
      for (const box of [$('art'), $('bg')]) {
        const old = [...box.querySelectorAll('img')], im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.draggable = false;
        if (url) { im.src = url; box.append(im); }
        old.forEach((o) => { if (url) setTimeout(() => o.remove(), 420); else o.remove(); });
      }
      $('art').classList.toggle('has', !!url);
    };
    if (!url) return put();
    const pre = new Image(); pre.referrerPolicy = 'no-referrer'; pre.src = url; pre.decode().then(put, () => { if (cover === url) { url = ''; cover = ''; put(); } });
  }
  const mat = () => ({ ...s.glass, blur: mode ? s.glass.blur * 0.4 : s.glass.blur });   // the capsule is small: with less blur the cover still reads as a picture bent by glass
  // see-through: the screen behind the window instead of the cover
  let seeOn = null, opened = false;             // not before the window is on screen: Python is still setting it up
  function see() {
    const want = !!(s.glass && s.see), a = api(); if (!a?.see || !opened) return;
    if (want) MiniSee.set(s.glass);
    if (want === seeOn) return; seeOn = want; if (!want) { MiniSee.stop(); look(); } a.see(want);
  }
  const look = () => { card.classList.toggle('see', MiniSee.ready); card.classList.toggle('light', MiniSee.ready && MiniSee.light); };
  MiniSee.onready = MiniSee.onlight = look;
  function paint() {
    const has = !!s.title;
    card.classList.toggle('idle', !has); card.classList.toggle('busy', !!s.busy); card.classList.toggle('playing', !!s.playing);
    root.dataset.theme = s.theme || 'gray'; root.classList.toggle('lite', !!s.lite);
    root.classList.toggle('lg-on', !!s.glass);
    if (!s.glass) { lens?.destroy(); lens = null; } else if (lens) lens.update(mat()); else lens = LGLive.attach($('bg'), mat());
    see();
    if (s.solid) root.style.setProperty('--solid', s.solid);
    if ($('ti').textContent !== (s.title || 'Nothing playing')) { const t = $('txt'); t.classList.remove('in'); void t.offsetWidth; t.classList.add('in'); }
    text($('ti'), s.title || 'Nothing playing'); text($('ar'), s.artist || 'Pick a song in MuHae');
    $('txt').title = has ? `${s.title}\n${s.artist}` : '';
    [$('play'), $('lplay')].forEach((b) => { icon(b, s.playing ? 'pause' : 'play'); b.setAttribute('aria-label', s.playing ? 'Pause' : 'Play'); });
    const flag = (id, v) => { $(id).classList.toggle('on', !!v); $(id).setAttribute('aria-pressed', String(!!v)); };
    flag('like', s.liked); flag('shuffle', s.shuffle); flag('repeat', s.repeat && s.repeat !== 'off'); $('repeat').classList.toggle('one', s.repeat === 'one');
    document.querySelectorAll('[data-cmd]').forEach((b) => { b.disabled = !has; });
    setCover(s.cover || ''); clock(); lyrics();
  }
  // ---- shape and lyrics ----
  let box = { x: (G.W - G.CW) / 2, y: (G.H - G.CH) / 2, w: G.CW, h: G.CH }, ly = { items: [] }, over = false, hold = null, shown = '', line = null, tick = 0, cut = 0, leave = 0;
  const region = (b) => { const k = devicePixelRatio; api()?.shape?.(b.x * k, b.y * k, b.w * k, b.h * k); };
  const scr = () => { const l = screen.availLeft - window.screenX, t = screen.availTop - window.screenY; return window.screenX < -9000 ? null : { l, t, r: l + screen.availWidth, b: t + screen.availHeight }; };
  function shape(w, h, r) {
    const nb = G.place(box, Math.round(w), Math.round(h), scr(), hold);
    const el = $('box').style, same = ['x', 'y', 'w', 'h'].every((k) => nb[k] === box[k]) && el.width; if (same) return;
    region(G.union(box, nb)); clearTimeout(cut);                                    // room for both shapes while it moves; then only the new one takes clicks
    lens?.update({ lens: false }); cut = setTimeout(() => { region(box); lens?.update({ lens: true }); }, 560);
    MiniSee.frame(); box = nb; el.left = nb.x + 'px'; el.top = nb.y + 'px'; el.width = nb.w + 'px'; el.height = nb.h + 'px'; el.setProperty('--r', r + 'px');
  }
  const DOTS = '\u2022\u2022\u2022';
  function now() {
    const it = ly.id === s.id ? ly.items[G.pick(ly.items, pos() - (ly.off || 0))] : null;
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
    if (!mode) return shape(G.CW, G.CH, 22);
    if (!line) return;
    const z = line.offsetWidth ? line.getBoundingClientRect().width / line.offsetWidth || 1 : 1, r = document.createRange();
    let tw = 0; for (const d of line.children) { r.selectNodeContents(d); for (const q of r.getClientRects()) tw = Math.max(tw, q.right - line.getBoundingClientRect().left); }        // the widest row: a balanced text is narrower than its box
    let w = Math.max(over ? 236 : 112, tw / z + 78), th = Math.max(54, line.offsetHeight + 22);
    if (hold) { w = Math.max(w, box.w); th = Math.max(th, box.h - 42); } else if (over && !G.anchor(box, scr()).ky) th = Math.max(th, 79);   // at the top of the screen it can only grow down: room for three rows at once
    card.style.setProperty('--lh', th + 'px'); shape(w, th + (over ? 42 : 0), Math.min(27, th / 2));
  }
  // While the pointer is on the capsule its buttons stay where they are: it only grows, away from them. Otherwise a new line (or Next) pulls them from under the pointer.
  function grab() {
    hold = null; size(); if (!over || !mode) return;
    hold = { kx: G.anchor(box, scr()).kx, ky: 1 };
    card.style.setProperty('--cw', box.w - 16 + 'px'); $('toCard').parentNode.dataset.at = hold.kx;
  }
  function lyrics() {
    cancelAnimationFrame(tick); card.classList.toggle('lyr', mode); $('lv').inert = !mode; $('col').inert = mode;
    if (!mode) { size(); return; }
    const it = now(), k = it.title ? it.x + '\n' + it.r : it.k || (it.k = JSON.stringify(it));   // text key: the same line sent again does not animate again
    if (k !== shown) {
      const old = line; shown = k; line = build(it); $('lines').append(line);
      if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 240); }
      size();
    }
    wipe(); if (s.playing && !s.busy && !document.hidden) tick = requestAnimationFrame(lyrics);
  }
  const setMode = (v) => { mode = v; localStorage.setItem('muhae.miniLy', v ? '1' : '0'); over = v && card.matches(':hover'); if (s.glass) lens?.update(mat()); card.classList.toggle('over', over); hold = null; lyrics(); grab(); };
  const hover = (v) => { clearTimeout(leave); if (v === over || !mode) return; leave = setTimeout(() => { over = v; card.classList.toggle('over', v); grab(); }, v ? 90 : 380); };
  card.addEventListener('mouseenter', () => hover(true)); card.addEventListener('mouseleave', () => hover(false));
  $('lv').addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) hover(true); }); $('lv').addEventListener('focusout', () => { if (!card.matches(':hover')) hover(false); });
  window.addEventListener('pywebviewready', () => region(box));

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
  const bar = $('scrub'), at = (e) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  bar.addEventListener('pointerdown', (e) => { if (e.button || !s.d) return; bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); drag = at(e); clock(); });
  bar.addEventListener('pointermove', (e) => { if (drag != null) { drag = at(e); clock(); } });
  bar.addEventListener('pointerup', () => { if (drag == null) return; const t = drag * s.d; drag = null; bar.classList.remove('drag'); seek(t); });
  bar.addEventListener('pointercancel', () => { drag = null; bar.classList.remove('drag'); clock(); });
  // Moving the window: one call hands the drag to Windows, which then follows the mouse by itself.
  let down = null;
  card.addEventListener('mousedown', (e) => { down = e.button || e.target.closest('button:not(#art), .scrub') ? null : [e.screenX, e.screenY]; });
  window.addEventListener('mousemove', (e) => { if (down && e.buttons & 1 && Math.hypot(e.screenX - down[0], e.screenY - down[1]) > 3) { down = null; api()?.drag(); } });
  window.addEventListener('mouseup', () => { down = null; });
  document.addEventListener('dragstart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
    else if (e.key === ' ') { e.preventDefault(); if (!e.repeat) run('play'); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && s.d) { e.preventDefault(); if (e.ctrlKey) run(e.key === 'ArrowLeft' ? 'prev' : 'next'); else seek(pos() + (e.key === 'ArrowLeft' ? -5 : 5)); }
  });

  function hide() { card.classList.remove('open'); setTimeout(() => api()?.hide(), root.classList.contains('lite') ? 0 : 130); }
  window.__hide = hide;
  window.__open = () => { card.classList.add('open'); opened = true; see(); };
  const vis = () => {   // hidden window: no clock, and the main window stops sending
    clearInterval(timer);
    if (document.hidden) { cancelAnimationFrame(tick); card.classList.remove('open'); say({ bye: true }); } else { say({ hello: true }); timer = setInterval(clock, 250); }
  };
  document.addEventListener('visibilitychange', vis); paint(); vis();
})();
