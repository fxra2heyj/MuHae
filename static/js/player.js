/* player.js - playback engine: queue, shuffle/repeat, autoplay, media session, session restore, RPC sync, window.MuHae. */
(function () {
  'use strict';
  const MH = window.MH, S = MH.settings, a = document.getElementById('audio');
  const P = MH.player = {
    queue: [], index: -1, cur: null, shuffle: false, repeat: 'off', muted: false,
    needsLoad: false, pendingSeek: 0, playing: false, buffering: false, offline: false,
  };
  MH.audio = a;
  let played = new Set(), history = [], loadToken = 0, retries = 0, fails = 0, autoBusy = false;
  a.volume = S.vol;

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

  P.load = async (i, opts = {}) => {
    const play = opts.play !== false, token = ++loadToken;
    P.index = i; P.cur = P.queue[i]; P.needsLoad = false; retries = 0;
    if (play) { played.add(P.cur.id); history.push(i); }
    MH.emit('track'); MH.emit('queue');
    const off = await MH.offline.url(P.cur.id).catch(() => null);
    if (token !== loadToken) return;
    P.offline = !!off;
    a.src = off || streamUrl(P.cur);
    a.dataset.vid = P.cur.id;                                // which videoId this src was requested for
    if (opts.seek) a.addEventListener('loadedmetadata', () => { a.currentTime = opts.seek; }, { once: true });
    if (play) {
      a.play().catch(() => {});
      MH.api('/api/muhae/taste/record', { track: P.cur }).catch(() => {});
    }
  };

  P.toggle = () => {
    if (!P.cur) return;
    if (P.needsLoad) return P.load(P.index, { seek: P.pendingSeek });
    a.paused ? a.play().catch(() => {}) : a.pause();
  };

  P.seek = (t) => {
    if (!P.cur) return;
    if (P.needsLoad) { P.pendingSeek = t; return P.toggle(); }
    a.currentTime = Math.max(0, Math.min(t, a.duration || t));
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
    if (!S.autoplay) { a.pause(); return MH.toast('Autoplay is off'); }
    autoBusy = true;                                         // queue exhausted: smart autoplay
    try {
      const j = await MH.api('/api/muhae/algorithm/next', { current_track: P.cur, excluded_ids: P.queue.slice(-100).map((t) => t.id) });
      if (j.success && j.track && j.track.id) { P.queue.push(MH.norm(j.track)); await P.load(P.queue.length - 1); }
      else { a.pause(); MH.toast('No more songs to play'); }
    } catch (_) { a.pause(); } finally { autoBusy = false; }
  };

  P.prev = () => {
    if (!P.cur) return;
    if (a.currentTime > 3 || history.length < 2) { a.currentTime = 0; return; }
    history.pop(); P.load(history.pop());
  };

  P.setShuffle = (v) => { P.shuffle = v; played = new Set(P.cur ? [P.cur.id] : []); MH.emit('mode'); };
  P.cycleRepeat = () => { P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat]; MH.emit('mode'); };
  P.setVolume = (v) => { S.vol = v; a.volume = v; MH.saveSettings(); P.setMuted(false); MH.emit('mode'); };
  P.setMuted = (m) => { P.muted = m; a.muted = m; MH.emit('mode'); };

  // ---- audio events ----
  const state = () => { P.playing = !a.paused; MH.emit('state'); };
  a.addEventListener('play', () => { state(); rpcSync(); });
  a.addEventListener('pause', () => { state(); rpcSync(); });
  a.addEventListener('playing', () => { P.buffering = false; fails = 0; state(); });
  a.addEventListener('waiting', () => { P.buffering = true; MH.emit('state'); });
  a.addEventListener('timeupdate', () => MH.emit('time'));
  a.addEventListener('durationchange', () => MH.emit('time'));
  a.addEventListener('seeked', () => { updatePos(); rpcSync(); });
  a.addEventListener('loadedmetadata', () => {
    updatePos();
    const d = P.cur && P.cur.duration;                       // sanity check: loaded audio length vs requested track
    if (d > 0 && isFinite(a.duration) && Math.abs(a.duration - d) > 8) console.warn('[MuHae] duration mismatch for', P.cur.id, P.cur.title, a.duration, 'vs', d);
  });
  a.addEventListener('ended', () => {
    if (P.repeat === 'one') { a.currentTime = 0; a.play(); } else P.next(true);
  });
  a.addEventListener('error', () => {
    if (!P.cur || !a.src || P.needsLoad) return;
    if (P.offline) { P.offline = false; a.src = streamUrl(P.cur); a.play().catch(() => {}); return; }
    if (retries++ < 1) { a.src = streamUrl(P.cur, true); a.play().catch(() => {}); return; }
    if (++fails >= 3) { P.buffering = false; MH.emit('state'); return MH.toast('Playback failed. Check your connection.', 'err'); }
    MH.toast('Could not play this track, skipping', 'err'); P.next(true);
  });

  // ---- media session + title ----
  function updatePos() {
    if (!('mediaSession' in navigator) || !isFinite(a.duration)) return;
    try { navigator.mediaSession.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: 1 }); } catch (_) { /* ignore */ }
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
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = a.paused ? 'paused' : 'playing';
    if (!P.cur) return;
    MH.titleNow();
  });
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession, set = (k, f) => { try { ms.setActionHandler(k, f); } catch (_) { /* unsupported */ } };
    set('play', P.toggle); set('pause', P.toggle);
    set('previoustrack', P.prev); set('nexttrack', () => P.next());
    set('seekto', (d) => P.seek(d.seekTime));
    set('seekbackward', () => P.seek(a.currentTime - 10)); set('seekforward', () => P.seek(a.currentTime + 10));
  }

  // ---- Discord RPC sync ----
  MH.rpc = { enabled: false };
  function rpcSync() {
    if (!MH.rpc.enabled || !P.cur) return;
    MH.api('/api/muhae/rpc/sync', { track: P.cur, is_playing: !a.paused, position: a.currentTime || 0, duration: a.duration || P.cur.duration || 0 }).catch(() => {});
  }
  setInterval(() => { if (!a.paused) rpcSync(); }, 15000);

  // ---- session persistence ----
  function save() {
    if (!P.cur) return;
    MH.store.set('session', {
      queue: P.queue.slice(0, 200), index: Math.min(P.index, 199), pos: P.needsLoad ? P.pendingSeek : a.currentTime,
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
    else if (k === 'ArrowRight' && !el.closest('[role=slider]')) P.seek(a.currentTime + 5);
    else if (k === 'ArrowLeft' && !el.closest('[role=slider]')) P.seek(a.currentTime - 5);
    else if (k === 'm' || k === 'M') P.setMuted(!P.muted);
    else if (k === 'l' || k === 'L') MH.toggleLike(P.cur);
  });

  // ---- global handle for the native tray menu ----
  const safe = (f) => (...args) => { try { return f(...args); } catch (_) { return undefined; } };
  const ROUTES = { madeforyou: 'mixes', liked: 'pl/fav-01' };
  window.MuHae = {
    state: safe(() => ({
      title: P.cur ? P.cur.title : '', artist: P.cur ? P.cur.artist : '', cover: P.cur ? P.cur.thumbnail : '',
      playing: !a.paused, muted: P.muted, shuffle: P.shuffle, repeat: P.repeat,
      c1: (MH.palette && MH.palette.rgb) || '', deep: (MH.palette && MH.palette.deep) || '',
    })),
    playPause: safe(() => P.toggle()), prev: safe(() => P.prev()), next: safe(() => P.next()),
    toggleShuffle: safe(() => P.setShuffle(!P.shuffle)), toggleRepeat: safe(() => P.cycleRepeat()),
    toggleMute: safe(() => P.setMuted(!P.muted)),
    go: safe((r) => { if (r === 'settings') return MH.openSettings && MH.openSettings(); MH.closeFS && MH.closeFS(); location.hash = '#/' + (ROUTES[r] || r); }),
  };
})();
