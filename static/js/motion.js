(function () {
  'use strict';
  const MH = window.MH, P = MH.player, S = MH.settings, fs = MH.$('#fs');
  const info = new Map();          // track id -> Promise<{hls}|null>; failures are not kept so a retry is possible
  let seq = 0, now = null, hlsLib = null;

  const loadHls = () => hlsLib || (hlsLib = new Promise((res) => {
    const s = document.createElement('script'); s.src = '/static/vendor/hls/hls.min.js';
    s.onload = () => res(window.Hls || null); s.onerror = () => { hlsLib = null; res(null); }; document.head.appendChild(s);
  }));

  function lookup(t) {
    if (info.has(t.id)) return info.get(t.id);
    const q = new URLSearchParams({ title: t.title || '', artist: t.artist || '', album: t.album || '' });
    const p = MH.api('/api/muhae/motion?' + q).then((j) => { if (!j || j.success === false) throw new Error('motion lookup failed'); return j.found ? j : null; });
    info.set(t.id, p);
    p.catch(() => info.delete(t.id));
    if (info.size > 60) info.delete(info.keys().next().value);
    return p.catch(() => null);
  }

  // Apple ships up to 2160px; 1080 is sharp on any cover here without the 20 Mbit/s decode. Returns -1 to leave hls.js in charge.
  function sharpest(levels) {
    let best = -1;
    levels.forEach((l, i) => {
      if (Math.min(l.width, l.height) > 1080 || l.bitrate > 8e6) return;
      const b = levels[best];
      if (!b || l.width > b.width || (l.width === b.width && l.bitrate > b.bitrate)) best = i;
    });
    return best;
  }

  // One looping muted <video> laid over a cover; crossfades in once the first frame plays, silently gone on any failure.
  function layer(host, low) {
    const v = document.createElement('video');
    Object.assign(v, { muted: true, loop: true, playsInline: true, disableRemotePlayback: true, tabIndex: -1, className: 'cv-motion' });
    v.setAttribute('aria-hidden', 'true');
    let hls = null, tok = 0, src = null, playing = false;
    const api = {
      get src() { return src; },
      play(p) {
        playing = p;
        if (!src) return;
        if (p) { hls && hls.startLoad(); v.play().catch(() => {}); } else { v.pause(); hls && hls.stopLoad(); }
      },
      stop() {
        tok++; src = null; v.classList.remove('on');
        if (hls) { hls.destroy(); hls = null; }
        v.pause(); v.removeAttribute('src'); v.load(); v.remove();
      },
      async start(url, p) {
        api.stop(); const my = tok; src = url; playing = p;
        const Hls = await loadHls();
        if (my !== tok) return;
        const fail = () => { if (my === tok) api.stop(); };
        v.onplaying = () => { if (my !== tok) return; v.classList.add('on'); if (!playing) v.pause(); };   // paused player still shows the first frame
        v.onerror = fail;
        host.appendChild(v);
        if (Hls && Hls.isSupported()) {
          const sharp = !low && document.documentElement.dataset.perf === 'full';
          // sharp: keep the whole loop buffered so a high bitrate is downloaded once, not on every repeat
          hls = new Hls({ maxBufferLength: sharp ? 60 : 12, capLevelToPlayerSize: !sharp, startLevel: low ? 0 : -1 });
          if (sharp) hls.on(Hls.Events.MANIFEST_PARSED, () => { const i = sharpest(hls.levels); if (i >= 0) hls.loadLevel = i; });
          hls.on(Hls.Events.ERROR, (e, d) => { if (d.fatal) fail(); });
          hls.loadSource(url); hls.attachMedia(v);
        } else if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = url;
        else return fail();
        v.play().catch(() => {});
      },
    };
    return api;
  }

  MH.videoLayer = layer;   // the artist page reuses it for the hero video
  const fsL = layer(MH.$('#fsCoverWrap'), false), miniL = layer(MH.$('#miniCv'), true);
  const on = (kind) => S.motion !== false && !MH.lite() && (kind === 'fs' || S.motionMini === true);

  function reconcile() {
    const hit = now && now.hit, run = P.playing && !document.hidden && !MH.calm;      // power saver: the frame on screen stays
    [[fsL, 'fs', !fs.hidden, hit && hit.hls], [miniL, 'mini', document.body.classList.contains('has-track'), hit && hit.hls && hit.hls + '&q=low']].forEach(([L, kind, visible, url]) => {
      if (url && visible && on(kind)) { if (L.src !== url) L.start(url, run); else L.play(run); }
      else if (L.src) L.stop();
    });
  }

  function onTrack() {
    const t = P.cur; if (!t) return;
    if (now && now.id === t.id) return;
    const my = ++seq; now = { id: t.id, hit: null };
    fsL.stop(); miniL.stop();
    if (!on('fs')) return;                              // nothing to look up while the feature is off
    lookup(t).then((h) => { if (my === seq && h) { now.hit = h; reconcile(); } });
  }

  let sig = '';
  function onSettings() {
    const s = [on('fs'), on('mini')].join();
    if (s === sig) return; sig = s;
    if (on('fs') && now && !now.hit && P.cur) { now = null; onTrack(); } else reconcile();
  }

  MH.on('track', onTrack); MH.on('state', reconcile); MH.on('settings', onSettings); MH.on('calm', reconcile);
  document.addEventListener('visibilitychange', reconcile);
  new MutationObserver(reconcile).observe(fs, { attributes: true, attributeFilter: ['hidden'] });
  onTrack();
})();
