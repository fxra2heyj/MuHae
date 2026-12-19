/* playerui.js - floating mini bar, full-screen player (morph from the pill), palette background, queue panel. */
(function () {
  'use strict';
  const MH = window.MH, P = MH.player, a = MH.audio, $ = MH.$;
  const mini = $('#mini'), fs = $('#fs'), fsCover = $('#fsCover'), miniCover = $('#miniCover');
  const EASE = 'cubic-bezier(.32,.72,0,1)';
  let scrubbing = false, lastFocus = null, closing = false, token = 0;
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
    $('#miniTitle').textContent = t.title; $('#miniArtist').textContent = t.artist;
    miniCover.src = MH.thumb(t.thumbnail, 120);
    fsCover.src = MH.thumb(t.thumbnail, 800);
    $('#fsTitle').textContent = t.title;
    $('#fsSub').textContent = [t.artist, t.album].filter(Boolean).join(' \u2022 ');
    $('#fsQuality').textContent = P.offline ? 'Downloaded \u2022 offline' : '';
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
    $('#fVol').value = P.muted ? 0 : MH.settings.vol;
  }
  function renderTime() {
    if (scrubbing) return;
    const d = a.duration || (P.cur && P.cur.duration) || 0, c = P.needsLoad ? P.pendingSeek : a.currentTime || 0;
    const r = d ? Math.min(1, c / d) : 0;
    ['miniScrub', 'fsScrub'].forEach((id) => { const s = $('#' + id); $('.fill', s).style.transform = `scaleX(${r})`; s.setAttribute('aria-valuenow', Math.round(r * 100)); });
    $('#fsCur').textContent = MH.fmt(c); $('#fsDur').textContent = MH.fmt(d);
  }
  function renderLike() {
    const on = !!(P.cur && MH.liked.has(P.cur.id));
    ['mLike', 'fsLike'].forEach((id) => { const b = $('#' + id); b.classList.toggle('on', on); b.setAttribute('aria-label', on ? 'Unlike' : 'Like'); });
    MH.$$('[data-like-id]').forEach((el) => el.classList.toggle('on', MH.liked.has(el.dataset.likeId)));
  }
  function renderQueue() {
    if (fs.hidden) return;
    const q = $('#qBox');
    if (!P.queue.length) { q.innerHTML = '<p class="ly-msg">Queue is empty.</p>'; return; }
    q.innerHTML = P.queue.map((t, i) => `<div class="q-row ${i === P.index ? 'now' : ''}" data-q="${i}" role="button" tabindex="0">
      ${MH.img(t.thumbnail, 96)}<div class="q-t"><b>${MH.esc(t.title)}</b><span>${MH.esc(t.artist)}</span></div>
      ${i === P.index ? '' : `<button class="ib sm" data-qrm="${i}" aria-label="Remove from queue">${MH.ic('close')}</button>`}</div>`).join('');
    const now = $('.q-row.now', q); if (now && fs.dataset.side === 'queue') now.scrollIntoView({ block: 'center' });
  }
  $('#qBox').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-qrm]');
    if (rm) return P.removeAt(+rm.dataset.qrm);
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
    fs.style.setProperty('--pal', MH.palette ? MH.palette.rgb : '90,90,96');
    fs.style.setProperty('--deep', MH.palette ? MH.palette.deep : '16,16,18');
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
    if (s === 'queue') renderQueue();
    MH.store.set('side', s || '');
  }
  const toggleSide = (s) => setSide(fs.dataset.side === s ? '' : s);

  MH.openFS = (side) => {
    if (!P.cur || (!fs.hidden && !closing)) { if (side) setSide(side); return; }
    lastFocus = document.activeElement; closing = false;
    fs.getAnimations().forEach((x) => x.cancel());
    fs.hidden = false; document.body.classList.add('fs-open');
    setSide(side !== undefined ? side : MH.store.get('side', ''));
    renderTime(); renderQueue();
    if (MH.lite()) fs.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    else {
      const p = mini.getBoundingClientRect(), W = innerWidth, H = innerHeight, D = 480;
      fs.animate([{ clipPath: `inset(${p.top}px ${W - p.right}px ${H - p.bottom}px ${p.left}px round 28px)` },
        { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: D, easing: EASE });
      const from = miniCover.getBoundingClientRect(), to = fsCover.getBoundingClientRect();
      fsCover.animate([{ transformOrigin: '0 0', transform: `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width})`, borderRadius: '6px' },
        { transformOrigin: '0 0', transform: 'none', borderRadius: '14px' }], { duration: D, easing: EASE });
      MH.$$('.fs-info > *, .fs-side, .fs-top, .fs-foot', fs).forEach((el, i) =>
        el.animate([{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], { duration: D, delay: 90 + i * 30, easing: EASE, fill: 'backwards' }));
    }
    $('#fsClose').focus({ preventScroll: true });
  };

  MH.closeFS = async () => {
    if (fs.hidden || closing) return;
    closing = true; MH.lyrics.setVisible(false);
    let anim;
    if (MH.lite()) anim = fs.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' });
    else {
      const p = mini.getBoundingClientRect(), W = innerWidth, H = innerHeight, D = 400;
      const from = fsCover.getBoundingClientRect(), to = miniCover.getBoundingClientRect();
      fsCover.animate([{ transformOrigin: '0 0', transform: 'none' },
        { transformOrigin: '0 0', transform: `translate(${to.left - from.left}px,${to.top - from.top}px) scale(${to.width / from.width})`, borderRadius: '6px' }], { duration: D, easing: EASE, fill: 'forwards' });
      anim = fs.animate([{ clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 },
        { clipPath: `inset(${p.top}px ${W - p.right}px ${H - p.bottom}px ${p.left}px round 28px)`, opacity: 1 }], { duration: D, easing: EASE, fill: 'forwards' });
    }
    await anim.finished.catch(() => {});
    if (!closing) return;
    fs.hidden = true; closing = false; document.body.classList.remove('fs-open');
    fs.getAnimations({ subtree: true }).forEach((x) => x.cancel());
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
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
  $('#fVol').addEventListener('input', (e) => P.setVolume(+e.target.value));
  $('#fsMore').addEventListener('click', (e) => MH.trackMenu && MH.trackMenu(P.cur, e.currentTarget));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !fs.hidden && !$('.menu,.modal')) MH.closeFS(); });

  MH.on('track', renderTrack); MH.on('state', renderState); MH.on('mode', renderMode);
  MH.on('time', renderTime); MH.on('like', renderLike); MH.on('queue', renderQueue);
  MH.on('track', () => { MH.$$('[data-id]').forEach((el) => el.classList.toggle('now', !!P.cur && el.dataset.id === P.cur.id)); });
  renderMode();
})();
