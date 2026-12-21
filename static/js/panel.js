(function () {
  'use strict';
  // Docked lyrics / Up Next panel. It does not fork the lyrics or queue views: the existing #fsSide node
  // (toolbar + lyrics + queue) is moved into this panel or back into the full-screen player, one place at a time.
  const MH = window.MH, P = MH.player, $ = MH.$;
  const lp = $('#lp'), lpBody = $('#lpBody'), fs = $('#fs'), fsSide = $('#fsSide'), fsBody = $('#fsBody'), root = document.documentElement;
  const MIN = 300, DEF = 380, grip = $('#lpGrip');
  const S = () => MH.settings;
  const st = MH.panel = { open: false, tab: 'lyrics', fsClosed: () => {}, fsOpening: () => {}, state: () => (st.open ? st.tab : '') };
  const maxW = () => Math.max(MIN, Math.min(560, Math.round(innerWidth * 0.45)));
  let width = Math.max(MIN, Math.min(560, +MH.store.get('lpw', DEF) || DEF));
  const wNow = () => Math.max(MIN, Math.min(maxW(), width));
  const mode = () => (innerWidth > 900 ? 'dock' : innerWidth > 600 ? 'over' : 'sheet');
  const remember = () => S().lpRemember !== false;

  // The reserved column (--lp-sp) is tweened here, not by a CSS transition: a transition that stalls (throttled or hidden
  // webview, interrupted style recalc) strands a half-open strip. The timer always lands the exact final value.
  let spV = 0, spRaf = 0, spTimer = 0;
  // --lp-sp is registered non-inherited (perf.css) and set on its two consumers only: tweening it on :root restyled the whole document every frame
  const spEls = [$('#app'), $('#mini')].filter(Boolean);
  const putSp = (v) => { spV = v; spEls.forEach((e) => e.style.setProperty('--lp-sp', v + 'px')); };
  function setSp(to, instant) {
    cancelAnimationFrame(spRaf); clearTimeout(spTimer);
    const from = spV, d = instant || MH.lite() || from === to || document.hidden ? 0 : 440, t0 = performance.now();
    if (!d) return putSp(to);
    const step = (t) => { const k = Math.min(1, (t - t0) / d); putSp(Math.round((from + (to - from) * (1 - Math.pow(1 - k, 4))) * 10) / 10); if (k < 1) spRaf = requestAnimationFrame(step); };
    spRaf = requestAnimationFrame(step); spTimer = setTimeout(() => { cancelAnimationFrame(spRaf); putSp(to); }, d + 60);
  }
  function layout(instant) {
    const m = mode(), w = wNow();
    lp.dataset.mode = m; lp.style.setProperty('--lp-w', w + 'px');
    setSp(st.open && m === 'dock' ? w : 0, instant);
    grip.setAttribute('aria-valuenow', w); grip.setAttribute('aria-valuemin', MIN); grip.setAttribute('aria-valuemax', maxW());
  }
  // Same safety net for the panel's own slide / hand-over transitions: snap to the final pose if one stalls half-way.
  let setT = 0;
  const settle = () => {
    clearTimeout(setT);
    setT = setTimeout(() => { lp.style.transition = 'none'; void lp.offsetWidth; lp.style.transition = ''; layout(true); }, 620);
  };
  const persist = () => { MH.store.set('lp', { open: remember() && st.open, tab: st.tab }); };

  // lyrics are only animated while their view is on screen
  MH.syncLy = () => {
    const v = !fs.hidden ? MH.isFS() && fs.dataset.side === 'lyrics' : st.open && st.tab === 'lyrics';
    MH.lyrics.setVisible(!!v);
  };
  function place() {
    const want = fs.hidden && st.open ? lpBody : fsBody;
    if (fsSide.parentNode !== want) want.appendChild(fsSide);
    if (want === lpBody) fsSide.dataset.pm = st.tab; else delete fsSide.dataset.pm;
  }

  function head() {
    const t = P.cur; if (!t) return;
    const swapped = lp.dataset.tid !== t.id; lp.dataset.tid = t.id;
    $('#lpTitle').textContent = t.title; $('#lpArtist').textContent = t.artist;
    $('#lpCover').src = MH.thumb(t.thumbnail, 96);
    if (swapped && lp.classList.contains('open')) { MH.fadeIn($('#lpCover')); MH.slideIn($('#lpTitle'), 0); MH.slideIn($('#lpArtist'), 40); }
  }
  function buttons() {
    const on = st.open;
    [['mLyrics', 'lyrics', 'Lyrics (Y)'], ['mQueue', 'queue', 'Queue (Q)']].forEach(([id, t, tip]) => {
      const b = $('#' + id), v = on && st.tab === t; b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); b.title = tip;
    });
    lp.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === st.tab)));
  }
  function setTab(t) {
    st.tab = t; if (!fs.hidden) return;
    place(); buttons(); MH.syncLy();
    if (t === 'queue') MH.queueEnter();
    persist();
  }
  function setOpen(v, t) {
    if (t) st.tab = t;
    if (v && !P.cur) return;
    st.open = v; lp.classList.toggle('open', v); lp.inert = !v;
    if (v) { head(); lp.classList.remove('fsx'); if (fs.hidden) place(); }
    layout(); buttons(); persist(); settle();
    if (fs.hidden) { MH.syncLy(); if (v && st.tab === 'queue') MH.queueEnter(); }
  }
  const inFs = () => !fs.hidden && MH.isFS();
  MH.openLyricsPanel = (t) => {
    if (inFs()) { if (fs.dataset.side !== t) MH.toggleFsSide(t); return; }
    if (st.open && st.tab !== t) setTab(t); else if (!st.open) setOpen(true, t);
    buttons();
  };
  MH.toggleLyricsPanel = (t) => {
    t = t || 'lyrics';
    if (inFs()) return MH.toggleFsSide(t);
    if (st.open && st.tab === t) setOpen(false); else if (st.open) setTab(t); else setOpen(true, t);
  };

  // hand-over with the full-screen player
  st.fsOpening = () => { if (st.open) { lp.classList.add('fsx'); } place(); };
  st.fsClosed = () => {
    if (!st.open) return;
    const s = fs.dataset.side; if (s === 'lyrics' || s === 'queue') st.tab = s;
    place(); buttons(); MH.syncLy(); lp.classList.remove('fsx'); persist(); settle();
    if (st.tab === 'queue') MH.renderQueue();
  };
  $('#lpFs').addEventListener('click', () => MH.openFS(st.tab));
  $('#lpClose').addEventListener('click', () => { setOpen(false); const b = $(st.tab === 'queue' ? '#mQueue' : '#mLyrics'); b && b.focus({ preventScroll: true }); });
  lp.querySelector('.lp-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b && b.dataset.tab !== st.tab) setTab(b.dataset.tab); });
  lp.querySelector('.lp-tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); const t = st.tab === 'lyrics' ? 'queue' : 'lyrics'; setTab(t); $('#lpTab' + (t === 'queue' ? 'Queue' : 'Lyrics')).focus();
  });
  // Esc closes the panel unless a menu, dialog or popover is above it
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !st.open || !fs.hidden || e.defaultPrevented) return;
    if ($('.menu:not(.out),.modal:not(.out),.eq-pop:not(.out),.vol-pop:not(.out)')) return;
    const ae = document.activeElement;
    if (ae && ae !== document.body && !lp.contains(ae) && !(ae.closest && ae.closest('#mini'))) return;
    e.preventDefault(); setOpen(false);
  });

  // resize by dragging the left edge
  grip.addEventListener('pointerdown', (e) => {
    if (mode() !== 'dock') return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId); root.classList.add('lp-rs'); lp.classList.add('rs');
    const move = (ev) => { width = Math.max(MIN, Math.min(maxW(), innerWidth - ev.clientX)); layout(true); };
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      root.classList.remove('lp-rs'); lp.classList.remove('rs'); MH.store.set('lpw', wNow());
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0; if (!d) return;
    e.preventDefault(); width = Math.max(MIN, Math.min(maxW(), wNow() + d)); layout(true); MH.store.set('lpw', width);
  });
  grip.addEventListener('dblclick', () => { width = DEF; layout(true); MH.store.set('lpw', DEF); });
  addEventListener('resize', () => layout(true));
  document.addEventListener('visibilitychange', () => layout(true));   // a hidden webview may have frozen the tween

  MH.on('track', head);
  MH.on('track', () => { if (restore) { const r = restore; restore = null; setOpen(true, r.tab); } });
  let restore = null;
  { const r = remember() && MH.store.get('lp', null); if (r && r.open) restore = { tab: r.tab === 'queue' ? 'queue' : 'lyrics' }; if (r && r.tab) st.tab = r.tab === 'queue' ? 'queue' : 'lyrics'; }
  layout(); buttons();
  if (restore && P.cur) { const r = restore; restore = null; setOpen(true, r.tab); }
  MH.on('settings', () => { if (!remember()) MH.store.set('lp', { open: false, tab: st.tab }); });
})();
