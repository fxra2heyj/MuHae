// node tests/check_reorder.js : undo puts songs back next to their neighbours; drag scroll speed near the edges
const assert = require('assert'), src = require('fs').readFileSync(__dirname + '/../static/js/reorder.js', 'utf8');
const MH = {}; new Function('window', src)({ MH });
const back = (now, was, items, floor) => MH.putBack([...now], [...was], [...items], floor).join('');
assert.strictEqual(back('abd', 'abcd', 'c'), 'abcd');            // removed
assert.strictEqual(back('bcda', 'abcd', 'a'), 'abcd');           // moved
assert.strictEqual(back('a', 'abcd', 'bcd', 1), 'abcd');         // cleared
assert.strictEqual(back('abdxy', 'abcd', 'c'), 'abcdxy');        // songs added since stay
assert.strictEqual(back('ad', 'abcd', 'c'), 'acd');              // its neighbour is gone
assert.strictEqual(back('abd', 'abcd', 'c', 3), 'abdc');         // playing d: never behind the current song
assert.strictEqual(back('anm', 'abcd', 'bcd', 2), 'anbcdm');     // cleared, then Autoplay went on

const speed = new Function(src.match(/const MH = window\.MH, (EDGE[^;]*);/)[0].replace('MH = window.MH, ', '') + src.match(/function dragSpeed[\s\S]*?\r?\n  }/)[0] + '; return dragSpeed;')();
assert.strictEqual(speed(400, 100, 700), 0);
assert(speed(650, 100, 700) > 0 && speed(690, 100, 700) > speed(650, 100, 700) && speed(720, 100, 700) === speed(700, 100, 700));
assert.strictEqual(speed(150, 100, 700), -speed(650, 100, 700));
assert.strictEqual(speed(900, 100, 700), 0);
console.log('ok');
