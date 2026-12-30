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
console.log('check_miniwin ok');
