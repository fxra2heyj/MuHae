// node tests/check_kick.js : the bass detector must hit once per kick on synthetic material, at 60 and 30 fps
const src = require('fs').readFileSync(__dirname + '/../static/js/viz.js', 'utf8');
const [kickLevel, kickStep] = ['kickLevel', 'kickStep'].map((n) => new Function(src.match(new RegExp('function ' + n + '[\\s\\S]*?\\n  }'))[0] + '; return ' + n + ';')());
const SR = 48000, TAU = 2 * Math.PI, LPF = 110;   // LPF mirrors audiofx.js
let seed;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function render({ bpm = 120, sub = 0, side = 0, hat = 0, dbl = 0, kicks = true, gainAt = () => 1, notes = 0, kamp = 0.8 }) {
  seed = 1; const n = 16 * SR, x = new Float32Array(n), per = 60 / bpm, on = [];
  for (let k = 0; kicks && k * per < 15.45; k++) { const t = 0.25 + k * per; on.push(t); if (dbl && k % 4 === 3) on.push(t + per * dbl); }
  for (const t of on) { const a = Math.round(t * SR); let ph = 0; for (let i = 0; i < SR * 0.3 && a + i < n; i++) { const s = i / SR; ph += TAU * (50 + 90 * Math.exp(-s / 0.03)) / SR; x[a + i] += kamp * Math.min(1, s / 0.002) * Math.exp(-s / 0.09) * Math.sin(ph); } }
  let last = -1;
  for (let i = 0; i < n; i++) {
    const t = i / SR; while (last + 1 < on.length && on[last + 1] <= t) last++;
    if (sub) x[i] += sub * (side && last >= 0 ? 1 - side * Math.exp(-(t - on[last]) / 0.12) : 1) * Math.sin(TAU * 47 * t);
    if (notes && t >= 0.25 + per / 2) { const u = (t - 0.25) / per - 0.5, s = (u % 1) * per; x[i] += notes * Math.min(1, s / 0.01) * Math.exp(-s / 0.2) * Math.sin(TAU * [55, 65, 73, 49][(u | 0) % 4] * t); }
    if (hat) { const h = ((t - 0.25) / (per / 4) + 1000) % 1 * (per / 4); x[i] += hat * rnd() * Math.exp(-h / 0.02) + hat * 0.15 * rnd(); }
    x[i] = Math.max(-1, Math.min(1, x[i] * gainAt(t)));
  }
  // WebAudio lowpass biquad, default Q (1 dB)
  const w = TAU * LPF / SR, al = Math.sin(w) / (2 * Math.pow(10, 1 / 20)), c = Math.cos(w), a0 = 1 + al;
  const y = new Float32Array(n); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) { const v = (1 - c) / a0 * ((x[i] + x2) / 2 + x1) + (2 * c * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return { y, on };
}
function run({ y, on }, fps) {
  const s = { peak: 0, avg: 0, prev: 0, at: -1e9 }, hits = []; let j = 7;
  for (let k = 1; ; k++) {
    j = (j * 31 + 11) % 97; const t = k / fps + (j / 97 - 0.5) * 0.004, end = Math.floor(t * SR / 128) * 128;
    if (end >= y.length) break;
    if (end >= 1024 && kickStep(s, kickLevel(y.subarray(end - 1024, end), SR), 1 / fps, t * 1000).hit) hits.push(t);
  }
  const used = new Set(), lat = [];
  for (const k of on) { const h = hits.findIndex((h, i) => !used.has(i) && h >= k - 0.005 && h <= k + 0.1); if (h >= 0) { used.add(h); lat.push((hits[h] - k) * 1000); } }
  lat.sort((a, b) => a - b);
  return { hits: hits.length, R: on.length ? lat.length / on.length : 1, P: hits.length ? lat.length / hits.length : +!on.length, lat: lat[lat.length >> 1] || 0 };
}
// [name, pattern, min recall, min precision]
const CASES = [
  ...[90, 120, 128, 150, 174, 180].map((bpm) => ['4floor ' + bpm, { bpm }, 0.98, 0.98]),
  ['sustained sub', { sub: 0.35 }, 0.95, 0.95], ['loud sub', { bpm: 128, sub: 0.6, kamp: 0.6 }, 0.95, 0.95],
  ['sidechain', { bpm: 128, sub: 0.6, side: 0.9, kamp: 0.6 }, 0.9, 0.95],
  ['quiet verse (-20 dB)', { sub: 0.2, gainAt: (t) => (t < 8 ? 1 : 0.1) }, 0.75, 0.95],
  ['hats', { bpm: 128, hat: 0.3 }, 0.98, 0.98], ['hats+sub', { bpm: 150, hat: 0.3, sub: 0.3 }, 0.95, 0.95],
  ['double 1/2 @90', { bpm: 90, dbl: 0.5 }, 0.98, 0.98], ['double 1/4 @128', { bpm: 128, dbl: 0.25 }, 0.75, 0.98],
  ['offbeat bassline', { notes: 0.3 }, 0.98, 0.95],
];
const bad = [];
for (const [name, o, minR, minP] of [...CASES, ['sub only', { sub: 0.6, kicks: false }], ['hats only', { hat: 0.3, kicks: false }]]) {
  const a = render(o);
  for (const fps of [60, 30]) {
    const r = run(a, fps);
    console.log(`${fps}fps ${name.padEnd(22)} recall ${(r.R * 100).toFixed(0)}% precision ${(r.P * 100).toFixed(0)}% hits ${r.hits} latency ${r.lat.toFixed(0)} ms`);
    if (minR ? r.R < minR || r.P < minP : r.hits > 1) bad.push(`${fps}fps ${name}`);
  }
}
if (bad.length) throw new Error('failed: ' + bad.join(', '));
console.log('ok');
