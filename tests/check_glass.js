// node tests/check_glass.js : the lens bends outwards at the rim only, and every surface in the glass table names a material that exists
const assert = require('assert'), fs = require('fs'), read = (f) => fs.readFileSync(__dirname + '/../static/js/' + f, 'utf8');
global.window = {}; new Function(read('lg_live.js'))();
const push = window.LGLive.push, near = (a, b) => Math.abs(a - b) < 1e-6, len = (p) => Math.hypot(...p);

for (const [w, h, r, bevel] of [[720, 56, 24, 20], [44, 44, 22, 14], [260, 400, 14, 18], [600, 600, 20, 26], [900, 60, 1, 20]]) {
  const at = (x, y) => push(x, y, w, h, r, bevel), name = `${w}x${h} r${r} `;
  assert.deepStrictEqual(at(w / 2, h / 2).map(Math.abs), [0, 0], name + 'middle must not bend');
  assert(at(0.5, h / 2)[0] < 0 && at(w - 0.5, h / 2)[0] > 0 && at(w / 2, 0.5)[1] < 0 && at(w / 2, h - 0.5)[1] > 0, name + 'must point outwards');
  let last = Infinity;
  for (let d = 0.5; d < Math.min(bevel, h / 2); d++) { const m = len(at(w / 2, d)); assert(m <= last + 1e-6 && m <= 1 + 1e-6, name + 'must weaken away from the rim, depth ' + d); last = m; }
  assert(len(at(w / 2, 0.5)) > 0.6, name + 'rim too weak');
  for (let x = 0.5; x < w / 2; x += 3) for (let y = 0.5; y < h / 2; y += 3) {
    const a = at(x, y), b = at(w - x, y), c = at(x, h - y);
    assert(near(a[0], -b[0]) && near(a[1], b[1]) && near(a[0], c[0]) && near(a[1], -c[1]), name + `not symmetric at ${x},${y}`);
    assert(a[0] <= 0 && a[1] <= 0, name + `points inwards at ${x},${y}`);
  }
}

// the table is plain data: take it out of glass.js instead of faking the whole page
const src = read('glass.js'), cut = (name, end) => { const i = src.indexOf('MH.' + name + ' = '); assert(i > 0, name + ' not found'); return new Function('return ' + src.slice(i + name.length + 6, src.indexOf(end, i) + end.length - 1))(); };
const kinds = cut('GLASS_KIND', '\n  };'), rows = cut('GLASS_ON', '\n  ];');
assert(rows.length > 0, 'empty table');
for (const [sel, kind, o] of rows) {
  assert(typeof sel === 'string' && sel.trim(), 'row without a selector');
  assert(kinds[kind], `${sel}: unknown kind "${kind}"`);
  assert(o === undefined || typeof o === 'object', sel + ': overrides must be an object');
}
console.log('check_glass ok');
