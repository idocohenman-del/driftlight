// Replays the solver's solutions and counts which mechanics each level actually needed.
const Sim = require('../src/sim.js');
const { macro, actions, solutions } = require('./solutions.json');
for (const i of Object.keys(solutions)) {
  const s = Sim.createState(+i); const used = {};
  for (const ai of solutions[i]) {
    const a = actions[ai];
    for (let t = 0; t < macro; t++) {
      Sim.step(s, { left: a.x < 0, right: a.x > 0, up: a.y < 0, down: a.y > 0 && a.dash, jump: a.jump > 0,
        jumpPressed: a.jump === 1 && t === 0, dash: !!a.dash, dashPressed: !!a.dash && t === 0 });
      for (const e of s.events) used[e.type] = (used[e.type] || 0) + 1;
      s.events.length = 0;
    }
  }
  console.log(`L${+i + 1} ${Sim.LEVELS[i].name.padEnd(20)} complete=${s.complete}`, JSON.stringify(used));
}
