(function () {
  'use strict';
  const MH = window.MH, S = MH.settings, $ = MH.$, mini = $('#mini'), root = $('#glassRoot');
  // Live engine sliders (default). Tint/shadow/highlight are CSS variables on the bar.
  MH.GLASS_LIVE = [
    { key: 'blur', label: 'Blur', min: 0, max: 20, step: 1, def: 6 },
    { key: 'refraction', label: 'Refraction', min: 0, max: 1.5, step: 0.01, def: 0.4 },
    { key: 'bevel', label: 'Bevel width', min: 4, max: 40, step: 1, def: 20 },
    { key: 'chroma', label: 'Chromatic aberration', min: 0, max: 0.8, step: 0.01, def: 0.2 },
    { key: 'saturation', label: 'Saturation', min: 0.5, max: 2.5, step: 0.05, def: 1.4 },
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
  MH.glassStateText = () => (inst || live ? 'Liquid glass is active.' : !S.glassOn ? 'Liquid glass is turned off.' : !S.fx ? 'Turn on Full visuals to use liquid glass.' : reason ? 'Unavailable (' + reason + '), using standard blur.' : 'Starting...');

  function applyLive() {
    if (!live) return;
    const c = lcfg(), st = mini.style;
    st.setProperty('--gl-tint', c.tint); st.setProperty('--gl-sh', c.shadow); st.setProperty('--gl-hl', c.highlight); st.borderRadius = c.radius + 'px';
    // The SVG lens runs on the CPU and re-runs on every frame the window paints (~0.5 MB each). While the lyrics / queue panel animates
    // continuously that is 50-90 MB/s of I/O, so the bar drops to plain blur until the panel closes.
    live.update(Object.assign({ lens: !((MH.panel && MH.panel.open) || MH.ambLive) }, c));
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
    const el = $('#glState'); if (el) el.firstChild.textContent = MH.glassStateText() + ' The mini player bar below updates as you drag.';
  }
  function disable() {
    if (!inst) return;
    try { inst.destroy(); } catch (_) { /* ignore */ }
    inst = null; MH.glassInst = null; document.body.classList.remove('glass-on');
  }
  function sync() {
    if (!wanted()) { stopLive(); disable(); } else if (engine() === 'live') { disable(); startLive(); } else { stopLive(); enable(); }
    const el = $('#glState'); if (el) el.firstChild.textContent = MH.glassStateText() + ' The mini player bar below updates as you drag.';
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
  window.addEventListener('hashchange', preview);
  MH.on('glass', () => { applyConfig(); applyLive(); changed(); });
  MH.on('panel', applyLive); MH.on('ambient', applyLive);
  MH.on('settings', () => { applyConfig(); sync(); });
  MH.on('track', () => { setTimeout(() => { sync(); changed(); }, 600); });
  $('#main').addEventListener('scroll', changed, { passive: true });
  window.addEventListener('resize', changed);
  applyConfig();
  MH.initGlass = preview;
})();
