// node tests/check_saver.js : one decision for the power saver: why it is active, and that off means off
const src = require('fs').readFileSync(__dirname + '/../static/js/saver.js', 'utf8'), assert = require('assert');
let battery = false, asked = []; const on = {}, sent = [], cls = new Set(), line = { textContent: '', hidden: true };
global.addEventListener = () => {};
global.document = { documentElement: { classList: { toggle: (c, v) => (v ? cls.add(c) : cls.delete(c)) } } };
global.window = { pywebview: { api: { watch_fullscreen: (v) => asked.push(v) } }, MH: { settings: { saver: true }, onBattery: () => battery, $$: () => [line], on: (n, f) => { on[n] = f; }, emit: (n, v) => sent.push(v) } };
new Function('window', src)(global.window);
const MH = window.MH, now = () => [MH.calm, cls.has('calm'), line.hidden, line.textContent];
assert.deepStrictEqual([now(), asked], [[false, false, true, ''], [true]]);
battery = true; on.settings();
assert.deepStrictEqual(now(), [true, true, false, 'Saving power now: on battery']);
MH.saverFull(true); battery = false; on.settings();
assert.strictEqual(line.textContent, 'Saving power now: another app is full screen');
assert.deepStrictEqual(sent, [true], 'the loops hear only real changes');
MH.settings.saver = false; on.settings();
assert.deepStrictEqual([now()[0], asked], [false, [true, false]]);
MH.settings.saver = true; on.settings();
assert.strictEqual(MH.calm, false, 'switched on again: the app looks afresh');
console.log('ok');
