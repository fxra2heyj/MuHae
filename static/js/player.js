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
  const RAW = {};   // the untouched accessors: `a` itself always answers for the active deck
  for (const k of ['currentTime', 'duration', 'paused']) {
    const d = RAW[k] = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, k);
    Object.defineProperty(a, k, { configurable: true, get() { return d.get.call(A); }, set: d.set && function (v) { d.set.call(A, v); } });
  }
  MH.decks = [a, b];
  let played = new Set(), history = [], loadToken = 0, retries = 0, fails = 0, fadeK = 1;
  const failed = new Map(), recent = [], radioCache = new Map(), warmInfo = new Set();   // failed: id -> time (skipped for 60 s); recent: ids played lately (autoplay never repeats them)
  let fillP = null, stem = null, sw = null;   // stem: {orig, t} while the active deck plays a karaoke stem file (t = last position); sw: a deck swap in progress
  P.speed = 1;
  const applyVol = () => { a.volume = b.volume = S.vol * fadeK; };
  applyVol();

  const streamUrl = (t, bust) => `/api/muhae/stream/${t.id}?quality=${S.quality}&q=${encodeURIComponent(t.title + ' ' + t.artist)}${bust ? '&r=' + Date.now() : ''}`;

  P.streamUrl = streamUrl;
  P.playList = (tracks, start = 0, opts = {}) => {
    const q = tracks.map(MH.norm).filter((t) => t.id);
    if (!q.length) return;
    P.queue = q; played = new Set(); history = [];
    if (opts.shuffle) { P.shuffle = true; start = Math.floor(Math.random() * q.length); }
    P.load(Math.min(start, q.length - 1));
    MH.emit('mode');
  };

  // YouTube Music's own mix for a song, in its order. seed: the song, or "latest,earlier,earlier" for a blend.
  async function getMix(seed, limit, artist) {
    const c = radioCache.get(seed); if (c && c.limit >= limit) return c.tracks;
    const [id, ...also] = seed.split(',');
    const j = await MH.api(`/api/muhae/algorithm/radio/${id}?limit=${limit}&also=${also.join()}&artist=${encodeURIComponent(artist || '')}`).catch(() => null), tracks = (j && j.tracks) || [];
    if (tracks.length) { radioCache.delete(seed); radioCache.set(seed, { tracks, limit }); if (radioCache.size > 20) radioCache.delete(radioCache.keys().next().value); }
    return tracks;
  }
  const fromMix = (t, seed, how) => Object.assign(MH.norm({ ...t, duration: t.duration || t.duration_str }), { [how]: true, seed });   // auto / mix: not picked by hand, so "Not interested" may drop it
  // The same song in another upload (music video, live, remaster) counts as heard.
  const songKey = (t) => (t.title.replace(/[([].*?[)\]]/g, '').trim() || t.title).toLowerCase() + '|' + t.artist.split(',')[0].trim().toLowerCase();
  P.unheard = (tracks) => {
    const ids = new Set(P.queue.map((t) => t.id).concat(recent)), keys = new Set(P.queue.map(songKey));
    return tracks.filter((t) => { const k = t.id && songKey(t); if (!k || ids.has(t.id) || keys.has(k)) return false; keys.add(k); return true; });
  };

  // Radio: the song followed by its mix.
  P.radio = async (track) => {
    const t = MH.norm(track); MH.toast('Starting a radio\u2026');
    const mix = (await getMix(t.id, 50, t.artist)).filter((x) => x.id !== t.id).map((x) => fromMix(x, t.id, 'mix'));
    if (!mix.length) return MH.toast('Could not start a radio for this song', 'err');
    if (P.cur && P.cur.id === t.id) { P.queue = P.queue.slice(0, P.index + 1).concat(mix); MH.emit('queue'); } else { P.playList([t, ...mix]); P.queue.slice(1).forEach((x) => Object.assign(x, { mix: true, seed: t.id })); }
    MH.toast(`Radio started \u2022 ${mix.length} songs up next`);
  };

  P.add = (track, next) => {
    const t = MH.norm(track);
    if (!P.queue.length) return P.playList([t]);
    P.queue.splice(next ? P.index + 1 : P.queue.length, 0, t);
    const pos = (next ? P.index + 1 : P.queue.length - 1) - P.index;
    MH.emit('queue'); MH.toast(next ? 'Playing next' : `Added to queue \u2022 ${pos} up next`);
  };

  P.removeAt = (i) => {
    if (i === P.index || i < 0 || i >= P.queue.length) return null;
    const [t] = P.queue.splice(i, 1);
    if (i < P.index) P.index--;
    played = new Set(); MH.emit('queue');
    return t;
  };
  // Undo: puts `items` back where they stood in an earlier P.snap(). What was up next stays up next, songs added or started since stay too. false = this is another queue now.
  P.snap = () => ({ q: P.queue.slice(), i: P.index });
  P.putBack = (was, items) => {
    if (!was.q.some((t) => P.queue.includes(t))) return false;
    const past = was.q.slice(0, was.i).filter((t) => items.includes(t)), q = MH.putBack(P.queue, was.q, past);
    P.queue = MH.putBack(q, was.q, items.filter((t) => !past.includes(t)), q.indexOf(P.cur) + 1);
    P.index = P.queue.indexOf(P.cur); MH.emit('queue');
    return true;
  };
  P.move = (from, to) => {
    const n = P.queue.length;
    if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;
    const [t] = P.queue.splice(from, 1); P.queue.splice(to, 0, t);
    if (P.index === from) P.index = to; else if (from < P.index && to >= P.index) P.index--; else if (from > P.index && to <= P.index) P.index++;
    MH.emit('queue');
  };
  P.clearQueue = () => {   // keeps the song that is playing
    if (!P.cur) return;
    P.queue = [P.cur]; P.index = 0; played = new Set([P.cur.id]); MH.emit('queue');
  };

  // Ends a running crossfade right away: the old deck is stopped, the new one is at full level.
  function xfEnd() {
    if (!xf) return;
    const { out, inc, timer } = xf; xf = null; clearTimeout(timer);
    out.pause(); fx() && fx().snap(out, inc);
    out.removeAttribute('src'); delete out.dataset.vid; out.load();
  }

  // ---- karaoke: the same song continues from another file (stems WAV <-> original), so there is no 'track' event ----
  const kb = () => MH.karaoke;
  let tick = null;                                         // timers of a minimized window run once per second, too coarse to line up two decks; a worker's do not
  const pause = (ms) => new Promise((r) => {
    if (!tick) { tick = new Worker(URL.createObjectURL(new Blob(['onmessage=(e)=>setTimeout(()=>postMessage(e.data[0]),e.data[1])']))); tick.n = 0; tick.w = new Map(); tick.onmessage = (e) => { const f = tick.w.get(e.data); tick.w.delete(e.data); f(); }; }
    tick.w.set(++tick.n, r); tick.postMessage([tick.n, ms]);
  });
  P.stem = () => !!stem;
  const free = (el) => { el.pause(); el.removeAttribute('src'); delete el.dataset.vid; el.load(); fx() && fx().stems(el, false); };
  function swEnd() { if (sw) { const { inc } = sw; sw = null; free(inc); fx().gain(inc, 1); } }
  // Loads the stem file on the spare deck, lines it up with the song and hands over. false = not now (try again later).
  P.toStem = async (url) => {
    const f = fx();
    if (!P.cur || P.needsLoad || stem || xf || sw || A.readyState < 1 || A.ended || A.dataset.vid !== P.cur.id) return false;
    const out = A, inc = other(), mine = sw = { inc }, id = P.cur.id, live = () => sw === mine && !inc.error;
    const until = async (ok, ms) => { for (const t = performance.now(); live() && performance.now() - t < ms;) { if (ok()) return true; await pause(15); } return false; };
    const clock = (el) => RAW.currentTime.get.call(el), gap = () => clock(inc) - clock(out);
    if (!f.stems(inc, true)) { sw = null; throw new Error('Karaoke needs Web Audio, which is not available here'); }
    f.gain(inc, 0); inc.preload = 'auto'; inc.src = url; inc.dataset.vid = id;
    const good = await (async () => {
      if (!await until(() => inc.readyState >= 1, 8000)) return false;
      let lead = 0.02;                                     // play() takes about this long to be heard; corrected by what is measured
      for (let n = 0; n < 5 && live(); n++) {
        const run = !out.paused, sp = P.speed; inc.playbackRate = sp; inc.preservesPitch = sp !== 1;   // without pitch correction a small rate change is exact (with it, each change drops ~20 ms)
        RAW.currentTime.set.call(inc, Math.min(RAW.duration.get.call(inc), clock(out) + (run ? 0.5 * sp : 0)));
        if (!await until(() => !inc.seeking && inc.readyState >= 3, 8000)) return false;
        if (!run) { if (out.paused && Math.abs(gap()) < 0.05) return true; continue; }
        if (!await until(() => gap() <= lead * sp || out.paused, 1500)) continue;
        inc.play().catch(() => {});
        // The two decks start a few ms apart: nudge the silent one until both clocks agree.
        for (let k = 0; k < 14 && live() && !out.paused; k++) {
          await pause(120); let d = 0; for (let q = 0; q < 5; q++) { d += gap() / 5; await pause(8); }
          if (Math.abs(d) < (sp === 1 ? 0.003 : 0.01)) return P.speed === sp;
          if (Math.abs(d) > 0.4 || P.speed !== sp) break;
          if (sp !== 1) { lead -= d / sp; break; }          // pitch-corrected playback: start again with a better lead
          const v = Math.min(0.12, Math.abs(d) * 4), end = performance.now() + Math.abs(d) / v * 1000;
          inc.playbackRate = 1 - Math.sign(d) * v; while (live() && performance.now() < end) await pause(Math.min(20, end - performance.now())); inc.playbackRate = 1;
        }
        inc.pause();
      }
      return false;
    })();
    if (sw !== mine) return false;                         // a new song, seek or pause took over; swEnd() cleaned up
    if (!good) { const err = inc.error; swEnd(); if (err) throw new Error('The karaoke version could not be played'); return false; }
    sw = null; A = inc; P.buffering = false; stem = { orig: out.src, t: inc.currentTime };
    if (inc.paused) { f.gain(inc, 1); free(out); } else { f.fade(out, inc, 0.03); setTimeout(() => { if (A === inc && !xf) { free(out); f.gain(out, 1); } }, 90); }
    updatePos(); MH.emit('time');
    return true;
  };
  // Back to the original file on the same deck: a seek past the separated part, or the stem file failed.
  P.fromStem = (t, play = !A.paused) => {
    if (!stem) return;
    const el = A, { orig } = stem; stem = null;
    el.src = orig; fx().stems(el, false); el.playbackRate = P.speed;
    el.addEventListener('loadedmetadata', () => { if (A === el && el.src === orig) el.currentTime = t; }, { once: true });
    if (play) el.play().catch(() => {});
  };

  P.load = async (i, opts = {}) => {
    const play = opts.play !== false, token = ++loadToken;
    const f = fx(), secs = opts.fade != null ? opts.fade : Math.min(S.crossfade || 0, 3);
    const fade = play && secs > 0 && f && f.ready() && !A.paused && A.currentTime > 0.5 && !P.needsLoad;
    xfEnd(); swEnd(); nextPick = stem = null;
    P.index = i; P.cur = P.queue[i]; P.needsLoad = false; retries = 0;
    if (play) { played.add(P.cur.id); history.push(P.cur); recent.push(P.cur.id); if (recent.length > 60) recent.shift(); }
    MH.emit('track'); MH.emit('queue');
    if (play) autoFill();
    const off = await MH.offline.url(P.cur.id).catch(() => null);
    if (token !== loadToken) return;
    P.offline = !!off; swEnd();
    const out = A, inc = fade ? other() : A;
    if (fade) { f.gain(inc, 0); A = inc; xf = { out, inc, timer: 0 }; }
    const orig = off || streamUrl(P.cur), st = kb() && kb().url(P.cur.id);   // st: the song was separated in advance, so it starts as karaoke
    inc.src = st || orig; if (f) f.stems(inc, !!st); stem = st ? { orig: new URL(orig, location.href).href, t: opts.seek || 0 } : null; inc.playbackRate = P.speed;
    inc.dataset.vid = P.cur.id;                            // which videoId this src was requested for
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
    xfEnd(); swEnd();
    A.paused ? A.play().catch(() => {}) : A.pause();
  };

  P.seek = (t) => {
    if (!P.cur) return;
    if (P.needsLoad) { P.pendingSeek = t; return P.toggle(); }
    xfEnd(); swEnd();
    t = Math.max(0, Math.min(t, A.duration || t));
    if (stem && kb() && !kb().covers(t)) return P.fromStem(t);
    A.currentTime = t;
  };

  const bad = (i) => { const id = P.queue[i].id, t = failed.get(id); return (!!t && Date.now() - t < 60000) || (window.MHRecovery && MHRecovery.bad.includes(id)) || (!!MH.ai && MH.ai.skip(id)); };   // a track that just failed is never picked again
  const pickNext = (auto) => {
    const n = P.queue.length, all = P.queue.map((_, i) => i);
    if (P.shuffle) {
      let c = all.filter((i) => i !== P.index && !played.has(P.queue[i].id) && !bad(i));
      if (!c.length && P.repeat === 'all') { played = new Set([P.cur.id]); c = all.filter((i) => i !== P.index && !bad(i)); }
      return c.length ? c[Math.floor(Math.random() * c.length)] : -1;
    }
    for (let k = 1; k < n; k++) {
      let i = P.index + k;
      if (i >= n) { if (P.repeat !== 'all') break; i -= n; }
      if (!bad(i)) return i;
    }
    return P.repeat === 'all' && !bad(P.index) ? P.index : -1;
  };

  // Autoplay: when the last queued song starts, the queue goes on with YouTube Music's mix. Songs that came from a mix continue that same mix, as on YouTube;
  // a new mix for every last song would drift further from what was picked each time.
  const seedOf = (t) => t.seed || [t.id, ...recent.slice(0, -1).reverse().filter((id, i, a) => id !== t.id && a.indexOf(id) === i && P.queue.some((x) => x.id === id && !x.auto && !x.mix)).slice(0, 2)].join();
  function autoFill() {
    if (!S.autoplay || !P.cur || P.index < P.queue.length - 1 || P.repeat === 'all') return fillP;
    if (fillP) return fillP;
    const cur = P.cur, seed = seedOf(cur);
    const get = async () => {
      let fresh = [], from = seed;
      for (const [s, limit] of [[seed, 50], [seed, 150], [cur.id, 50]]) {      // the mix, further down the mix, and when all of it was heard a new one
        fresh = P.unheard(await getMix(from = s, limit, cur.artist));
        if (fresh.length > 4) break;
      }
      if (!fresh.length || P.cur !== cur || P.index < P.queue.length - 1) return;
      P.queue.push(...fresh.slice(0, 15).map((t) => fromMix(t, from, 'auto'))); MH.emit('queue');
    };
    return (fillP = get().catch(() => {}).finally(() => { fillP = null; }));
  }
  MH.on('settings', () => { if (S.autoplay && P.playing) autoFill(); });

  P.repick = (all) => { nextPick = null; if (all) radioCache.clear(); };   // the next song is chosen again; all: a content setting changed, so fetched radios are stale
  P.peek = () => { if (nextPick == null) nextPick = pickNext(true); return P.queue[nextPick]; };

  P.next = async (auto) => {
    if (!P.queue.length) return;
    let i = nextPick != null && nextPick >= 0 && nextPick < P.queue.length && !bad(nextPick) ? nextPick : pickNext(auto);
    if (i < 0 && S.autoplay && P.repeat !== 'all') { await autoFill(); i = pickNext(auto); }
    if (i >= 0) return P.load(i);
    A.pause(); MH.toast(S.autoplay ? 'No more songs to play' : 'Autoplay is off');
  };

  P.prev = () => {
    if (!P.cur) return;
    if (A.currentTime > 3 || history.length < 2) { if (!P.needsLoad) P.seek(0); return; }
    history.pop();                                       // songs, not positions: the queue may have been reordered since
    let i = -1; while (i < 0 && history.length) i = P.queue.indexOf(history.pop());
    if (i >= 0) P.load(i); else { history.push(P.cur); P.seek(0); }
  };

  P.setShuffle = (v) => { P.shuffle = v; nextPick = null; played = new Set(P.cur ? [P.cur.id] : []); MH.emit('mode'); };
  P.cycleRepeat = () => { nextPick = null; P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat]; MH.emit('mode'); };
  P.setVolume = (v) => {
    v = Math.max(0, Math.min(1, v));
    if (v <= 0.001 && S.vol > 0.001) S.volPrev = S.vol;   // remembered so un-muting a slider-to-zero brings the old level back
    S.vol = v;
    applyVol(); MH.saveSettings(); P.muted = a.muted = b.muted = false; MH.emit('mode');
  };
  P.setMuted = (m) => {
    if (!m && S.vol <= 0.001) { S.vol = S.volPrev > 0.001 ? S.volPrev : 0.5; applyVol(); MH.saveSettings(); }   // unmuting a slider-to-zero volume brings the old level back
    P.muted = m; a.muted = b.muted = m; MH.emit('mode');
  };
  P.setSpeed = (v) => {
    v = Math.max(0.5, Math.min(2, +v || 1)); P.speed = v;
    [a, b].forEach((el) => { el.defaultPlaybackRate = v; el.playbackRate = v; el.preservesPitch = true; });
    MH.emit('mode'); save();
  };
  P.setFade = (k) => { fadeK = k; applyVol(); };               // 0..1 master fade (sleep timer)
  P.pause = () => { xfEnd(); swEnd(); A.pause(); };
  P.deck = () => A;

  // ---- audio events (only the active deck counts; deck b's events are mirrored onto `a` for the other scripts) ----
  const state = () => { P.playing = !A.paused; MH.emit('state'); };
  // ~20 s before the end: resolve the next song's stream so it starts without a gap.
  function preloadNext() {
    if (A.paused || P.repeat === 'one' || !isFinite(A.duration) || A.duration - A.currentTime > 20) return;
    if (nextPick == null) nextPick = pickNext(true);
    const t = nextPick >= 0 && P.queue[nextPick];
    if (!t || warmInfo.has(t.id)) return;
    warmInfo.add(t.id);
    fetch(`/api/muhae/stream-info/${t.id}?quality=${S.quality}&q=${encodeURIComponent(t.title + ' ' + t.artist)}`).catch(() => {});
  }
  function maybeFade() {
    preloadNext();
    const xs = S.crossfade | 0, f = fx();
    if (!xs || xf || A.paused || P.repeat === 'one' || !isFinite(A.duration) || !f || !f.ready()) return;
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
    timeupdate() { if (stem) stem.t = A.currentTime; MH.emit('time'); maybeFade(); }, durationchange() { MH.emit('time'); },
    seeked() { updatePos(); rpcSync(); },
    loadedmetadata() {
      updatePos();
      const d = P.cur && P.cur.duration;                     // sanity check: loaded audio length vs requested track
      if (d > 0 && isFinite(A.duration) && Math.abs(A.duration - d) > 8) console.warn('[MuHae] duration mismatch for', P.cur.id, P.cur.title, A.duration, 'vs', d);
    },
    ended() {
      if (P.repeat === 'one') { P.seek(0); A.play().catch(() => {}); } else if (!(fx() && fx().trackEnded())) P.next(true);
    },
    error() {
      if (!P.cur || !A.src || P.needsLoad) return;
      if (stem) { P.fromStem(stem.t, P.playing); MH.emit('stemfail'); return; }   // P.playing: a failed load can already read as paused
      if (P.offline) { P.offline = false; A.src = streamUrl(P.cur); A.play().catch(() => {}); return; }
      if (retries++ < 1) { A.src = streamUrl(P.cur, true); A.play().catch(() => {}); return; }
      P.buffering = false; MH.emit('state');
      const t = P.cur, tok = loadToken; failed.set(t.id, Date.now());
      if (++fails >= 3) return MH.toast('Playback failed. Check your connection.', 'err');
      if (pickNext(true) < 0 && !S.autoplay) return MH.toast(`Could not play "${t.title}"`, 'err');
      let done = false;
      const go = () => { if (done || tok !== loadToken) return; done = true; P.next(true); };   // a newer load (user action) cancels the auto-skip
      const tm = setTimeout(go, 3000);
      MH.toast(`Could not play "${t.title}". Skipping in 3 s`, 'err', { ms: 3000, action: { label: 'Skip', fn: () => { clearTimeout(tm); go(); } } });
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
    try { navigator.mediaSession.setPositionState({ duration: A.duration, position: Math.min(A.currentTime, A.duration), playbackRate: P.speed }); } catch (_) { /* ignore */ }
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
    if (!MH.rpc.enabled || !P.cur || (window.MHRecovery && MHRecovery.safe)) return;
    MH.api('/api/muhae/rpc/sync', { track: P.cur, is_playing: !A.paused, position: A.currentTime || 0, duration: A.duration || P.cur.duration || 0, lyric: MH.rpc.lyrics && MH.rpcLyric ? MH.rpcLyric() : '', hidden: document.hidden }).catch(() => {});
  }
  MH.rpc.sync = rpcSync;
  setInterval(() => { if (!A.paused) rpcSync(); }, 15000);

  // ---- session persistence ----
  function save() {
    if (!P.cur) return;
    const st = Math.max(0, P.index - 50);   // keep a window around the current song when the queue is huge
    MH.store.set('session', {
      queue: P.queue.slice(st, st + 200), index: P.index - st, pos: P.needsLoad ? P.pendingSeek : A.currentTime,
      shuffle: P.shuffle, repeat: P.repeat, speed: P.speed,
    });
  }
  P.restore = () => {
    const s = MH.store.get('session', null);
    if (S.resume === false || !s || !s.queue || !s.queue[s.index]) return;   // "Resume where I left off" (Settings > Playback)
    if (window.MHRecovery) MHRecovery.onRestore(s.queue[s.index]);           // lets the shell know which song was being restored if this step hangs
    Object.assign(P, { queue: s.queue, index: s.index, cur: s.queue[s.index], shuffle: !!s.shuffle, repeat: s.repeat || 'off', needsLoad: true, pendingSeek: s.pos || 0 });
    if (s.speed && s.speed !== 1) P.setSpeed(s.speed);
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
      title: P.cur ? P.cur.title : '', artist: P.cur ? P.cur.artist : '', cover: P.cur ? P.cur.thumbnail : '', liked: !!P.cur && MH.liked.has(P.cur.id),
      playing: !A.paused, muted: P.muted, shuffle: P.shuffle, repeat: P.repeat,
      panel: MH.panel ? MH.panel.state() : '', c1: (MH.palette && MH.palette.rgb) || '', deep: (MH.palette && MH.palette.deep) || '',
    })),
    playPause: safe(() => P.toggle()), prev: safe(() => P.prev()), next: safe(() => P.next()),
    toggleShuffle: safe(() => P.setShuffle(!P.shuffle)), toggleRepeat: safe(() => P.cycleRepeat()),
    toggleMute: safe(() => P.setMuted(!P.muted)),
    toggleLike: safe(() => P.cur && MH.toggleLike(P.cur)), toggleLyricsPanel: safe(() => P.cur && MH.toggleLyricsPanel('lyrics')),
    go: safe((r) => { if (r === 'settings') return MH.openSettings && MH.openSettings(); MH.closeFS && MH.closeFS(); location.hash = '#/' + (ROUTES[r] || r); }),
  };
})();
