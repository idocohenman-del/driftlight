// Plays Driftlight from the title screen to the ending screen with the solver's recorded inputs.
// mode 'keys': every input goes through the game's real keyboard handler (keydown/keyup events),
//              and the page is ticked manually at exactly one 120 Hz simulation step per tick.
// mode 'hook': inputs are fed through window.__driftlight.input while the page runs on its own
//              requestAnimationFrame loop in real time; menus are still driven with Enter key presses.
// Used by tests/autoplay.html (real browser) and tests/autoplay-node.js (fake DOM).
(function (root) {
  'use strict';
  function createDriver(gameWin, sol, opts) {
    const DL = gameWin.__driftlight, send = opts.send, onClear = opts.onClear || function () {}, log = opts.log || function () {};
    const KEY = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', jump: 'KeyZ', dash: 'KeyX' };
    const held = {};
    const press = (a, down) => { if (!!held[a] === down) return; held[a] = down; send(down ? 'keydown' : 'keyup', KEY[a]); };
    const results = [];
    let now = (gameWin.performance && gameWin.performance.now()) || 0, ticks = 0, phase = 'title', wait = 0, macro = 0, sub = 0;
    let curSim = null, hookN = 0, holdNoPress = 0;
    const want = a => ({ left: a.x < 0, right: a.x > 0, up: a.y < 0, down: a.y > 0 && !!a.dash });
    function inputFor(level, n) {
      const seq = sol.solutions[level], a = sol.actions[seq[Math.floor(n / sol.macro)]] || { x: 0 }, t = n % sol.macro;
      return { left: a.x < 0, right: a.x > 0, up: a.y < 0, down: a.y > 0 && !!a.dash, jump: a.jump > 0,
               jumpPressed: a.jump === 1 && t === 0, dash: !!a.dash, dashPressed: !!a.dash && t === 0 };
    }
    if (opts.mode === 'hook') {
      DL.input = sim => { if (sim !== curSim) { curSim = sim; hookN = 0; } return inputFor(sim.levelIndex, hookN++); };
    } else {
      DL.manual = true;
    }
    function tap(code) { send('keydown', code); tick(); send('keyup', code); }
    function tick() { if (opts.mode !== 'hook') { now += 1000 / 120 + 1e-4; DL.tick(now); ticks++; } }
    // keys mode: set the keys for the next macro step (one macro = sol.macro sim steps)
    function applyMacroKeys(level) {
      const seq = sol.solutions[level];
      const a = macro < seq.length ? sol.actions[seq[macro]] : { x: 0 };
      const d = want(a);
      for (const k of ['left', 'right', 'up', 'down']) press(k, !!d[k]);
      if (a.jump === 1) { press('jump', false); press('jump', true); }
      else if (a.jump === 2) { if (!held.jump) holdNoPress++; press('jump', true); }
      else press('jump', false);
      if (a.dash) { press('dash', false); press('dash', true); } else press('dash', false);
    }
    function releaseAll() { for (const k in held) press(k, false); }
    // One driver step. Returns false when the run is over.
    // In hook mode the page runs on its own frames, so after each menu key we wait until the page reacts.
    let expect = null, expectFor = 0, clearedSim = null;
    function waiting() {
      if (!expect) return false;
      if (expect()) { expect = null; return false; }
      if (++expectFor > 2000) throw new Error('page did not react in phase ' + phase + ' (mode ' + DL.mode + ')');
      if (opts.mode !== 'hook') tick();
      return true;
    }
    const until = fn => { expect = fn; expectFor = 0; };
    function step() {
      if (waiting()) return true;
      const mode = DL.mode;
      if (phase === 'title') {
        if (mode !== 'title') throw new Error('expected title, got ' + mode);
        tap('Enter'); phase = 'select'; until(() => DL.mode === 'select'); return true;
      }
      if (phase === 'select') {
        tap('Enter'); phase = 'play'; macro = 0; sub = 0;
        until(() => DL.mode === 'play' && DL.sim && DL.sim.levelIndex === 0); return true;
      }
      if (phase === 'play') {
        if (mode === 'clear' && DL.sim !== clearedSim) {
          if (opts.mode !== 'hook') releaseAll();
          const s = DL.sim; clearedSim = s;
          results.push({ level: s.levelIndex + 1, name: s.lvl.name, time: s.time, deaths: s.deaths, gems: s.gemsGot + '/' + s.gems.length, steps: Math.round(s.time / (1 / 120)) });
          log('cleared level ' + (s.levelIndex + 1) + ' in ' + s.time.toFixed(2) + ' s, deaths ' + s.deaths);
          phase = 'clearwait'; wait = 0; return true;
        }
        if (mode !== 'play') throw new Error('expected play, got ' + mode);
        if (opts.mode === 'hook') { if (DL.sim.time > 120) throw new Error('level ' + (DL.sim.levelIndex + 1) + ' not finished'); return true; }
        const level = DL.sim.levelIndex;
        if (sub === 0) applyMacroKeys(level);
        tick();
        sub = (sub + 1) % sol.macro; if (sub === 0) macro++;
        if (macro > sol.solutions[level].length + 200) throw new Error('level ' + (level + 1) + ' not finished');
        return true;
      }
      if (phase === 'clearwait') {
        if (opts.mode !== 'hook') tick();
        if (++wait < (opts.clearFrames || 30)) return true;
        const r = onClear(results[results.length - 1]);
        if (r && r.then) { phase = 'busy'; r.then(() => { phase = 'advance'; }); } else phase = 'advance';
        return true;
      }
      if (phase === 'busy') return true;
      if (phase === 'advance') {
        const wasLast = DL.sim.levelIndex === sol.count - 1, next = DL.sim.levelIndex + 1;
        tap('Enter');                     // the level starts on this tick; the first sim step is the next tick
        if (wasLast) { phase = 'end'; until(() => DL.mode === 'end'); return true; }
        phase = 'play'; macro = 0; sub = 0;
        until(() => DL.mode === 'play' && DL.sim.levelIndex === next); return true;
      }
      if (phase === 'end') {
        if (DL.mode !== 'end') throw new Error('expected end screen, got ' + DL.mode);
        return false;
      }
      throw new Error('bad phase ' + phase);
    }
    return { step, results, get phase() { return phase; }, get ticks() { return ticks; }, get holdNoPress() { return holdNoPress; } };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createDriver };
  else root.createDriver = createDriver;
})(typeof window !== 'undefined' ? window : globalThis);
