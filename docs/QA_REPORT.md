# Driftlight QA report (21 Dec 2026)

Scope: the live page at https://idocohenman-del.github.io/driftlight/. Every level was played to the end in the real page. Touch controls were tested at phone sizes. Every non-core feature was checked (menus, saving, audio, gamepad, resize, link preview).

## Critical bug found first

**Commit 4962c76 (8-way d-pad) made the live game show only a black screen.** `resize()` ran at startup and called `layoutTouch()`. That function wrote `PAD`, but `PAD` was declared further down with `let`. The result was `ReferenceError: Cannot access 'PAD' before initialization`, so the game never started on any device.
Fixed in **cb028b4**: the declaration now comes before the first `resize()`. A new boot smoke test (`tests/boot.js`) runs the built `index.html` in a fake DOM at desktop and phone sizes, so `node tests/test.js` now fails on a startup crash like this.

## 1. Every level played in the real shipped page

Tool: `tests/autoplay.html` (served by Pages). It loads the real `../index.html` in a same-origin frame and plays one continuous run: title screen, then level select, then levels 1 to 9, then the ending screen. It uses the solver's recorded inputs (`tests/solutions.json`) and was run in the cloud browser against the live site in two modes:

- `?mode=keys`: every input is a real `keydown`/`keyup` event, handled by the game's own keyboard code. The page is ticked once per 120 Hz simulation step. Menus are advanced with Enter.
- `?mode=hook`: inputs go through `window.__driftlight.input`, and the page runs on its own `requestAnimationFrame` loop in real time (38 s of wall time).

Both live runs: **PASS, 9/9 levels cleared, ending screen reached, 0 deaths.**

| # | Level | Cleared | Time | Deaths | Gems | Screenshot |
|---|-------|---------|------|--------|------|------------|
| 1 | First Light | yes | 3.34 s | 0 | 1/3 | `docs/qa/level1-clear.png` |
| 2 | Hold to Soar | yes | 3.50 s | 0 | 3/3 | `docs/qa/level2-clear.png` |
| 3 | Leap of Faith | yes | 3.11 s | 0 | 1/3 | `docs/qa/level3-clear.png` |
| 4 | Wall Talk | yes | 4.95 s | 0 | 1/2 | `docs/qa/level4-clear.png` |
| 5 | Burst | yes | 3.03 s | 0 | 0/2 | `docs/qa/level5-clear.png` |
| 6 | Spring Season | yes | 4.30 s | 0 | 0/2 | `docs/qa/level6-clear.png` |
| 7 | Crumbling Ground | yes | 1.82 s | 0 | 1/2 | `docs/qa/level7-clear.png` |
| 8 | Along for the Ride | yes | 3.52 s | 0 | 1/2 | `docs/qa/level8-clear.png` |
| 9 | Driftlight | yes | 4.57 s | 0 | 1/3 | `docs/qa/level9-clear.png` |
| - | Ending ("You reached the light", sum of best times 00:32.14, gems 9/22) | yes | | | | `docs/qa/ending.png` |

- The `docs/qa/*.png` files come from the same harness run in headless Chrome against the local build. They match the cloud-browser run exactly, frame for frame, because the game is deterministic.
- The solver plays for the exit, not for gems. These times don't measure difficulty for a human: the medal targets are about 2x them.
- Solver change: it now uses **keyboard-legal inputs only**. Before, it sometimes "kept holding jump" without ever pressing it, which a real key can't do. With the old inputs, the keyboard-driven run fell into the pit in level 2.
- `solutions.json` was regenerated. Every level is still solvable, and no level layout or physics value changed.
- The node version of the full keyboard run (`tests/autoplay-node.js`) is now part of `node tests/test.js`.

## 2. Touch / mobile (cloud browser, `tests/touchcheck.html`, real `TouchEvent`s)

The page loads the real game in a phone-sized frame with `#touch` and sends `Touch`/`TouchEvent` objects to the button centres and to diagonal d-pad points. Results on the live site: **390x844 portrait 19/19 pass, 844x390 landscape 19/19 pass.**

| Check | Result |
|---|---|
| Portrait: every control is below the game, none covers it | ✓ (zone `below`) |
| Landscape 844x390: controls in the side bars, not over the game | ✓ (zone `side`) |
| JUMP jumps | ✓ |
| Level 1 DASH: locked look + "NO DASH IN THIS LEVEL" banner, no dash | ✓ |
| Level 5 DASH + RIGHT dashes (1, 0) | ✓ |
| d-pad between UP and RIGHT holds both | ✓ |
| Level 5 DASH + UP-RIGHT dashes (0.707, -0.707) | ✓ |
| II pauses, II again resumes | ✓ (II used to be hidden and dead in the pause menu: fixed) |
| Pause menu: Restart level, Sound toggle | ✓ |
| Title tap opens level select, DASH backs out, tap starts a level | ✓ |
| The tap that starts a level doesn't make the player jump | ✓ (was a bug: fixed) |

The same checks also run in node at real phone pixel ratios (dpr 3: 390x844, 375x667, 360x800, 430x932, 844x390).

## 3. Non-core functions

| Function | Result |
|---|---|
| Title screen | ✓. On touch it now says "Tap to start" and lists the on-screen buttons. |
| Level select, locked levels, unlock after a clear | ✓. A locked level can't be started. |
| Progress saved (`driftlight.save.v1`: best, gems, deaths, unlocked, muted) and reloaded | ✓. Tested in node, and in the browser: the second page load continued from level 9. |
| Best-time ghost (`driftlight.ghost.N`) | ✓ saved on a new best |
| Clear screen: time, best, new best, deaths, medal, gems | ✓ (see screenshots) |
| Pause menu: Resume / Restart / Level select / Sound / Quit | ✓ |
| Restart (R, gamepad Back, pause menu) | ✓ |
| Mute (M, pause-menu Sound) | ✓ toggles and is saved. **Fixed:** WebAudio is now created and resumed inside the key or touch handler itself, because iOS Safari stays silent otherwise. |
| Keyboard: jump Z / Space / K / C, dash X / ShiftL / ShiftR / J, pause Esc / P / Enter | ✓ every key tested |
| Gamepad (standard mapping) | ✓. A = jump/confirm, X / B / RB / RT = dash (B = back in menus), Start = pause, Back = restart, stick or d-pad = move. Tested with a stubbed `navigator.getGamepads`, including a diagonal stick dash. |
| Level hints | ✓. On touch, levels 1 and 5 now name the on-screen buttons instead of keys. |
| Unlock banners | **Bug fixed:** level 7 used to say "NEW: DASH" again because it only compared with level 6, which has no dash. It now compares with every earlier level, and only level 5 announces dash. |
| Ending screen | ✓. "You reached the light", sum of best times, gems, "Thanks for playing!". There is no separate credits screen. |
| Window resize / orientation change | ✓. **Added** a second measurement 250 ms after `orientationchange`, because iOS reports the old size at first. |
| Tab switch | ✓. dt is clamped to 0.25 s. **Fixed:** hiding the tab now pauses the level and releases held touches. Before, a thumb on the d-pad during an app switch kept the player running. |
| Hit-stop input | **Fixed:** a jump or dash pressed during the 30 ms dash freeze or the death freeze used to be dropped. It now carries over to the next step. |
| Menu key leaking into gameplay | **Fixed:** the Z/JUMP press that starts a level or picks "Resume" also made the player jump. |
| Canvas on iOS | **Added** `touch-action: none`, no text selection, no long-press callout, no tap highlight |
| Link preview (og:title / description / image / url, twitter card) | ✓. `docs/og.png` is 1200x630 and loads on the live site. |

## Commits

- `cb028b4`: startup crash fix + boot smoke test
- `f44ec6b`: shell fixes (stray jump, hit-stop presses, level 7 banner, iOS audio, tab hide, orientation, DASH/JUMP win over the d-pad zone, II resumes, touch prompts, canvas CSS)
- `eb448b7`: QA harness (autoplay page + node runner, touch-check page, new node tests, keyboard-legal solver)
- the commit containing this report: touch-aware title controls line, more node tests (keys, gamepad, tab switch, resize, meta tags), screenshots

## Left for Ido to try by hand on a real phone

1. **Sound on iPhone:** open the pause menu, choose Sound: on, then tap again. Check that you hear the menu blip. The hardware silent switch also mutes WebAudio on iPhones.
2. **Landscape on bigger phones:** on many common sizes (for example 932x430, 915x412, 800x360, 667x375) the layout falls back to the `overlay` zone. There, the buttons are semi-transparent and sit over the bottom corners of the game.
   - Only 844x390 and 896x414 get real side bars.
   - On 844x390 the side-bar d-pad arrows are small (about 31 CSS px), although the d-pad's round touch zone is about 120 px across.
   - Portrait is the recommended way to play. Tell me if landscape feels cramped and the game can be scaled down one step to make room for side bars.
3. **Dash on a real phone:**
   - Level 5 "Burst" is the first level with dash.
   - In levels 1–4, 6 and 8 the button shows a strike line, and tapping it shows "NO DASH IN THIS LEVEL".
   - For a diagonal dash, put your thumb between two arrows of the d-pad, then press DASH.
4. **Real multi-touch:** hold RIGHT with one thumb and press JUMP and DASH with the other. Synthetic events can't fully reproduce the timing of real fingers.
5. **Deep links** such as `#level=7` unlock that level, and the unlock is saved after the next clear. That's handy for sharing a level, but it lets a player skip ahead.

## How to re-run

- `node tests/test.js`: mechanics, boot, touch layout and routing, keyboard and gamepad, save, tab switch, resize, meta tags, the full keyboard playthrough, and the solver.
- `node tests/autoplay-node.js keys|hook`: the full run in node.
- Live: `https://idocohenman-del.github.io/driftlight/tests/autoplay.html?mode=keys` (or `?mode=hook`), and `.../tests/touchcheck.html?w=390&h=844` (or `?w=844&h=390`). Note: autoplay clears this browser's Driftlight save before it starts (add `&keep` to keep it).
