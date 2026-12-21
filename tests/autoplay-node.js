// Node fallback for tests/autoplay.html: plays the built index.html (fake DOM) from title to ending.
// Usage: node tests/autoplay-node.js [keys|hook]
const { boot } = require('./boot.js');
const { createDriver } = require('./autoplay-driver.js');
const sol = Object.assign({ count: 9 }, require('./solutions.json'));
sol.count = Object.keys(sol.solutions).length;
const mode = process.argv[2] || 'keys';
const g = boot('');
const send = (type, code) => g.fire(type, { type, code, repeat: false, preventDefault() {} });
let now = 0;
const d = createDriver(g.win, sol, { mode, send, log: m => console.log('  ' + m) });
let guard = 0;
while (d.step()) {
  if (mode === 'hook') { now += 1000 / 60; g.DL.tick(now); }
  if (++guard > 400000) throw new Error('stuck in phase ' + d.phase);
}
console.log(`reached the ending screen (${g.DL.mode}); ${d.results.length} levels; jump-holds without a press: ${d.holdNoPress}`);
console.table(d.results.map(r => ({ ...r, time: r.time.toFixed(2) })));
process.exit(d.results.length === sol.count && g.DL.mode === 'end' ? 0 : 1);
