// Shape and line choice of the always-on-top mini player: node tests/check_miniwin.js
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const w = {}; vm.runInNewContext(fs.readFileSync(__dirname + '/../static/js/miniwin_view.js', 'utf8'), { window: w, Math });
const G = w.MiniGeo, b = { x: 414, y: 157, w: 372, h: 126 }, scr = (l, t) => ({ l, t, r: l + 1920, b: t + 1040 });
let n = G.place(b, 200, 54, scr(414 - 1532, 157 - 900));        // bottom right corner: right and bottom edges stay
assert.equal(n.x + n.w, 786); assert.equal(n.y + n.h, 283);
n = G.place(b, 500, 54, scr(400, 150)); assert.equal(n.x, 414); assert.equal(n.y, 157);       // top left
n = G.place(b, 200, 54, scr(-360, 150)); assert.equal(n.x + 100, 600);                        // middle: centre stays
n = G.place({ x: 700, y: 157, w: 100, h: 54 }, 518, 54, scr(-1100, -300)); assert(n.x + n.w <= 820, 'inside the screen');
n = G.place(b, 518, 200, null); assert(n.x >= 16 && n.x + n.w <= G.W - 16 && n.y >= 16 && n.y + n.h <= G.H - 16);
assert.equal(JSON.stringify(G.union({ x: 10, y: 10, w: 10, h: 10 }, { x: 5, y: 12, w: 30, h: 4 })), '{"x":5,"y":10,"w":30,"h":10}');
// buttons held under the pointer: whatever the next lines need, the held edges do not move
for (const kx of [0, 0.5, 1]) for (const [W, H] of [[400, 130], [518, 96], [372, 160]]) {
  const m = G.place(b, W, H, scr(-300, -200), { kx, ky: 1 });
  assert.equal(m.x + m.w * kx, b.x + b.w * kx); assert.equal(m.y + m.h, b.y + b.h);
}
const it = [{ s: 1 }, { s: 3 }, { s: 9 }]; assert.deepEqual([0, 1, 4, 99].map((t) => G.pick(it, t)), [-1, 0, 1, 2]);
// a shape too big for the room around the card: free says where it belongs, so the window can move instead of the card
n = G.place(b, 325, 368, scr(-1000, -757), null, true); assert.equal(n.y + n.h, 283); assert(n.y < 16);
// choices from Settings (minilook.js)
vm.runInNewContext(fs.readFileSync(__dirname + '/../static/js/minilook.js', 'utf8'), { window: w, Object, Number, Math });
const L = w.MiniLook, same = (a, c) => assert.equal(JSON.stringify(a), JSON.stringify(c));
same(L.of(undefined), L.DEF); same(L.dims(L.of({}), false), { w: G.CW, h: G.CH, ln: 0 });        // nothing chosen: the look it always had
same(L.of({ z: 9, bg: 'see', op: 5, r: NaN, hov: 'yes', lay: 'x', extra: 1 }), { ...L.DEF, op: 40 });      // broken values fall back
for (const [id] of L.PRESETS) { const o = L.use({ bg: 'dark', r: 3, top: false }, id); assert.equal(L.name(o, id === 'lyrics'), id); assert.equal(o.top, false); assert.equal(L.name({ ...o, r: 10 }, id === 'lyrics'), 'custom'); }
same(L.use({}, 'standard'), {});
assert.equal(L.name(L.use(L.use({}, 'compact'), 'lyrics'), false), 'compact');                     // the lyrics view goes back to the player it came from
for (const lay of ['card', 'row', 'cover']) {                                                      // the largest of each still fits in the window
  const d = L.dims(L.of({ lay, vol: true, line: true, fs: 130 }), true); assert(d.w * 1.25 <= G.W - 32 && d.h * 1.25 <= G.H - 32, lay);
}
console.log('check_miniwin ok');
