// Boot smoke test: runs the built index.html in a minimal fake DOM, so a startup crash
// (like a variable used before it is declared) fails `node tests/test.js` instead of shipping.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
function boot(hash, opts) {
  opts = opts || {};
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const noop = () => {};
  const ctx2d = new Proxy({}, { get: (t, k) => k in t ? t[k] : (k === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop), set: (t, k, v) => { t[k] = v; return true; } });
  const mkCanvas = () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d, addEventListener: noop,
    getBoundingClientRect() { return { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight }; }, toDataURL: () => '' });
  const screen = mkCanvas(); const listeners = {};
  screen.addEventListener = (ev, fn) => { (listeners['canvas:' + ev] = listeners['canvas:' + ev] || []).push(fn); };
  const store = opts.store || {};
  const win = {
    innerWidth: opts.w || 960, innerHeight: opts.h || 540, devicePixelRatio: opts.dpr || 1,
    location: { hash: hash || '' }, matchMedia: () => ({ matches: !!opts.coarse }),
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    requestAnimationFrame: fn => { win._raf = fn; }, setTimeout: fn => { fn(); return 0; },
    localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); } },
  };
  const document = { getElementById: () => screen, createElement: () => mkCanvas(), hidden: false,
    addEventListener: (ev, fn) => { (listeners['doc:' + ev] = listeners['doc:' + ev] || []).push(fn); } };
  Object.assign(win, { window: win, document, navigator: opts.navigator || {}, performance: { now: () => 0 }, console, Math, JSON, Object, Array, Set, String, Number });
  win.globalThis = win;
  const context = vm.createContext(win);
  for (const src of scripts) vm.runInContext(src, context);
  const fire = (ev, e) => (listeners[ev] || []).forEach(fn => fn(e));
  return { win, store, listeners, fire, DL: win.__driftlight };
}
module.exports = { boot };
