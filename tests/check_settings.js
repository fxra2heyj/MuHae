// node tests/check_settings.js : visualizer off and full visuals on by default, old installs are switched once, a later choice sticks
const src = require('fs').readFileSync(__dirname + '/../static/js/util.js', 'utf8');
const block = src.match(/const DEFAULTS = \{[\s\S]*?return s;\r?\n  };/)[0];
const MH = new Function('MH', block + '; return MH;')({});
const assert = require('assert');
assert.strictEqual(MH.DEFAULTS.viz, false);
assert.strictEqual(MH.migrateSettings({ _v: 3, viz: true }).viz, undefined);
assert.strictEqual(MH.migrateSettings({ _v: 5, viz: true }).viz, true);
assert.deepStrictEqual([MH.DEFAULTS.perfMode, MH.DEFAULTS.fx, MH.DEFAULTS.glassOn], ['full', true, true]);
const old = MH.migrateSettings({ _v: 4, perfMode: 'auto', fx: false, glassOn: false, viz: true });
assert.deepStrictEqual([old.perfMode, old.fx, old.glassOn, old.viz], [undefined, undefined, undefined, true]);
assert.strictEqual(MH.migrateSettings({ _v: 5, perfMode: 'lite' }).perfMode, 'lite');
console.log('ok');
