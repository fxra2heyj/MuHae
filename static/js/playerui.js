/* playerui.js - floating mini bar, full-screen player (morph from the pill), palette background, queue panel. */
(function () {
  'use strict';
  const MH = window.MH, P = MH.player, a = MH.audio, $ = MH.$;
  const mini = $('#mini'), fs = $('#fs'), fsCover = $('#fsCover'), miniCover = $('#miniCover');
  let scrubbing = false, lastFocus = null, token = 0, qEnter = false;
  const palCache = new Map();

  // ---- scrub bars (pointer drag, keyboard) ----
  function bindScrub(el) {
    const fill = $('.fill', el);
    const ratioAt = (e) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    const dur = () => a.duration || (P.cur && P.cur.duration) || 0;
    el.addEventListener('pointerdown', (e) => {
      if (!P.cur) return;
      scrubbing = true; el.setPointerCapture(e.pointerId); el.classList.add('drag');
      const move = (ev) => { fill.style.transform = `scaleX(${ratioAt(ev)})`; };
      const up = (ev) => {
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        el.classList.remove('drag'); scrubbing = false; P.seek(ratioAt(ev) * dur());
      };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      move(e);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); P.seek(a.currentTime + 5); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); P.seek(a.currentTime - 5); }
    });
  }
  bindScrub($('#miniScrub')); bindScrub($('#fsScrub'));

  // ---- renderers ----
  function renderTrack() {
    const t = P.cur; if (!t) return;
    mini.hidden = false; document.body.classList.add('has-track');
    const swapped = fsCover.dataset.tid !== t.id; fsCover.dataset.tid = t.id;
    $('#miniTitle').textContent = t.title; $('#miniArtist').textContent = t.artist;
    miniCover.src = MH.thumb(t.thumbnail, 120);
    fsCover.src = MH.thumb(t.thumbnail, 800);
    $('#fsTitle').textContent = t.title;
    $('#fsSub').textContent = [t.artist, t.album].filter(Boolean).join(' \u2022 ');
    $('#fsQuality').textContent = P.offline ? 'Downloaded \u2022 offline' : '';
    if (swapped) { ['miniTitle', 'miniArtist', 'fsTitle', 'fsSub'].forEach((id, i) => MH.slideIn($('#' + id), i % 2 * 40)); [miniCover, fsCover].forEach(MH.fadeIn); }
    renderLike(); applyPalette(t.thumbnail);
  }
  function renderState() {
    const ic = P.playing ? 'pause' : 'play';
    ['mPlay', 'fPlay'].forEach((id) => { const b = $('#' + id); MH.setIcon(b, ic); b.setAttribute('aria-label', P.playing ? 'Pause' : 'Play'); b.classList.toggle('buffering', P.buffering); });
    document.body.classList.toggle('is-playing', P.playing);
  }
  function renderMode() {
    ['mShuffle', 'fShuffle'].forEach((id) => $('#' + id).classList.toggle('on', P.shuffle));
    ['mRepeat', 'fRepeat'].forEach((id) => { const b = $('#' + id); b.classList.toggle('on', P.repeat !== 'off'); MH.setIcon(b, P.repeat === 'one' ? 'repeat1' : 'repeat'); });
    MH.setIcon($('#fMute'), P.muted || !a.volume ? 'mute' : 'vol');
    $('#fVol').value = P.muted ? 0 : MH.settings.vol; volFill();
  }
  const volFill = () => { const v = $('#fVol'); v.style.setProperty('--v', (v.value * 100) + '%'); };
  function renderTime() {
    if (scrubbing) return;
    const d = a.duration || (P.cur && P.cur.duration) || 0, c = P.needsLoad ? P.pendingSeek : a.currentTime || 0;
    const r = d ? Math.min(1, c / d) : 0;
    ['miniScrub', 'fsScrub'].forEach((id) => { const s = $('#' + id); $('.fill', s).style.transform = `scaleX(${r})`; s.setAttribute('aria-valuenow', Math.round(r * 100)); });
    $('#fsCur').textContent = MH.fmt(c); $('#fsDur').textContent = MH.fmt(d);
  }
  function renderLike() {
    const on = !!(P.cur && MH.liked.has(P.cur.id));
    const set = (b, v) => { if (b.classList.contains('on') === v) return; b.classList.toggle('on', v); if (v) MH.pop(b); };
    ['mLike', 'fsLike'].forEach((id) => { const b = $('#' + id); set(b, on); b.setAttribute('aria-label', on ? 'Unlike' : 'Like'); });
    MH.$$('[data-like-id]').forEach((el) => set(el, MH.liked.has(el.dataset.likeId)));
  }
  function renderQueue() {
    if (fs.hidden) return;
    const q = $('#qBox');
    if (!P.queue.length) { q.innerHTML = '<p class="ly-msg">Queue is empty.</p>'; return; }
    q.classList.toggle('q-enter', qEnter);
    q.innerHTML = P.queue.map((t, i) => `<div class="q-row ${i === P.index ? 'now' : ''}" style="--i:${Math.min(i, 14)}" data-q="${i}" role="button" tabindex="0">
      ${MH.img(t.thumbnail, 96)}<div class="q-t"><b>${MH.esc(t.title)}</b><span>${MH.esc(t.artist)}</span></div>
      ${i === P.index ? '' : `<button class="ib sm" data-qrm="${i}" aria-label="Remove from queue">${MH.ic('close')}</button>`}</div>`).join('');
    const now = $('.q-row.now', q); if (now && fs.dataset.side === 'queue') now.scrollIntoView({ block: 'center' });
  }
  $('#qBox').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-qrm]');
    if (rm) {
      const row = rm.closest('.q-row'), h = row.offsetHeight, idx = +rm.dataset.qrm;
      if (MH.lite()) return P.removeAt(idx);
      row.style.pointerEvents = 'none'; row.style.overflow = 'hidden';
      return row.animate([{ height: h + 'px', opacity: 1, transform: 'none' }, { height: 0, opacity: 0, transform: 'translateX(24px)', paddingTop: 0, paddingBottom: 0 }],
        { duration: 240, easing: 'cubic-bezier(.2,0,0,1)', fill: 'forwards' }).finished.then(() => P.removeAt(idx)).catch(() => P.removeAt(idx));
    }
    const row = e.target.closest('[data-q]'); if (row) P.load(+row.dataset.q);
  });

  async function loadQuality() {
    const t = P.cur; if (!t) return;
    const j = await MH.api(`/api/muhae/stream-info/${t.id}?quality=${MH.settings.quality}`).catch(() => null);
    if (!j || !j.success || P.cur !== t) return;
    $('#fsQuality').textContent = [j.codec, j.bitrate && j.bitrate + ' kbps', j.quality, P.offline && 'Downloaded'].filter(Boolean).join(' \u2022 ');
  }
  a.addEventListener('loadedmetadata', loadQuality);

  // ---- cover-colored background: blurred cover copies + palette gradient (neutral covers stay gray) ----
  let bgUrl = null;
  function swapBg(url) {
    if (url === bgUrl) return;
    bgUrl = url;
    const layers = MH.$$('.bg-layer', fs), next = layers.find((l) => !l.classList.contains('on')), prev = layers.find((l) => l.classList.contains('on'));
    next.style.setProperty('--cover', url ? `url("${MH.thumb(url, 400)}")` : 'none');
    next.style.setProperty('--tiny', 'none');
    next.classList.add('on'); if (prev) prev.classList.toggle('on', false);
  }
  async function applyPalette(url) {
    const my = ++token;
    swapBg(url);
    let p = palCache.get(url);
    if (p === undefined) {
      p = null;
      if (url) { const j = await MH.api('/api/muhae/cover-color?url=' + encodeURIComponent(MH.thumb(url, 120))).catch(() => null); if (j && j.success) p = j; }
      palCache.set(url, p);
    }
    if (my !== token) return;
    const rgb = (c) => (c ? c.join(',') : '');
    MH.palette = p ? { rgb: rgb(p.rgb), deep: rgb(p.deep), accent: rgb(p.accent), neutral: p.neutral } : null;
    const setCh = (pre, str) => str.split(',').forEach((v, i) => fs.style.setProperty('--' + pre + 'rgb'[i], v.trim()));   // registered numeric channels ease over 600ms
    setCh('p', MH.palette ? MH.palette.rgb : '90,90,96'); setCh('d', MH.palette ? MH.palette.deep : '16,16,18');
    fs.classList.toggle('neutral', !!(p && p.neutral));
    const on = MH.$('.bg-layer.on', fs);   // lite mode paints this tiny palette image instead of the blurred cover
    if (on && p) on.style.setProperty('--tiny', `url(${p.tiny})`);
  }
  const applyBgPref = () => fs.classList.toggle('plain', !MH.settings.coloredBg);
  MH.on('settings', applyBgPref); applyBgPref();

  // ---- full-screen open / close (clip-path + cover FLIP morph) ----
  function setSide(s) {
    fs.dataset.side = s || '';
    $('#fLyrics').classList.toggle('on', s === 'lyrics'); $('#fQueue').classList.toggle('on', s === 'queue');
    $('#tabLyrics').setAttribute('aria-selected', s === 'lyrics'); $('#tabQueue').setAttribute('aria-selected', s === 'queue');
    MH.lyrics.setVisible(!fs.hidden && s === 'lyrics');
    if (s === 'queue') { qEnter = true; renderQueue(); setTimeout(() => { qEnter = false; $('#qBox').classList.remove('q-enter'); }, 700); }
    MH.store.set('side', s || '');
  }
  const toggleSide = (s) => setSide(fs.dataset.side === s ? '' : s);

  // ---- open / close morph: one spring-driven progress p (0 = mini pill, 1 = full screen), interruptible, measured once ----
  let prog = 0, vel = 0, target = 0, raf = 0, lastT = 0, geo = null, waiters = [];
  const fsBg = $('#fsBg'), fsSide = $('#fsSide'), CH = '.fs-top, .fs-info > *, .fs-foot';
  const kidsEls = () => MH.$$(CH, fs).concat(fs.dataset.side ? [fsSide] : []);
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  function clearInline() {
    ['clipPath', 'opacity', 'background'].forEach((k) => { fs.style[k] = ''; });
    fsBg.style.opacity = ''; fsCover.style.transform = ''; fsCover.style.borderRadius = ''; fsCover.style.transformOrigin = '';
    fsSide.style.opacity = ''; fsSide.style.transform = '';
    MH.$$(CH, fs).forEach((el) => { el.style.opacity = ''; el.style.transform = ''; });
  }
  function measure() {
    clearInline();
    const m = mini.getBoundingClientRect(), mc = miniCover.getBoundingClientRect(), fc = fsCover.getBoundingClientRect();
    geo = { t: m.top, r: innerWidth - m.right, b: innerHeight - m.bottom, l: m.left, rad: 24, dx: mc.left - fc.left, dy: mc.top - fc.top, s: fc.width ? mc.width / fc.width : 1 };
  }
  function apply(p) {
    const q = clamp01(p);
    if (MH.lite() || !geo) { fs.style.opacity = q; return; }
    const g = geo, ip = 1 - q, sc = 1 - (1 - g.s) * ip;
    fs.style.background = 'transparent';   // the real mini bar shows through while the pill expands: no pop
    fs.style.clipPath = `inset(${g.t * ip}px ${g.r * ip}px ${g.b * ip}px ${g.l * ip}px round ${g.rad * ip}px)`;
    fsBg.style.opacity = clamp01(q / 0.3);
    fsCover.style.transformOrigin = '0 0';
    fsCover.style.transform = `translate3d(${g.dx * ip}px,${g.dy * ip}px,0) scale(${sc})`;
    fsCover.style.borderRadius = `${(6 * ip + 14 * q) / sc}px`;
    kidsEls().forEach((el, i) => {
      const e = 1 - Math.pow(1 - clamp01((q - 0.32 - i * 0.035) / 0.5), 3);
      el.style.opacity = e; el.style.transform = `translate3d(0,${(1 - e) * 24}px,0)`;
    });
  }
  function finish() {
    raf = 0; prog = target; vel = 0;
    document.body.classList.remove('fs-morph');
    clearInline();
    if (!target) {
      fs.hidden = true; document.body.classList.remove('fs-open');
      if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }
    waiters.splice(0).forEach((r) => r());
  }
  function stepFrame(t) {
    const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016); lastT = t;
    const k = target ? 120 : 170, c = 2 * Math.sqrt(k) * (target ? 0.86 : 0.95), n = Math.ceil(dt * 240), h = dt / n;
    for (let i = 0; i < n; i++) { vel += (-k * (prog - target) - c * vel) * h; prog += vel * h; }
    if (MH.lite()) { prog = target === 1 ? Math.min(1, prog + dt / 0.15) : Math.max(0, prog - dt / 0.15); vel = 0; }   // lite: short plain fade, never a snap
    if (Math.abs(prog - target) < 0.0008 && Math.abs(vel) < 0.02) return finish();
    apply(prog); raf = requestAnimationFrame(stepFrame);
  }
  function go(to) {
    target = to;
    if (!raf) { measure(); lastT = performance.now(); apply(prog); raf = requestAnimationFrame(stepFrame); }
    return new Promise((r) => waiters.push(r));
  }

  MH.openFS = (side) => {
    if (!P.cur) return;
    if (!fs.hidden && target === 1) { if (side !== undefined) setSide(side); return; }
    if (fs.hidden) { lastFocus = document.activeElement; prog = 0; vel = 0; fs.hidden = false; document.body.classList.add('fs-open'); }
    document.body.classList.add('fs-morph');   // no grid/bg transitions or drift while flying: layout is final immediately
    setSide(side !== undefined ? side : MH.store.get('side', ''));
    renderTime(); renderQueue();
    go(1);
    $('#fsClose').focus({ preventScroll: true });
  };

  MH.closeFS = () => {
    if (fs.hidden || target === 0) return Promise.resolve();
    MH.lyrics.setVisible(false);
    document.body.classList.add('fs-morph');
    return go(0);
  };

  // ---- wiring ----
  $('#fsClose').addEventListener('click', MH.closeFS);
  $('#miniOpen').addEventListener('click', () => MH.openFS());
  $('#miniMid').addEventListener('click', (e) => { if (!e.target.closest('.scrub,button')) MH.openFS(); });
  $('#mLyrics').addEventListener('click', () => MH.openFS('lyrics'));
  $('#mQueue').addEventListener('click', () => MH.openFS('queue'));
  $('#fLyrics').addEventListener('click', () => toggleSide('lyrics'));
  $('#fQueue').addEventListener('click', () => toggleSide('queue'));
  MH.$$('[data-side]', fs).forEach((b) => b.addEventListener('click', () => setSide(b.dataset.side)));
  [['mPlay', P.toggle], ['fPlay', P.toggle], ['mPrev', P.prev], ['fPrev', P.prev], ['mNext', () => P.next()], ['fNext', () => P.next()],
    ['mShuffle', () => P.setShuffle(!P.shuffle)], ['fShuffle', () => P.setShuffle(!P.shuffle)],
    ['mRepeat', P.cycleRepeat], ['fRepeat', P.cycleRepeat], ['mLike', () => MH.toggleLike(P.cur)], ['fsLike', () => MH.toggleLike(P.cur)],
    ['fMute', () => P.setMuted(!P.muted)]].forEach(([id, fn]) => $('#' + id).addEventListener('click', fn));
  $('#fVol').addEventListener('input', (e) => { P.setVolume(+e.target.value); volFill(); });
  $('#fsMore').addEventListener('click', (e) => MH.trackMenu && MH.trackMenu(P.cur, e.currentTarget));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !fs.hidden && !$('.menu:not(.out),.modal:not(.out)')) MH.closeFS(); });

  MH.on('track', renderTrack); MH.on('state', renderState); MH.on('mode', renderMode);
  MH.on('time', renderTime); MH.on('like', renderLike); MH.on('queue', renderQueue);
  MH.on('track', () => { MH.$$('[data-id]').forEach((el) => el.classList.toggle('now', !!P.cur && el.dataset.id === P.cur.id)); });
  renderMode();
})();
