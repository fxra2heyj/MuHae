(function () {
  'use strict';
  // Performance tiers (Full / Balanced / Lite), display refresh detection and ONE shared animation loop (MH.frame).
  const MH = window.MH, S = MH.settings, root = document.documentElement;
  const TIERS = ['full', 'balanced', 'lite'], TIER_FPS = { full: 1e9, balanced: 60, lite: 30 };
  const HZ = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240, 360];
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let cur = 'full', auto = 'full', grace = 0, hz = +MH.store.get('hz', 60) || 60;
  const subs = [];

  // ---- initial guess from the hardware (Auto only; the frame monitor can still step it down) ----
  const guess = () => {
    const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8;
    if (cores <= 2 || mem <= 2) return 'lite';
    return cores <= 4 || mem <= 4 ? 'balanced' : 'full';
  };
  auto = guess();
  const modeOf = () => (TIERS.includes(S.perfMode) ? S.perfMode : 'auto');
  const want = () => (reduced() ? 'lite' : modeOf() === 'auto' ? auto : modeOf());   // reduced motion always wins

  function applyTier() {
    const t = want();
    if (t === cur && root.dataset.perf === t) return;
    cur = t; root.dataset.perf = t; grace = performance.now() + 3000; reset();
    MH.applyFx && MH.applyFx(); MH.emit('perf', t); subs.forEach((f) => { try { f(t); } catch (e) { /* ignore */ } });
  }

  const P = MH.perf = {
    tier: () => cur,
    mode: modeOf,
    // 'change' fires after the tier changes (auto downgrade, setting, reduced motion)
    on(ev, fn) { if (ev === 'change') subs.push(fn); },
    get hz() { return hz; },
    // effective global fps: the setting ('auto' = display), clamped to the display and the tier
    cap() { return Math.max(15, Math.min(+S.fps || hz, hz, TIER_FPS[cur])); },
    measure() { measuredAt = 0; measureHz(); },
    reset() { auto = guess(); applyTier(); },
  };

  // ---- shared rAF loop: every animation registers here instead of owning a loop ----
  const cons = new Set();
  let raf = 0, lastRaf = 0, sum = 0, n = 0;
  const win = new Float32Array(90);
  function reset() { n = 0; sum = 0; lastRaf = 0; }
  function monitor(now) {
    const d = now - lastRaf; lastRaf = now;
    if (!d || d > 250 || now < grace || document.body.classList.contains('fs-morph')) { n = 0; sum = 0; return; }
    const i = n % 90; if (n >= 90) sum -= win[i]; win[i] = d; sum += d; n++;
    if (n < 90 || modeOf() !== 'auto' || cur === 'lite') return;
    // slow = the average frame is well over the interval we are aiming for (165 Hz is not "slow", 60 Hz at 40 ms is)
    const target = 1000 / Math.min(hz, P.cap()), avg = sum / 90;
    if (avg > Math.max(target * 1.45, 1000 / hz * 1.45)) {
      auto = cur === 'full' ? 'balanced' : 'lite'; applyTier();
      MH.toast && MH.toast(`Performance mode: Auto switched to ${cur === 'lite' ? 'Lite' : 'Balanced'} to keep things smooth.`, '', { ms: 7000, action: { label: 'Undo', fn: () => { S.perfMode = 'full'; MH.saveSettings(); MH.emit('settings'); } } });
    }
  }
  function loop(now) {
    raf = cons.size && !document.hidden ? requestAnimationFrame(loop) : 0;
    monitor(now);
    const g = P.cap();
    cons.forEach((c) => {
      const iv = 1000 / Math.max(10, c.max ? Math.min(g, c.max) : g);
      if (!c.due) { c.due = now; c.last = now - iv; }
      if (now < c.due - 1.5) return;
      const dt = Math.min(100, now - c.last); c.last = now;
      c.due = now - c.due > 2 * iv ? now + iv : c.due + iv;
      try { c.fn(dt, now); } catch (e) { MH.log && MH.log('error', 'frame: ' + (e && e.message)); }
    });
  }
  const kick = () => { if (!raf && cons.size && !document.hidden) { reset(); raf = requestAnimationFrame(loop); } };
  MH.frame = {
    // cb(dtMs, nowMs); opts.maxFps lowers this consumer's rate below the global cap
    on(name, cb, opts) {
      const c = { name, fn: cb, max: opts && opts.maxFps, due: 0, last: 0 };
      const h = {
        start() { if (!cons.has(c)) { c.due = 0; cons.add(c); kick(); } },
        stop() { cons.delete(c); if (!cons.size && raf) { cancelAnimationFrame(raf); raf = 0; } },
        get active() { return cons.has(c); },
      };
      h.off = h.stop;
      return h;
    },
    _count: () => cons.size,
  };

  // ---- slow background light: well under a pixel per step, on blurred pictures. Left running, CSS redraws the whole window for it at the display's rate (165 Hz);
  // so these animations are paused in CSS and moved on from here 30 times a second (the cover background behind the player, blurred by 80 px: 15 times).
  // The bars on the playing row are 14 px tall: about a pixel per step. Power saver (MH.calm) slows them to a stop and back ----
  const beat = (c) => c.contains('is-playing');
  const SLOW = { drift: (c) => c.contains('is-playing') && !c.contains('fs-morph'), eq: beat, 'mini-pulse': beat, 'mini-eq': beat, 'pg-drift': (c) => !c.contains('fs-open'), 'pg-side': (c) => !c.contains('fs-open') };
  const slow = new Set();
  let slowT = 0, slowAt = 0, odd = false, pace = 1;
  function slowStep() {
    const now = performance.now(), d = Math.min(100, now - slowAt), c = document.body.classList; slowAt = now; odd = !odd;
    pace += ((MH.calm ? 0 : 1) - pace) * d / 400; if (MH.calm && pace < 0.01) pace = 0;
    slow.forEach((an) => { if (an.playState === 'idle' || !an.effect.target.isConnected) slow.delete(an); else if (!document.hidden && SLOW[an.animationName](c) && (odd || an.animationName !== 'drift')) an.currentTime += d * pace * (an.animationName === 'drift' ? 2 : 1); });
    if (!slow.size || !pace) { clearInterval(slowT); slowT = 0; }
  }
  const slowRun = () => { if (!slowT && slow.size) { slowAt = performance.now(); slowT = setInterval(slowStep, 33); } };
  MH.on('calm', slowRun);
  document.addEventListener('animationstart', (e) => {
    if (!SLOW[e.animationName]) return;
    e.target.getAnimations({ subtree: true }).forEach((an) => { if (SLOW[an.animationName]) slow.add(an); });
    slowRun();
  });

  // ---- display refresh rate (median of ~70 frames; cached, re-checked when the window comes back or resizes) ----
  let measuring = false, measuredAt = 0;
  function measureHz() {
    if (measuring || document.hidden || performance.now() - measuredAt < 20000) return;
    measuring = true; const d = []; let last = 0;
    const f = (t) => {
      if (document.hidden) { measuring = false; return; }
      if (last) d.push(t - last); last = t;
      if (d.length < 70) return void requestAnimationFrame(f);
      measuring = false; measuredAt = performance.now();
      d.sort((a, b) => a - b);
      const q = d[Math.floor(d.length * 0.3)], raw = 1000 / q;     // low quantile: a busy frame only lowers the estimate, never raises it
      const near = HZ.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a));
      const h = Math.abs(near - raw) / near < 0.06 ? near : Math.round(raw);
      if (h >= 24 && h <= 400 && h !== hz) { hz = h; MH.store.set('hz', h); MH.emit('perf', cur); }
    };
    requestAnimationFrame(f);
  }
  setTimeout(measureHz, 1200);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { setTimeout(measureHz, 600); kick(); } });
  addEventListener('resize', MH.debounce(() => measureHz(), 1500), { passive: true });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', applyTier);

  MH.on('settings', applyTier);
  applyTier();
})();
