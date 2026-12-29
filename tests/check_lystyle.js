// Every lyrics style exists in all three places: the allowed values, the picker and the stylesheet.
const fs = require('fs'), assert = require('assert'), rd = (f) => fs.readFileSync(__dirname + '/../static/' + f, 'utf8');
const allowed = rd('js/lyrics.js').match(/style: \['classic', \[([^\]]+)\]/)[1].match(/\w+/g);
const picker = rd('js/lyset.js').match(/L\.STYLES = \[([\s\S]+?)\]\];/)[1].match(/\['(\w+)',/g).map((x) => x.match(/\w+/)[0]);
assert.deepStrictEqual(picker, allowed);
const css = rd('css/lystyle.css');
allowed.slice(1).forEach((s) => { assert(css.includes(`.ly[data-style="${s}"] .ly-line {`), s); assert(css.includes(`.lst[data-lst="${s}"]`), s + ' tile'); });
console.log('lyrics styles ok');
