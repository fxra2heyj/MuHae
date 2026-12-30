(function () {
  'use strict';
  const MH = window.MH, S = MH.settings, $ = MH.$, mini = $('#mini'), root = $('#glassRoot');
  // Live engine sliders (default). Tint/shadow/highlight are CSS variables on the bar.
  MH.GLASS_LIVE = [
    { key: 'blur', label: 'Blur', min: 0, max: 20, step: 1, def: 4 },
    { key: 'refraction', label: 'Refraction', min: 0, max: 1.5, step: 0.01, def: 0.6 },
    { key: 'bevel', label: 'Bevel width', min: 4, max: 40, step: 1, def: 20 },
    { key: 'chroma', label: 'Chromatic aberration', min: 0, max: 0.8, step: 0.01, def: 0.2 },
    { key: 'saturation', label: 'Saturation', min: 0.5, max: 2.5, step: 0.05, def: 1.7 },
    { key: 'brightness', label: 'Brightness', min: 0.6, max: 1.4, step: 0.01, def: 1 },
    { key: 'radius', label: 'Corner radius', min: 8, max: 31, step: 1, def: 24 },
    { key: 'tint', label: 'Tint', min: 0, max: 0.4, step: 0.01, def: 0.07 },
    { key: 'shadow', label: 'Shadow', min: 0, max: 1, step: 0.01, def: 0.5 },
    { key: 'highlight', label: 'Edge highlight', min: 0, max: 1, step: 0.01, def: 0.5 },
  ];
  // Snapshot (WebGL) engine sliders, tuned for a 62px tall pill
  MH.GLASS_GL = [
    { key: 'blurAmount', label: 'Blur', min: 0, max: 1, step: 0.01, def: 0.5 },
    { key: 'refraction', label: 'Refraction', min: 0, max: 1.5, step: 0.01, def: 0.5 },
    { key: 'chromAberration', label: 'Chromatic aberration', min: 0, max: 0.5, step: 0.01, def: 0.05 },
    { key: 'edgeHighlight', label: 'Edge highlight', min: 0, max: 1, step: 0.01, def: 0.15 },
    { key: 'specular', label: 'Specular', min: 0, max: 1, step: 0.01, def: 0.2 },
    { key: 'fresnel', label: 'Fresnel', min: 0, max: 2, step: 0.01, def: 1 },
    { key: 'distortion', label: 'Distortion', min: 0, max: 1, step: 0.01, def: 0 },
    { key: 'cornerRadius', label: 'Corner radius', min: 8, max: 40, step: 1, def: 31 },
    { key: 'zRadius', label: 'Bevel depth', min: 4, max: 60, step: 1, def: 20 },
    { key: 'saturation', label: 'Saturation', min: -1, max: 1, step: 0.01, def: 0.2 },
    { key: 'tintStrength', label: 'Tint', min: 0, max: 1, step: 0.01, def: 0 },
    { key: 'brightness', label: 'Brightness', min: -0.5, max: 0.5, step: 0.01, def: -0.12 },
    { key: 'opacity', label: 'Opacity', min: 0.3, max: 1, step: 0.01, def: 1 },
    { key: 'shadowOpacity', label: 'Shadow', min: 0, max: 1, step: 0.01, def: 0.3 },
  ];
  // Materials by surface size: how deep the bevel is, how far it bends, how frosted the middle is.
  MH.GLASS_KIND = {
    pill: { blur: 3, refraction: 0.42, bevel: 14, chroma: 0.16, saturation: 1.5 },      // round buttons, chips, bars
    pop: { blur: 7, refraction: 0.95, bevel: 24, chroma: 0.16, saturation: 2 },        // toasts, small popovers
    sheet: { blur: 9, refraction: 1.1, bevel: 32, chroma: 0.12, saturation: 2 },     // dialogs, command palette
  };
  // What is glass: [selector, kind, { overrides, busy: true = something under it moves all the time, so plain blur }]. Only floating things: glass needs something behind it.
  MH.GLASS_ON = [
    // notices and dialogs. Menus and dropdowns are a plain see-through blur (app.css): they open often, over moving things
    [':is(.fs-open, .amb-artist) .toast', 'pop', { busy: true }], [':is(.fs-open, .amb-artist) :is(.modal-card, .cmdk-card)', 'sheet', { busy: true }],
    ['.toast, .welcome', 'pop'], ['.netbar, .selbar', 'pop', { bevel: 14, refraction: 0.45 }], ['.modal-card, .cmdk-card', 'sheet'],
    ['.mini-tip, .scrub-tip', 'pill', { busy: true, blur: 8 }],
    // app chrome
    ['.car-btn, .card-play, .pg-back, .pg-bar-t, .pg-hero .pg-circ', 'pill', { chroma: 0 }],   // these sit over scrolling, video and moving light: no colour split = about a third of the work
    // preview on the liquid glass settings page
    ['.gl-pill, .gl-btn', 'pill'], ['.gl-card', 'pop'],
  ];
  const lyRun = () => !!MH.panel && MH.panel.open && MH.panel.tab === 'lyrics';   // lyrics animate on every frame
  let inst = null, loading = false, reason = '', live = null;
  const engine = () => (S.glassEngine === 'webgl' ? 'webgl' : 'live');
  MH.glassList = () => (engine() === 'webgl' ? MH.GLASS_GL : MH.GLASS_LIVE);
  const lcfg = () => Object.fromEntries(MH.GLASS_LIVE.map((d) => [d.key, S.glass && S.glass[d.key] != null ? S.glass[d.key] : d.def]));

  const config = () => Object.fromEntries(MH.GLASS_GL.map((d) => [d.key, S.glass && S.glass[d.key] != null ? S.glass[d.key] : d.def]));
  const applyConfig = () => { mini.dataset.config = JSON.stringify(config()); };
  const webgl = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl') || c.getContext('experimental-webgl')); } catch (_) { return false; } };
  const visible = () => mini.getClientRects().length > 0;
  const wanted = () => S.glassOn && document.documentElement.dataset.fx !== 'lite' && !matchMedia('(prefers-reduced-motion: reduce)').matches;

  MH.glassState = () => (inst || live ? 'on' : 'off');
  MH.glassStateText = () => (inst ? 'Liquid glass is active. With the Snapshot engine the sliders only change the mini player.' : live ? 'Drag the pill over the cover. The sliders change all glass together: mini player, dialogs and buttons.' : !S.glassOn ? 'Liquid glass is turned off.' : !S.fx ? 'Turn on Full visuals to use liquid glass.' : reason ? 'Unavailable (' + reason + '), using standard blur.' : 'Starting...');

  function applyLive() {
    if (!live) return;
    const c = lcfg(), st = mini.style;
    st.setProperty('--gl-tint', c.tint); st.setProperty('--gl-sh', c.shadow); st.setProperty('--gl-hl', c.highlight); st.borderRadius = c.radius + 'px';
    // The SVG lens runs on the CPU and re-runs on every frame the window paints. Lyrics running in the side panel make that
    // +160 MB/s of I/O (measured), so the bar is plain blur while they show; next to the queue it keeps its lens for free.
    live.update(Object.assign({ lens: !(lyRun() || MH.ambLive) }, c, S.miniStyle === 'dock' ? { radius: 1 } : {}));
  }
  function startLive() {
    if (live) return applyLive();
    if (!window.LGLive || !LGLive.supported) { reason = 'browser unsupported'; return; }
    reason = ''; live = LGLive.attach(mini, lcfg()); document.body.classList.add('glass-live'); applyLive();
  }
  function stopLive() {
    if (!live) return;
    live.destroy(); live = null; document.body.classList.remove('glass-live');
    ['--gl-tint', '--gl-sh', '--gl-hl'].forEach((k) => mini.style.removeProperty(k)); mini.style.borderRadius = '';
  }

  // ---- every other surface: attached when it appears, let go when it leaves the page ----
  const surfaces = new Map();
  let joined = '';
  const full = () => document.documentElement.dataset.perf !== 'balanced';
  const scfg = () => (engine() === 'live' ? lcfg() : Object.fromEntries(MH.GLASS_LIVE.map((d) => [d.key, d.def])));   // the snapshot engine has its own sliders, for the bar only
  function tuneSurfaces() {
    if (!joined) return;
    const c = scfg(), st = document.documentElement.style;
    st.setProperty('--gk-hl', c.highlight / 0.5); st.setProperty('--gk-sh', c.shadow / 0.5); st.setProperty('--gk-a', 1 + (c.tint - 0.07) * 2);
    surfaces.forEach((s) => s.h.update(material(s.rule)));
  }
  function material([, kind, o]) {
    const c = scfg(), rel = (k) => { const d = MH.GLASS_LIVE.find((x) => x.key === k).def; return c[k] / d; }, k = { ...MH.GLASS_KIND[kind], ...(o || {}) };   // the sliders scale all glass together
    return { ...k, blur: +(k.blur * rel('blur')).toFixed(1), refraction: k.refraction * rel('refraction'), bevel: k.bevel * rel('bevel'), chroma: Math.min(0.8, k.chroma * rel('chroma')), saturation: k.saturation * rel('saturation'), brightness: c.brightness, lens: full() && !(typeof k.busy === 'function' ? k.busy() : k.busy) };
  }
  MH.glassMat = (kind) => (joined ? material([, kind]) : null);
  function add(el) {
    if (surfaces.has(el)) return;
    const rule = MH.GLASS_ON.find((r) => el.matches(r[0])); if (!rule) return;
    el.classList.add('lg', 'lg-' + rule[1]);
    surfaces.set(el, { rule, h: LGLive.attach(el, material(rule)) });
  }
  function remove(el) { const s = surfaces.get(el); surfaces.delete(el); s.h.destroy(); el.classList.remove('lg', 'lg-' + s.rule[1]); }
  const scan = (n) => { if (n.matches(joined)) add(n); if (n.firstElementChild) n.querySelectorAll(joined).forEach(add); };
  const watch = new MutationObserver((ms) => {
    let gone = false;
    for (const m of ms) { m.addedNodes.forEach((n) => { if (n.nodeType === 1 && n.isConnected) scan(n); }); gone = gone || m.removedNodes.length > 0; }
    if (gone) surfaces.forEach((_, el) => { if (!el.isConnected) remove(el); });
  });
  function startSurfaces() {
    if (joined || !MH.GLASS_ON.length || !window.LGLive || !LGLive.supported) return;
    joined = MH.GLASS_ON.map((r) => r[0]).join(); document.documentElement.classList.add('lg-on');
    scan(document.body); watch.observe(document.body, { childList: true, subtree: true });
  }
  function stopSurfaces() {
    if (!joined) return;
    joined = ''; watch.disconnect(); [...surfaces.keys()].forEach(remove); document.documentElement.classList.remove('lg-on');
    ['--gk-hl', '--gk-sh', '--gk-a'].forEach((k) => document.documentElement.style.removeProperty(k));
  }

  async function enable() {
    if (inst || loading || !visible()) return;
    if (!webgl()) { reason = 'WebGL not available'; return; }
    loading = true; applyConfig();
    try {
      paintBackdrop();
      const m = await import('/static/vendor/liquidglass/liquidglass.js');
      const LG = m.LiquidGlass || m.default;
      if (!wanted() || !visible()) return;
      inst = await LG.init({ root, glassElements: [mini] });
      reason = ''; document.body.classList.add('glass-on'); MH.glassInst = inst;
    } catch (e) { reason = 'failed to start'; inst = null; document.body.classList.remove('glass-on'); } finally { loading = false; }
    const el = $('#glState'); if (el) el.firstChild.textContent = MH.glassStateText();
  }
  function disable() {
    if (!inst) return;
    try { inst.destroy(); } catch (_) { /* ignore */ }
    inst = null; MH.glassInst = null; document.body.classList.remove('glass-on');
  }
  function sync() {
    if (wanted()) { startSurfaces(); tuneSurfaces(); } else stopSurfaces();
    if (!wanted()) { stopLive(); disable(); } else if (engine() === 'live') { disable(); startLive(); } else { stopLive(); enable(); }
    const el = $('#glState'); if (el) el.firstChild.textContent = MH.glassStateText();
  }

  // The library cannot see inner scroll containers, so the scene it refracts is a canvas we paint ourselves
  // from the covers and text currently behind the bar (accurate to the live scroll position).
  const bd = $('#glassBd');
  function paintBackdrop() {
    const W = innerWidth, H = innerHeight;
    if (bd.width !== W || bd.height !== H) { bd.width = W; bd.height = H; }
    const g = bd.getContext('2d'), m = mini.getBoundingClientRect(), pad = 80;
    const hit = (r) => r.width > 0 && r.right > m.left - pad && r.left < m.right + pad && r.bottom > m.top - pad && r.top < m.bottom + pad;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const sb = $('#sidebar').getBoundingClientRect();
    if (hit(sb)) { g.fillStyle = '#0d0d0f'; g.fillRect(sb.left, sb.top, sb.width, sb.height); }
    MH.$$('#view img.cv').forEach((im) => {
      const r = im.getBoundingClientRect(); if (!hit(r) || !im.complete || !im.naturalWidth) return;
      const br = getComputedStyle(im).borderRadius, rad = br.endsWith('%') ? r.width * parseFloat(br) / 100 : parseFloat(br) || 0;
      g.save(); g.beginPath(); g.roundRect(r.left, r.top, r.width, r.height, rad); g.clip();
      try { g.drawImage(im, r.left, r.top, r.width, r.height); } catch (_) { /* tainted: skip */ }
      g.restore();
    });
    g.textBaseline = 'middle';
    MH.$$('#view :is(.cmp-t, .tr-t) > *, #view .card > b, #view .card > span, #view .tr-al, #view .tr-d, #view h1, #view h2').forEach((el) => {
      const r = el.getBoundingClientRect(); if (!hit(r) || !el.textContent.trim()) return;
      const cs = getComputedStyle(el); g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; g.fillStyle = cs.color;
      g.fillText(el.textContent.trim(), r.left, r.top + r.height / 2, r.width + 2);
    });
  }
  const changed = MH.debounce(() => { if (!inst) return; paintBackdrop(); inst.markChanged(bd); inst.markChanged(); }, 200);
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') changed(); }, true);
  const preview = () => {
    const on = location.hash.startsWith('#/settings/glass');
    document.body.classList.toggle('glass-preview', on);
    if (on && !MH.player.cur) { $('#miniTitle').textContent = 'Liquid glass preview'; $('#miniArtist').textContent = 'Drag the sliders'; }
    setTimeout(() => { sync(); changed(); }, 50); setTimeout(changed, 1200);
  };
  // Settings page: a pill to drag over a cover, a card and a button, all from the same table as the rest of the app.
  MH.glassPreview = () => {
    const c = MH.player.cur, url = c && MH.thumb(c.thumbnail, 600);
    return `<div class="gl-prev" id="glPrev"><div class="gl-pic">${url ? `<img src="${MH.esc(url)}" alt="" referrerpolicy="no-referrer" draggable="false">` : ''}</div>
      <div class="gl-card"><b>Glass card</b><span>Menus and dialogs</span></div><button class="gl-btn" type="button" aria-label="Glass button">${MH.ic('heart')}</button><div class="gl-pill">Drag me</div></div>`;
  };
  MH.bindGlassPreview = () => {
    const box = $('#glPrev'), pill = $('.gl-pill', box); let from = null, x = 0, y = 0;
    pill.addEventListener('pointerdown', (e) => { if (e.button) return; pill.setPointerCapture(e.pointerId); from = [e.clientX - x, e.clientY - y]; pill.classList.add('drag'); });
    pill.addEventListener('pointermove', (e) => {
      if (!from) return;
      const keep = (v, at, size, room) => Math.max(8 - at, Math.min(v, room - at - size - 8));
      x = keep(e.clientX - from[0], pill.offsetLeft, pill.offsetWidth, box.clientWidth); y = keep(e.clientY - from[1], pill.offsetTop, pill.offsetHeight, box.clientHeight);
      pill.style.translate = `${x}px ${y}px`;
    });
    ['pointerup', 'pointercancel'].forEach((t) => pill.addEventListener(t, () => { from = null; pill.classList.remove('drag'); }));
  };
  window.addEventListener('hashchange', preview);
  MH.on('glass', () => { applyConfig(); applyLive(); tuneSurfaces(); changed(); });
  MH.on('panel', () => { applyLive(); tuneSurfaces(); }); MH.on('ambient', applyLive);
  MH.on('settings', () => { applyConfig(); sync(); });
  MH.on('track', () => { setTimeout(() => { sync(); changed(); }, 600); });
  $('#main').addEventListener('scroll', changed, { passive: true });
  window.addEventListener('resize', changed);
  applyConfig();
  MH.initGlass = preview;
})();
