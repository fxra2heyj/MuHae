(function () {
  'use strict';
  const MH = window.MH, P = MH.player, a = MH.audio, $ = MH.$;
  const mini = $('#mini'), fs = $('#fs'), fsCover = $('#fsCover'), miniCover = $('#miniCover');
  let scrubbing = false, lastFocus = null, token = 0, qEnter = false;
  const palCache = new Map(), S = () => MH.settings;
  const scrubTip = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'scrub-tip', hidden: true }));
  scrubTip.setAttribute('aria-hidden', 'true');

  // ---- scrub bars (pointer drag, keyboard) ----
  function bindScrub(el) {
    const fill = $('.fill', el);
    const ratioAt = (e) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    const dur = () => a.duration || (P.cur && P.cur.duration) || 0;
    // hover / drag tooltip: the time under the pointer
    const tip = (ev) => {
      const d = dur(); if (!P.cur || !d) return;
      const r = el.getBoundingClientRect(), x = Math.max(r.left, Math.min(r.right, ev.clientX));
      scrubTip.textContent = MH.fmt(ratioAt(ev) * d); scrubTip.hidden = false;
      const w = scrubTip.offsetWidth; scrubTip.style.left = Math.max(6, Math.min(x - w / 2, innerWidth - w - 6)) + 'px'; scrubTip.style.top = (r.top - 34) + 'px';
    };
    el.addEventListener('pointermove', (e) => { if (!scrubbing) tip(e); });
    el.addEventListener('pointerleave', () => { if (!scrubbing) scrubTip.hidden = true; });
    el.addEventListener('pointerdown', (e) => {
      if (!P.cur) return;
      scrubbing = true; el.setPointerCapture(e.pointerId); el.classList.add('drag');
      const move = (ev) => { fill.style.transform = `scaleX(${ratioAt(ev)})`; tip(ev); if (el.id === 'fsScrub') $('#fsCur').textContent = MH.fmt(ratioAt(ev) * dur()); };
      const up = (ev) => {
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        el.classList.remove('drag'); scrubbing = false; scrubTip.hidden = true; P.seek(ratioAt(ev) * dur());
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
  // one-shot entrance with a slight settle; only the start frame is given, so it ends on whatever the stylesheet says
  const enter = (el, from, delay = 0) => {
    if (MH.lite()) return MH.fadeIn(el);
    el.animate([{ opacity: 0, transform: from, offset: 0 }, {}], { duration: 460, delay, easing: MH.EASE.soft, fill: 'backwards' });
  };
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
    if (swapped) { ['miniTitle', 'miniArtist', 'fsTitle', 'fsSub'].forEach((id, i) => enter($('#' + id), 'translateY(10px)', i % 2 * 50)); [miniCover, fsCover].forEach((el) => enter(el, 'scale(.88)')); }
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
  // ---- queue panel: Up next only (the playing song is already in the bar and in full screen), drag to reorder, remove with undo, save as playlist ----
  let dragFrom = -1;
  const longTime = (s) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m >= 1 ? `${m} min` : '< 1 min'; };
  const qRow = (t, i) => `<div class="q-row" style="--i:${Math.min(i - P.index - 1, 14)}" data-q="${i}" data-tid="${MH.esc(t.id)}" role="button" tabindex="0" draggable="true" aria-label="${MH.esc(t.title)}, ${MH.esc(t.artist)}">
      <span class="q-cv">${MH.img(t.thumbnail, 96)}<span class="q-play" aria-hidden="true">${MH.ic('play')}</span></span><div class="q-t"><b>${MH.esc(t.title)}</b><span>${MH.artistLinks ? MH.artistLinks(t) : MH.esc(t.artist)}</span></div>
      <span class="q-end"><span class="q-d">${t.duration ? MH.fmt(t.duration) : ''}</span><button class="ib sm" data-qrm="${i}" aria-label="Remove ${MH.esc(t.title)} from queue" title="Remove">${MH.ic('close')}</button></span><span class="q-grip" aria-hidden="true">${MH.ic('menu')}</span></div>`;
  const autoText = () => (S().autoplay ? 'Similar songs keep playing after the queue' : 'Playback stops when the queue ends');
  let qTok = 0;
  function renderQueue() {
    if (fs.hidden && !(MH.panel && MH.panel.open && MH.panel.tab === 'queue')) return;
    const q = $('#qBox');
    if (!P.queue.length) { q.innerHTML = `<div class="q-none">${MH.ic('queue')}<b>Nothing in the queue</b><span>Play a song, or add some with "Add to queue".</span></div>`; return; }
    const keep = $('.q-list', q), top = keep ? keep.scrollTop : 0;
    const up = P.queue.slice(P.index + 1), total = up.reduce((n, t) => n + (t.duration || 0), 0), first = up.findIndex((t) => t.auto);
    const upRows = up.map((t, k) => (k === first ? `<h4 class="q-sec">${MH.ic('spark')}Similar songs from Autoplay</h4>` : '') + qRow(t, P.index + 1 + k));
    const tool = (k, icon, label, off) => `<button class="ib sm" data-${k} aria-label="${label}" title="${label}" ${off ? 'disabled' : ''}>${MH.ic(icon)}</button>`;
    // long queues: first screenful now, the rest in idle chunks (unless the list was already scrolled deep, which needs its full height back)
    const CH = 50, deep = !!keep && top > 500, my = ++qTok, upHtml = (deep ? upRows : upRows.slice(0, CH)).join('');
    q.classList.toggle('q-enter', qEnter);
    const paint = () => { q.innerHTML = `<div class="q-head"><div class="q-sum"><b>Up next</b><span>${up.length ? `${up.length} song${up.length === 1 ? '' : 's'}${total ? ' \u2022 ' + longTime(total) : ''}` : 'No songs waiting'}</span></div>
      <div class="q-tools">${tool('qshuf', 'shuffle', 'Shuffle up next', up.length < 2)}${tool('qsave', 'plus', 'Save the queue as a playlist')}${tool('qclear', 'trash', 'Clear up next', !up.length)}</div></div>
      <div class="q-auto">${MH.ic('spark')}<div><b>Autoplay</b><span>${autoText()}</span></div><button class="switch ${S().autoplay ? 'on' : ''}" data-qauto role="switch" aria-checked="${!!S().autoplay}" aria-label="Autoplay"><i></i></button></div>
      <div class="q-list">${upHtml || `<div class="q-none">${MH.ic('queue')}<b>Nothing up next</b><span>Add songs with "Add to queue" or "Play next".</span></div>`}</div>`;
    const list = $('.q-list', q); list.scrollTop = qEnter ? 0 : top;
    if (!deep && upRows.length > CH) {
      let at = CH; const idle = window.requestIdleCallback || ((f) => setTimeout(f, 30));
      const more = () => { if (my !== qTok || !list.isConnected) return; list.insertAdjacentHTML('beforeend', upRows.slice(at, at + CH).join('')); at += CH; if (at < upRows.length) idle(more); };
      idle(more);
    }
    };
    // reorder / remove / add / undo / next song: rows glide to their new places (the first open re-renders plainly)
    if (!qEnter && keep) MH.flip(q, '.q-row', paint, (el) => el.dataset.tid); else paint();
  }
  function removeAt(idx, row) {
    const t = P.queue[idx];
    const done = () => { const rt = P.removeAt(idx); if (rt) MH.toast('Removed from queue', '', { action: { label: 'Undo', fn: () => P.insertAt(idx, rt) } }); };
    if (!t) return;
    if (MH.lite() || !row) return done();
    // slide out (transform/opacity only); the re-render then glides the rows below up (MH.flip)
    row.style.pointerEvents = 'none';
    row.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(28px)' }],
      { duration: 180, easing: 'cubic-bezier(.2,0,0,1)', fill: 'forwards' }).finished.then(done).catch(done);
  }
  function clearQueue() {
    const old = P.queue.slice(), oi = P.index, id = P.cur && P.cur.id;
    P.clearQueue();
    MH.toast('Queue cleared', '', { action: { label: 'Undo', fn: () => { if (P.cur && P.cur.id === id) { P.queue = old; P.index = oi; MH.emit('queue'); } } } });
  }
  function shuffleUpNext() {
    const old = P.queue.slice(), oi = P.index, id = P.cur && P.cur.id, up = P.queue.slice(P.index + 1);
    if (up.length < 2) return;
    for (let i = up.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [up[i], up[j]] = [up[j], up[i]]; }
    P.queue = P.queue.slice(0, P.index + 1).concat(up.filter((t) => !t.auto), up.filter((t) => t.auto));   // the user's own songs stay ahead of Autoplay's
    MH.emit('queue');
    MH.toast('Up next shuffled', '', { action: { label: 'Undo', fn: () => { if (P.cur && P.cur.id === id) { P.queue = old; P.index = oi; MH.emit('queue'); } } } });
  }
  async function saveQueue() {
    const name = await MH.prompt('Save queue as playlist', 'Playlist name', P.cur ? `Queue: ${P.cur.title}`.slice(0, 60) : 'My queue');
    if (!name) return;
    const tracks = P.queue.filter((t, i, all) => all.findIndex((x) => x.id === t.id) === i).map(({ id, title, artist, album, thumbnail, duration }) => ({ id, title, artist, album, thumbnail, duration }));
    const j = await MH.api('/api/muhae/playlist/create', { title: name, description: 'Saved from the queue', tracks });
    if (j.success === false) return MH.toast(j.error || 'Could not save the queue', 'err');
    MH.loadPlaylists && MH.loadPlaylists(); MH.emit('playlists-dirty');
    MH.toast(`Saved ${tracks.length} song${tracks.length === 1 ? '' : 's'} to "${name}"`);
  }
  const qBox = $('#qBox');
  qBox.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-qrm]');
    if (rm) return removeAt(+rm.dataset.qrm, rm.closest('.q-row'));
    if (e.target.closest('[data-qsave]')) return saveQueue();
    if (e.target.closest('[data-qshuf]')) return shuffleUpNext();
    if (e.target.closest('[data-qclear]')) return clearQueue();
    const au = e.target.closest('.q-auto');
    if (au) {   // in place, so the switch slides
      S().autoplay = !S().autoplay; MH.saveSettings(); MH.emit('settings');
      const s = $('.switch', au); s.classList.toggle('on', S().autoplay); s.setAttribute('aria-checked', String(!!S().autoplay)); $('span', au).textContent = autoText();
      return;
    }
    const row = e.target.closest('[data-q]'); if (row) P.load(+row.dataset.q);
  });
  qBox.addEventListener('keydown', (e) => {
    const row = e.target.closest && e.target.closest('.q-row'); if (!row || e.target !== row) return;
    const i = +row.dataset.q;
    if (e.key === 'Enter') { e.preventDefault(); P.load(i); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && i !== P.index) { e.preventDefault(); removeAt(i, null); }
    else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && i !== P.index) {
      e.preventDefault(); const to = i + (e.key === 'ArrowUp' ? -1 : 1);
      if (to > P.index && to < P.queue.length) { P.move(i, to); const r = $(`.q-row[data-q="${to}"]`, qBox); r && r.focus(); }
    }
  });
  // drag to reorder (HTML5 drag and drop on the rows)
  const dropMark = () => MH.$$('.drop-before,.drop-after', qBox).forEach((r) => r.classList.remove('drop-before', 'drop-after'));
  qBox.addEventListener('dragstart', (e) => {
    const row = e.target.closest && e.target.closest('.q-row[draggable]'); if (!row) return;
    dragFrom = +row.dataset.q; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(dragFrom)); row.classList.add('dragging');
  });
  qBox.addEventListener('dragover', (e) => {
    const row = e.target.closest && e.target.closest('.q-row'); if (!row || dragFrom < 0) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
    dropMark(); row.classList.add(after ? 'drop-after' : 'drop-before');
  });
  qBox.addEventListener('drop', (e) => {
    const row = e.target.closest && e.target.closest('.q-row'); if (!row || dragFrom < 0) return;
    e.preventDefault();
    const r = row.getBoundingClientRect(), j = +row.dataset.q, after = e.clientY > r.top + r.height / 2;
    let to = after ? j + 1 : j; if (dragFrom < to) to--;
    const from = dragFrom; dragFrom = -1; dropMark(); P.move(from, to);
  });
  qBox.addEventListener('dragend', () => { dragFrom = -1; dropMark(); MH.$$('.dragging', qBox).forEach((r) => r.classList.remove('dragging')); });

  async function loadQuality() {
    const t = P.cur; if (!t) return;
    const j = await MH.api(`/api/muhae/stream-info/${t.id}?quality=${MH.settings.quality}`).catch(() => null);
    if (!j || !j.success || P.cur !== t) return;
    $('#fsQuality').textContent = [j.codec, j.bitrate && j.bitrate + ' kbps', j.quality, P.offline && 'Downloaded'].filter(Boolean).join(' \u2022 ');
  }
  a.addEventListener('loadedmetadata', loadQuality);

  // ---- cover-colored background: blurred cover copies + palette gradient (neutral covers stay gray) ----
  // The blur is drawn once per cover into a small canvas; the drift then only moves a finished picture instead of blurring the screen again every frame.
  let bgUrl = null;
  const BGQ = 4, BGPAD = 240, bgTmp = document.createElement('canvas');   // drawn at 1/4 size (an 80px blur holds no finer detail); room for the blur outside the box
  const bgs = new Map(MH.$$('.bg-layer', fs).map((el) => [el, { cv: el.appendChild(document.createElement('canvas')), img: null }]));
  function drawBg(el) {
    const l = bgs.get(el), W = el.offsetWidth, H = el.offsetHeight; if (!W || !H) return;
    const css = getComputedStyle(el), blur = parseFloat(css.getPropertyValue('--bb')) || 0, img = l.img;
    if (!img || !blur) { l.cv.width = l.cv.height = 0; return; }
    const w = Math.ceil((W + 2 * BGPAD) / BGQ), h = Math.ceil((H + 2 * BGPAD) / BGQ);
    bgTmp.width = l.cv.width = w; bgTmp.height = l.cv.height = h;
    const t = bgTmp.getContext('2d'), c = l.cv.getContext('2d');
    t.imageSmoothingQuality = 'high'; t.scale(1 / BGQ, 1 / BGQ); t.translate(BGPAD, BGPAD);
    t.beginPath(); t.rect(0, 0, W, H); t.clip();
    [[0.5, 0.5, 0.8], [0.95, 0.9, 0.55], [0.08, 0.15, 0.62]].forEach(([x, y, k]) => { const iw = W * k, ih = iw * img.naturalHeight / img.naturalWidth; t.drawImage(img, (W - iw) * x, (H - ih) * y, iw, ih); });
    c.filter = `blur(${blur / BGQ}px) ${css.getPropertyValue('--bt')}`; c.drawImage(bgTmp, 0, 0);
    bgTmp.width = bgTmp.height = 0;
  }
  const drawBgs = () => bgs.forEach((l, el) => drawBg(el));
  new ResizeObserver(drawBgs).observe($('#fsBg'));   // also fires when the player opens
  MH.on('settings', () => requestAnimationFrame(drawBgs));
  function swapBg(url) {
    if (url === bgUrl) return;
    bgUrl = url;
    const layers = MH.$$('.bg-layer', fs), next = layers.find((l) => !l.classList.contains('on')), prev = layers.find((l) => l.classList.contains('on'));
    const l = bgs.get(next), img = url ? new Image() : null; l.img = null; drawBg(next);
    if (img) { img.onload = () => { if (bgUrl === url) { l.img = img; drawBg(next); } }; img.src = MH.thumb(url, 400); }
    next.style.setProperty('--tiny', 'none');
    next.classList.add('on'); if (prev) prev.classList.toggle('on', false);
  }
  // The closing sheet: the cover's own colors where they sit on the cover (3 x 3 averages of its tiny copy), over a lit accent corner and a deep base.
  async function mesh(p) {
    const im = new Image(); im.src = p.tiny; try { await im.decode(); } catch (_) { return ''; }
    const cv = document.createElement('canvas'); cv.width = cv.height = 3;
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high'; cx.drawImage(im, 0, 0, 3, 3);
    const px = cx.getImageData(0, 0, 3, 3).data, lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, cap = p.neutral ? 0.7 : 1;
    const tone = (c, max, sat) => {                          // more saturated, and never brighter than white text can stand on
      const l = lum(c), s = c.map((v) => Math.max(0, Math.min(255, l + (v - l) * (Math.max(...c) - Math.min(...c) < 10 ? 1 : sat)))), k = Math.min(1, max * cap / (lum(s) || 1));
      return s.map((v) => Math.round(v * k)).join(',');
    };
    const spot = (c, x, y, r) => `radial-gradient(${r}% ${r * 1.15}% at ${x}% ${y}%, rgb(${c}), rgba(${c}, 0))`, at = (i, max) => tone([...px.slice(i * 4, i * 4 + 3)], max, 1.6);   // uneven brightness on purpose: close colors still read as a blend
    return [spot(tone(p.accent, 135, 1.3), 6, 0, 52), spot(at(2, 62), 98, 0, 58), spot(at(6, 58), 0, 100, 58), spot(at(8, 118), 94, 100, 54), spot(at(4, 92), 52, 45, 50)].join(', ') + `, linear-gradient(135deg, rgb(${solid}), rgb(${tone(p.deep, 40, 1.3)}))`;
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
    const lp = $('#lp');
    const setCh = (pre, str) => str.split(',').forEach((v, i) => { fs.style.setProperty('--' + pre + 'rgb'[i], v.trim()); lp.style.setProperty('--' + pre + 'rgb'[i], v.trim()); });   // registered numeric channels ease over 600ms
    setCh('p', MH.palette ? MH.palette.rgb : '90,90,96'); setCh('d', MH.palette ? MH.palette.deep : '16,16,18');
    const wasGray = fs.classList.contains('neutral'); fs.classList.toggle('neutral', !!(p && p.neutral)); if (wasGray !== !!(p && p.neutral)) drawBgs();
    lp.classList.toggle('neutral', !!(p && p.neutral));
    const c = (p && p.rgb || [90, 90, 96]).map((v, i) => v * 0.6 + (p && p.deep || [16, 16, 18])[i] * 0.4), dim = Math.min(1, (p && !p.neutral ? 105 : 48) / (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 || 1));   // dark enough for the white controls
    solid = c.map((v) => Math.round(v * dim)).join(','); document.body.style.setProperty('--solid', solid); document.body.style.removeProperty('--mesh');
    if (p) mesh(p).then((m) => { if (m && my === token) document.body.style.setProperty('--mesh', m); });
    MH.emit('palette');
    const on = MH.$('.bg-layer.on', fs);   // lite mode paints this tiny palette image instead of the blurred cover
    if (on && p) on.style.setProperty('--tiny', `url(${p.tiny})`);
  }
  const applyBgPref = () => fs.classList.toggle('plain', !MH.settings.coloredBg);
  MH.on('settings', applyBgPref); applyBgPref();

  // ---- full-screen open / close (clip-path + cover FLIP morph) ----
  function setSide(s) {
    fs.dataset.side = s || '';
    [['#fLyrics', 'lyrics'], ['#fQueue', 'queue']].forEach(([id, k]) => { const b = $(id); b.classList.toggle('on', s === k); b.setAttribute('aria-pressed', String(s === k)); });
    MH.syncLy();
    if (s === 'queue') MH.queueEnter();
    MH.store.set('side', s || '');
  }
  const toggleSide = (s) => setSide(fs.dataset.side === s ? '' : s);
  MH.queueEnter = () => { qEnter = true; renderQueue(); setTimeout(() => { qEnter = false; $('#qBox').classList.remove('q-enter'); }, 700); };
  MH.toggleFsSide = toggleSide; MH.renderQueue = renderQueue; MH.isFS = () => !fs.hidden && !closing;

  // ---- open / close morph: one spring-driven progress p (0 = mini pill, 1 = full screen), interruptible, measured once ----
  const PAUSED = 0.88;
  let solid = '28,28,32', closing = false, prog = 0, vel = 0, target = 0, landed = false, raf = 0, geo = null, waiters = [], veil = 0, bounce = null;
  const fsBg = $('#fsBg'), fsSide = $('#fsSide'), CH = '.fs-top, .fs-info > *, .fs-foot';
  // outline + lift of the growing capsule (clip-path cuts off the sheet's own border and shadow)
  const rim = document.body.appendChild(Object.assign(document.createElement('i'), { className: 'fs-rim', hidden: true }));
  // closing: an opaque sheet in the cover's colors (--mesh) over everything but the flying cover (z-index in fsanim.css)
  const fsSolid = fs.appendChild(Object.assign(document.createElement('i'), { className: 'fs-solid' }));
  const kidsEls = () => MH.$$(CH, fs).concat(fs.dataset.side ? [fsSide] : []);
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  function clearInline() {
    ['clipPath', 'opacity', 'background'].forEach((k) => { fs.style[k] = ''; });
    fsBg.style.opacity = ''; fsSolid.style.opacity = fsSolid.style.transform = ''; fsCover.style.transform = ''; fsCover.style.borderRadius = ''; fsCover.style.transformOrigin = ''; fsCover.style.scale = '';
    fsSide.style.opacity = ''; fsSide.style.transform = ''; miniCover.style.visibility = ''; rim.hidden = true;
    MH.$$(CH, fs).forEach((el) => { el.style.opacity = ''; el.style.transform = ''; });
  }
  function measure() {
    if (bounce) { bounce.cancel(); bounce = null; }   // opened again while the bar still swings: measure it at rest
    clearInline();
    fsCover.style.scale = '1';   // measure the layout box, not the paused (shrunk) cover
    const m = mini.getBoundingClientRect(), mc = miniCover.getBoundingClientRect(), fc = fsCover.getBoundingClientRect();
    geo = { t: m.top, r: innerWidth - m.right, b: innerHeight - m.bottom, l: m.left, rad: parseFloat(getComputedStyle(mini).borderTopLeftRadius) || 0, cr: parseFloat(getComputedStyle(miniCover).borderTopLeftRadius) || 8, dx: mc.left - fc.left, dy: mc.top - fc.top, s: fc.width ? mc.width / fc.width : 1, has: fc.width > 0, w: fc.width };
    fsCover.style.scale = '';
  }
  function apply(p) {
    const q = landed ? 1 : clamp01(p);   // once the sheet fills the window it stays full: only the cover and the content bounce
    if (MH.lite() || !geo) { fs.style.opacity = q; return; }
    const g = geo, ip = 1 - q;
    // size and x lead y, so the cover drops into the thumb from above instead of sweeping over the mini bar controls
    const ix = 1 - Math.pow(q, 2.4), iy = 1 - Math.pow(q, 1.5), sc = 1 - (1 - g.s) * ix;
    const base = clamp01(q / (target ? 0.12 : 0.012));
    fs.style.background = `rgba(${solid},${base})`;   // a solid pill in the cover's colour at the small end; closing, it stays solid until it is as small as the mini bar
    // the corners stay round (and swell a little) through most of the flight, so it reads as the pill changing shape
    const ix2 = ip + (1 - q ** 1.7 - ip) * veil;   // closing, the sides pull in ahead of the top: a drop falling onto the bar, not a shrinking window
    const box = `${g.t * ip}px ${g.r * ix2}px ${g.b * ip}px ${g.l * ix2}px`, rad = `${(g.rad + 24 * Math.min(1, q * 2)) * (1 - q ** 3)}px`;
    fs.style.clipPath = `inset(${box} round ${rad})`;
    rim.hidden = false; rim.style.inset = box; rim.style.borderRadius = rad; rim.style.opacity = Math.min(1, q * 6) * (1 - q ** 4);   // 0 at both ends: no pop
    fsBg.style.opacity = clamp01((q - 0.1) / 0.45);   // the blurred cover melts into that colour
    fsSolid.style.opacity = veil * base;
    fsSolid.style.transform = `translate(${g.l * ix2}px,${g.t * ip}px) scale(${1 - (g.l + g.r) * ix2 / innerWidth},${1 - (g.t + g.b) * ip / innerHeight})`;   // shrinks with the shape, so all its colors arrive on the bar
    if (g.has) miniCover.style.visibility = 'hidden';   // no cover to fly (narrow layout with lyrics open): the thumb stays put
    // extra size around the cover's centre: paused shrink (PAUSED, as in fsanim.css) fades in with the flight; the spring's overshoot carries the cover past its place along the flight path and adds a small swell.
    // Both are gone at p = 0, so the close lands exactly on the thumb.
    const over = landed ? p - 1 : 0, rest = document.body.classList.contains('is-playing') ? 1 : PAUSED;
    const f = (1 - (1 - rest) * (1 - ix)) * (1 + over * 0.5), pad = g.w * sc * (1 - f) / 2;
    fsCover.style.transformOrigin = '0 0'; fsCover.style.scale = '1';
    fsCover.style.transform = `translate3d(${g.dx * (ix - over * 0.7) + pad}px,${g.dy * (iy - over * 0.7) + pad}px,0) scale(${sc * f})`;
    fsCover.style.borderRadius = `${(g.cr * ix + 14 * f * (1 - ix)) / (sc * f)}px`;
    const out = target === 0;   // collapse: content is gone within the first ~40ms; open: it lands once the sheet is ~40% grown
    kidsEls().forEach((el, i) => {
      const e = out ? clamp01((q - 0.6) / 0.4) : 1 - Math.pow(1 - clamp01((q - 0.4 - i * 0.03) / 0.45), 3);
      el.style.opacity = e; el.style.transform = `translate3d(0,${(1 - e) * 14 - over * (el.classList.contains('fs-top') ? 40 : 120)}px,0)`;
    });
  }
  function finish() {
    raf = 0; morph.stop(); prog = target; vel = 0; veil = 0;
    clearInline(); void fsCover.offsetWidth;   // settle styles while transitions are still off, or the paused cover jumps to full size first
    document.body.classList.remove('fs-morph', 'mini-solid');
    if (!target) {
      fs.hidden = true; document.body.classList.remove('fs-open'); closing = false; MH.panel.fsClosed();
      if (!MH.lite() && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        // The bar takes over the speed of the fall: it dips, springs back past its place and settles. The cover follows a beat later. A docked bar has no room to move, so only its cover does.
        const io = 'cubic-bezier(.45, 0, .55, 1)';
        if (MH.settings.miniStyle !== 'dock') bounce = mini.animate([
          { translate: '0 0', scale: '1 1', easing: 'cubic-bezier(.15, .6, .4, 1)' }, { translate: '0 5px', scale: '.984 .972', offset: 0.22, easing: io },
          { translate: '0 -1.5px', scale: '1.004 1.006', offset: 0.62, easing: io }, { translate: '0 0', scale: '1 1' }], { duration: 560 });
        miniCover.animate([{ scale: 1, easing: 'ease-out' }, { scale: 0.95, offset: 0.28, easing: io }, { scale: 1.02, offset: 0.66, easing: io }, { scale: 1 }], { duration: 600 });
      }
      if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }
    waiters.splice(0).forEach((r) => r());
  }
  const morph = MH.frame.on('morph', (ms) => stepFrame(Math.min(0.05, ms / 1000 || 0.016)));   // spring runs at the Frame rate setting
  function stepFrame(dt) {
    // open: a soft spring (about 9% overshoot, shown by the cover and controls); close: a fast fall that hits the bar at speed after about 0.2 s; the bar does the overshoot (finish). Balanced is snappier.
    const bal = MH.perf && MH.perf.tier() === 'balanced' ? 1.5 : 1;
    const k = (target ? 110 : 330) * bal, c = 2 * Math.sqrt(k) * (target ? 0.6 : 0.74), n = Math.ceil(dt * 240), h = dt / n;
    for (let i = 0; i < n; i++) { vel += (-k * (prog - target) - c * vel) * h; prog += vel * h; }
    veil = clamp01(veil + dt / (target ? -0.12 : 0.05));   // by time, so reopening mid-close uncovers smoothly
    if (target && prog >= 1) landed = true;
    if (MH.lite()) { prog = target === 1 ? Math.min(1, prog + dt / 0.15) : Math.max(0, prog - dt / 0.15); vel = 0; }   // lite: short plain fade, never a snap
    if (!target && prog <= 0) return finish();
    if (Math.abs(prog - target) < 0.0008 && Math.abs(vel) < 0.02) return finish();
    apply(prog);
  }
  addEventListener('resize', () => { if (raf) { measure(); apply(prog); } });   // re-measure mid-flight only
  function go(to) {
    target = to; landed = false;
    if (!raf) { measure(); apply(prog); raf = 1; morph.start(); }
    return new Promise((r) => waiters.push(r));
  }

  MH.openFS = (side) => {
    if (!P.cur) return;
    if (!fs.hidden && target === 1) { if (side !== undefined) setSide(side); return; }
    if (fs.hidden) { lastFocus = document.activeElement; prog = 0; vel = 0; fs.hidden = false; document.body.classList.add('fs-open'); }
    closing = false; MH.panel.fsOpening();
    document.body.classList.add('fs-morph');   // no grid/bg transitions or drift while flying: layout is final immediately
    setSide(side !== undefined ? side : MH.store.get('side', 'lyrics'));
    renderTime(); renderQueue();
    go(1);
    $('#fsClose').focus({ preventScroll: true });
  };

  MH.closeFS = () => {
    if (fs.hidden || target === 0) return Promise.resolve();
    closing = true; MH.closeMenu(); MH.lyrics.setVisible(false);
    document.body.classList.add('fs-morph'); document.body.classList.toggle('mini-solid', !MH.lite());
    return go(0);
  };

  // ---- wiring ----
  $('#fsClose').addEventListener('click', MH.closeFS);
  // full screen opens from the cover only: the title and artist next to it are links (album / artist page)
  $('#miniMid').addEventListener('click', (e) => { if (e.target.closest('.mini-cv') && !e.target.closest('button')) MH.openFS(); });
  $('#mLyrics').addEventListener('click', () => MH.toggleLyricsPanel('lyrics'));
  $('#mQueue').addEventListener('click', () => MH.toggleLyricsPanel('queue'));
  $('#miniFs').addEventListener('click', (e) => { e.stopPropagation(); MH.openFS(); });
  $('#fLyrics').addEventListener('click', () => toggleSide('lyrics'));
  $('#fQueue').addEventListener('click', () => toggleSide('queue'));
  [['mPlay', P.toggle], ['fPlay', P.toggle], ['mPrev', P.prev], ['fPrev', P.prev], ['mNext', () => P.next()], ['fNext', () => P.next()],
    ['mShuffle', () => P.setShuffle(!P.shuffle)], ['fShuffle', () => P.setShuffle(!P.shuffle)],
    ['mRepeat', P.cycleRepeat], ['fRepeat', P.cycleRepeat], ['mLike', () => MH.toggleLike(P.cur)], ['fsLike', () => MH.toggleLike(P.cur)],
    ['fMute', () => P.setMuted(!P.muted)]].forEach(([id, fn]) => $('#' + id).addEventListener('click', fn));
  // skip buttons: the arrow kicks in its own direction and springs back
  [['mPrev', -4], ['fPrev', -4], ['mNext', 4], ['fNext', 4]].forEach(([id, x]) => $('#' + id).addEventListener('click', (e) => {
    const svg = e.currentTarget.querySelector('svg'); if (svg && !MH.lite()) svg.animate([{ translate: '0' }, { translate: x + 'px', offset: .3 }, { translate: '0' }], { duration: 300, easing: MH.EASE.spring });
  }));
  $('#fVol').addEventListener('input', (e) => { P.setVolume(+e.target.value); volFill(); });
  // ---- karaoke (karaoke.js): the mic opens into a pill with the vocal volume, or the progress / error of getting there ----
  const kBox = $('#fKara'), kMic = $('#fMic'), kVoc = $('#fVocal'), KTEXT = { download: 'Downloading the AI model', prepare: 'Preparing the vocals', error: 'Karaoke is not available' };
  function renderKara() {
    const k = MH.karaoke; kBox.hidden = !k; if (!k) return;
    const s = k.state === 'error' ? 'error' : !k.on ? 'off' : k.state === 'off' ? 'prepare' : k.state, live = s === 'live', pct = Math.round((live ? k.vocal : k.progress || 0) * 100), text = live ? 'Vocals' : k.message || KTEXT[s];
    if (kBox.dataset.s && (kBox.dataset.s === 'off') !== (s === 'off')) MH.pop(kMic);
    kBox.dataset.s = s; if (s !== 'off') kBox.dataset.v = s; kBox.style.setProperty('--kp', live || s === 'error' ? 0 : pct); $('#fKaraBody').inert = s === 'off';
    kMic.classList.toggle('on', s !== 'off'); kMic.setAttribute('aria-pressed', String(!!k.on)); kMic.title = k.on ? 'Turn off karaoke mode' : 'Karaoke mode'; kMic.setAttribute('aria-label', 'Karaoke mode');
    if (s === 'off') return;   // the content stays while the pill shrinks
    const t = $('.kara-t', kBox); t.setAttribute('aria-live', s === 'download' ? 'off' : 'polite');   // not every megabyte
    if (t.textContent !== text) t.textContent = t.title = text;
    $('output', kBox).textContent = pct + '%'; kVoc.value = k.vocal; kVoc.style.setProperty('--v', k.vocal * 100 + '%');
  }
  kMic.addEventListener('click', () => MH.karaoke.toggle()); $('#fKaraOff').addEventListener('click', () => { MH.karaoke.toggle(); kMic.focus({ preventScroll: true }); });
  $('#fKaraRetry').addEventListener('click', () => MH.karaoke.retry());
  kVoc.addEventListener('input', () => MH.karaoke.setVocal(+kVoc.value));
  kBox.addEventListener('wheel', (e) => { if (kBox.dataset.s !== 'live') return; e.preventDefault(); MH.karaoke.setVocal(clamp01(Math.round((MH.karaoke.vocal + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100)); }, { passive: false });
  MH.on('karaoke', renderKara); document.addEventListener('DOMContentLoaded', renderKara);

  // full-screen "..." menu: the track menu plus player-only items
  const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
  const speedMenu = (anchor) => MH.menu([{ head: 'Playback speed' }].concat(SPEEDS.map((v) => ({
    label: (v === 1 ? 'Normal' : v + 'x') + (P.speed === v ? '  \u2713' : ''), icon: 'clock',
    fn: () => { P.setSpeed(v); MH.toast('Speed: ' + (v === 1 ? 'normal' : v + 'x')); },
  }))), 0, 0, anchor);
  $('#fsMore').addEventListener('click', (e) => {
    const el = e.currentTarget, loud = !!(MH.fx && MH.fx.loudness());
    MH.trackMenu && MH.trackMenu(P.cur, el, { extra: [
      { label: 'Playback speed' + (P.speed !== 1 ? ` (${P.speed}x)` : ''), icon: 'clock', fn: () => setTimeout(() => speedMenu(el), 0) },
      { label: 'Sleep timer' + (MH.fx.sleep.active() ? ': ' + MH.fx.sleep.label() : ''), icon: 'moon', fn: () => setTimeout(() => MH.fx.sleepMenu(el), 0) },
      { label: 'Loudness normalization: ' + (loud ? 'on' : 'off'), icon: 'vol', fn: () => MH.fx && MH.fx.setLoudness(!loud) },
    ] });
  });

  // mini bar: volume popover (scroll wheel adjusts), right-click menu, double-click cover
  let vpop = null;
  const volNow = () => (P.muted ? 0 : MH.settings.vol);
  const wheelVol = (e) => { e.preventDefault(); P.setVolume(Math.round((volNow() + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100); };
  function syncVol() {
    const v = volNow(), ic = P.muted || !v ? 'mute' : 'vol';
    MH.setIcon($('#mVol'), ic);
    if (!vpop) return;
    const r = $('input', vpop); r.value = v; r.style.setProperty('--v', (v * 100) + '%');
    $('output', vpop).textContent = Math.round(v * 100) + '%'; MH.setIcon($('[data-vm]', vpop), ic);
  }
  function closeVol() { if (!vpop) return; const p = vpop; vpop = null; p.classList.add('out'); setTimeout(() => p.remove(), 160); }
  function openVol(anchor) {
    if (vpop) return closeVol();
    const p = vpop = document.createElement('div'); p.className = 'vol-pop'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Volume');
    p.innerHTML = `<button class="ib sm" data-vm aria-label="Mute">${MH.ic('vol')}</button><input type="range" min="0" max="1" step="0.01" aria-label="Volume"><output></output>`;
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect();
    p.style.left = Math.max(8, Math.min(r.left + r.width / 2 - p.offsetWidth / 2, innerWidth - p.offsetWidth - 8)) + 'px';
    p.style.bottom = (innerHeight - r.top + 10) + 'px';
    $('input', p).addEventListener('input', (e) => P.setVolume(+e.target.value));
    $('[data-vm]', p).addEventListener('click', () => P.setMuted(!P.muted));
    p.addEventListener('wheel', wheelVol, { passive: false });
    syncVol(); $('input', p).focus({ preventScroll: true });
  }
  $('#mVol').addEventListener('click', (e) => openVol(e.currentTarget));
  [$('#mVol'), $('.fs-top .vol')].forEach((el) => el.addEventListener('wheel', wheelVol, { passive: false }));
  document.addEventListener('pointerdown', (e) => { if (vpop && !vpop.contains(e.target) && !(e.target.closest && e.target.closest('#mVol'))) closeVol(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && vpop) { e.stopPropagation(); closeVol(); } }, true);
  mini.addEventListener('contextmenu', (e) => {
    e.preventDefault(); if (!P.cur) return;
    MH.trackMenu(P.cur, null, { extra: [
      { label: P.playing ? 'Pause' : 'Play', icon: P.playing ? 'pause' : 'play', fn: () => P.toggle() },
      { label: 'Next', icon: 'next', fn: () => P.next() }, { label: 'Previous', icon: 'prev', fn: () => P.prev() },
      { label: P.muted ? 'Unmute' : 'Mute', icon: P.muted ? 'mute' : 'vol', fn: () => P.setMuted(!P.muted) },
      { label: 'Sleep timer' + (MH.fx.sleep.active() ? ': ' + MH.fx.sleep.label() : ''), icon: 'moon', fn: () => setTimeout(() => MH.fx.sleepMenu(null, e.clientX, e.clientY - 8), 0) },
      { label: 'Audio quality: ' + MH.settings.quality, icon: 'note', fn: () => { location.hash = '#/settings/playback'; } },
      { label: 'Open full-screen player', icon: 'monitor', fn: () => MH.openFS() },
      { label: 'Lyrics', icon: 'lyrics', fn: () => MH.openLyricsPanel('lyrics') }, { label: 'Queue', icon: 'queue', fn: () => MH.openLyricsPanel('queue') },
    ] }, { x: e.clientX, y: e.clientY - 8 });
  });
  MH.on('mode', syncVol);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !fs.hidden && !$('.menu:not(.out),.modal:not(.out)')) MH.closeFS(); });

  MH.on('track', renderTrack); MH.on('state', renderState); MH.on('mode', renderMode);
  MH.on('time', renderTime); MH.on('like', renderLike); MH.on('queue', renderQueue);
  MH.on('track', () => { MH.$$('[data-id]').forEach((el) => el.classList.toggle('now', !!P.cur && el.dataset.id === P.cur.id)); });
  renderMode();
})();
