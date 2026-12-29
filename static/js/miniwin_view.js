// The always-on-top mini player window. Shows a click at once, then takes the truth from the main window (static/js/miniwin.js).
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id), root = document.documentElement, card = $('card'), ch = new BroadcastChannel('muhae-mini');
  const api = () => window.pywebview && window.pywebview.api, say = (m) => ch.postMessage(m);
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const icon = (b, n) => { const u = b.querySelector('use'), h = '#i-' + n; if (u.getAttribute('href') !== h) { u.setAttribute('href', h); b.classList.remove('swap'); void b.offsetWidth; b.classList.add('swap'); } };
  let s = {}, lens = null, drag = null, settle = 0, cover = null, timer = 0;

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
  function paint() {
    const has = !!s.title;
    card.classList.toggle('idle', !has); card.classList.toggle('busy', !!s.busy); card.classList.toggle('playing', !!s.playing);
    root.dataset.theme = s.theme || 'gray'; root.classList.toggle('lite', !!s.lite);
    root.classList.toggle('lg-on', !!s.glass);
    if (!s.glass) { lens?.destroy(); lens = null; } else if (lens) lens.update(s.glass); else lens = LGLive.attach($('glass'), s.glass);
    if (s.solid) root.style.setProperty('--solid', s.solid);
    if ($('ti').textContent !== (s.title || 'Nothing playing')) { const t = $('txt'); t.classList.remove('in'); void t.offsetWidth; t.classList.add('in'); }
    text($('ti'), s.title || 'Nothing playing'); text($('ar'), s.artist || 'Pick a song in MuHae');
    $('txt').title = has ? `${s.title}\n${s.artist}` : '';
    icon($('play'), s.playing ? 'pause' : 'play'); $('play').setAttribute('aria-label', s.playing ? 'Pause' : 'Play');
    const flag = (id, v) => { $(id).classList.toggle('on', !!v); $(id).setAttribute('aria-pressed', String(!!v)); };
    flag('like', s.liked); flag('shuffle', s.shuffle); flag('repeat', s.repeat && s.repeat !== 'off'); $('repeat').classList.toggle('one', s.repeat === 'one');
    document.querySelectorAll('[data-cmd]').forEach((b) => { b.disabled = !has; });
    setCover(s.cover || ''); clock();
  }
  ch.onmessage = ({ data: m }) => {
    if (m.up && !document.hidden) say({ hello: true });
    if (m.state) { clearTimeout(settle); s = m.state; paint(); }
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
    if (b.dataset.cmd) run(b.dataset.cmd); else if (b.id === 'close') hide(); else if (b.id === 'art') api()?.show_main();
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
  window.__open = () => card.classList.add('open');
  const vis = () => {   // hidden window: no clock, and the main window stops sending
    clearInterval(timer);
    if (document.hidden) { card.classList.remove('open'); say({ bye: true }); } else { say({ hello: true }); timer = setInterval(clock, 250); }
  };
  document.addEventListener('visibilitychange', vis); paint(); vis();
})();
