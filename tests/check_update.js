// node tests/check_update.js : the update banner and Windows notification must reach the user once, and come back after a snooze
const src = require('fs').readFileSync(__dirname + '/../static/js/updater.js', 'utf8');
const store = {}, timers = [], sent = []; let banners = 0, open = null, now = 1e12;
Date.now = () => now;
global.setTimeout = (f, ms) => { if (ms === 8000) timers.push(f); };
global.setInterval = (f) => timers.push(f);
global.requestAnimationFrame = () => {};
global.document = { createElement: () => ({ setAttribute() {}, classList: { add() {}, remove() {} }, addEventListener(_, f) { this.click = f; }, remove() {} }), body: { appendChild(b) { banners++; open = b; } } };
global.window = { pywebview: { api: { notify_update: (v) => sent.push(v) } }, MH: {
  settings: {}, esc: (x) => x, ic: () => '', emit() {}, on() {}, $: () => open,
  store: { get: (k, d) => (k in store ? store[k] : d), set: (k, v) => { store[k] = v; } },
  api: async () => ({ ok: true, available: true, version: '9.9.9' }) } };
new Function(src)();
const assert = require('assert');
(async () => {
  const [launch, every] = timers;
  await launch(); assert.strictEqual(banners, 1); assert.deepStrictEqual(sent, ['9.9.9']);
  open.click({ target: { closest: () => ({ dataset: { a: 'x' } }) } }); open = null;
  await every(); assert.strictEqual(banners, 1, 'snoozed for a day');
  now += 864e5 + 1; await every(); assert.strictEqual(banners, 2, 'back after a day'); assert.strictEqual(sent.length, 1, 'one notification per version');
  console.log('ok');
})();
