// node tests/check_motion.js : animated covers take the sharpest rendition up to 1080px / 8 Mbit/s
const src = require('fs').readFileSync(__dirname + '/../static/js/motion.js', 'utf8');
const sharpest = new Function(src.match(/function sharpest\(levels\)[\s\S]*?\r?\n  }/)[0] + '; return sharpest;')();
const assert = require('assert');
const l = (width, height, bitrate) => ({ width, height, bitrate });
assert.strictEqual(sharpest([l(486, 486, 1e6), l(1080, 1080, 6.6e6), l(1080, 1080, 9.8e6), l(2160, 2160, 2e7)]), 1);
assert.strictEqual(sharpest([l(1920, 1080, 5e6), l(960, 540, 2e6)]), 0);
assert.strictEqual(sharpest([l(2160, 2160, 2e7)]), -1);
console.log('ok');
