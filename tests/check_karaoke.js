// node tests/check_karaoke.js : karaoke mode state machine, lyrics style save/restore, abort on song change, PCM conversion
const assert = require('assert'), src = require('fs').readFileSync(__dirname + '/../static/js/karaoke.js', 'utf8');
const wait = async (ok, what) => { for (let i = 0; i < 400; i++) { if (ok()) return; await new Promise((r) => setImmediate(r)); await new Promise((r) => realTimeout(r, 1)); } throw new Error('timeout: ' + what); };
const realTimeout = setTimeout;
global.setTimeout = (fn, ms) => realTimeout(fn, Math.min(ms, 3));   // polling runs fast

function app(o = {}) {
  const mem = Object.assign({}, o.mem), subs = {}, calls = [], jobs = {}, s = { style: o.style || 'classic', stem: false, vocal: 1 };
  const model = { supported: true, installed: true, installing: false, progress: 0, ...o.model };
  const buf = { duration: 200, numberOfChannels: 1, getChannelData: () => Float32Array.of(0, 1, -1, 0.5, 2) };
  const MH = {
    store: { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; } },
    on: (n, f) => (subs[n] = subs[n] || []).push(f), emit: (n) => (subs[n] || []).forEach((f) => f()), log() {},
    audio: { currentTime: 10 }, offline: { has: () => false }, fx: { vocal: (v) => { s.vocal = v; } },
    lyrics: { cfg: () => s.style, setCfg: (k, v) => { s.style = v; } },
    api: async (p) => {
      const act = p.split('/')[4]; calls.push(p.split('/').slice(4).join('/'));
      if (act === 'install') model.installing = true;
      else if (act === 'status' && model.installing && (model.progress += 0.25) >= 1) Object.assign(model, { installing: false, installed: true });
      return { ...model };
    },
    player: { cur: { id: 'one', title: '', artist: '', duration: 200 }, needsLoad: false, speed: 1, repeat: 'one', streamUrl: (t) => '/stream/' + t.id, stem: () => s.stem,
      peek: () => undefined, toStem: async () => { calls.push('swap'); return (s.stem = true); }, fromStem: () => { calls.push('back'); s.stem = false; } },
  };
  const fetch = async (u, opt = {}) => {
    if (o.hang && u.startsWith('/stream/one')) await new Promise((_, no) => opt.signal.addEventListener('abort', () => { calls.push('aborted'); no(Object.assign(new Error('x'), { name: 'AbortError' })); }));
    const [, , , , act, id] = u.split('?')[0].split('/'); let j = {}, status = 200;
    if (act === 'prepare') { calls.push('prepare/' + id); jobs[id] = 0; if (o.long) status = 413; }
    if (act === 'state' || act === 'prepare') { const n = id in jobs ? (jobs[id] = Math.min(1, jobs[id] + 0.1)) : -1; j = n < 0 ? { state: 'none' } : { state: n >= 0.99 ? 'ready' : 'working', done: n, ahead: 190 * n, duration: 200, eta: 40 * (1 - n) }; }
    return { ok: status < 400, status, json: async () => j, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  class OfflineAudioContext { decodeAudioData() { return Promise.resolve(buf); } }
  new Function('window', 'fetch', 'OfflineAudioContext', src)({ MH }, fetch, OfflineAudioContext);
  const seen = []; MH.on('karaoke', () => { if (seen.at(-1) !== MH.karaoke.state) seen.push(MH.karaoke.state); });
  return { MH, K: MH.karaoke, mem, calls, s, buf, seen, go: (id) => { MH.player.cur = { ...MH.player.cur, id }; s.stem = false; MH.emit('track'); } };
}

(async () => {
  // off -> download -> prepare -> live -> off
  let a = app({ model: { installed: false } });
  assert.deepStrictEqual([a.K.on, a.K.state, a.K.vocal], [false, 'off', 0]);
  a.K.toggle(); assert.deepStrictEqual([a.s.style, a.mem.kbStyle, a.s.vocal], ['karaoke', 'classic', 0]);
  await wait(() => a.K.state === 'live' && a.K.progress === 1, 'live');
  assert.deepStrictEqual(a.seen, ['prepare', 'download', 'prepare', 'live']);
  assert.strictEqual(a.calls.filter((c) => c === 'swap').length, 1);
  assert(a.K.covers(5) && a.K.url('one') && !a.K.url('two'));
  a.K.setVocal(0.3); assert.deepStrictEqual([a.s.vocal, a.mem.kbVocal], [0.3, 0.3]);
  a.K.toggle(); assert.deepStrictEqual([a.K.state, a.s.style, a.s.vocal, a.s.stem, a.K.url('one')], ['off', 'classic', 1, true, '']);

  // style: another pick while on wins; closed in between = restored at the next start; 'karaoke' chosen by the user stays
  a = app(); a.K.toggle(); a.s.style = 'neon'; a.MH.emit('settings'); a.K.toggle(); assert.strictEqual(a.s.style, 'neon');
  a = app({ style: 'karaoke', mem: { kbStyle: 'chat', kbVocal: 0.5 } }); assert.deepStrictEqual([a.s.style, a.mem.kbStyle, a.K.on, a.K.vocal], ['chat', null, false, 0.5]);
  a = app({ style: 'karaoke' }); a.K.toggle(); a.K.toggle(); assert.strictEqual(a.s.style, 'karaoke');

  // song change while the first song is still loading: aborted, never uploaded, the second one goes live
  a = app({ hang: true }); a.K.toggle(); await new Promise((r) => realTimeout(r, 30)); a.go('two');
  await wait(() => a.K.state === 'live', 'second song'); assert(a.calls.includes('aborted') && a.calls.includes('prepare/two') && !a.calls.includes('prepare/one'));
  // song change while the vocals are being separated: the backend is told to stop
  a = app(); a.MH.player.toStem = async () => false; a.K.toggle(); await wait(() => a.calls.includes('prepare/one'), 'prepare'); a.go('two'); assert(a.calls.includes('stop/one'));
  a.K.toggle();

  // errors: message, still on, retry works
  a = app({ long: true }); a.K.toggle(); await wait(() => a.K.state === 'error', 'error'); assert.match(a.K.message, /15 minutes/); assert(a.K.on);
  a = app({ model: { installed: false, supported: false, error: 'No' } }); a.K.toggle(); await wait(() => a.K.state === 'error', 'unsupported'); assert.strictEqual(a.K.message, 'No');

  // enough separated? 8 s and faster than the song, or everything that is left
  const st = (ahead, done, eta) => ({ state: 'working', ahead, done, eta, duration: 200 });
  assert.deepStrictEqual([a.K.enough(st(7, 0.1, 40), 0), a.K.enough(st(9, 0.1, 40), 0), a.K.enough(st(9, 0.1, 400), 0), a.K.enough(st(9, 0.1, null), 0), a.K.enough(st(20, 0.5, 400), 180)], [false, true, false, false, true]);
  assert.deepStrictEqual([...await a.K.toPcm(a.buf, {})], [0, 0, 32767, 32767, -32768, -32768, 16384, 16384, 32767, 32767]);
  console.log('ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
