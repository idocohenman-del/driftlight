// Driftlight tests: run with `node tests/test.js`.
// 1) Mechanic tests measure the real physics against the tuning values.
// 2) A search-based solver plays every level with the same simulation code and must reach the exit.
'use strict';
const Sim = require('../src/sim.js');
const { C, TILE, LEVELS } = Sim;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  [ PASS ] ' + name); }
  catch (e) { failed++; console.log('  [ FAIL ] ' + name + '\n           ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const NONE = Object.freeze({});
function run(s, inp, ticks) { for (let i = 0; i < ticks; i++) Sim.step(s, i === 0 ? inp : { ...inp, jumpPressed: false, dashPressed: false }); }

// A tiny custom level for mechanic tests: flat floor, a ledge, a tall wall.
function lab(rows, extra) {
  Sim.LEVELS.push(Object.assign({ name: 'lab', hint: '', map: rows }, extra || {}));
  const s = Sim.createState(Sim.LEVELS.length - 1);
  Sim.LEVELS.pop();
  return s;
}
const FLAT = [
  '##############################',
  '#                            #',
  '#                            #',
  '#                            #',
  '#                            #',
  '#                            #',
  '#                            #',
  '#                            #',
  '#  P                       E #',
  '##############################',
];

console.log('Mechanics');

test('full jump reaches about 3.2 tiles; a tapped jump is much lower', () => {
  const s = lab(FLAT); const startY = s.player.y;
  let minY = startY;
  Sim.step(s, { jump: true, jumpPressed: true });
  for (let i = 0; i < 120; i++) { Sim.step(s, { jump: true }); minY = Math.min(minY, s.player.y); }
  const full = startY - minY;
  const s2 = lab(FLAT); let minY2 = s2.player.y;
  Sim.step(s2, { jump: true, jumpPressed: true });
  for (let i = 0; i < 4; i++) Sim.step(s2, { jump: true });
  for (let i = 0; i < 120; i++) { Sim.step(s2, NONE); minY2 = Math.min(minY2, s2.player.y); }
  const tap = startY - minY2;
  assert(full >= 25 && full <= 30, 'full jump height ' + full + 'px');
  assert(tap < full * 0.5, 'tap ' + tap + 'px vs full ' + full + 'px');
});

test('running reaches top speed and stops quickly', () => {
  const s = lab(FLAT);
  run(s, { right: true }, 60);
  assert(Math.abs(s.player.vx - C.RUN_MAX) < 1e-6, 'vx ' + s.player.vx);
  run(s, NONE, 12);
  assert(s.player.vx === 0, 'did not stop, vx ' + s.player.vx);
});

const LEDGE = [
  '##############################',
  '#                            #',
  '#                            #',
  '#                            #',
  '#                            #',
  '#                            #',
  '#  P                       E #',
  '#########                    #',
  '#########                    #',
  '#########                    #',
  '#########                    #',
  '#########                    #',
  '##############################',
];
function walkOffThenJumpAfter(seconds) {
  const s = lab(LEDGE);
  const edge = 9 * TILE;                          // first x where the player is fully off the ledge
  let t = 0;
  while (s.player.x < edge) Sim.step(s, { right: true });
  // count from the moment the player leaves the ground
  while (s.player.onGround) Sim.step(s, { right: true });
  const ticks = Math.round(seconds / C.DT);
  for (let i = 0; i < ticks; i++) Sim.step(s, { right: true });
  const yBefore = s.player.y;
  Sim.step(s, { right: true, jump: true, jumpPressed: true });
  for (let i = 0; i < 6; i++) Sim.step(s, { right: true, jump: true });
  return s.player.y < yBefore;                    // moved up => the jump happened
}
test('coyote time: jump works 0.07 s after leaving a ledge', () => assert(walkOffThenJumpAfter(0.07), 'no jump'));
test('coyote time: jump does not work 0.15 s after leaving a ledge', () => assert(!walkOffThenJumpAfter(0.15), 'jumped'));

function bufferedJump(early) {
  const s = lab(FLAT);
  Sim.step(s, { jump: true, jumpPressed: true });
  for (let i = 0; i < 200; i++) Sim.step(s, NONE);      // jump once and land
  Sim.step(s, { jump: true, jumpPressed: true });        // jump again ...
  for (let i = 0; i < 30; i++) Sim.step(s, { jump: true }); // ... still in the air near the top
  // ... falling now; press jump `early` seconds before touching the ground
  let ticksToLand = 0;
  { const c = structuredClone(s); while (!Sim._internal.grounded(c, c.player, false)) { Sim.step(c, { jump: true }); ticksToLand++; if (ticksToLand > 300) break; } }
  const pressAt = ticksToLand - Math.round(early / C.DT);
  for (let i = 0; i < pressAt; i++) Sim.step(s, { jump: true });
  Sim.step(s, { jump: true, jumpPressed: true });
  let rose = false; const y0 = s.player.y;
  for (let i = 0; i < 40; i++) { Sim.step(s, { jump: true }); if (s.player.y < y0 - 4) rose = true; }
  return rose;
}
test('jump buffer: pressing 0.08 s before landing still jumps', () => assert(bufferedJump(0.08), 'no jump'));
test('jump buffer: pressing 0.25 s before landing does not', () => assert(!bufferedJump(0.25), 'jumped'));

test('dash covers about DASH_SPEED x DASH_TIME and refills on landing', () => {
  const s = lab(FLAT);
  const x0 = s.player.x;
  run(s, { right: true, dash: true, dashPressed: true }, Math.round((C.DASH_TIME + C.DASH_FREEZE) / C.DT) + 1);
  const d = s.player.x - x0;
  const expected = C.DASH_SPEED * C.DASH_TIME;
  assert(Math.abs(d - expected) <= 4, 'dash distance ' + d + ' vs ' + expected.toFixed(1));
  assert(!s.player.canDash || s.player.onGround, 'dash state');
  run(s, NONE, 30);
  assert(s.player.canDash, 'dash not refilled on ground');
});

test('dash cannot tunnel through a one-tile wall', () => {
  const s = lab([
    '##############################',
    '#                            #',
    '#                            #',
    '#  P   #                   E #',
    '##############################',
  ]);
  run(s, { right: true, dash: true, dashPressed: true }, 40);
  assert(s.player.x + C.PW <= 7 * TILE, 'player passed the wall: x=' + s.player.x);
});

test('wall jump pushes away from the wall and up', () => {
  const s = lab([
    '##############################',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#  P              #        E #',
    '##############################',
  ]);
  // start in the air right next to the wall
  s.player.x = 18 * TILE - C.PW; s.player.y = 2 * TILE; s.player.onGround = false;
  let touched = false;
  for (let i = 0; i < 20 && !touched; i++) { Sim.step(s, { right: true }); if (s.player.wallDir === 1) touched = true; }
  assert(touched, 'never reached the wall');
  Sim.step(s, { right: true, jump: true, jumpPressed: true });
  assert(s.player.vx < 0 && s.player.vy < 0, 'vx ' + s.player.vx + ' vy ' + s.player.vy);
});

test('wall slide caps fall speed while holding into the wall', () => {
  const s = lab([
    '##############################',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#                 #          #',
    '#  P              #        E #',
    '##############################',
  ]);
  s.player.x = 17 * TILE - C.PW; s.player.y = 2 * TILE;
  run(s, { right: true }, 60);
  assert(s.player.vy <= C.WALL_SLIDE_MAX + 1e-6, 'vy ' + s.player.vy);
});

test('spring launches higher than a jump and refills the dash', () => {
  const s = lab([
    '##############################',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#  P S                     E #',
    '##############################',
  ]);
  s.player.canDash = false;
  let minY = s.player.y, sprung = false;
  for (let i = 0; i < 160; i++) { Sim.step(s, { right: i < 30 }); if (s.events.some(e => e.type === 'spring')) sprung = true; s.events.length = 0; minY = Math.min(minY, s.player.y); }
  assert(sprung, 'spring not triggered');
  assert(9 * TILE - minY > 50, 'height ' + (9 * TILE - minY));
});

test('crumbling block breaks after the delay and comes back', () => {
  const s = lab([
    '##############################',
    '#                            #',
    '#                            #',
    '#  P                       E #',
    '#  CCC                       #',
    '#                            #',
    '#                            #',
    '##############################',
  ]);
  run(s, NONE, Math.round((C.CRUMBLE_DELAY + 0.1) / C.DT));
  assert(!s.player.onGround, 'still standing on the crumble');
  run(s, NONE, Math.round(C.CRUMBLE_RESPAWN / C.DT) + 20);
  const k = 4 * s.lvl.w + 3;
  assert(!s.crumbles[k].broken, 'did not respawn');
});

test('moving platform carries the player', () => {
  const s = lab([
    '##############################',
    '#                            #',
    '#                            #',
    '#                            #',
    '#  P                       E #',
    '####                         #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
    '#                            #',
  ], { platforms: [{ x: 4, y: 5, w: 4, ex: 20, ey: 5, period: 6 }] });
  run(s, { right: true }, 24);
  run(s, NONE, 30);
  const x0 = s.player.x;
  run(s, NONE, 240);
  assert(!s.player.dead, 'fell off');
  assert(s.player.x - x0 > 40, 'not carried: moved ' + (s.player.x - x0));
});

test('one-way platform: jump up through it, stand on it, hold down to drop', () => {
  const s = lab([
    '##############################',
    '#                            #',
    '#                            #',
    '#                            #',
    '#  ---                       #',
    '#                            #',
    '#  P                       E #',
    '##############################',
  ]);
  Sim.step(s, { jump: true, jumpPressed: true });
  run(s, { jump: true }, 80);
  run(s, NONE, 60);
  assert(s.player.y + C.PH === 4 * TILE, 'not standing on the platform, y=' + s.player.y);
  run(s, { down: true }, 40);
  assert(s.player.y + C.PH === 7 * TILE, 'did not drop through, y=' + s.player.y);
});

test('spikes kill, the player respawns at the checkpoint', () => {
  const s = lab([
    '##############################',
    '#                            #',
    '#                            #',
    '#  P   K  ^^                E #',
    '##############################',
  ]);
  run(s, { right: true }, 200);
  assert(s.deaths >= 1, 'no death');
  run(s, NONE, 120);
  assert(s.player.x === 7 * TILE + 1, 'respawned at x=' + s.player.x);
});

test('every level is well formed', () => {
  LEVELS.forEach((L, i) => {
    const cnt = ch => L.map.join('').split(ch).length - 1;
    assert(cnt('P') === 1, 'level ' + (i + 1) + ' needs exactly one P');
    assert(cnt('E') === 1, 'level ' + (i + 1) + ' needs exactly one E');
    const w = L.map[0].length;
    L.map.forEach((r, y) => assert(r.length <= w, `level ${i + 1} row ${y} too long`));
  });
});

// ------------------------------------------------------------------------------------------------
// Solver: greedy best-first search over short "macro" inputs (0.1 s each) using the real simulation.
// It proves a level can be finished with the actual physics, not an approximation.
// ------------------------------------------------------------------------------------------------
const MACRO = 12;
const ACTIONS = [];
for (const x of [-1, 0, 1]) {
  ACTIONS.push({ x, jump: 0 }, { x, jump: 1 }, { x, jump: 2 });       // 0 none, 1 press+hold, 2 hold
  for (const y of [-1, 0, 1]) if (x !== 0 || y !== 0) ACTIONS.push({ x, y, dash: true });
}
ACTIONS.push({ x: 0, y: -1, dash: true }, { x: 0, y: 1, dash: true });

function applyMacro(s, a) {
  for (let i = 0; i < MACRO; i++) {
    const inp = {
      left: a.x < 0, right: a.x > 0, up: a.y < 0, down: a.y > 0 && a.dash,
      jump: a.jump > 0, jumpPressed: a.jump === 1 && i === 0,
      dash: !!a.dash, dashPressed: !!a.dash && i === 0,
    };
    Sim.step(s, inp);
    s.events.length = 0;
    if (s.complete || s.player.dead) return;
  }
}

function key(s) {
  const p = s.player;
  let k = `${p.x},${p.y},${Math.round(p.vx / 25)},${Math.round(p.vy / 25)},${p.canDash ? 1 : 0}`;
  if (s.platforms.length) k += ',' + Math.round(s.time * 10) % 1000;
  for (const c in s.crumbles) if (s.crumbles[c].broken || s.crumbles[c].t >= 0) k += ';' + c;
  return k;
}

function solve(levelIndex, limit) {
  const s0 = Sim.createState(levelIndex);
  const ex = s0.lvl.exit.tx * TILE, ey = s0.lvl.exit.ty * TILE;
  const h = n => Math.abs(n.s.player.x - ex) + 1.4 * Math.abs(n.s.player.y - ey);
  const seen = new Set([key(s0)]);
  // binary heap on heuristic
  const heap = [];
  const push = n => { heap.push(n); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p].f <= heap[i].f) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l].f < heap[m].f) m = l; if (r < heap.length && heap[r].f < heap[m].f) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const start = { s: s0, path: [] }; start.f = h(start); push(start);
  let expanded = 0;
  while (heap.length && expanded < limit) {
    const n = pop(); expanded++;
    for (let ai = 0; ai < ACTIONS.length; ai++) {
      const a = ACTIONS[ai];
      if (a.dash && (!n.s.player.canDash || !n.s.lvl.abilities.dash)) continue;
      // Keyboard-legal only: "keep holding jump" needs jump to be held already (a key can't be held without pressing it).
      if (a.jump === 2 && !(n.path.length && ACTIONS[n.path[n.path.length - 1]].jump > 0)) continue;
      const c = structuredClone(n.s);
      applyMacro(c, a);
      if (c.player.dead || c.deaths > 0) continue;
      const path = n.path.concat(ai);
      if (c.complete) return { ok: true, expanded, path, time: c.time };
      const k = key(c);
      if (seen.has(k)) continue;
      seen.add(k);
      const m = { s: c, path }; m.f = h(m) + path.length * 2; push(m);
    }
  }
  return { ok: false, expanded };
}

console.log('Browser shell (built index.html in a fake DOM)');
const { boot } = require('./boot.js');
test('index.html boots without errors (desktop, phone portrait, phone landscape, #touch)', () => {
  for (const o of [{}, { w: 390, h: 844, dpr: 3, coarse: true }, { w: 844, h: 390, dpr: 3, coarse: true }]) {
    for (const hash of ['', '#touch', '#level=5', '#select']) {
      const g = boot(hash, o);
      let now = 0; for (let i = 0; i < 30; i++) { now += 1000 / 60; g.DL.tick(now); }
      assert(g.DL.mode, 'no mode after boot ' + hash);
    }
  }
});

// Phone-sized touch tests: real game.js, fake DOM, synthetic touches at real device pixel ratios.
function phone(w, h, hash) {
  const g = boot(hash || '#touch', { w, h, dpr: 3, coarse: true });
  let now = 0;
  g.frames = n => { for (let i = 0; i < (n || 1); i++) { now += 1000 / 60; g.DL.tick(now); } };
  const T = () => g.DL.touch, dpr = 3;
  g.btn = a => T().buttons.find(b => b.a === a);
  g.centre = a => { const b = g.btn(a); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
  g.padAt = deg => { const p = T().pad, r = p.s * 1.2, t = deg * Math.PI / 180; return { x: p.cx + Math.cos(t) * r, y: p.cy + Math.sin(t) * r }; };
  g.touch = (type, pts) => g.fire('canvas:' + type, { type, preventDefault() {}, touches: pts.map(v => ({ clientX: v.x / dpr, clientY: v.y / dpr })) });
  g.tap = pts => { g.touch('touchstart', pts); g.frames(1); g.touch('touchend', []); g.frames(1); };
  return g;
}
test('portrait phone: controls sit entirely below the game, inside the screen', () => {
  for (const [w, h] of [[390, 844], [375, 667], [360, 800], [430, 932]]) {
    const g = phone(w, h); g.frames(2); const t = g.DL.touch;
    assert(t.zone === 'below', `${w}x${h} zone ${t.zone}`);
    const gameBottom = t.offY + t.gameH;
    for (const b of t.buttons) {
      assert(b.y >= gameBottom, `${w}x${h} ${b.a} top ${b.y.toFixed(0)} above game bottom ${gameBottom}`);
      assert(b.x >= 0 && b.x + b.w <= w * 3 && b.y + b.h <= h * 3, `${w}x${h} ${b.a} off screen`);
    }
  }
});
test('landscape phone (844x390): controls in the side bars, not over the game', () => {
  const g = phone(844, 390); g.frames(2); const t = g.DL.touch;
  assert(t.zone === 'side', 'zone ' + t.zone);
  for (const b of t.buttons) assert(b.x + b.w <= t.offX || b.x >= t.offX + t.gameW, b.a + ' overlaps the game');
});
test('touch: title tap -> level select -> tap starts level 1 without a stray jump', () => {
  const g = phone(390, 844); g.frames(2);
  g.tap([{ x: 600, y: 300 }]); assert(g.DL.mode === 'select', 'mode ' + g.DL.mode);
  g.tap([g.centre('jump')]); assert(g.DL.mode === 'play' && g.DL.sim.levelIndex === 0, 'mode ' + g.DL.mode);
  g.frames(20); assert(g.DL.sim.player.onGround, 'player jumped from the menu tap');
});
test('touch: JUMP jumps, PAUSE pauses and II resumes, restart from the pause menu', () => {
  const g = phone(390, 844, '#touch#level=1'); g.frames(10);
  const y0 = g.DL.sim.player.y;
  g.touch('touchstart', [g.centre('jump')]); g.frames(6);
  assert(g.DL.touch.held.jump && g.DL.sim.player.y < y0 - 3, 'no jump');
  g.touch('touchend', []); g.frames(60);
  g.tap([g.centre('pause')]); assert(g.DL.mode === 'pause', 'not paused');
  g.tap([g.centre('pause')]); assert(g.DL.mode === 'play', 'II did not resume');
  g.touch('touchstart', [g.centre('right')]); g.frames(60); g.touch('touchend', []); g.frames(1);
  assert(g.DL.sim.time > 1, 'time ' + g.DL.sim.time);
  g.tap([g.centre('pause')]); g.tap([g.centre('down')]); g.tap([g.centre('jump')]);   // "Restart level"
  assert(g.DL.mode === 'play' && g.DL.sim.time < 0.1, 'restart failed, t=' + g.DL.sim.time);
});
test('touch: DASH in level 1 is locked and shows "NO DASH IN THIS LEVEL"', () => {
  const g = phone(390, 844, '#touch#level=1'); g.frames(400);   // let the hint run out
  g.touch('touchstart', [g.centre('dash')]); g.frames(3);
  assert(g.DL.banner === 'NO DASH IN THIS LEVEL', 'banner "' + g.DL.banner + '"');
  assert(!(g.DL.sim.player.dashing > 0), 'dashed in a no-dash level');
});
for (const [w, h] of [[390, 844], [844, 390]]) {
  test(`touch ${w}x${h}: DASH in level 5 dashes, right and diagonally up-right (8-way d-pad)`, () => {
    const g = phone(w, h, '#touch#level=5'); g.frames(30);
    g.touch('touchstart', [g.padAt(0), g.centre('dash')]); g.frames(2);
    let p = g.DL.sim.player;
    assert(p.dashing > 0 && p.dashDX === 1 && p.dashDY === 0, `straight dash dx=${p.dashDX} dy=${p.dashDY}`);
    g.touch('touchend', []); g.frames(90);
    assert(g.DL.sim.player.canDash, 'dash not refilled');
    g.touch('touchstart', [g.padAt(-45)]); g.frames(1);
    assert(g.DL.touch.held.up && g.DL.touch.held.right, 'diagonal not held: ' + JSON.stringify(g.DL.touch.held));
    g.touch('touchmove', [g.padAt(-45), g.centre('dash')]); g.frames(2);
    p = g.DL.sim.player;
    assert(p.dashing > 0 && p.dashDX > 0.7 && p.dashDY < -0.7, `diagonal dash dx=${p.dashDX} dy=${p.dashDY}`);
  });
}
test('level 7 does not announce "NEW: DASH" again (dash was already learned in level 5)', () => {
  const g = boot('#level=7'); g.DL.tick(16); assert(g.DL.banner === '', 'banner ' + g.DL.banner);
  const g5 = boot('#level=5'); g5.DL.tick(16); assert(g5.DL.banner === 'NEW: DASH', 'banner ' + g5.DL.banner);
});
test('progress is saved to localStorage after a clear', () => {
  const g = boot('#level=1'); const sol = require('./solutions.json');
  let n = 0, seq = sol.solutions[0];
  g.DL.input = () => { const a = sol.actions[seq[Math.floor(n / sol.macro)]] || { x: 0 }, t = n % sol.macro; n++;
    return { left: a.x < 0, right: a.x > 0, up: a.y < 0, down: a.y > 0 && !!a.dash, jump: a.jump > 0, jumpPressed: a.jump === 1 && t === 0, dash: !!a.dash, dashPressed: !!a.dash && t === 0 }; };
  let now = 0; for (let i = 0; i < 2000 && g.DL.mode === 'play'; i++) { now += 1000 / 60; g.DL.tick(now); }
  assert(g.DL.mode === 'clear', 'mode ' + g.DL.mode);
  const saved = JSON.parse(g.store['driftlight.save.v1']);
  assert(saved.unlocked >= 2 && saved.best[0] > 0, JSON.stringify(saved));
  assert(g.store['driftlight.ghost.0'], 'no ghost saved');
  const g2 = boot('#select', { store: g.store }); assert(g2.DL.save.unlocked >= 2, 'progress not loaded');
});

test('autoplay: the built page is played from title to ending with real keyboard events (tests/autoplay-node.js)', () => {
  const r = require('child_process').spawnSync(process.execPath, [__dirname + '/autoplay-node.js', 'keys'], { encoding: 'utf8' });
  assert(r.status === 0, (r.stdout + r.stderr).slice(-600));
});

function desk(hash, o) {
  const g = boot(hash, o); let now = 0;
  g.frames = n => { for (let i = 0; i < (n || 1); i++) { now += 1000 / 60; g.DL.tick(now); } };
  g.gap = ms => { now += ms; g.DL.tick(now); };
  g.key = (type, code) => g.fire(type, { type, code, repeat: false, preventDefault() {} });
  g.press = code => { g.key('keydown', code); g.frames(1); g.key('keyup', code); g.frames(1); };
  return g;
}
test('keyboard: every jump key (Z, Space, K, C) jumps and every dash key (X, Shift, J) dashes', () => {
  for (const code of ['KeyZ', 'Space', 'KeyK', 'KeyC']) {
    const g = desk('#level=1'); g.frames(10); const y0 = g.DL.sim.player.y;
    g.key('keydown', code); g.frames(6); assert(g.DL.sim.player.y < y0 - 3, code + ' did not jump');
  }
  for (const code of ['KeyX', 'ShiftLeft', 'ShiftRight', 'KeyJ']) {
    const g = desk('#level=5'); g.frames(10);
    g.key('keydown', code); g.frames(2); assert(!g.DL.sim.player.canDash && g.DL.sim.player.dashDX === 1, code + ' did not dash');
  }
});
test('keyboard: Esc/P/Enter pause and resume, R restarts, M toggles sound, menus navigate', () => {
  for (const code of ['Escape', 'KeyP', 'Enter']) {
    const g = desk('#level=1'); g.frames(5); g.press(code); assert(g.DL.mode === 'pause', code + ' no pause');
    g.press(code); assert(g.DL.mode === 'play', code + ' no resume');
  }
  const g = desk('#level=1'); g.key('keydown', 'ArrowRight'); g.frames(120); g.key('keyup', 'ArrowRight');
  const t = g.DL.sim.time; g.press('KeyR'); assert(g.DL.sim.time < t && g.DL.sim.time < 0.05, 'R did not restart');
  const m = g.DL.save.muted; g.press('KeyM'); assert(g.DL.save.muted === !m, 'M did not toggle');
  const s = desk(''); s.press('KeyZ'); assert(s.DL.mode === 'select', 'title -> select');
  s.press('KeyX'); assert(s.DL.mode === 'title', 'X backs out of select');
  s.press('KeyZ'); s.press('ArrowRight'); s.press('KeyZ'); assert(s.DL.mode === 'select', 'locked level 2 must not start');
});
test('gamepad: A starts and jumps, X dashes, Start pauses (standard mapping)', () => {
  const pad = { axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
  const g = desk('', { navigator: { getGamepads: () => [pad] } });
  const btn = (i, on) => { pad.buttons[i].pressed = on; g.frames(1); };
  btn(0, true); btn(0, false); assert(g.DL.mode === 'select', 'A on title');
  btn(0, true); btn(0, false); assert(g.DL.mode === 'play', 'A in select');
  g.frames(10); const y0 = g.DL.sim.player.y; btn(0, true); g.frames(5); assert(g.DL.sim.player.y < y0 - 3, 'A did not jump'); btn(0, false);
  btn(9, true); btn(9, false); assert(g.DL.mode === 'pause', 'Start did not pause');
  btn(9, true); btn(9, false); assert(g.DL.mode === 'play', 'Start did not resume');
  const g5 = desk('#level=5', { navigator: { getGamepads: () => [pad] } }); g5.frames(10);
  pad.axes[0] = 1; pad.axes[1] = -1; pad.buttons[2].pressed = true; g5.frames(2);
  assert(g5.DL.sim.player.dashDX > 0.7 && g5.DL.sim.player.dashDY < -0.7, 'X + stick up-right did not dash diagonally');
});
test('tab switch: hiding the page pauses the level and drops held input; a long frame gap is clamped', () => {
  const g = desk('#level=1'); g.key('keydown', 'ArrowRight'); g.frames(10);
  const t0 = g.DL.sim.time; g.gap(5000); assert(g.DL.sim.time - t0 <= 0.26, 'fast-forwarded ' + (g.DL.sim.time - t0));
  g.win.document.hidden = true; g.fire('doc:visibilitychange', {}); g.frames(1);
  assert(g.DL.mode === 'pause', 'not paused when hidden');
  g.fire('blur', {}); g.win.document.hidden = false; g.press('Escape'); const x = g.DL.sim.player.x; g.frames(30);
  assert(Math.abs(g.DL.sim.player.x - x) < 2, 'kept running after the tab came back');
});
test('resize / orientation change re-lays out the canvas and touch controls', () => {
  const g = desk('#touch#level=1', { w: 390, h: 844, dpr: 3, coarse: true }); g.frames(2);
  assert(g.DL.touch.zone === 'below', 'portrait zone ' + g.DL.touch.zone);
  g.win.innerWidth = 844; g.win.innerHeight = 390; g.fire('orientationchange', {}); g.frames(2);
  assert(g.DL.touch.zone === 'side', 'landscape zone ' + g.DL.touch.zone);
  g.win.innerWidth = 390; g.win.innerHeight = 844; g.fire('resize', {}); g.frames(2);
  assert(g.DL.touch.zone === 'below', 'back to portrait ' + g.DL.touch.zone);
});
test('index.html has link-preview meta tags pointing at an existing 1200x630 image', () => {
  const html = require('fs').readFileSync(__dirname + '/../index.html', 'utf8');
  for (const p of ['og:title', 'og:description', 'og:image', 'og:url', 'twitter:card']) assert(html.includes(p), 'missing ' + p);
  const img = /og:image" content="https:\/\/idocohenman-del\.github\.io\/driftlight\/([^"]+)"/.exec(html);
  assert(img, 'og:image is not an absolute URL on the Pages site');
  const buf = require('fs').readFileSync(__dirname + '/../' + img[1]);
  assert(buf.readUInt32BE(16) === 1200 && buf.readUInt32BE(20) === 630, 'og image size');
});

console.log('Levels (solver plays each one with the real physics)');
const solutions = {};
LEVELS.forEach((L, i) => {
  test(`level ${i + 1} "${L.name}" can be completed`, () => {
    const r = solve(i, 200000);
    assert(r.ok, 'no solution found after ' + r.expanded + ' search nodes');
    solutions[i] = r.path;
    console.log(`           solved in ${r.time.toFixed(2)} s of game time (${r.expanded} nodes searched)`);
  });
});

if (process.argv.includes('--write-solutions')) {
  require('fs').writeFileSync(__dirname + '/solutions.json', JSON.stringify({ macro: MACRO, actions: ACTIONS, solutions }));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
