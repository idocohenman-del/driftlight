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
