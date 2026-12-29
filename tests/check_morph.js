// node tests/check_morph.js : an option panel must cover its button, stay inside the window and hang from the button's side
const assert = require('assert'), src = require('fs').readFileSync(__dirname + '/../static/js/morph.js', 'utf8');
global.window = { MH: {} }; new Function(src)();
const spot = window.MH.morph.spot, SIZES = [[560, 640], [820, 760], [1100, 760], [1440, 900], [1920, 1080]];
const box = (x, y, s = 34) => ({ left: x, top: y, right: x + s, bottom: y + s });
const place = (b, w, h, vw, vh, was) => {
  const s = spot(b, w, h, vw, vh, was), H = Math.min(h, s.maxH), left = s.left ? s.x : vw - s.x - w, top = s.below ? s.y : vh - s.y - H;
  return { ...s, H, box: { left, top, right: left + w, bottom: top + H } };
};
const inside = (a, b) => a.left >= b.left && a.top >= b.top && a.right <= b.right && a.bottom <= b.bottom;

for (const [vw, vh] of SIZES) for (const [w, h] of [[220, 160], [320, 380], [340, 760], [344, 1400]])
  for (let x = 12; x <= vw - 46; x += 31) for (let y = 12; y <= vh - 46; y += 29) {
    const b = box(x, y), p = place(b, w, h, vw, vh), at = `${w}x${h} panel, button ${x},${y}, window ${vw}x${vh}`;
    assert(inside(p.box, { left: 0, top: 0, right: vw, bottom: vh }), 'outside the window: ' + at);
    assert(inside(b, p.box), 'button not covered: ' + at);
    assert(p.H >= Math.min(h, 360), 'squeezed: ' + at);
  }

// corners: the panel hangs from the side the button is on
let p = place(box(1390, 850), 344, 210, 1440, 900); assert(!p.left && !p.below, 'bottom right');
p = place(box(20, 850), 200, 120, 1440, 900); assert(p.left && !p.below, 'bottom left');
p = place(box(1300, 60), 320, 380, 1440, 900); assert(!p.left && p.below, 'top right');
// a drill-in page of another height keeps the direction it opened in
const a = place(box(700, 500), 344, 210, 1440, 900); assert(a.below && place(box(700, 500), 344, 420, 1440, 900, a).below, 'flipped while open');
console.log('check_morph ok');
