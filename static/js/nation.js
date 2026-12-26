(function () {
  'use strict';
  // "Nation" visualizer (Trap Nation look): the full-screen cover becomes a circle inside a mirrored, layered spectrum ring with particles.
  // Written for MuHae; only the default numbers and colours follow caseif/js.nation. Options live in viz_spec.js.
  // Everything is drawn inside a box 20px larger than the cover slot, so it can never be clipped or reach the title below.
  const MH = window.MH, S = MH.settings, P = MH.player, $ = MH.$, fs = $('#fs'), wrap = $('#fsCoverWrap'), btn = $('#fNation');
  const TAU = Math.PI * 2, NPT = 40, BIN0 = 8, BLEED = 20, REF = 240, HIST = 64;
  const EXP = [1, 1.12, 1.14, 1.30, 1.33, 1.36, 1.50, 1.52], MARGIN = [0, 2, 2, 3, 3, 3, 5, 5];
  const cl = (v, a, b) => (v < a ? a : v > b ? b : v), rnd = (a, b) => a + Math.random() * (b - a);
  const tier = () => MH.perf.tier();
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || !!document.documentElement.dataset.safe;
  const fpsOpt = () => { let m = S.vizFps === 'auto' ? 0 : +S.vizFps || 0; if (tier() === 'lite') m = Math.min(m || 30, 30); return m ? { maxFps: m } : undefined; };

  // "match album cover": layers 2..8 are shades around the cover's accent color, the front one stays white
  const HUE = [0, 0, -16, 16, -32, 32, -48, 48], LIT = [100, 82, 68, 58, 50, 42, 62, 74], GRAY = [100, 72, 92, 48, 82, 32, 64, 20];   // grays need light/dark steps to stay apart
  let palKey = '', palCols = null;
  function coverColor(l) {
    const p = S.nationCover && l && MH.palette;
    if (!p || !p.accent) return S['nationC' + (l + 1)];
    if (p.accent !== palKey) {
      const [r, gr, b] = p.accent.split(',').map((v) => v / 255), max = Math.max(r, gr, b), min = Math.min(r, gr, b), d = max - min;
      const h = !d ? 0 : 60 * (max === r ? ((gr - b) / d + 6) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4);
      const sat = !d || p.neutral ? 0 : Math.max(55, 100 * d / (1 - Math.abs(max + min - 1)));
      palKey = p.accent; palCols = (sat ? LIT : GRAY).map((li, i) => `hsl(${Math.round(h + HUE[i] + 360) % 360}, ${Math.round(sat)}%, ${li}%)`);
    }
    return palCols[l];
  }

  // ---- one ring. host = the element the canvas goes into; its width is the cover slot ----
  function Ring(host) {
    const cv = document.createElement('canvas'); cv.className = 'nt-cv'; cv.setAttribute('aria-hidden', 'true'); host.prepend(cv);
    const g = cv.getContext('2d');
    const hist = Array.from({ length: HIST }, () => ({ t: -1e9, v: new Float32Array(NPT) }));
    const raw = new Float32Array(NPT), tmp = new Float32Array(NPT), X = new Float32Array(NPT), Y = new Float32Array(NPT);
    const LEN = Array.from({ length: 8 }, () => new Float32Array(NPT));
    const axis = () => ({ p: 0, v: 1, a: 1, f: Math.sin });
    const sx = axis(), sy = axis(), parts = [];
    let an = null, db = null, peak = -30, hi = 0, mult = 0, rot = 0, W = 0, dot = null, dotColor = '', spin = 0;

    // an analyser of its own (js.nation's long FFT), fed by the shared tap, which passes audio through
    function listen(tap) {
      if (!tap || (an && an.context === tap.context)) return;
      an = tap.context.createAnalyser(); an.fftSize = 16384; db = new Float32Array(an.frequencyBinCount); tap.connect(an);
    }
    function sample(now, mode) {   // mode: 0 silent, 1 audio, 2 sample spectrum (settings preview)
      if (mode === 1 && an) {
        an.smoothingTimeConstant = cl(S.nationSmooth / 100, 0, 0.95); an.getFloatFrequencyData(db);
        const bin = (i) => db[Math.min(db.length - 1, S.nationBassStart + Math.round(i * S.nationSpan / 100))];
        let top = -100; for (let i = 0; i < NPT; i++) top = Math.max(top, bin(i));
        peak = Math.max(top, peak - 0.05, -70);
        // js.nation's fixed -40..-30 dB window; it only follows quieter audio down, so a low volume still moves the ring
        const ceil = Math.min(-30, peak - 4) - (S.nationSens - 100) / 8;
        for (let i = 0; i < NPT; i++) raw[i] = cl((bin(i) - ceil + S.nationRange) * 255 / S.nationRange, 0, 255);
      } else if (mode === 2) {
        const t = now / 1000, beat = Math.exp(-((t * 2.1) % 1) * 5), k = S.nationSens / 100;
        for (let i = 0; i < NPT; i++) raw[i] = cl((60 + 190 * beat) * (0.55 + 0.45 * Math.sin(i * 0.5 + t * 3)) * (1 - i / NPT * 0.5) * k, 0, 255);
      } else raw.fill(0);
      hi = (hi + 1) % HIST; const out = hist[hi]; out.t = now; let sum = 0;
      for (let i = 0; i < NPT; i++) { out.v[i] = i && i < NPT - 1 ? (raw[i - 1] + raw[i] + raw[i + 1]) / 3 : raw[i]; sum += out.v[i]; }
      const x = sum / NPT / 256;
      mult = Math.pow(Math.max(0, 5 * (1.2 * x - Math.pow(x, 1.2))), 0.8);
    }
    const past = (ms) => { let k = hi; const at = hist[hi].t - ms + 2; for (let n = 0; n < HIST - 1 && hist[k].t > at; n++) k = (k + HIST - 1) % HIST; return hist[k].v; };

    function shake(a, step) {
      a.p += step * a.v;
      if (Math.abs(a.p) > Math.PI / 8) { a.p = 0; a.a = rnd(0.9, 1.6); a.v = rnd(0.9, 1.6) * (Math.random() < 0.5 ? -1 : 1); a.f = Math.random() < 0.5 ? Math.sin : Math.cos; }
      return a.f(a.p) * 8 * a.a * mult;
    }
    const spawn = (p, z) => { p.z = z; p.a = rnd(-Math.PI / 2, Math.PI / 2); p.tan = rnd(0.05, 0.6); p.v = rnd(1.1, 1.45); p.s = rnd(8, 13); p.ph = Math.random(); p.w = rnd(0.1, 0.25); p.amp = rnd(0.05, 0.4); };
    function particles(c, R, s, dt) {
      const q = tier(), side = c * 2;
      // js.nation: 2400 on a 1920x1080 screen, mirrored; same density over this box
      const n = Math.round(1200 * side * side / 2073600 * S.nationParticles / 100 * (q === 'lite' ? 0.3 : q === 'balanced' ? 0.6 : 1));
      while (parts.length < n) { const p = {}; spawn(p, rnd(0, 190)); parts.push(p); }
      parts.length = n;
      if (dotColor !== S.nationPColor) {
        dotColor = S.nationPColor; dot = document.createElement('canvas'); dot.width = dot.height = 32;
        const d = dot.getContext('2d'), gr = d.createRadialGradient(16, 16, 0, 16, 16, 16);
        gr.addColorStop(0, dotColor); gr.addColorStop(0.45, dotColor + 'cc'); gr.addColorStop(1, dotColor + '00'); d.fillStyle = gr; d.fillRect(0, 0, 32, 32);
      }
      const f = dt * 60, speed = S.nationPSpeed / 100;
      for (let i = 0; i < n; i++) {
        const p = parts[i];
        p.z += Math.max(p.v * mult * S.nationPBoost / 100, 0.15) * f * speed; p.ph = (p.ph + p.w * (0.025 + 0.375 * mult) * f) % 1;
        const r = R * 1.6 * p.tan * p.z / Math.max(1, 200 - p.z);
        if (p.z >= 199 || r >= R) { spawn(p, 0); continue; }
        const wob = Math.sin(TAU * p.ph) * p.amp * (0.1 + 0.9 * mult) * R * 0.04;
        const x = Math.cos(p.a) * r + wob, y = Math.sin(p.a) * r + wob, sz = p.s * s * (0.4 + 0.8 * r / R) * S.nationPSize / 100;
        g.globalAlpha = cl((1 - r / R) * 3, 0, 0.95) * S.nationPOpacity / 100;
        g.drawImage(dot, c + x - sz / 2, c + y - sz / 2, sz, sz); g.drawImage(dot, c - x - sz / 2, c + y - sz / 2, sz, sz);
      }
      g.globalAlpha = 1;
    }

    // draws one frame and returns how to place the cover: size (of the slot), pulse factor, shake offset
    function frame(now, dt, mode) {
      const w = host.clientWidth; if (!w) return null;
      const size = S.nationSize / 100, r0 = w * size / 2;
      // the canvas grows with the cover, so a big cover keeps the same room for its spikes as the default size
      const bleed = Math.ceil(Math.max(BLEED, Math.min(0.8 * w, r0 * (1.25 + 0.75 * S.nationHeight / 100 * S.nationReach / 100) + 40 - w / 2)));
      const calm = still(), q = tier(), side = w + bleed * 2, dpr = Math.min(devicePixelRatio || 1, q === 'full' ? 1.5 : 1), px = Math.round(side * dpr);
      if (px !== cv.width || w !== W) {
        W = w; cv.width = cv.height = px;
        cv.style.left = cv.style.top = -bleed + 'px'; cv.style.width = cv.style.height = side + 'px';
      }
      sample(now, calm ? 0 : mode); if (calm) mult = 0;
      const c = side / 2, R = c - 2, s = r0 / REF;
      const k = calm ? 0 : S.nationShake / 100, step = Math.PI / 3 * mult * dt * 60, limit = 0.04 * w;
      const dx = cl(shake(sx, step) * s * k, -limit, limit), dy = cl(shake(sy, step) * s * k, -limit, limit);
      const max = R - Math.hypot(dx, dy) - 3 - 10 * s * S.nationGlow / 100, r = Math.min(max - 6, r0 * (1 + 0.25 * mult * S.nationPulse / 100)), room = max - r;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, side, side);
      if (!calm) particles(c, R, s, dt);
      rot = (rot + dt * S.nationSpin / 100 * 1.5) % TAU;
      g.save(); g.translate(c + dx, c + dy); g.rotate(rot);
      const n = S.nationLayers, H = 0.4 * S.nationHeight / 100;
      // js.nation's own math, scaled from its 1080p radius (REF): height = (level * 0.4) ^ exponent, levels 0..255
      for (let l = 0; l < n; l++) {
        const v = past(l * S.nationDelay), m = Math.round(MARGIN[l] * S.nationSpatial / 100), top = 255 * H, lim = Math.max(1, room - 2);
        for (let i = 0; i < NPT; i++) {
          // its smoothing also shrinks the rear layers (the weights count more than the samples), which keeps their rims apart
          let sum = 0, den = 0;
          for (let j = 0; j <= m && i - j >= 0 && i + j < NPT; j++) { sum += v[i - j] + v[i + j]; den += (m - j + 1) * 2; }
          const x = (m ? sum / den : v[i]) * H;
          let len = Math.pow(x / top, EXP[l] * S.nationSharp / 100) * Math.pow(top, EXP[l]) * s * (1 + (S.nationReach / 100 - 1) * l / 7);
          if (l && S.nationGap) { const p = LEN[l - 1][i]; len = Math.max(len, p + Math.min(p * 0.18, room * 0.045) * S.nationGap / 100); }
          LEN[l][i] = len > lim * 0.85 ? lim * (0.85 + 0.15 * Math.tanh((len / lim - 0.85) / 0.15)) : len;   // only near the canvas edge
        }
      }
      for (let l = n - 1; l >= 0; l--) {
        for (let i = 0; i < NPT; i++) {
          const t = Math.PI * i / (NPT - 1) - Math.PI / 2, rad = r + 2 + LEN[l][i];
          X[i] = Math.cos(t) * rad; Y[i] = Math.sin(t) * rad;
        }
        g.beginPath(); g.moveTo(0, Y[0]);
        for (let i = 1; i < NPT - 1; i++) g.quadraticCurveTo(X[i], Y[i], (X[i] + X[i + 1]) / 2, (Y[i] + Y[i + 1]) / 2);
        g.lineTo(0, Y[NPT - 1]);
        for (let i = NPT - 2; i > 0; i--) g.quadraticCurveTo(-X[i], Y[i], -(X[i] + X[i - 1]) / 2, (Y[i] + Y[i - 1]) / 2);
        g.closePath();
        const col = coverColor(l);
        g.fillStyle = col; g.shadowColor = col; g.shadowBlur = q === 'full' ? 25 * s * dpr * S.nationGlow / 100 : 0; g.globalAlpha = S.nationOpacity / 100;
        if (S.nationStyle === 'line') { g.strokeStyle = col; g.lineWidth = S.nationLine; g.stroke(); } else g.fill();
        g.globalAlpha = 1;
      }
      g.restore();
      spin = calm ? 0 : (spin + dt * S.nationCoverSpin * 1.2) % 360;   // 100 = 20 rpm
      return { size, k: r / r0, dx, dy, mult, spin };
    }
    return { listen, frame, remove: () => cv.remove() };
  }
  const place = (el, p) => {
    el.style.setProperty('--nt-size', p.size); el.style.setProperty('--nt-k', p.k.toFixed(4));
    el.style.setProperty('--nt-x', p.dx.toFixed(2) + 'px'); el.style.setProperty('--nt-y', p.dy.toFixed(2) + 'px');
    el.style.setProperty('--nt-rot', p.spin.toFixed(2) + 'deg');
  };

  // ---- full screen ----
  let ring = null, loop = null, quiet = 0, frames = 0;
  const visible = () => S.nation && !fs.hidden && !document.hidden && MH.isFS() && wrap.offsetWidth > 0 && !document.body.classList.contains('fs-morph');
  function draw(now, dt) {
    const playing = P.playing && !document.hidden, p = ring.frame(now, dt, playing ? 1 : 0); if (!p) return;
    place(wrap, p); frames++;
    quiet = playing ? 0 : quiet + dt;
    if (still() || quiet > 0.5) stop();
  }
  function start() {
    quiet = 0; if (loop) return;
    if (!still() && P.playing) ring.listen(MH.viz.tap('nation', true));
    loop = MH.frame.on('nation', (ms, now) => draw(now, Math.min(0.1, ms / 1000)), fpsOpt()); loop.start();
  }
  function stop() { if (loop) { loop.stop(); loop = null; } MH.viz.tap('nation', false); }
  let was = '';
  function sync() {
    fs.classList.toggle('nation', !!S.nation);
    btn.classList.toggle('on', !!S.nation); btn.setAttribute('aria-pressed', String(!!S.nation));
    if (!S.nation) { stop(); if (ring) { ring.remove(); ring = null; ['size', 'k', 'x', 'y'].forEach((n) => wrap.style.removeProperty('--nt-' + n)); } was = ''; return; }
    if (!visible()) { stop(); was = ''; return; }
    if (!ring) ring = Ring(wrap);
    // body classes change often; redraw only when something that matters did (a resting ring stays on screen)
    const key = [P.playing, wrap.offsetWidth, tier(), still()].join();
    if (key !== was) { was = key; start(); }
  }
  const resync = () => { was = ''; stop(); sync(); preview(); };
  btn.addEventListener('click', () => { S.nation = !S.nation; MH.saveSettings(); MH.emit('settings'); });
  MH.on('palette', () => { if (still()) resync(); });   // a running ring picks new colors up on its next frame
  MH.on('state', sync); MH.on('track', sync); MH.on('settings', resync); MH.on('perf', resync);
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(fs, { attributes: true, attributeFilter: ['hidden', 'data-side'] });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(sync)).observe(wrap);

  // ---- live preview on the settings page ----
  let prev = null;
  function unmount() { if (!prev) return; prev.h.stop(); prev.ring.remove(); MH.viz.tap('nationPrev', false); prev = null; }
  function preview() {   // one frame after a change while the loop is off (reduced motion)
    if (prev && still()) { const p = prev.ring.frame(performance.now(), 0, 0); if (p) place(prev.el, p); }
  }
  function mount(el) {
    unmount();
    const r = Ring(el);
    prev = { el, ring: r, h: MH.frame.on('nationPrev', (ms, now) => {
      if (!el.isConnected) return unmount();
      if (document.hidden || (MH.isFS && MH.isFS())) return;
      if (P.playing) r.listen(MH.viz.tap('nationPrev', true));
      const p = r.frame(now, Math.min(0.1, ms / 1000), P.playing ? 1 : 2); if (p) place(el, p);
      if (still()) prev.h.stop();
    }, fpsOpt()) };
    prev.h.start();
  }

  MH.nation = { preview: { mount }, debug: () => ({ on: !!loop, frames, prev: !!prev }) };
  sync();
})();
