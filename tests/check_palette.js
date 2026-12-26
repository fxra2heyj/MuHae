// node tests/check_palette.js : the artist ambient light uses only colours that are in the picture
const src = require('fs').readFileSync(__dirname + '/../static/js/artist.js', 'utf8');
const palette = new Function(src.match(/function palette\(px\)[\s\S]*?\r?\n  }/)[0] + '; return palette;')();
const assert = require('assert');
const img = (...cs) => cs.flatMap(([r, g, b, n]) => Array.from({ length: n }, () => [r, g, b, 255]).flat());
const rgb = (s) => s.match(/\d+/g).map(Number);
const two = palette(img([20, 40, 200, 60], [200, 30, 40, 40])).map(rgb);
assert(two[0][2] > two[0][0] && two[1][0] > two[1][2] && two[2][2] > two[2][0], 'blue, red, then a shade of blue');
for (const c of palette(img([90, 90, 90, 100])).map(rgb)) assert(c[0] === c[1] && c[1] === c[2], 'grey art stays grey');
console.log('ok');
