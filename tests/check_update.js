// node tests/check_update.js : the update popup and Windows notification reach the user once, the popup waits its turn, a snooze lasts a day; What's new shows once after an update
const fs = require('fs'), assert = require('assert'), read = (f) => fs.readFileSync(__dirname + '/../static/' + f, 'utf8');
const updater = read('js/updater.js'), news = read('js/whatsnew.js'), md = read('whatsnew.md');
const store = {}, timers = [], retries = [], sent = []; let popups = 0, open = null, now = 1e12, fsOpen = false;
Date.now = () => now;
const tick = () => new Promise((r) => setImmediate(r));
global.setTimeout = (f, ms) => { if (ms === 8000) timers.push(f); if (ms === 20000) retries.push(f); if (ms === 900) popups += 100; };
global.setInterval = (f) => timers.push(f);
global.document = { activeElement: {} };
const el = () => ({ classList: { add() {} }, setAttribute() {}, addEventListener(_, f) { this.click = f; }, card: { setAttribute() {} } });
const MH = { VERSION: '1.0.0', settings: {}, esc: (x) => x, ic: () => '', emit() {}, on() {}, $: () => null, isFS: () => fsOpen,
  modal: () => new Promise((r) => { popups++; open = MH._modal = Object.assign(el(), { done: r }); }),
  store: { get: (k, d) => (k in store ? store[k] : d), set: (k, v) => { store[k] = v; } },
  api: async () => ({ ok: true, available: true, version: '9.9.9', asset: { size: 1 }, notes: '' }) };
global.window = { MH, pywebview: { api: { notify_update: (v) => sent.push(v) } } };
const boot = () => { popups = 0; new Function(news)(); return popups; };
(async () => {
  assert.strictEqual(boot(), 0, 'new install: no What\'s new'); assert.strictEqual(store.lastVersion, '1.0.0');
  assert.strictEqual(boot(), 0, 'same version'); store.lastVersion = '0.9.0'; assert.strictEqual(boot(), 100, 'after an update');
  delete store.lastVersion; MH.settings.onboarded = true; assert.strictEqual(boot(), 100, 'update from a build that stored no version');
  assert.ok(MH.notesHtml('**New**\n- a <b> `c`\n\n**Fixed**\n- d').match(/<section/g).length === 2);
  assert.strictEqual(md.match(/^# (\S+)/)[1], read('js/util.js').match(/VERSION: '([^']+)'/)[1], 'static/whatsnew.md must describe the current version');

  popups = 0; new Function(updater)(); const [launch, every] = timers;
  fsOpen = true; await launch(); assert.strictEqual(popups, 0, 'waits for the full-screen player'); assert.deepStrictEqual(sent, ['9.9.9']);
  fsOpen = false; retries.pop()(); assert.strictEqual(popups, 1);
  open.click({ target: { closest: () => ({ dataset: { a: 'x' } }) } }); await tick(); await tick();
  await every(); assert.strictEqual(popups, 1, 'snoozed for a day');
  now += 864e5 + 1; await every(); assert.strictEqual(popups, 2, 'back after a day'); assert.strictEqual(sent.length, 1, 'one notification per version');
  console.log('ok');
})().catch((e) => { console.error(e); process.exit(1); });
