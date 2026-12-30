// node tests/check_css.js : no :has() on <html> or <body>. With one there, every changed word or clock digit makes the browser restyle the whole app (3000 elements, 12 ms).
const fs = require('fs'), dir = __dirname + '/../static/css/', bad = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.css'))) {
  for (const m of fs.readFileSync(dir + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[\s,}>+~(])(?:html|body|:root|\*)?(?:[.#:[][\w-]*(?:=?"[^"]*"\])?)*:has\(/g)) if (/(^|[\s,}(])(html|body|:root|\*)[^\s]*:has\(/.test(m[0])) bad.push(f + ': ' + m[0].trim());
}
require('assert').deepStrictEqual(bad, []);
console.log('check_css ok');
