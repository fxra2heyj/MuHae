// node tests/check_scrobble.js : only seconds that were really played count for a scrobble
const src = require('fs').readFileSync(__dirname + '/../static/js/connect.js', 'utf8');
const MH = {}; new Function('MH', src.match(/MH\.playClock = [\s\S]*?\r?\n  \} \}\);/)[0])(MH);
const assert = require('assert');
const c = MH.playClock(); let now = 0;
const play = (from, to, speed = 1) => { for (let p = from; p <= to; p += 0.25 * speed) c.tick(p, (now += 250), speed); };
play(0, 20); assert(Math.abs(c.t - 20) < 0.01);
c.tick(200, (now += 250), 1); assert(Math.abs(c.t - 20) < 0.01);      // seek forward
play(200, 210); assert(Math.abs(c.t - 30) < 0.01);
play(5, 15); assert(Math.abs(c.t - 40) < 0.3);                        // seek back: heard again
c.pos = null; now += 60000; play(100, 101); assert(c.t < 41.3);       // pause, seek, go on
const t = c.t; play(101, 121, 2); assert(Math.abs(c.t - t - 20) < 0.6);      // double speed
const u = c.t; c.tick(122, (now += 1000), 1); assert(Math.abs(c.t - u - 1) < 0.3);      // hidden window: one tick per second
console.log('ok');
