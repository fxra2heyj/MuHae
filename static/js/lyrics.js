/* lyrics.js - synced lyrics panel: highlight, eased auto-scroll, blur by distance, click to seek, romanization. */
(function () {
  'use strict';
  const MH = window.MH, a = document.getElementById('audio');
  const wrap = MH.$('#lyWrap'), box = MH.$('#lyBox'), modeBtn = MH.$('#lyMode');
  const MODES = ['orig', 'both', 'romaji'], MODE_LABEL = { orig: 'Original', both: 'Both', romaji: 'Romaji' };
  const L = MH.lyrics = { id: null, lines: [], synced: false, hasRoman: false, status: 'idle' };
  let active = -1, visible = false, raf = 0, last = 0, userUntil = 0, curScroll = 0, snap = true, els = [];

  function lineHtml(l, i) {
    const m = MH.settings.lyMode, rom = l.romaji && l.romaji.trim();
    const main = m === 'romaji' && rom ? rom : l.text;
    const sub = m === 'both' && rom ? `<span class="ly-r">${MH.esc(rom)}</span>` : '';
    return `<div class="ly-line" data-i="${i}" ${l.t != null ? `data-t="${l.t}"` : ''}><span class="ly-o">${MH.esc(main)}</span>${sub}</div>`;
  }

  function render() {
    wrap.style.setProperty('--ly-fs', MH.settings.lyFs + 'px');
    modeBtn.hidden = !L.hasRoman; modeBtn.textContent = MODE_LABEL[MH.settings.lyMode];
    if (L.status === 'loading') box.innerHTML = '<p class="ly-msg">Loading lyrics...</p>';
    else if (L.status !== 'ok') box.innerHTML = '<p class="ly-msg">No lyrics found for this song.</p>';
    else box.innerHTML = L.lines.map(lineHtml).join('');
    box.classList.toggle('plain', L.status === 'ok' && !L.synced);
    els = MH.$$('.ly-line', box); active = -1; snap = true; paint(true);
  }

  async function load(track) {
    if (!track || L.id === track.id) return;
    L.id = track.id; L.status = 'loading'; L.lines = []; render();
    let j = await MH.offline.lyrics(track.id).catch(() => null);
    if (!j) j = await MH.api('/api/muhae/lyrics', { title: track.title, artist: track.artist, duration: Math.round(track.duration || 0), id: track.id }).catch(() => null);
    if (L.id !== track.id) return;
    const d = j && j.lyrics;
    if (d && d.found) {
      L.synced = !!d.synced; L.hasRoman = !!d.has_romanization;
      if (L.synced) L.lines = d.lines.map((x) => ({ t: x.time, text: x.text, romaji: x.romaji }));
      else {
        const src = (d.plain_lines && d.plain_lines.length ? d.plain_lines : d.lines) || [];
        L.lines = src.map((x) => (typeof x === 'string' ? { text: x } : { text: x.text, romaji: x.romaji }));
      }
      L.status = L.lines.length ? 'ok' : 'none';
    } else L.status = 'none';
    render();
  }

  function indexAt(pos) {
    let lo = 0, hi = L.lines.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (L.lines[m].t <= pos) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }

  // Distance drives blur/opacity through --d; classes drive the highlight transitions.
  function paint(force) {
    if (!els.length) return;
    const idx = L.synced ? indexAt(a.currentTime + 0.25) : -1;
    if (!force && idx === active) return;
    active = idx;
    els.forEach((el, i) => {
      const d = idx < 0 ? 0 : Math.min(Math.abs(i - idx), 6);
      el.style.setProperty('--d', d);
      el.classList.toggle('on', i === idx);
      el.classList.toggle('past', idx >= 0 && i < idx);
    });
  }

  function tick(now) {
    raf = visible ? requestAnimationFrame(tick) : 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    paint(false);
    if (!L.synced || active < 0 || now < userUntil) { curScroll = wrap.scrollTop; return; }
    const el = els[active];
    const target = Math.max(0, el.offsetTop + el.offsetHeight / 2 - wrap.clientHeight * 0.38);
    curScroll = snap ? target : curScroll + (target - curScroll) * (1 - Math.exp(-dt * 5.5));
    snap = false;
    wrap.scrollTop = curScroll;
  }

  L.setVisible = (v) => {
    visible = v;
    if (v) { snap = true; if (MH.player.cur) load(MH.player.cur); paint(true); if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  };
  L.reload = () => { L.id = null; if (visible && MH.player.cur) load(MH.player.cur); };

  MH.on('track', () => {
    // Drop stale lyrics immediately; fetch only while the panel is visible.
    if (MH.player.cur && L.id !== MH.player.cur.id) { L.id = null; L.status = 'idle'; L.lines = []; els = []; box.innerHTML = ''; if (visible) load(MH.player.cur); }
  });

  ['wheel', 'touchstart', 'pointerdown'].forEach((ev) => wrap.addEventListener(ev, () => { userUntil = performance.now() + 3000; }, { passive: true }));
  box.addEventListener('click', (e) => {
    const el = e.target.closest('[data-t]'); if (!el) return;
    snap = false; userUntil = 0; MH.player.seek(+el.dataset.t);
  });
  modeBtn.addEventListener('click', () => {
    MH.settings.lyMode = MODES[(MODES.indexOf(MH.settings.lyMode) + 1) % 3]; MH.saveSettings(); render();
  });
  const size = (d) => { MH.settings.lyFs = Math.max(18, Math.min(52, MH.settings.lyFs + d)); MH.saveSettings(); wrap.style.setProperty('--ly-fs', MH.settings.lyFs + 'px'); };
  MH.$('#lyMinus').addEventListener('click', () => size(-4));
  MH.$('#lyPlus').addEventListener('click', () => size(4));
  wrap.style.setProperty('--ly-fs', MH.settings.lyFs + 'px');
})();
