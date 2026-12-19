(function () {
  'use strict';
  const MH = window.MH, S = MH.settings, a = document.getElementById('audio'), b = new Audio();
  const P = MH.player = {
    queue: [], index: -1, cur: null, shuffle: false, repeat: 'off', muted: false,
    needsLoad: false, pendingSeek: 0, playing: false, buffering: false, offline: false,
  };
  MH.audio = a;
  // Two decks (a = the page's <audio>, b = spare) so tracks can crossfade. A = the deck the UI follows; `a` reads/writes proxy to it.
  let A = a, xf = null, nextPick = null, warmed = '';
  const other = () => (A === a ? b : a), fx = () => MH.fx;
  b.preload = 'none';
  for (const k of ['currentTime', 'duration', 'paused']) {
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, k);
    Object.defineProperty(a, k, { configurable: true, get() { return d.get.call(A); }, set: d.set && function (v) { d.set.call(A, v); } });
  }
  MH.decks = [a, b];
  let played = new Set(), history = [], loadToken = 0, retries = 0, fails = 0, autoBusy = false, fadeK = 1;
  const applyVol = () => { a.volume = b.volume = S.vol * fadeK; };
  applyVol();

  const streamUrl = (t, bust) => `/api/muhae/stream/${t.id}?quality=${S.quality}&q=${encodeURIComponent(t.title + ' ' + t.artist)}${bust ? '&r=' + Date.now() : ''}`;

  P.playList = (tracks, start = 0, opts = {}) => {
    const q = tracks.map(MH.norm).filter((t) => t.id);
    if (!q.length) return;
    P.queue = q; played = new Set(); history = [];
    if (opts.shuffle) { P.shuffle = true; start = Math.floor(Math.random() * q.length); }
    P.load(Math.min(start, q.length - 1));
    MH.emit('mode');
  };

  P.add = (track, next) => {
    const t = MH.norm(track);
    if (!P.queue.length) return P.playList([t]);
    P.queue.splice(next ? P.index + 1 : P.queue.length, 0, t);
    MH.emit('queue'); MH.toast(next ? 'Playing next' : 'Added to queue');
  };

  P.removeAt = (i) => {
    if (i === P.index) return;
    P.queue.splice(i, 1);
    if (i < P.index) P.index--;
    played = new Set(); MH.emit('queue');
  };

  // Ends a running crossfade right away: the old deck is stopped, the new one is at full level.
  function xfEnd() {
    if (!xf) return;
    const { out, inc, timer } = xf; xf = null; clearTimeout(timer);
    out.pause(); fx() && fx().snap(out, inc);
    out.removeAttribute('src'); delete out.dataset.vid; out.load();
  }

  P.load = async (i, opts = {}) => {
    const play = opts.play !== false, token = ++loadToken;
    const f = fx(), secs = opts.fade != null ? opts.fade : Math.min(S.crossfade || 0, 3);
    const fade = play && secs > 0 && f && f.ready() && !A.paused && A.currentTime > 0.5 && !P.needsLoad;
    xfEnd(); nextPick = null;
    P.index = i; P.cur = P.queue[i]; P.needsLoad = false; retries = 0;
    if (play) { played.add(P.cur.id); history.push(i); }
    MH.emit('track'); MH.emit('queue');
    const off = await MH.offline.url(P.cur.id).catch(() => null);
    if (token !== loadToken) return;
    P.offline = !!off;
    const out = A, inc = fade ? other() : A;
    if (fade) { f.gain(inc, 0); A = inc; xf = { out, inc, timer: 0 }; }
    inc.src = off || streamUrl(P.cur);
    inc.dataset.vid = P.cur.id;                              // which videoId this src was requested for
    if (opts.seek) inc.addEventListener('loadedmetadata', () => { inc.currentTime = opts.seek; }, { once: true });
    if (play) {
      inc.play().catch(() => {});
      MH.api('/api/muhae/taste/record', { track: P.cur }).catch(() => {});
    }
    if (fade) {
      const mine = xf, start = () => {
        if (xf !== mine) return;
        clearTimeout(mine.timer); f.fade(out, inc, secs); mine.timer = setTimeout(() => xf === mine && xfEnd(), secs * 1000 + 80);
      };
      inc.addEventListener('playing', start, { once: true });
      mine.timer = setTimeout(() => { inc.removeEventListener('playing', start); if (xf === mine) xfEnd(); }, 10000);   // new track never started: drop the old one
    }
  };

  P.toggle = () => {
    if (!P.cur) return;
    if (P.needsLoad) return P.load(P.index, { seek: P.pendingSeek });
    xfEnd();
    A.paused ? A.play().catch(() => {}) : A.pause();
  };

  P.seek = (t) => {
    if (!P.cur) return;
    if (P.needsLoad) { P.pendingSeek = t; return P.toggle(); }
    xfEnd();
    A.currentTime = Math.max(0, Math.min(t, A.duration || t));
  };

  const pickNext = (auto) => {
    const n = P.queue.length;
    if (P.shuffle) {
      let c = P.queue.map((_, i) => i).filter((i) => i !== P.index && !played.has(P.queue[i].id));
      if (!c.length && P.repeat === 'all') { played = new Set([P.cur.id]); c = P.queue.map((_, i) => i).filter((i) => i !== P.index); }
      return c.length ? c[Math.floor(Math.random() * c.length)] : -1;
    }
    if (P.index + 1 < n) return P.index + 1;
    return P.repeat === 'all' ? 0 : -1;
  };

  P.next = async (auto) => {
    if (!P.queue.length) return;
    const i = pickNext(auto);
    if (i >= 0) return P.load(i);
    if (autoBusy) return;
    if (!S.autoplay) { A.pause(); return MH.toast('Autoplay is off'); }
    autoBusy = true;                                         // queue exhausted: smart autoplay
    try {
      const j = await MH.api('/api/muhae/algorithm/next', { current_track: P.cur, excluded_ids: P.queue.slice(-100).map((t) => t.id) });
      if (j.success && j.track && j.track.id) { P.queue.push(MH.norm(j.track)); await P.load(P.queue.length - 1); }
      else { A.pause(); MH.toast('No more songs to play'); }
    } catch (_) { A.pause(); } finally { autoBusy = false; }
  };

  P.prev = () => {
    if (!P.cur) return;
    if (A.currentTime > 3 || history.length < 2) { xfEnd(); A.currentTime = 0; return; }
    history.pop(); P.load(history.pop());
  };

  P.setShuffle = (v) => { P.shuffle = v; played = new Set(P.cur ? [P.cur.id] : []); MH.emit('mode'); };
  P.cycleRepeat = () => { P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat]; MH.emit('mode'); };
  P.setVolume = (v) => { S.vol = v; applyVol(); MH.saveSettings(); P.setMuted(false); MH.emit('mode'); };
  P.setMuted = (m) => { P.muted = m; a.muted = b.muted = m; MH.emit('mode'); };
  P.setFade = (k) => { fadeK = k; applyVol(); };               // 0..1 master fade (sleep timer)
  P.pause = () => { xfEnd(); A.pause(); };
  P.deck = () => A;

  // ---- audio events (only the active deck counts; deck b's events are mirrored onto `a` for the other scripts) ----
  const state = () => { P.playing = !A.paused; MH.emit('state'); };
  function maybeFade() {
    const xs = S.crossfade | 0, f = fx();
    if (!xs || xf || autoBusy || A.paused || P.repeat === 'one' || !isFinite(A.duration) || !f || !f.ready()) return;
    const rem = A.duration - A.currentTime;
    if (rem > xs + 25) return;
    if (nextPick == null) nextPick = pickNext(true);
    if (nextPick < 0 || f.sleepTrack()) return;
    const t = P.queue[nextPick];
    if (warmed !== t.id) { warmed = t.id; fetch(streamUrl(t), { headers: { Range: 'bytes=0-1' } }).then((r) => r.body && r.body.cancel()).catch(() => {}); }   // warm the server-side stream lookup
    const secs = Math.min(xs, A.duration / 2);
    if (rem <= secs + 0.3 && rem > 0.4) { const i = nextPick; P.load(i, { fade: Math.min(secs, rem) }); }
  }
  const H = {
    play() { state(); rpcSync(); }, pause() { state(); rpcSync(); },
    playing() { P.buffering = false; fails = 0; state(); },
    waiting() { P.buffering = true; MH.emit('state'); },
    timeupdate() { MH.emit('time'); maybeFade(); }, durationchange() { MH.emit('time'); },
    seeked() { updatePos(); rpcSync(); },
    loadedmetadata() {
      updatePos();
      const d = P.cur && P.cur.duration;                     // sanity check: loaded audio length vs requested track
      if (d > 0 && isFinite(A.duration) && Math.abs(A.duration - d) > 8) console.warn('[MuHae] duration mismatch for', P.cur.id, P.cur.title, A.duration, 'vs', d);
    },
    ended() {
      if (P.repeat === 'one') { A.currentTime = 0; A.play(); } else if (!(fx() && fx().trackEnded())) P.next(true);
    },
    error() {
      if (!P.cur || !A.src || P.needsLoad) return;
      if (P.offline) { P.offline = false; A.src = streamUrl(P.cur); A.play().catch(() => {}); return; }
      if (retries++ < 1) { A.src = streamUrl(P.cur, true); A.play().catch(() => {}); return; }
      if (++fails >= 3) { P.buffering = false; MH.emit('state'); return MH.toast('Playback failed. Check your connection.', 'err'); }
      MH.toast('Could not play this track, skipping', 'err'); P.next(true);
    },
  };
  [a, b].forEach((el) => Object.keys(H).forEach((ev) => el.addEventListener(ev, () => {
    if (el !== A) return;
    H[ev]();
    if (el === b) a.dispatchEvent(new Event(ev));
  })));
  MH.on('queue', () => { nextPick = null; });

  // ---- media session + title ----
  function updatePos() {
    if (!('mediaSession' in navigator) || !isFinite(A.duration)) return;
    try { navigator.mediaSession.setPositionState({ duration: A.duration, position: Math.min(A.currentTime, A.duration), playbackRate: 1 }); } catch (_) { /* ignore */ }
  }
  MH.on('track', () => {
    const t = P.cur; if (!t) return;
    MH.titleNow();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: t.artist, album: t.album,
        artwork: t.thumbnail ? [{ src: MH.thumb(t.thumbnail, 512), sizes: '512x512' }] : [],
      });
    }
    rpcSync();
  });
  MH.on('state', () => {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = A.paused ? 'paused' : 'playing';
    if (!P.cur) return;
    MH.titleNow();
  });
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession, set = (k, f) => { try { ms.setActionHandler(k, f); } catch (_) { /* unsupported */ } };
    set('play', P.toggle); set('pause', P.toggle);
    set('previoustrack', P.prev); set('nexttrack', () => P.next());
    set('seekto', (d) => P.seek(d.seekTime));
    set('seekbackward', () => P.seek(A.currentTime - 10)); set('seekforward', () => P.seek(A.currentTime + 10));
  }

  // ---- Discord RPC sync ----
  MH.rpc = { enabled: false };
  function rpcSync() {
    if (!MH.rpc.enabled || !P.cur) return;
    MH.api('/api/muhae/rpc/sync', { track: P.cur, is_playing: !A.paused, position: A.currentTime || 0, duration: A.duration || P.cur.duration || 0 }).catch(() => {});
  }
  setInterval(() => { if (!A.paused) rpcSync(); }, 15000);

  // ---- session persistence ----
  function save() {
    if (!P.cur) return;
    MH.store.set('session', {
      queue: P.queue.slice(0, 200), index: Math.min(P.index, 199), pos: P.needsLoad ? P.pendingSeek : A.currentTime,
      shuffle: P.shuffle, repeat: P.repeat,
    });
  }
  P.restore = () => {
    const s = MH.store.get('session', null);
    if (!s || !s.queue || !s.queue[s.index]) return;
    Object.assign(P, { queue: s.queue, index: s.index, cur: s.queue[s.index], shuffle: !!s.shuffle, repeat: s.repeat || 'off', needsLoad: true, pendingSeek: s.pos || 0 });
    MH.emit('track'); MH.emit('queue'); MH.emit('mode'); MH.emit('time');
  };
  setInterval(save, 5000);
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  // ---- keyboard ----
  document.addEventListener('keydown', (e) => {
    const el = e.target.closest ? e.target : document.body, tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || el.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === '/') { e.preventDefault(); MH.focusSearch && MH.focusSearch(); }
    else if (k === ' ' && !el.closest('button,[role=button],a,[role=slider]')) { e.preventDefault(); P.toggle(); }
    else if (k === 'ArrowRight' && e.shiftKey) P.next();
    else if (k === 'ArrowLeft' && e.shiftKey) P.prev();
    else if (k === 'ArrowRight' && !el.closest('[role=slider]')) P.seek(A.currentTime + 5);
    else if (k === 'ArrowLeft' && !el.closest('[role=slider]')) P.seek(A.currentTime - 5);
    else if (k === 'm' || k === 'M') P.setMuted(!P.muted);
    else if (k === 'l' || k === 'L') MH.toggleLike(P.cur);
  });

  // ---- global handle for the native tray menu ----
  const safe = (f) => (...args) => { try { return f(...args); } catch (_) { return undefined; } };
  const ROUTES = { madeforyou: 'mixes', liked: 'pl/fav-01' };
  window.MuHae = {
    state: safe(() => ({
      title: P.cur ? P.cur.title : '', artist: P.cur ? P.cur.artist : '', cover: P.cur ? P.cur.thumbnail : '',
      playing: !A.paused, muted: P.muted, shuffle: P.shuffle, repeat: P.repeat,
      c1: (MH.palette && MH.palette.rgb) || '', deep: (MH.palette && MH.palette.deep) || '',
    })),
    playPause: safe(() => P.toggle()), prev: safe(() => P.prev()), next: safe(() => P.next()),
    toggleShuffle: safe(() => P.setShuffle(!P.shuffle)), toggleRepeat: safe(() => P.cycleRepeat()),
    toggleMute: safe(() => P.setMuted(!P.muted)),
    go: safe((r) => { if (r === 'settings') return MH.openSettings && MH.openSettings(); MH.closeFS && MH.closeFS(); location.hash = '#/' + (ROUTES[r] || r); }),
  };
})();
