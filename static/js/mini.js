(function () {
  'use strict';
  const MH = window.MH, P = MH.player, a = MH.audio, $ = MH.$, S = MH.settings;
  const mini = $('#mini'), cv = $('#miniCv'), cover = $('#miniCover'), scrub = $('#miniScrub'), txt = $('#miniOpen');
  const BTN = ['shuffle', 'repeat', 'like', 'lyrics', 'queue'];

  // ---- settings (Settings > Appearance > Mini player) ----
  const mk = (key, title, sum, kind, extra) => Object.assign({ kind, key, icon: 'sliders', title, sum }, extra);
  MH.miniItems = [
    { kind: 'group', title: 'Mini player' },
    mk('miniStyle', 'Mini player style', 'Floating pill or a docked bar across the bottom.', 'select', { opts: [['float', 'Floating pill'], ['dock', 'Docked full-width']] }),
    mk('miniCompact', 'Compact mini player', 'A smaller, lower bar.', 'toggle'),
    mk('miniRadius', 'Mini player corner radius', 'Roundness of the floating pill. Also used by Liquid glass.', 'range', { min: 8, max: 28, step: 1, unit: 'px' }),
    mk('miniTime', 'Show time labels', 'Elapsed and total time next to the progress bar when there is room. Click the total to show time left.', 'toggle'),
    mk('miniPulse', 'Cover pulse animation', 'A soft ring and a tiny equalizer on the cover while a song plays.', 'toggle'),
    mk('miniTint', 'Tint from cover', 'A faint glow of the cover colors on the bar and the progress fill.', 'toggle'),
    mk('miniVol', 'Volume control', 'Popover opens on click. Inline keeps a slider in the bar when there is room.', 'select', { opts: [['pop', 'Popover'], ['inline', 'Inline slider']] }),
    mk('miniIdle', 'Show when nothing is playing', 'Keep the bar visible with a placeholder and disabled controls.', 'toggle'),
    mk('miniShuffle', 'Show shuffle button', 'Mini player button set.', 'toggle'),
    mk('miniRepeat', 'Show repeat button', 'Mini player button set.', 'toggle'),
    mk('miniLike', 'Show like button', 'Mini player button set.', 'toggle'),
    mk('miniLyrics', 'Show lyrics button', 'Mini player button set.', 'toggle'),
    mk('miniQueue', 'Show queue button', 'Mini player button set.', 'toggle'),
  ];

  let lastR = S.miniRadius;
  function apply() {
    const d = mini.dataset;
    d.style = S.miniStyle === 'dock' ? 'dock' : 'float';
    const on = (k, v) => { if (v) d[k] = ''; else delete d[k]; };
    on('compact', S.miniCompact); on('pulse', S.miniPulse); on('tint', S.miniTint);
    d.vol = S.miniVol === 'inline' ? 'inline' : 'pop';
    d.hide = BTN.filter((b) => !S['mini' + b[0].toUpperCase() + b.slice(1)]).join(' ');
    mini.classList.toggle('no-time', !S.miniTime);
    mini.style.setProperty('--mr', (S.miniRadius || 24) + 'px');
    if (S.miniRadius !== lastR) {   // keep the Liquid glass corner in step with the bar
      lastR = S.miniRadius; S.glass = Object.assign({}, S.glass, { radius: S.miniRadius, cornerRadius: S.miniRadius + 7 }); MH.saveSettings(); MH.emit('glass');
    }
    idle();
    syncVol(); measure();
  }
  const timeCss = document.head.appendChild(document.createElement('style'));
  timeCss.textContent = '.mini.no-time .mini-tm{display:none!important}';

  // ---- idle (nothing playing) ----
  function idle() {
    const none = !P.cur, show = !none || S.miniIdle;
    mini.hidden = !show; document.body.classList.toggle('mini-idle', none && show);
    mini.classList.toggle('idle', none);
    mini.querySelectorAll('button, input').forEach((b) => { if (b.id !== 'miniFs') b.disabled = none; });
    if (none) { $('#miniTitle').textContent = 'Nothing playing'; $('#miniArtist').textContent = 'Pick a song to start'; $('#miniCur').textContent = '0:00'; $('#miniDur').textContent = '0:00'; scrub.style.setProperty('--p', 0); }
    $('#miniFs').disabled = none;
  }

  // ---- progress: thumb, buffered range, time labels, aria ----
  let remain = !!MH.store.get('miniRemain', false);
  const dur = () => a.duration || (P.cur && P.cur.duration) || 0;
  function tick() {
    if (!P.cur) return;
    const d = dur(), c = P.needsLoad ? P.pendingSeek : a.currentTime || 0;
    if (!scrub.classList.contains('drag')) { scrub.style.setProperty('--p', d ? Math.min(1, c / d) : 0); $('#miniCur').textContent = MH.fmt(c); }
    $('#miniDur').textContent = remain ? '-' + MH.fmt(Math.max(0, d - c)) : MH.fmt(d);
    scrub.setAttribute('aria-valuetext', MH.fmt(c) + ' of ' + MH.fmt(d));
    let end = 0; const b = a.buffered;
    for (let i = 0; i < b.length; i++) if (b.start(i) <= c + 0.5 && b.end(i) >= end) end = b.end(i);
    $('.buf', scrub).style.transform = `scaleX(${d ? Math.min(1, end / d) : 0})`;
  }
  $('#miniDur').addEventListener('click', () => { remain = !remain; MH.store.set('miniRemain', remain); tick(); });
  scrub.addEventListener('pointermove', (e) => {
    if (!scrub.classList.contains('drag')) return;
    const r = scrub.getBoundingClientRect(), k = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    scrub.style.setProperty('--p', k); $('#miniCur').textContent = MH.fmt(k * dur());
  });
  scrub.addEventListener('keydown', (e) => {
    const d = dur(), at = (v) => { e.preventDefault(); P.seek(Math.max(0, Math.min(d, v))); };
    if (e.key === 'Home') at(0); else if (e.key === 'End') at(d - 0.5);
    else if (e.key === 'ArrowUp') at(a.currentTime + 5); else if (e.key === 'ArrowDown') at(a.currentTime - 5);
    else if (e.key === 'PageUp') at(a.currentTime + 30); else if (e.key === 'PageDown') at(a.currentTime - 30);
  });
  a.addEventListener('progress', tick);

  // ---- state, like burst, palette ----
  MH.on('state', () => mini.classList.toggle('is-buf', !!P.buffering));
  let wasLiked = false;
  MH.on('like', () => {
    const b = $('#mLike'), on = b.classList.contains('on');
    if (on && !wasLiked && !MH.lite()) { b.classList.remove('burst'); void b.offsetWidth; b.classList.add('burst'); setTimeout(() => b.classList.remove('burst'), 550); }
    wasLiked = on;
  });
  MH.on('palette', () => { const p = MH.palette, c = (p && p.accent ? p.accent : '255,255,255').split(',').map((v) => +v || 0); ['r', 'g', 'b'].forEach((k, i) => mini.style.setProperty('--ma-' + k, c[i])); });

  // ---- track change: cover crossfade, text fit ----
  let prevSrc = '';
  function measure() {
    txt.classList.remove('ov'); const ov = txt.scrollWidth - txt.clientWidth;
    if (ov > 2) { txt.classList.add('ov'); txt.style.setProperty('--ov', ov); txt.style.setProperty('--mdur', Math.max(4, ov / 28 + 2) + 's'); }
  }
  MH.on('track', () => {
    const n = cover.src;
    if (prevSrc && prevSrc !== n && !MH.lite() && !mini.hidden) {
      const g = cover.cloneNode(); g.removeAttribute('id'); g.src = prevSrc; g.setAttribute('aria-hidden', 'true'); g.style.cssText = 'position:absolute;inset:0;pointer-events:none';
      cv.insertBefore(g, cover.nextSibling); g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out' }).finished.then(() => g.remove(), () => g.remove());
    }
    prevSrc = n; idle(); requestAnimationFrame(measure); setTimeout(measure, 400); tick();
  });
  new ResizeObserver(MH.debounce ? MH.debounce(measure, 120) : measure).observe(mini);

  // ---- volume: inline slider, middle-click mute ----
  const vin = $('#mVolIn'), vol = () => (P.muted ? 0 : S.vol);
  function syncVol() { vin.value = vol(); vin.style.setProperty('--v', vol() * 100 + '%'); }
  vin.addEventListener('input', () => { P.setVolume(+vin.value); syncVol(); });
  vin.addEventListener('wheel', (e) => { e.preventDefault(); P.setVolume(Math.round((vol() + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100); }, { passive: false });
  $('.mini-act').addEventListener('click', (e) => { if (S.miniVol === 'inline' && e.target.closest('#mVol')) { e.stopImmediatePropagation(); P.setMuted(!P.muted); } }, true);
  $('#mVol').addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); P.setMuted(!P.muted); } });
  $('#mVol').addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  MH.on('mode', syncVol);

  // ---- overflow menu: the buttons the bar cannot fit at this width ----
  $('#mMore').addEventListener('click', (e) => {
    const gone = (id, k) => getComputedStyle($(id)).display === 'none' && !mini.dataset.hide.split(' ').includes(k);
    const items = [];
    if (gone('#mShuffle', 'shuffle')) items.push({ label: 'Shuffle' + (P.shuffle ? '  \u2713' : ''), icon: 'shuffle', fn: () => P.setShuffle(!P.shuffle) });
    if (gone('#mRepeat', 'repeat')) items.push({ label: 'Repeat: ' + P.repeat, icon: P.repeat === 'one' ? 'repeat1' : 'repeat', fn: () => P.cycleRepeat() });
    if (getComputedStyle($('.mini-vol')).display === 'none') items.push({ label: (P.muted ? 'Unmute' : 'Mute') + ` (${Math.round(vol() * 100)}%)`, icon: P.muted ? 'mute' : 'vol', fn: () => P.setMuted(!P.muted) });
    if (gone('#mLyrics', 'lyrics')) items.push({ label: 'Lyrics', icon: 'lyrics', fn: () => MH.toggleLyricsPanel('lyrics') });
    if (gone('#mQueue', 'queue')) items.push({ label: 'Queue', icon: 'queue', fn: () => MH.toggleLyricsPanel('queue') });
    items.push({ label: 'Open full-screen player', icon: 'monitor', fn: () => MH.openFS() });
    MH.menu(items, 0, 0, e.currentTarget);
  });

  // ---- tooltips with shortcut hints ----
  const TIPS = { mShuffle: ['Shuffle', 'S'], mPrev: ['Previous', 'Ctrl \u2190'], mPlay: [null, 'Space'], mNext: ['Next', 'Ctrl \u2192'], mRepeat: ['Repeat', 'R'], mLike: [null, 'L'], mVol: ['Volume', 'M'], mLyrics: ['Lyrics', 'Y'], mQueue: ['Queue', 'Q'], mMore: ['More controls'], miniFs: ['Full screen', 'F'], miniDur: ['Show time left'] };
  const tip = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'mini-tip' })); tip.setAttribute('aria-hidden', 'true');
  let tt = 0;
  const hideTip = () => { clearTimeout(tt); tip.classList.remove('on'); };
  function showTip(el) {
    const t = TIPS[el.id]; if (!t || el.disabled) return;
    tip.innerHTML = ''; tip.append(t[0] || el.getAttribute('aria-label')); if (t[1]) tip.appendChild(Object.assign(document.createElement('kbd'), { textContent: t[1] }));
    const r = el.getBoundingClientRect(), w = tip.offsetWidth;
    tip.style.left = Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6)) + 'px'; tip.style.top = (r.top - 36) + 'px'; tip.classList.add('on');
  }
  $('#miniFs').removeAttribute('title');
  mini.addEventListener('pointerover', (e) => { const b = e.target.closest && e.target.closest('button'); hideTip(); if (b && e.pointerType !== 'touch') tt = setTimeout(() => showTip(b), 450); });
  mini.addEventListener('pointerleave', hideTip); mini.addEventListener('pointerdown', hideTip); mini.addEventListener('focusout', hideTip);
  mini.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches('button:focus-visible')) showTip(e.target); });

  MH.on('settings', apply); MH.on('time', tick); MH.on('glass', () => { if (S.glass && S.glass.radius != null && S.glass.radius !== S.miniRadius && S.glass.radius >= 8 && S.glass.radius <= 28) { S.miniRadius = lastR = S.glass.radius; MH.saveSettings(); apply(); } });
  apply(); tick();
})();
