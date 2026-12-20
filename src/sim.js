// Driftlight - simulation core.
// Pure game logic: no canvas, no DOM, no timers. The browser and the Node tests both run this
// exact code, which is what lets the tests prove the mechanics and the levels.
//
// Positions are whole pixels with a sub-pixel remainder (the "Celeste" approach). Movement is
// resolved one pixel at a time, so even the dash can never tunnel through a one-tile wall.
(function (root) {
  'use strict';

  const TILE = 8;

  // ---------------------------------------------------------------------------------------------
  // Tuning. Every number that shapes the feel of the game lives here. Units: pixels and seconds.
  // ---------------------------------------------------------------------------------------------
  const C = {
    DT: 1 / 120,             // fixed simulation step (120 Hz)
    PW: 6, PH: 7,            // player hitbox

    RUN_MAX: 90,             // top running speed
    GROUND_ACCEL: 1000,      // speeding up on the ground
    GROUND_DECEL: 1400,      // stopping / turning on the ground
    AIR_ACCEL: 700,          // air control
    AIR_DECEL: 520,
    OVERSPEED_DECEL: 260,    // how slowly extra speed (dash, wall jump) bleeds off in the air

    GRAVITY: 900,
    FALL_MAX: 230,
    JUMP_VEL: 215,           // ~3.2 tiles with the jump held
    JUMP_CUT: 0.45,          // releasing jump early multiplies upward speed by this: short hops
    APEX_THRESHOLD: 35,      // near the top of a jump (|vy| below this) ...
    APEX_GRAVITY_MULT: 0.5,  // ... gravity is halved while jump is held: a little "hang time"
    COYOTE: 0.12,            // you may still jump this long after walking off a ledge
    JUMP_BUFFER: 0.15,       // a jump pressed this long before landing still happens

    WALL_SLIDE_MAX: 45,      // fall speed while pressing into a wall
    WALL_JUMP_VX: 125,
    WALL_JUMP_VY: 205,
    WALL_JUMP_LOCK: 0.14,    // reduced steering right after a wall jump, so it feels intentional
    WALL_GRACE: 2,           // pixels: you can wall-jump this close to a wall without touching it

    DASH_SPEED: 245,
    DASH_TIME: 0.14,
    DASH_END_MULT: 0.55,     // speed kept when the dash ends
    DASH_BUFFER: 0.08,
    DASH_FREEZE: 0.03,       // a tiny hit-stop when the dash starts sells the impact

    SPRING_VEL: 335,
    CRUMBLE_DELAY: 0.6,     // standing on a crumbling block breaks it after this long
    CRUMBLE_RESPAWN: 2.4,

    DEATH_FREEZE: 0.12,      // hit-stop on death
    RESPAWN_DELAY: 0.35,
    FALL_DEATH_MARGIN: 24,   // pixels below the level before you die
  };

  // Tile codes
  const EMPTY = 0, SOLID = 1, ONEWAY = 2, SPIKE_UP = 3, SPIKE_DOWN = 4, SPRING = 5, CRUMBLE = 6;
  const CHAR_TILE = { '#': SOLID, '-': ONEWAY, '^': SPIKE_UP, 'v': SPIKE_DOWN, 'S': SPRING, 'C': CRUMBLE };

  // ---------------------------------------------------------------------------------------------
  // Levels. Each map is rows of characters:
  //   #  solid      -  one-way platform    ^ v  spikes (up / down)   S  spring   C  crumbling block
  //   o  gem        K  checkpoint           P  start                  E  exit
  // Moving platforms are listed separately: x, y, width in tiles, end point, seconds per round trip.
  // Each level introduces one idea, then later levels combine them.
  // ---------------------------------------------------------------------------------------------
  const LEVELS = [
    {
      name: 'First Light', walljump: false, dash: false, hint: 'Arrows / WASD to move, Z or Space to jump',
      map: [
        '########################################',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                              o       #',
        '#                                      #',
        '#                    o       ####      #',
        '#                                    E #',
        '#            o     ####           ######',
        '#                                 ######',
        '#  P       ####                   ######',
        '########          ######   ###########',
        '########   ####   ######   ###########',
        '########   ####   ######   ###########',
        '########   ####   ######   ###########',
      ],
    },
    {
      name: 'Hold to Soar', walljump: false, dash: false, hint: 'Hold jump to go higher, tap it for a short hop',
      map: [
        '########################################',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############            #',
        '#              ############         E  #',
        '#          o   ############   o ########',
        '#              ############     ########',
        '#              vvvvvvvvvvvv     ########',
        '#         ###               ############',
        '#      ######          o    ############',
        '#  P   ######      ^^       ############',
        '########################################',
        '########################################',
        '########################################',
        '########################################',
      ],
    },
    {
      name: 'Leap of Faith', walljump: false, dash: false, hint: 'Run to jump further. You can still jump just after leaving a ledge',
      map: [
        '########################################',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#             o                        #',
        '#            ###                       #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                            o         #',
        '#          o                           #',
        '#                                      #',
        '#                                   E  #',
        '#  P                            ########',
        '#########    #####     ####     ########',
        '#########    #####     ####     ########',
        '#########^^^^#####^^^^^####^^^^^########',
        '########################################',
      ],
    },
    {
      name: 'Wall Talk', dash: false, hint: 'Jump into a wall to slide, jump again to kick off it',
      map: [
        '########################################',
        '#                                      #',
        '#                                      #',
        '#                ##                    #',
        '#                ##                    #',
        '#                ##                 E  #',
        '#     o          ##    #################',
        '#                ## o  #################',
        '#   #            ##    #################',
        '#   #            ##    #################',
        '#   #            ##    #################',
        '#   #                  #################',
        '#   #                  #################',
        '#   #   #########      #################',
        '#   #   ######         #################',
        '#   #   ######         #################',
        '#   #   ######         #################',
        '#       ######         #################',
        '# P     ######   ^^^^^^#################',
        '########################################',
        '########################################',
        '########################################',
        '########################################',
      ],
    },
    {
      name: 'Burst', hint: 'X or Shift to dash in any direction. Landing gives the dash back',
      map: [
        '########################################',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                              o       #',
        '#                                      #',
        '#                                      #',
        '#                    o                 #',
        '#                                      #',
        '#                            #####   E #',
        '#                            ##########',
        '#                  ####      ##########',
        '#                  ####      ##########',
        '#  P               ####      ##########',
        '#########          ####      ##########',
        '#########          ####      ##########',
        '#########          ####      ##########',
        '#########^^^^^^^^^^####^^^^^^##########',
        '#######################################',
      ],
    },
    {
      name: 'Spring Season', dash: false, hint: 'No dash here: springs launch you high. Hold down to drop through thin platforms',
      map: [
        '########################################',
        '#                                      #',
        '#                                  E   #',
        '#                              --------#',
        '#                                      #',
        '#                       o              #',
        '#                                      #',
        '#                    ------            #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#             o                        #',
        '#          ------              S       #',
        '#                            #####     #',
        '#                            #####     #',
        '#                            #####     #',
        '#                            #####     #',
        '#  P     S          S        #####     #',
        '######## ######   ######     #####     #',
        '#################^^####^^^^^^#####^^^^^#',
        '########################################',
        '########################################',
        '########################################',
      ],
    },
    {
      name: 'Crumbling Ground', hint: 'Cracked blocks break soon after you land on them. Keep moving',
      map: [
        '########################################',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                         o            #',
        '#                                      #',
        '#                       CCC            #',
        '#                                      #',
        '#             o                    E   #',
        '#                 CCC         CC  #####',
        '#                             CC  #####',
        '#  P      CCC                     #####',
        '#######                           #####',
        '#######                           #####',
        '#######                           #####',
        '#######^^^^^^^^^^^^^^^^^^^^^^^^^^^#####',
        '#######################################',
      ],
    },
    {
      name: 'Along for the Ride', dash: false, hint: 'No dash here: ride the moving platforms and time your jumps',
      map: [
        '########################################',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                                      #',
        '#                    o                 #',
        '#                                      #',
        '#                                      #',
        '#                                   E  #',
        '#                                 #####',
        '#                                 #####',
        '#                                 #####',
        '#            o                    #####',
        '#  P                              #####',
        '#######                           #####',
        '#######                           #####',
        '#######                           #####',
        '#######^^^^^^^^^^^^^^^^^^^^^^^^^^^#####',
        '#######################################',
      ],
      platforms: [
        // All three share a 4 s cycle and are offset so each one arrives as you reach it.
        { x: 8, y: 17, w: 4, ex: 18, ey: 17, period: 4.0 },
        { x: 20, y: 15, w: 4, ex: 20, ey: 9, period: 4.0, offset: 0.5 },
        { x: 25, y: 11, w: 3, ex: 31, ey: 13, period: 4.0 },
      ],
    },
    {
      name: 'Driftlight', hint: 'Everything you have learned. There is a checkpoint halfway',
      map: [
        '########################################################################',
        '#                                                                      #',
        '#                                                                      #',
        '#                                                                      #',
        '#                                                         o            #',
        '#                                                                      #',
        '#                                                    -----             #',
        '#                                                                  E   #',
        '#                       o                                       #######',
        '#                                     #                         #######',
        '#                                     #           #             #######',
        '#                                     #           #     CCC     #######',
        '#                  ###                #           #             #######',
        '#                  ###                #           #             #######',
        '#                  ###          o     #           #             #######',
        '#                  ###                #       K   #             #######',
        '#                  ###          ###########   #####             #######',
        '#  P               ###          ###########   #####             #######',
        '#######       S    ###          ###########   #####             #######',
        '#######     ####   ###          ###########   #####             #######',
        '#######     ####   ###          ###########   #####             #######',
        '#######^^^^^####^^^###^^^^^^^^^^###########^^^#####^^^^^^^^^^^^^#######',
        '########################################################################',
      ],
      platforms: [
        { x: 22, y: 15, w: 4, ex: 29, ey: 15, period: 3.4 },
      ],
    },
  ];

  // ---------------------------------------------------------------------------------------------
  // Level loading
  // ---------------------------------------------------------------------------------------------
  function parseLevel(def) {
    const rows = def.map;
    const h = rows.length;
    const w = Math.max(...rows.map(r => r.length));
    const tiles = new Uint8Array(w * h);
    const gems = [], checkpoints = [];
    let start = null, exit = null;
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const ch = rows[ty][tx] || ' ';
        if (CHAR_TILE[ch] !== undefined) tiles[ty * w + tx] = CHAR_TILE[ch];
        else if (ch === 'o') gems.push({ tx, ty });
        else if (ch === 'K') checkpoints.push({ tx, ty });
        else if (ch === 'P') start = { tx, ty };
        else if (ch === 'E') exit = { tx, ty };
      }
    }
    const platforms = (def.platforms || []).map(p => ({
      x0: p.x * TILE, y0: p.y * TILE, x1: p.ex * TILE, y1: p.ey * TILE,
      w: p.w * TILE, h: 4, period: p.period, offset: p.offset || 0,
    }));
    const abilities = { walljump: def.walljump !== false, dash: def.dash !== false };
    return { name: def.name, hint: def.hint, w, h, tiles, gems, checkpoints, start, exit, platforms, abilities };
  }

  // A brand-new run of one level.
  function createState(levelIndex) {
    const lvl = parseLevel(LEVELS[levelIndex]);
    const s = {
      levelIndex, lvl,
      time: 0, deaths: 0, complete: false, freeze: 0,
      gems: lvl.gems.map(g => ({ tx: g.tx, ty: g.ty, got: false })),
      gemsGot: 0,
      checkpoint: { tx: lvl.start.tx, ty: lvl.start.ty },
      checkpointsHit: lvl.checkpoints.map(() => false),
      crumbles: {},              // tile index -> { t, broken, respawn }
      platforms: lvl.platforms.map(p => ({ ...p, x: p.x0, y: p.y0, rx: 0, ry: 0, dx: 0, dy: 0 })),
      player: null,
      events: [],
    };
    s.player = spawnPlayer(s);
    return s;
  }

  function spawnPlayer(s) {
    const cp = s.checkpoint;
    return {
      x: cp.tx * TILE + 1, y: (cp.ty + 1) * TILE - C.PH, rx: 0, ry: 0,
      vx: 0, vy: 0, facing: 1,
      onGround: true, coyote: 0, jumpBuffer: 0, dashBuffer: 0, jumping: false,
      canDash: true, dashing: 0, dashDX: 0, dashDY: 0,
      wallDir: 0, wallJumpLock: 0,
      riding: -1, dead: false, deadTimer: 0,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Collision helpers
  // ---------------------------------------------------------------------------------------------
  function tileAt(s, tx, ty) {
    const L = s.lvl;
    if (tx < 0 || tx >= L.w || ty < 0) return SOLID;   // side walls and ceiling are solid
    if (ty >= L.h) return EMPTY;                         // below the map is a bottomless pit
    return L.tiles[ty * L.w + tx];
  }

  function isSolidTile(s, tx, ty) {
    const t = tileAt(s, tx, ty);
    if (t === SOLID) return true;
    if (t === CRUMBLE) {
      const c = s.crumbles[ty * s.lvl.w + tx];
      return !(c && c.broken);
    }
    return false;
  }

  // Does a player-sized box at (x, y) overlap anything solid?
  function collideAt(s, x, y) {
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + C.PW - 1) / TILE);
    const y0 = Math.floor(y / TILE), y1 = Math.floor((y + C.PH - 1) / TILE);
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++)
        if (isSolidTile(s, tx, ty)) return true;
    return false;
  }

  // Is the player's bottom edge resting exactly on top of a one-way tile?
  function onewayBelow(s, x, y) {
    const bottom = y + C.PH;
    if (bottom % TILE !== 0) return false;
    const ty = bottom / TILE;
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + C.PW - 1) / TILE);
    for (let tx = x0; tx <= x1; tx++) if (tileAt(s, tx, ty) === ONEWAY) return true;
    return false;
  }

  // Index of a moving platform whose top the player is standing on, or -1.
  function platformBelow(s, x, y) {
    const bottom = y + C.PH;
    for (let i = 0; i < s.platforms.length; i++) {
      const p = s.platforms[i];
      if (bottom === p.y && x + C.PW > p.x && x < p.x + p.w) return i;
    }
    return -1;
  }

  function crumbleBelow(s, x, y) {
    const ty = Math.floor((y + C.PH) / TILE);
    if ((y + C.PH) % TILE !== 0) return;
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + C.PW - 1) / TILE);
    for (let tx = x0; tx <= x1; tx++) {
      if (tileAt(s, tx, ty) !== CRUMBLE) continue;
      const k = ty * s.lvl.w + tx;
      const c = s.crumbles[k] || (s.crumbles[k] = { t: -1, broken: false, respawn: 0 });
      if (!c.broken && c.t < 0) c.t = 0;
    }
  }

  function grounded(s, p, dropping) {
    return collideAt(s, p.x, p.y + 1) ||
      (!dropping && onewayBelow(s, p.x, p.y)) ||
      platformBelow(s, p.x, p.y) >= 0;
  }

  // Move one pixel at a time; stop at the first collision. Returns true if something was hit.
  function moveX(s, p, amount) {
    p.rx += amount;
    let move = Math.round(p.rx);
    if (move === 0) return false;
    p.rx -= move;
    const sign = Math.sign(move);
    while (move !== 0) {
      if (collideAt(s, p.x + sign, p.y)) { p.rx = 0; return true; }
      p.x += sign; move -= sign;
    }
    return false;
  }

  function moveY(s, p, amount, dropping) {
    p.ry += amount;
    let move = Math.round(p.ry);
    if (move === 0) return false;
    p.ry -= move;
    const sign = Math.sign(move);
    while (move !== 0) {
      if (collideAt(s, p.x, p.y + sign)) { p.ry = 0; return true; }
      if (sign > 0 && ((!dropping && onewayBelow(s, p.x, p.y)) || platformBelow(s, p.x, p.y) >= 0)) {
        p.ry = 0; return true;
      }
      p.y += sign; move -= sign;
    }
    return false;
  }

  function overlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function approach(v, target, delta) {
    return v < target ? Math.min(v + delta, target) : Math.max(v - delta, target);
  }

  function emit(s, type, extra) {
    const p = s.player;
    s.events.push(Object.assign({ type, x: p.x + C.PW / 2, y: p.y + C.PH / 2 }, extra || {}));
  }

  // ---------------------------------------------------------------------------------------------
  // World objects that move on their own
  // ---------------------------------------------------------------------------------------------
  function updatePlatforms(s) {
    const p = s.player;
    for (let i = 0; i < s.platforms.length; i++) {
      const m = s.platforms[i];
      const riding = !p.dead && platformBelow(s, p.x, p.y) === i;
      // Smooth back-and-forth along the path (cosine easing at the ends).
      const phase = (1 - Math.cos((s.time / m.period + m.offset) * Math.PI * 2)) / 2;
      const tx = m.x0 + (m.x1 - m.x0) * phase, ty = m.y0 + (m.y1 - m.y0) * phase;
      m.rx += tx - (m.x + m.rx); m.ry += ty - (m.y + m.ry);
      const dx = Math.round(m.rx), dy = Math.round(m.ry);
      m.rx -= dx; m.ry -= dy; m.x += dx; m.y += dy; m.dx = dx; m.dy = dy;
      if (riding) {
        // Carry the rider. Moving up first keeps the feet glued to the platform top.
        if (dy < 0) moveY(s, p, dy, true);
        if (dx !== 0) moveX(s, p, dx);
        if (dy > 0) p.y = Math.min(p.y + dy, m.y - C.PH);
        p.y = m.y - C.PH < p.y && !collideAt(s, p.x, m.y - C.PH) ? m.y - C.PH : p.y;
      } else if (!p.dead && p.vy >= 0 && p.x + C.PW > m.x && p.x < m.x + m.w) {
        // A rising platform that just passed the player's feet catches them.
        const bottom = p.y + C.PH;
        if (bottom > m.y && bottom <= m.y + 3 && !collideAt(s, p.x, m.y - C.PH)) p.y = m.y - C.PH;
      }
    }
  }

  function updateCrumbles(s) {
    const p = s.player;
    for (const k in s.crumbles) {
      const c = s.crumbles[k];
      if (!c.broken && c.t >= 0) {
        c.t += C.DT;
        if (c.t >= C.CRUMBLE_DELAY) {
          c.broken = true; c.respawn = C.CRUMBLE_RESPAWN; c.t = -1;
          const tx = k % s.lvl.w, ty = Math.floor(k / s.lvl.w);
          s.events.push({ type: 'crumble', x: tx * TILE + 4, y: ty * TILE + 4 });
        }
      } else if (c.broken) {
        c.respawn -= C.DT;
        if (c.respawn <= 0) {
          const tx = k % s.lvl.w, ty = Math.floor(k / s.lvl.w);
          // Never re-form inside the player.
          if (p.dead || !overlap(p.x, p.y, C.PW, C.PH, tx * TILE, ty * TILE, TILE, TILE)) {
            c.broken = false; c.respawn = 0;
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Player
  // ---------------------------------------------------------------------------------------------
  function die(s) {
    const p = s.player;
    if (p.dead) return;
    p.dead = true; p.deadTimer = C.RESPAWN_DELAY;
    s.freeze = C.DEATH_FREEZE; s.deaths++;
    emit(s, 'death');
  }

  function respawn(s) {
    s.crumbles = {};
    s.player = spawnPlayer(s);
    emit(s, 'respawn');
  }

  function tryJumps(s, p, inputX) {
    if (p.jumpBuffer <= 0) return;
    if (p.coyote > 0) {
      p.vy = -C.JUMP_VEL; p.jumping = true;
      p.coyote = 0; p.jumpBuffer = 0; p.riding = -1;
      emit(s, 'jump');
      return;
    }
    let wall = 0;
    if (!s.lvl.abilities.walljump) return;
    if (collideAt(s, p.x + C.WALL_GRACE, p.y)) wall = 1;
    else if (collideAt(s, p.x - C.WALL_GRACE, p.y)) wall = -1;
    if (wall !== 0) {
      p.vx = -wall * C.WALL_JUMP_VX; p.vy = -C.WALL_JUMP_VY;
      p.wallJumpLock = C.WALL_JUMP_LOCK; p.facing = -wall;
      p.jumping = true; p.jumpBuffer = 0;
      emit(s, 'walljump', { dir: -wall });
    }
  }

  // One fixed 1/120 s step. `inp` = { left, right, up, down, jump, dash, jumpPressed, dashPressed }.
  function step(s, inp) {
    if (s.complete) return;
    const dt = C.DT;
    const p = s.player;

    if (s.freeze > 0) { s.freeze -= dt; return; }   // hit-stop: the whole world pauses briefly
    s.time += dt;

    updatePlatforms(s);
    updateCrumbles(s);

    if (p.dead) {
      p.deadTimer -= dt;
      if (p.deadTimer <= 0) respawn(s);
      return;
    }

    const inputX = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    const inputY = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    const dropping = !!inp.down;

    // Input buffers: a press is remembered for a short window.
    p.jumpBuffer = inp.jumpPressed ? C.JUMP_BUFFER : Math.max(0, p.jumpBuffer - dt);
    p.dashBuffer = inp.dashPressed ? C.DASH_BUFFER : Math.max(0, p.dashBuffer - dt);
    p.wallJumpLock = Math.max(0, p.wallJumpLock - dt);

    const wasGround = p.onGround;
    p.onGround = grounded(s, p, dropping);
    if (p.onGround) {
      p.coyote = C.COYOTE;
      if (p.dashing <= 0) p.canDash = true;
      crumbleBelow(s, p.x, p.y);
    } else {
      p.coyote = Math.max(0, p.coyote - dt);
    }
    p.wallDir = p.onGround ? 0 : (collideAt(s, p.x + 1, p.y) ? 1 : collideAt(s, p.x - 1, p.y) ? -1 : 0);

    // --- Dash -----------------------------------------------------------------------------------
    if (p.dashBuffer > 0 && p.canDash && p.dashing <= 0 && s.lvl.abilities.dash) {
      let dx = inputX, dy = inputY;
      if (dx === 0 && dy === 0) dx = p.facing;
      const len = Math.hypot(dx, dy);
      p.dashDX = dx / len; p.dashDY = dy / len;
      p.vx = p.dashDX * C.DASH_SPEED; p.vy = p.dashDY * C.DASH_SPEED;
      p.dashing = C.DASH_TIME; p.canDash = false; p.dashBuffer = 0; p.jumping = false;
      if (dx !== 0) p.facing = Math.sign(dx);
      s.freeze = C.DASH_FREEZE;
      emit(s, 'dash', { dx: p.dashDX, dy: p.dashDY });
    }

    if (p.dashing > 0) {
      p.dashing -= dt;
      p.vx = p.dashDX * C.DASH_SPEED; p.vy = p.dashDY * C.DASH_SPEED;
      if (p.dashing <= 0) {
        p.vx *= C.DASH_END_MULT;
        if (p.vy < 0) p.vy *= C.DASH_END_MULT;
      }
      // A jump during a ground dash cancels it into a fast jump ("dash jump").
      if (p.coyote > 0 && p.jumpBuffer > 0 && p.dashDY >= 0) { p.dashing = 0; tryJumps(s, p, inputX); }
    } else {
      // --- Running ------------------------------------------------------------------------------
      const target = inputX * C.RUN_MAX;
      let accel;
      if (!p.onGround && Math.abs(p.vx) > C.RUN_MAX && Math.sign(p.vx) === inputX) accel = C.OVERSPEED_DECEL;
      else if (inputX !== 0) accel = p.onGround ? C.GROUND_ACCEL : C.AIR_ACCEL;
      else accel = p.onGround ? C.GROUND_DECEL : C.AIR_DECEL;
      if (p.wallJumpLock > 0) accel *= 0.3;
      p.vx = approach(p.vx, target, accel * dt);
      if (inputX !== 0 && p.wallJumpLock <= 0) p.facing = inputX;

      // --- Gravity, apex hang, wall slide -------------------------------------------------------
      let g = C.GRAVITY;
      if (!p.onGround && inp.jump && Math.abs(p.vy) < C.APEX_THRESHOLD) g *= C.APEX_GRAVITY_MULT;
      const sliding = s.lvl.abilities.walljump && p.wallDir !== 0 && inputX === p.wallDir && p.vy > 0;
      const maxFall = sliding ? C.WALL_SLIDE_MAX : C.FALL_MAX;
      p.vy = p.vy > maxFall ? approach(p.vy, maxFall, C.GRAVITY * 2 * dt) : Math.min(p.vy + g * dt, maxFall);
      if (sliding && Math.random && (s.time * 30 | 0) % 4 === 0) emit(s, 'slide', { dir: p.wallDir });

      tryJumps(s, p, inputX);

      // Variable jump height: letting go early cuts the jump.
      if (p.jumping && !inp.jump && p.vy < 0) { p.vy *= C.JUMP_CUT; p.jumping = false; }
      if (p.vy >= 0) p.jumping = false;
    }

    // --- Move and collide ------------------------------------------------------------------------
    const vyBefore = p.vy;
    if (moveX(s, p, p.vx * dt)) { p.vx = 0; if (p.dashing > 0 && p.dashDY === 0) p.dashing = 0; }
    if (moveY(s, p, p.vy * dt, dropping)) {
      if (p.vy > 0 && !wasGround) emit(s, 'land', { speed: vyBefore });
      if (p.vy < 0) emit(s, 'bonk');
      p.vy = 0;
      if (p.dashing > 0 && p.dashDX === 0) p.dashing = 0;
    }

    // --- Triggers --------------------------------------------------------------------------------
    const L = s.lvl;
    const x0 = Math.floor(p.x / TILE), x1 = Math.floor((p.x + C.PW - 1) / TILE);
    const y0 = Math.floor(p.y / TILE), y1 = Math.floor((p.y + C.PH - 1) / TILE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = tileAt(s, tx, ty);
        const bx = tx * TILE, by = ty * TILE;
        if (t === SPIKE_UP && p.vy >= 0 && overlap(p.x, p.y, C.PW, C.PH, bx + 1, by + 4, TILE - 2, 4)) die(s);
        else if (t === SPIKE_DOWN && p.vy <= 0 && overlap(p.x, p.y, C.PW, C.PH, bx + 1, by, TILE - 2, 4)) die(s);
        else if (t === SPRING && p.vy >= 0 && overlap(p.x, p.y, C.PW, C.PH, bx, by + 4, TILE, 4)) {
          p.vy = -C.SPRING_VEL; p.jumping = false; p.dashing = 0; p.canDash = true; p.coyote = 0;
          p.y = Math.min(p.y, by + 4 - C.PH);
          emit(s, 'spring', { tx, ty });
        }
      }
    }
    if (p.dead) return;

    for (const g of s.gems) {
      if (!g.got && overlap(p.x, p.y, C.PW, C.PH, g.tx * TILE + 1, g.ty * TILE + 1, 6, 6)) {
        g.got = true; s.gemsGot++;
        s.events.push({ type: 'gem', x: g.tx * TILE + 4, y: g.ty * TILE + 4 });
      }
    }
    L.checkpoints.forEach((k, i) => {
      if (!s.checkpointsHit[i] && overlap(p.x, p.y, C.PW, C.PH, k.tx * TILE, k.ty * TILE - 8, TILE, 16)) {
        s.checkpointsHit[i] = true; s.checkpoint = { tx: k.tx, ty: k.ty };
        s.events.push({ type: 'checkpoint', x: k.tx * TILE + 4, y: k.ty * TILE });
      }
    });
    if (overlap(p.x, p.y, C.PW, C.PH, L.exit.tx * TILE, L.exit.ty * TILE - 8, TILE, 16)) {
      s.complete = true;
      emit(s, 'complete');
    }
    if (p.y > L.h * TILE + C.FALL_DEATH_MARGIN) die(s);
  }

  const api = {
    TILE, C, LEVELS, parseLevel, createState, step,
    TILES: { EMPTY, SOLID, ONEWAY, SPIKE_UP, SPIKE_DOWN, SPRING, CRUMBLE },
    _internal: { collideAt, grounded, tileAt },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sim = api;
})(typeof window !== 'undefined' ? window : globalThis);
