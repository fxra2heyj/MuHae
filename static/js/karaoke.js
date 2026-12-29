(function () {
  'use strict';
  // Karaoke mode: a local AI model splits the song into music and lead vocals; the player moves to that file and the vocals get their own volume.
  const MH = window.MH, P = MH.player, L = MH.lyrics, API = '/api/muhae/karaoke/', RATE = 44100, MAX = 900, AHEAD = 8;
  const K = MH.karaoke = { on: false, vocal: Math.min(1, Math.max(0, +MH.store.get('kbVocal', 0) || 0)), state: 'off', progress: 0, message: '' };
  const done = new Set(), busy = new Set(), begun = new Set();   // ids whose stems are finished / sent to the backend and not finished / far enough to start from 0:00
  let job = null, cov = null, failed = '';                                // cov: what is separated of the current song {id, at, ahead, ready}
  const set = (state, progress = 0, message = '') => {
    if (K.state === state && K.progress === progress && K.message === message) return;
    Object.assign(K, { state, progress, message }); MH.emit('karaoke');
  };
  const mb = (n) => Math.round((n || 0) / 1e6), nap = (ms) => new Promise((r) => setTimeout(r, ms));
  const pos = () => (P.needsLoad ? P.pendingSeek : MH.audio.currentTime) || 0;
  const id2 = (id) => encodeURIComponent(id);

  // ---- used by player.js ----
  K.url = (id) => (K.on && (done.has(id) || begun.has(id)) ? API + 'stream/' + id2(id) : '');
  K.covers = (t) => !!cov && !!P.cur && cov.id === P.cur.id && (cov.ready || (t >= cov.at && t < cov.at + cov.ahead - 0.5));

  // ---- model (also used by the Settings card) ----
  K.model = async (act) => {
    const m = await MH.api(API + (act || 'status'), act ? {} : undefined);
    if (m.success === false) throw new Error(m.error || 'Karaoke is not available');
    if (act === 'clear-cache') done.clear();
    return m;
  };
  async function install(sig) {
    let m = await K.model();
    if (m.supported === false) throw new Error(m.error || 'Karaoke mode is not available on this PC');
    if (!m.installed && !m.installing) m = await K.model('install');
    while (!m.installed) {
      if (sig.aborted) return;
      if (!m.installing) { if (m.error) throw new Error(m.error); if (K.on) K.toggle(); return; }   // cancelled in Settings
      set('download', m.progress || 0, m.total_bytes ? `Downloading ${mb(m.done_bytes)} of ${mb(m.total_bytes)} MB` : 'Downloading the AI model');
      await nap(700); m = await K.model();
    }
  }

  // ---- one song ----
  const yieldUi = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });   // not slowed down in a hidden window, unlike setTimeout
  K.toPcm = async (buf, sig) => {
    const l = buf.getChannelData(0), r = buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0), n = l.length, out = new Int16Array(n * 2);
    for (let i = 0; i < n;) {
      for (const e = Math.min(n, i + 131072); i < e; i++) { const a = l[i] * 32768, b = r[i] * 32768; out[2 * i] = a > 32767 ? 32767 : a < -32768 ? -32768 : Math.round(a); out[2 * i + 1] = b > 32767 ? 32767 : b < -32768 ? -32768 : Math.round(b); }
      await yieldUi(); if (sig.aborted) return null;
    }
    return out;
  };
  const tooLong = () => new Error(`Karaoke works with songs up to ${MAX / 60} minutes`);
  async function getState(id, at, sig) {
    const r = await fetch(`${API}state/${id2(id)}?at=${at.toFixed(2)}`, { signal: sig }), s = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(s.error || 'HTTP ' + r.status);
    return s;
  }
  // Same bytes the player uses: the offline copy, else the stream.
  async function upload(t, at, sig) {
    if (t.duration > MAX) throw tooLong();
    const off = MH.offline.supported && MH.offline.has(t.id) && await (await caches.open('muhae-offline')).match('/offline/' + t.id);
    const r = off || await fetch(P.streamUrl(t), { headers: { Range: 'bytes=0-' }, signal: sig });
    if (!r.ok) throw new Error('Could not load the song for karaoke');
    const raw = await r.arrayBuffer(); if (sig.aborted) return null;
    const buf = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(raw).catch(() => { throw new Error('Could not read the song for karaoke'); });
    if (sig.aborted) return null;
    if (buf.duration > MAX) throw tooLong();
    const pcm = await K.toPcm(buf, sig); if (!pcm) return null;
    busy.add(t.id);
    const q = await fetch(`${API}prepare/${id2(t.id)}?at=${at().toFixed(2)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pcm, signal: sig });
    const s = await q.json().catch(() => ({}));
    if (q.status === 413) throw tooLong();
    if (!q.ok) throw new Error(s.error || 'HTTP ' + q.status);
    return s;
  }
  const note = (id, s) => { if (s.state === 'ready') { done.add(id); busy.delete(id); begun.delete(id); } else { done.delete(id); if (s.state === 'working') busy.add(id); } };
  // Will the separated part stay ahead of the playhead until the song ends?
  K.enough = (s, at) => {
    if (s.state === 'ready') return true;
    const left = s.duration - at, rest = left - s.ahead, v = s.eta > 0 ? s.duration * (1 - s.done) / s.eta : 0;
    return s.state === 'working' && (rest <= 0.5 || (s.ahead >= AHEAD * P.speed && v > 0 && rest / v + 3 < left / P.speed));
  };
  // Separating from the playhead would chase it: begin a little further on, at the start of a block of the backend (5 s, plus its 0.25 s fade).
  const lead = () => { const p = pos(), b = Math.ceil((p + 3 * P.speed) / 5) * 5 + 0.25; return P.playing && !K.covers(p) && P.cur && !(b > P.cur.duration - 10) ? b : p; };
  async function song(t, sig) {
    let aim = lead(), s = await getState(t.id, aim, sig), tries = 0;
    const next = () => { const p = pos(); if (aim < p || aim > p + 9 * P.speed || !P.playing) aim = p; return aim; };   // after a seek or a pause: from where the song is
    while (!sig.aborted) {
      if (s.state === 'none' || s.state === 'error') {
        if (s.state === 'error' && tries) throw new Error(s.error || 'The vocals could not be separated');
        if (tries++ > 2) throw new Error('The vocals could not be separated');
        if (K.on) set('prepare', 0, 'Reading the song');
        s = await upload(t, () => (s.at0 = aim = lead()), sig); if (!s) return; s.at0 = aim;
      }
      const at = pos(); note(t.id, s); cov = { id: t.id, at: s.at0 ?? aim, ahead: s.ahead || 0, ready: s.state === 'ready' };
      if (P.stem() && !K.covers(at + 1)) P.fromStem(at);    // separation fell behind: the original goes on
      if (K.on && !P.stem() && K.covers(at) && K.enough(s, Math.max(at, cov.at)) && await P.toStem(API + 'stream/' + id2(t.id)) && sig.aborted) return;
      if (sig.aborted) return;
      if (P.stem()) { if (K.on) set('live', cov.ready ? 1 : s.done || 0); if (cov.ready) return; }
      else if (!K.on) return;
      else set('prepare', cov.ready ? 1 : 0.1 + 0.9 * Math.min(1, (s.ahead || 0) / AHEAD), cov.ready && P.needsLoad ? 'Ready, press play' : 'Separating the vocals');
      await nap(cov.ready ? 400 : 700); if (sig.aborted) return;
      const q = next(); s = await getState(t.id, q, sig); s.at0 = q;
    }
  }
  // The next song is separated in advance, so it starts as karaoke right away.
  async function ahead(sig) {
    for (let last = ''; !sig.aborted && K.on;) {
      const t = P.repeat !== 'one' && P.peek();
      if (t && t.id !== last && !done.has(t.id) && t.id !== P.cur.id) {
        last = t.id;
        try {
          let s = await getState(t.id, 0, sig);
          if (s.state === 'none') s = await upload(t, () => 0, sig);
          while (s && s.state === 'working' && !sig.aborted) { note(t.id, s); if (K.enough(s, 0)) begun.add(t.id); await nap(1500); if (!sig.aborted) s = await getState(t.id, 0, sig); }
          if (s) note(t.id, s);
        } catch (e) { if (!sig.aborted) MH.log('warn', 'karaoke next: ' + e.message); }   // tried again when that song plays
      }
      await nap(2000);
    }
  }
  const drop = (keep) => busy.forEach((id) => { if (id !== keep) { busy.delete(id); begun.delete(id); MH.api(API + 'stop/' + id2(id), {}).catch(() => {}); } });
  async function run() {
    if (job) job.abort();
    const ac = job = new AbortController(), sig = ac.signal, t = P.cur;
    cov = null; drop(t && t.id);
    try {
      await install(sig); if (sig.aborted) return;
      if (!t) return set('prepare', 0, 'Play a song to start');
      if (!P.stem()) set('prepare', done.has(t.id) ? 1 : 0, done.has(t.id) ? 'Starting karaoke' : 'Reading the song');
      await song(t, sig);
      if (!sig.aborted) await ahead(sig);
    } catch (e) { if (sig.aborted) return; MH.log('warn', 'karaoke: ' + e.message); if (K.on) set('error', 0, /fetch/i.test(e.message) ? "Couldn't reach MuHae. Please try again." : e.message || 'Karaoke stopped working'); }
  }

  // ---- lyrics style: 'karaoke' while the mode is on, the user's own style comes back afterwards (kept in storage in case the app closes in between) ----
  const restore = () => { const old = MH.store.get('kbStyle', null); if (!old) return; MH.store.set('kbStyle', null); if (L.cfg('style') === 'karaoke') L.setCfg('style', old); };
  MH.on('settings', () => { if (L.cfg('style') !== 'karaoke' && MH.store.get('kbStyle', null)) MH.store.set('kbStyle', null); });   // another style was picked: that choice wins

  const level = () => MH.fx.vocal(K.on ? K.vocal : 1);
  K.toggle = () => {
    K.on = !K.on; level();
    if (K.on) {
      const old = L.cfg('style'); if (old !== 'karaoke') { L.setCfg('style', 'karaoke'); MH.store.set('kbStyle', old); MH.emit('settings'); }
      K.state = 'off'; set('prepare', 0, 'Starting karaoke'); run();
    } else {
      restore(); MH.emit('settings'); set('off');
      // Playing the stem file with full vocals equals the original, so this song just stays on it.
      if (P.stem() && !(cov && cov.ready)) drop(P.cur.id); else { if (job) job.abort(); drop(); }
    }
  };
  K.setVocal = (v) => { K.vocal = Math.min(1, Math.max(0, +v || 0)); MH.store.set('kbVocal', K.vocal); level(); MH.emit('karaoke'); };
  K.retry = () => { if (K.on) run(); };
  MH.on('track', () => { if (K.on) run(); else if (job) { job.abort(); drop(); } });
  MH.on('stemfail', () => {   // the original is playing again; one more try per song
    const id = P.cur && P.cur.id, again = failed !== id; failed = id; done.delete(id);
    if (!K.on) return; if (again) return run();
    if (job) job.abort(); set('error', 0, 'The karaoke version could not be played');
  });
  restore();
})();
