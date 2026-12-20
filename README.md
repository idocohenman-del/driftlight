# Driftlight

A 2D precision platformer built from scratch in vanilla JavaScript and HTML5 Canvas. The whole game is one self-contained `index.html` (~65 KB): no engine, no libraries, no image or sound files. The art is drawn in code and the sound effects are synthesized with WebAudio.

Most of the work went into the **mechanics and game feel**: the controls are built the way modern platformers build them, and an automated solver proves every level can be beaten with the real physics.

[![Driftlight: play it in your browser](docs/og.png)](https://idocohenman-del.github.io/driftlight/)

| | |
|---|---|
| ![Dashing through level 9](docs/level9.png) | ![The first dash, level 5](docs/dash.png) |
| ![Springs, level 6](docs/springs.png) | ![Moving platforms, level 8](docs/platforms.png) |

*Real frames from the game: `tools/capture.py` replays the solver's inputs and freezes the game mid-move.*

## Play

Open `index.html` in any modern browser. Nothing to install.

| Action | Keyboard | Gamepad |
|---|---|---|
| Move | Arrows / WASD | Left stick / D-pad |
| Jump (hold for higher) | Z, Space, K | A |
| Dash (8 directions) | X, Shift, J | X / B / RB / RT |
| Drop through thin platforms | Down | Down |
| Pause | Esc, P, Enter | Start |
| Restart level | R | Select |
| Sound on / off | M | |

On phones and tablets, on-screen controls appear as soon as you touch the screen: a d-pad bottom-left, JUMP and DASH bottom-right, and pause at the top.

Deep links for testing: `index.html#level=4` starts a level directly, `#select` opens level select.

## Mechanics

All tuning lives in one `C` block at the top of `src/sim.js` (units: pixels and seconds).

| Mechanic | How it works | Value |
|---|---|---|
| Fixed timestep | Physics always runs at 120 steps/s; rendering interpolates between steps | `DT = 1/120` |
| Run curves | Separate ground/air acceleration and deceleration, slower bleed-off of extra speed in the air | 1000 / 1400 / 700 / 520 px/s² |
| Variable jump height | Releasing jump while rising multiplies upward speed | `JUMP_CUT = 0.45` |
| Apex hang | Gravity halves near the top of a held jump | `|vy| < 35`, `×0.5` |
| Coyote time | You can still jump after walking off a ledge | 0.12 s |
| Jump buffering | A jump pressed just before landing still happens | 0.15 s |
| Wall slide | Capped fall speed while pressing into a wall | 45 px/s |
| Wall jump | Kick away and up, with brief reduced steering; works up to 2 px from a wall | 125 / 205 px/s, 0.14 s |
| Dash | 8-direction burst, refilled on landing or by springs, with a short hit-stop | 245 px/s for 0.14 s |
| Dash jump | Jumping during a ground dash cancels it into a fast jump | |
| One-way platforms | Jump up through them, stand on them, hold down to drop | |
| Moving platforms | Eased back-and-forth paths that carry the player | |
| Springs | Launch higher than a jump and refill the dash | 335 px/s |
| Crumbling blocks | Break 0.6 s after you land, re-form 2.4 s later (never inside the player) | |
| Spikes, checkpoints | Instant respawn at the last checkpoint after a short hit-stop | |
| Collision | Integer positions with sub-pixel remainders, resolved one pixel at a time, so nothing can tunnel through a wall even at dash speed | |

Abilities unlock as you progress: levels 1–3 teach running and jumping only, level 4 introduces the wall jump, and level 5 introduces the dash. *Spring Season* and *Along for the Ride* switch the dash off again, so you have to use the springs and the moving platforms (which share a synchronised 4-second cycle).

## Game feel

Squash and stretch on jumps and landings, dust and dash-trail particles, a death burst with screen shake, hit-stop on dash and death, a camera that leads in the direction you run and stays inside the level, an ability-colored crown (blue = dash ready, pink = used), blinking eyes, and parallax mountains with drifting lights.

## Content

9 handcrafted levels, each teaching one idea before combining them: *First Light*, *Hold to Soar*, *Leap of Faith*, *Wall Talk*, *Burst*, *Spring Season*, *Crumbling Ground*, *Along for the Ride* and the scrolling finale *Driftlight*, which has a checkpoint. There's a title screen, level select with unlocks, a pause menu, a per-level timer and death counter, gems to collect, best times saved in the browser, and an end screen. Every level has gold and silver medal times, set from the solver's finish times with room for humans; your best medal shows in level select. A faint ghost replays your personal best on every retry, so you race your own record.

## Architecture

```mermaid
flowchart LR
  subgraph sim.js [sim.js: pure game logic]
    T[Tuning constants] --> S[step at 120 Hz]
    L[Level maps] --> P[parseLevel]
    P --> St[State]
    S --> St
    S --> E[Events: jump, land, dash, death...]
  end
  subgraph game.js [game.js: browser shell]
    I[Keyboard + gamepad input] --> Loop[Fixed-timestep loop]
    Loop --> S
    E --> FX[Particles, shake, squash, sound]
    St --> R[Canvas renderer 320x180]
    R --> Up[Integer scaling to screen]
    UI[Menus, HUD, saves]
  end
  subgraph tests [tests/test.js: Node]
    MT[Mechanic tests] --> S
    SV[Level solver] --> S
  end
```

- **`src/sim.js`** has no canvas or DOM. It takes inputs and advances the world one step at a time, emitting events for effects and sound. Because it is pure, the browser and the tests run exactly the same code.
- **`src/game.js`** reads the simulation and draws it, queues key presses so a very short tap is never lost, and handles menus, audio and saving.
- **`build.py`** inlines both scripts into `template.html` to produce the single-file `index.html`.

## Tests

```bash
node tests/test.js
```

The suite measures the real physics against the tuning values: jump height, tap vs. full jump, top speed and stopping, the coyote time window (works at 0.07 s, not at 0.15 s), the jump buffer window, dash distance, no tunnelling through a one-tile wall, wall jump direction, wall slide cap, springs, crumbling and re-forming blocks, being carried by a moving platform, one-way platforms, spikes and checkpoint respawn, and level validity.

It then runs a **search-based solver** (greedy best-first search over 0.1 s input chunks) that plays every level through the real simulation, using only the abilities that level allows, and must reach the exit.

```
Mechanics
  [ PASS ] full jump reaches about 3.2 tiles; a tapped jump is much lower
  [ PASS ] coyote time: jump works 0.07 s after leaving a ledge
  [ PASS ] coyote time: jump does not work 0.15 s after leaving a ledge
  [ PASS ] dash cannot tunnel through a one-tile wall
  ...
Levels (solver plays each one with the real physics)
  [ PASS ] level 1 "First Light" can be completed
  ...
  [ PASS ] level 9 "Driftlight" can be completed

25 passed, 0 failed
```

`node tests/mechanics_used.js` replays the solutions and reports which mechanics each level needed. For example, *Wall Talk* takes 10 wall jumps.

## Build

```bash
python3 build.py      # writes index.html from template.html + src/
```

## Author

**Ido Cohen**, B.Sc. Computer Science, College of Law and Business (CLB) · [GitHub](https://github.com/idocohenman-del) · [LinkedIn](https://linkedin.com/in/ido-cohen220)

## License

MIT
