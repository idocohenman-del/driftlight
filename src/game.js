// Driftlight - browser shell: rendering, game feel, menus, audio, input and saving.
// All gameplay rules live in sim.js; this file only reads the simulation and draws it.
(function () {
  'use strict';
  const { C, TILE, LEVELS, TILES } = Sim;
  const VIEW_W = 320, VIEW_H = 180;
  // Medal targets in seconds (gold, silver), set from the solver's finish times with room for humans.
  const MEDALS = [[7, 14], [7, 14], [7, 14], [10, 20], [6, 12], [9, 18], [4, 8], [7, 14], [9, 18]];
  const medalFor = (i, t) => t === undefined ? null : t <= MEDALS[i][0] ? 'gold' : t <= MEDALS[i][1] ? 'silver' : 'bronze';
  const MEDAL_COLOR = { gold: '#ffd54a', silver: '#d6dcef', bronze: '#d08a52' };

  // ---------------------------------------------------------------------------------------------
  // Canvas setup: the world is drawn at 320x180 and scaled up by a whole number for crisp pixels.
  // Text and menus are drawn on the full-size canvas so they stay sharp.
  // ---------------------------------------------------------------------------------------------
  const screen = document.getElementById('game');
  const sctx = screen.getContext('2d');
  const world = document.createElement('canvas');
  world.width = VIEW_W; world.height = VIEW_H;
  const wctx = world.getContext('2d');
  let scale = 3, offX = 0, offY = 0;
  let TOUCH_BTNS = [], touchZone = 'overlay', touchUsed = false;   // touch layout (see layoutTouch)
  let PAD = null;   // d-pad centre + size, for 8-way touch input (declared before the first resize() call)

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth, h = window.innerHeight;
    scale = Math.max(1, Math.floor(Math.min((w * dpr) / VIEW_W, (h * dpr) / VIEW_H)));
    screen.width = Math.floor(w * dpr); screen.height = Math.floor(h * dpr);
    screen.style.width = w + 'px'; screen.style.height = h + 'px';
    offX = Math.floor((screen.width - VIEW_W * scale) / 2);
    offY = Math.floor((screen.height - VIEW_H * scale) / 2);
    // Phones in portrait: pin the game to the top so the whole area below it is free for thumbs.
    if (isTouchDevice() && screen.height > screen.width) offY = Math.floor(Math.min(offY, 24 * dpr));
    if (typeof layoutTouch === 'function') layoutTouch();
  }
  function isTouchDevice() {
    return touchUsed || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
  }
  window.addEventListener('resize', resize);
  // iOS can report the old size during orientationchange, so measure again once it settles.
  window.addEventListener('orientationchange', () => { resize(); setTimeout(resize, 250); });
  resize();

  // ---------------------------------------------------------------------------------------------
  // Palette
  // ---------------------------------------------------------------------------------------------
  const P = {
    skyTop: '#10122b', skyBot: '#3b2a5c', far: '#2a2350', near: '#1d1a3d',
    rock: '#5b4b8a', rockLight: '#8a78c9', rockDark: '#3a2f63',
    plank: '#c9a46b', spike: '#e7e3ff', spring: '#ffcf4a', crumble: '#9c7a5b', crumbleDark: '#6b5240',
    gem: '#6ff7d2', exit: '#ffe38a', flag: '#ff6b8b', flagOn: '#6ff7d2',
    body: '#f4f1ff', dashReady: '#57d6ff', dashUsed: '#ff5fa2', eye: '#1b1533',
    text: '#f4f1ff', dim: '#a79fd6', accent: '#6ff7d2', warn: '#ff6b8b',
  };

  // ---------------------------------------------------------------------------------------------
  // Save data (localStorage can be missing or blocked, so every access is guarded)
  // ---------------------------------------------------------------------------------------------
  const SAVE_KEY = 'driftlight.save.v1';
  let save = { best: {}, gems: {}, deaths: {}, unlocked: 1, muted: true };
  try { const raw = localStorage.getItem(SAVE_KEY); if (raw) save = Object.assign(save, JSON.parse(raw)); } catch (e) { /* no storage */ }
  function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }

  // ---------------------------------------------------------------------------------------------
  // Audio: tiny synthesized sound effects with WebAudio. Muted until the player turns sound on.
  // ---------------------------------------------------------------------------------------------
  let actx = null;
  function unlockAudio() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { /* audio unavailable */ }
  }
  function sfx(kind) {
    if (save.muted) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const t = actx.currentTime;
      const o = actx.createOscillator(), g = actx.createGain();
      o.connect(g); g.connect(actx.destination);
      const set = (type, f0, f1, dur, vol) => {
        o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.start(t); o.stop(t + dur + 0.02);
      };
      switch (kind) {
        case 'jump': set('square', 330, 520, 0.09, 0.06); break;
        case 'walljump': set('square', 280, 600, 0.10, 0.06); break;
        case 'dash': set('sawtooth', 900, 180, 0.16, 0.05); break;
        case 'land': set('triangle', 140, 70, 0.06, 0.08); break;
        case 'spring': set('square', 260, 1100, 0.18, 0.06); break;
        case 'gem': set('triangle', 880, 1760, 0.14, 0.08); break;
        case 'death': set('sawtooth', 300, 40, 0.35, 0.08); break;
        case 'crumble': set('triangle', 120, 60, 0.12, 0.06); break;
        case 'checkpoint': set('triangle', 520, 1040, 0.25, 0.07); break;
        case 'complete': set('triangle', 523, 1568, 0.45, 0.08); break;
        case 'menu': set('square', 660, 660, 0.04, 0.04); break;
      }
    } catch (e) { /* audio unavailable */ }
  }

  // ---------------------------------------------------------------------------------------------
  // Input: keyboard + gamepad. Presses are queued so a tap shorter than one frame is never lost.
  // ---------------------------------------------------------------------------------------------
  const KEYS = {
    left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
    jump: ['KeyZ', 'Space', 'KeyK', 'KeyC'], dash: ['KeyX', 'ShiftLeft', 'ShiftRight', 'KeyJ'],
    pause: ['Escape', 'KeyP', 'Enter'], restart: ['KeyR'], mute: ['KeyM'],
  };
  const held = new Set();
  const pressed = new Set();      // gameplay presses, consumed by the next simulation step
  const uiPressed = new Set();    // menu presses, consumed once per frame
  const actionOf = code => Object.keys(KEYS).filter(a => KEYS[a].includes(code));

  window.addEventListener('keydown', e => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    unlockAudio();
    held.add(e.code);
    for (const a of actionOf(e.code)) { pressed.add(a); uiPressed.add(a); }
  });
  window.addEventListener('keyup', e => held.delete(e.code));
  function releaseAll() { held.clear(); for (const k of Object.keys(touchHeld)) delete touchHeld[k]; }
  window.addEventListener('blur', releaseAll);
  document.addEventListener && document.addEventListener('visibilitychange', () => {
    if (document.hidden) { releaseAll(); if (mode === 'play') { mode = 'pause'; menuIndex = 0; } }
  });

  // Touch controls. Buttons live in screen pixels and are placed in the free space around the game:
  //  - portrait phones: the zone below the game (the game is pinned to the top),
  //  - landscape phones with side bars: the bars left and right of the game,
  //  - otherwise: small, semi-transparent, in the corners over the game.
  const touchHeld = {};
  function layoutTouch() {
    const W = screen.width, H = screen.height;
    const gameBottom = offY + VIEW_H * scale;
    const below = H - gameBottom, side = offX;
    const btns = [];
    const pad = (cx, cy, s) => {            // d-pad centred at (cx, cy) with button size s
      PAD = { cx, cy, s };
      btns.push({ a: 'up', x: cx - s / 2, y: cy - s * 1.5, w: s, h: s, label: '\u25B2' },
        { a: 'down', x: cx - s / 2, y: cy + s * 0.5, w: s, h: s, label: '\u25BC' },
        { a: 'left', x: cx - s * 1.5, y: cy - s / 2, w: s, h: s, label: '\u25C0' },
        { a: 'right', x: cx + s * 0.5, y: cy - s / 2, w: s, h: s, label: '\u25B6' });
    };
    if (below >= Math.min(W, H) * 0.45) {
      touchZone = 'below';
      const s = Math.min(below / 3.6, W / 7.5);
      const cy = gameBottom + below * 0.5;
      pad(s * 1.9, cy, s);
      btns.push({ a: 'dash', x: W - s * 3.4, y: cy - s * 0.1, w: s * 1.3, h: s * 1.3, label: 'DASH' },
        { a: 'jump', x: W - s * 1.85, y: cy - s * 1.05, w: s * 1.5, h: s * 1.5, label: 'JUMP' },
        { a: 'pause', x: W / 2 - s * 0.5, y: H - s * 0.9, w: s, h: s * 0.7, label: 'II' });
    } else if (side >= W * 0.12) {
      touchZone = 'side';
      const s = Math.min(side / 3.3, H / 6);
      pad(side / 2, H * 0.62, s);
      btns.push({ a: 'jump', x: W - side / 2 - s * 0.75, y: H * 0.62 - s * 1.6, w: s * 1.5, h: s * 1.5, label: 'JUMP' },
        { a: 'dash', x: W - side / 2 - s * 0.65, y: H * 0.62 + s * 0.2, w: s * 1.3, h: s * 1.3, label: 'DASH' },
        { a: 'pause', x: W - side / 2 - s * 0.5, y: s * 0.4, w: s, h: s * 0.7, label: 'II' });
    } else {
      touchZone = 'overlay';
      const s = Math.min(W, H) / 9;
      pad(s * 1.7, H - s * 1.7, s);
      btns.push({ a: 'dash', x: W - s * 3.1, y: H - s * 1.5, w: s * 1.2, h: s * 1.2, label: 'DASH' },
        { a: 'jump', x: W - s * 1.6, y: H - s * 2.4, w: s * 1.4, h: s * 1.4, label: 'JUMP' },
        { a: 'pause', x: W / 2 - s * 0.45, y: s * 0.2, w: s * 0.9, h: s * 0.6, label: 'II' });
    }
    TOUCH_BTNS = btns;
  }
  function touchToScreen(t) {
    const r = screen.getBoundingClientRect(), dpr = screen.width / r.width;
    return { x: (t.clientX - r.left) * dpr, y: (t.clientY - r.top) * dpr };
  }
  const PAD_ACTIONS = ['up', 'down', 'left', 'right'];
  const pauseShown = () => mode === 'play' || mode === 'pause';
  function hitButton(v, slack) {
    // generous hit boxes: a quarter of a button of slack around each one
    return TOUCH_BTNS.find(b => {
      if (PAD_ACTIONS.includes(b.a) || (b.a === 'pause' && !pauseShown())) return false;
      const m = slack ? b.w * 0.25 : 0;
      return v.x >= b.x - m && v.x <= b.x + b.w + m && v.y >= b.y - m && v.y <= b.y + b.h + m;
    });
  }
  // The d-pad works like a stick: the angle from its centre gives one of 8 directions, so a thumb
  // between UP and RIGHT holds both (diagonal dashes). A small dead zone in the middle = no input.
  function padDir(v) {
    if (!PAD) return null;
    const dx = v.x - PAD.cx, dy = v.y - PAD.cy, r = Math.hypot(dx, dy);
    if (r > PAD.s * 1.95) return null;
    if (r < PAD.s * 0.3) return {};
    const sector = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;   // 0 = right, 2 = down
    return [{ right: 1 }, { right: 1, down: 1 }, { down: 1 }, { left: 1, down: 1 },
            { left: 1 }, { left: 1, up: 1 }, { up: 1 }, { right: 1, up: 1 }][sector];
  }
  function syncTouches(e) {
    e.preventDefault();
    if (!touchUsed) { touchUsed = true; resize(); }
    const now = {};
    for (const t of e.touches) {
      const v = touchToScreen(t);
      const exact = hitButton(v, false);           // a thumb right on DASH/JUMP/II is that button
      if (exact) { now[exact.a] = true; continue; }
      const d = padDir(v);                          // then the d-pad's round zone
      if (d) { Object.assign(now, d); continue; }
      const b = hitButton(v, true); if (b) now[b.a] = true;
    }
    for (const a of Object.keys(now)) if (!touchHeld[a]) { pressed.add(a); uiPressed.add(a); }
    for (const k of Object.keys(touchHeld)) delete touchHeld[k];
    Object.assign(touchHeld, now);
    // A tap anywhere that isn't a button works like "jump" in menus.
    if (e.type === 'touchstart' && mode !== 'play' && Object.keys(now).length === 0) uiPressed.add('jump');
    if (e.type === 'touchend') unlockAudio();      // iOS only lets audio start inside a touch handler
  }
  for (const ev of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) screen.addEventListener(ev, syncTouches, { passive: false });

  let padPrev = {};
  function readPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find(p => p);
    const st = { left: false, right: false, up: false, down: false, jump: false, dash: false, pause: false, restart: false };
    if (gp) {
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0, b = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
      st.left = ax < -0.4 || b(14); st.right = ax > 0.4 || b(15);
      st.up = ay < -0.5 || b(12); st.down = ay > 0.5 || b(13);
      st.jump = b(0); st.dash = b(2) || b(1) || b(7) || b(5); st.pause = b(9); st.restart = b(8);
      for (const k in st) if (st[k] && !padPrev[k]) { pressed.add(k); uiPressed.add(k); }
    }
    padPrev = st;
    return st;
  }
  function isHeld(action, pad) { return KEYS[action].some(k => held.has(k)) || !!(pad && pad[action]) || !!touchHeld[action]; }

  // ---------------------------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------------------------
  let mode = 'title';             // title | select | play | pause | clear | end
  let sim = null;
  let menuIndex = 0, selectIndex = 0;
  let prevPX = 0, prevPY = 0;     // player position before the last step, for smooth rendering
  const cam = { x: 0, y: 0, shake: 0, sx: 0, sy: 0 };
  let particles = [], ghosts = [];
  const look = { sqx: 1, sqy: 1, blink: 0 };
  let hintTimer = 0, clearInfo = null, flash = 0, titleT = 0;
  const springT = {};
  // Ghost: your best run is recorded 30 times a second and replayed as a faint figure.
  let rec = [], ghostRun = null;
  let unlockBanner = 0, unlockText = '';

  function startLevel(i) {
    sim = Sim.createState(i);
    particles = []; ghosts = [];
    rec = [];
    try { const g = localStorage.getItem('driftlight.ghost.' + i); ghostRun = g ? JSON.parse(g) : null; } catch (e) { ghostRun = null; }
    prevPX = sim.player.x; prevPY = sim.player.y;
    snapCamera();
    hintTimer = 5;
    mode = 'play';
    // First level with a new ability shows a banner.
    const prev = { walljump: false, dash: false };
    for (let j = 0; j < i; j++) { const a = Sim.parseLevel(LEVELS[j]).abilities; prev.walljump = prev.walljump || a.walljump; prev.dash = prev.dash || a.dash; }
    const now = sim.lvl.abilities;
    unlockText = !prev.walljump && now.walljump ? 'NEW: WALL JUMP' : !prev.dash && now.dash ? 'NEW: DASH' : '';
    unlockBanner = unlockText ? 2.5 : 0;
  }

  // ---------------------------------------------------------------------------------------------
  // Particles and juice
  // ---------------------------------------------------------------------------------------------
  function burst(x, y, n, color, speed, life, gravity) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.8);
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, g: gravity || 0, size: Math.random() < 0.3 ? 2 : 1 });
    }
  }
  function dust(x, y, dir) {
    for (let i = 0; i < 5; i++) particles.push({ x: x + (Math.random() - 0.5) * 4, y, vx: (dir || (Math.random() - 0.5)) * (20 + Math.random() * 30), vy: -Math.random() * 25, life: 0.35, max: 0.35, color: '#d8d0ff', g: 40, size: 1 });
  }

  function handleEvents() {
    for (const e of sim.events) {
      switch (e.type) {
        case 'jump': look.sqx = 0.7; look.sqy = 1.35; dust(e.x, e.y + 3); sfx('jump'); break;
        case 'walljump': look.sqx = 0.75; look.sqy = 1.3; dust(e.x - e.dir * 3, e.y, e.dir); sfx('walljump'); break;
        case 'land': if (e.speed > 120) { look.sqx = 1.35; look.sqy = 0.7; dust(e.x, e.y + 3); sfx('land'); } break;
        case 'dash': cam.shake = Math.max(cam.shake, 2.5); flash = 0.06; sfx('dash'); break;
        case 'spring': springT[e.ty * sim.lvl.w + e.tx] = 0.18; look.sqx = 0.6; look.sqy = 1.5; cam.shake = Math.max(cam.shake, 2); burst(e.x, e.y + 3, 8, P.spring, 50, 0.4, 60); sfx('spring'); break;
        case 'gem': burst(e.x, e.y, 14, P.gem, 60, 0.6, 0); sfx('gem'); break;
        case 'crumble': burst(e.x, e.y, 8, P.crumble, 40, 0.5, 200); sfx('crumble'); break;
        case 'checkpoint': burst(e.x, e.y, 16, P.flagOn, 50, 0.7, -20); sfx('checkpoint'); break;
        case 'death': cam.shake = 5; burst(e.x, e.y, 26, P.dashUsed, 90, 0.7, 60); burst(e.x, e.y, 10, P.body, 60, 0.5, 60); sfx('death'); break;
        case 'respawn': burst(e.x, e.y, 12, P.dashReady, 40, 0.4, -30); break;
        case 'slide': if (Math.random() < 0.5) particles.push({ x: e.x + e.dir * 3, y: e.y, vx: -e.dir * 8, vy: -10, life: 0.25, max: 0.25, color: '#d8d0ff', g: 0, size: 1 }); break;
        case 'complete': burst(e.x, e.y, 30, P.exit, 80, 0.9, -10); sfx('complete'); break;
      }
    }
    sim.events.length = 0;
  }

  // ---------------------------------------------------------------------------------------------
  // Camera: follows with look-ahead in the running direction and stays inside the level.
  // ---------------------------------------------------------------------------------------------
  function camTarget() {
    const p = sim.player, L = sim.lvl;
    const tx = p.x + C.PW / 2 - VIEW_W / 2 + p.facing * 24 + p.vx * 0.15;
    const ty = p.y + C.PH / 2 - VIEW_H / 2 - 8;
    const maxX = Math.max(0, L.w * TILE - VIEW_W), maxY = Math.max(0, L.h * TILE - VIEW_H);
    return { x: Math.min(maxX, Math.max(0, tx)), y: Math.min(maxY, Math.max(0, ty)) };
  }
  function snapCamera() { const t = camTarget(); cam.x = t.x; cam.y = t.y; }

  // ---------------------------------------------------------------------------------------------
  // Fixed-timestep loop: the simulation always runs at exactly 120 steps per second.
  // ---------------------------------------------------------------------------------------------
  let last = performance.now(), acc = 0;
  function frame(now) {
    let dt = (now - last) / 1000; last = now;
    if (dt > 0.25) dt = 0.25;                    // after a tab switch, don't fast-forward
    const pad = readPad();
    const modeBefore = mode;
    updateUI(dt, pad);
    const DL = window.__driftlight;
    // The key/tap that started a level or chose "Resume" must not also make the player jump or dash.
    const entered = mode === 'play' && modeBefore !== 'play';
    if (entered) { pressed.clear(); acc = 0; }
    if (mode === 'play' && !entered && !(DL && DL.frozen)) {
      acc += dt;
      while (acc >= C.DT) {
        const inp = (DL && DL.input) ? DL.input(sim) : {
          left: isHeld('left', pad), right: isHeld('right', pad), up: isHeld('up', pad), down: isHeld('down', pad),
          jump: isHeld('jump', pad), dash: isHeld('dash', pad),
          jumpPressed: pressed.has('jump'), dashPressed: pressed.has('dash'),
        };
        if (pressed.has('dash') && !sim.lvl.abilities.dash && unlockBanner <= 0) {
          unlockText = 'NO DASH IN THIS LEVEL'; unlockBanner = 1.2;
        }
        // During a hit-stop the sim ignores input, so keep presses for the first step after it.
        if (!(sim.freeze > 0)) { pressed.delete('jump'); pressed.delete('dash'); }
        prevPX = sim.player.x; prevPY = sim.player.y;
        const wasDead = sim.player.dead;
        Sim.step(sim, inp);
        if (sim.player.dashing > 0 && Math.random() < 0.6) ghosts.push({ x: sim.player.x, y: sim.player.y, life: 0.18, facing: sim.player.facing });
        if (wasDead && !sim.player.dead) { prevPX = sim.player.x; prevPY = sim.player.y; }
        handleEvents();
        while (rec.length / 2 <= Math.floor(sim.time * 30)) rec.push(sim.player.dead ? -1 : sim.player.x, sim.player.dead ? -1 : sim.player.y);
        acc -= C.DT;
        if (sim.complete) { finishLevel(); break; }
      }
    } else if (!entered) {
      acc = 0; pressed.clear();
    }
    if (!(DL && DL.frozen)) updateEffects(dt);
    draw(DL && DL.frozen ? 1 : acc / C.DT);
    uiPressed.clear();
    if (!(DL && DL.manual)) requestAnimationFrame(frame);
  }

  function updateEffects(dt) {
    titleT += dt;
    for (const k in springT) springT[k] -= dt;
    for (const p of particles) { p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    particles = particles.filter(p => p.life > 0);
    for (const g of ghosts) g.life -= dt;
    ghosts = ghosts.filter(g => g.life > 0);
    look.sqx += (1 - look.sqx) * Math.min(1, dt * 14);
    look.sqy += (1 - look.sqy) * Math.min(1, dt * 14);
    cam.shake = Math.max(0, cam.shake - dt * 18);
    flash = Math.max(0, flash - dt);
    if (mode === 'play' && sim) {
      const t = camTarget();
      cam.x += (t.x - cam.x) * Math.min(1, dt * 7);
      cam.y += (t.y - cam.y) * Math.min(1, dt * 5);
      hintTimer -= dt; unlockBanner -= dt;
    }
    cam.sx = (Math.random() - 0.5) * cam.shake * 2; cam.sy = (Math.random() - 0.5) * cam.shake * 2;
  }

  function finishLevel() {
    const i = sim.levelIndex, t = sim.time;
    const prevBest = save.best[i];
    const newBest = prevBest === undefined || t < prevBest;
    if (newBest) {
      save.best[i] = t;
      if (rec.length < 20000) { try { localStorage.setItem('driftlight.ghost.' + i, JSON.stringify(rec)); } catch (e) { /* ignore */ } }
    }
    save.gems[i] = Math.max(save.gems[i] || 0, sim.gemsGot);
    save.deaths[i] = sim.deaths;
    save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, i + 2));
    persist();
    clearInfo = { i, time: t, deaths: sim.deaths, gems: sim.gemsGot, total: sim.gems.length, newBest, best: save.best[i] };
    mode = 'clear'; menuIndex = 0;
  }

  // ---------------------------------------------------------------------------------------------
  // Menus
  // ---------------------------------------------------------------------------------------------
  const PAUSE_ITEMS = ['Resume', 'Restart level', 'Level select', 'Sound', 'Quit to title'];
  let navCooldown = 0, padNav = { x: 0, y: 0 };

  function nav(pad) {
    // Keyboard arrows come in as presses; the stick repeats while held.
    let dx = 0, dy = 0;
    if (uiPressed.has('left')) dx = -1; if (uiPressed.has('right')) dx = 1;
    if (uiPressed.has('up')) dy = -1; if (uiPressed.has('down')) dy = 1;
    return { dx, dy, ok: uiPressed.has('jump') || uiPressed.has('pause') && mode !== 'pause', back: uiPressed.has('dash') };
  }

  function updateUI(dt, pad) {
    if (uiPressed.has('mute')) { save.muted = !save.muted; persist(); sfx('menu'); }
    const n = nav(pad);
    if (mode === 'title') {
      if (n.ok || uiPressed.has('pause')) { sfx('menu'); mode = 'select'; selectIndex = Math.min(save.unlocked - 1, LEVELS.length - 1); }
    } else if (mode === 'select') {
      const cols = 3;
      if (n.dx || n.dy) { sfx('menu'); selectIndex = Math.max(0, Math.min(LEVELS.length - 1, selectIndex + n.dx + n.dy * cols)); }
      if (n.ok) { if (selectIndex < save.unlocked) { sfx('menu'); startLevel(selectIndex); } }
      if (n.back) { mode = 'title'; }
    } else if (mode === 'play') {
      if (uiPressed.has('pause')) { mode = 'pause'; menuIndex = 0; sfx('menu'); }
      else if (uiPressed.has('restart')) startLevel(sim.levelIndex);
    } else if (mode === 'pause') {
      if (n.dy) { sfx('menu'); menuIndex = (menuIndex + n.dy + PAUSE_ITEMS.length) % PAUSE_ITEMS.length; }
      if (uiPressed.has('pause') || n.back) { mode = 'play'; return; }
      if (uiPressed.has('jump')) {
        sfx('menu');
        const item = PAUSE_ITEMS[menuIndex];
        if (item === 'Resume') mode = 'play';
        else if (item === 'Restart level') startLevel(sim.levelIndex);
        else if (item === 'Level select') { mode = 'select'; selectIndex = sim.levelIndex; }
        else if (item === 'Sound') { save.muted = !save.muted; persist(); sfx('menu'); }
        else if (item === 'Quit to title') mode = 'title';
      }
    } else if (mode === 'clear') {
      if (n.ok) {
        sfx('menu');
        if (clearInfo.i + 1 < LEVELS.length) startLevel(clearInfo.i + 1);
        else mode = 'end';
      }
      if (uiPressed.has('restart')) startLevel(clearInfo.i);
    } else if (mode === 'end') {
      if (n.ok) { mode = 'select'; selectIndex = 0; }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Drawing the world
  // ---------------------------------------------------------------------------------------------
  // Deterministic "random" so stars and rock texture never flicker.
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

  function drawBackground(ctx, cx, cy) {
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, P.skyTop); g.addColorStop(1, P.skyBot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // stars
    for (let i = 0; i < 60; i++) {
      const sx = (hash(i, 1) * 400 - cx * 0.05) % 400, sy = hash(i, 2) * 110;
      const tw = 0.5 + 0.5 * Math.sin(titleT * (1 + hash(i, 3) * 2) + i);
      ctx.fillStyle = `rgba(255,255,255,${0.25 + tw * 0.5})`;
      ctx.fillRect(Math.floor((sx + 400) % 400) - 40, Math.floor(sy), 1, 1);
    }
    // two parallax mountain layers
    const layer = (color, speed, base, amp, freq, seed) => {
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, VIEW_H);
      for (let x = 0; x <= VIEW_W; x += 4) {
        const wx = x + cx * speed;
        const y = base + Math.sin(wx * freq + seed) * amp + Math.sin(wx * freq * 2.7 + seed * 3) * amp * 0.4;
        ctx.lineTo(x, Math.floor(y - cy * speed * 0.5));
      }
      ctx.lineTo(VIEW_W, VIEW_H); ctx.fill();
    };
    layer(P.far, 0.15, 120, 18, 0.018, 1.3);
    layer(P.near, 0.3, 140, 14, 0.03, 4.1);
    // drifting lights (the game's namesake)
    for (let i = 0; i < 14; i++) {
      const t = titleT * (0.1 + hash(i, 7) * 0.15);
      const x = ((hash(i, 5) * VIEW_W + t * 40 - cx * 0.4) % (VIEW_W + 20) + VIEW_W + 20) % (VIEW_W + 20) - 10;
      const y = hash(i, 6) * VIEW_H + Math.sin(t * 3 + i) * 10;
      ctx.fillStyle = `rgba(111,247,210,${0.25 + 0.2 * Math.sin(titleT * 2 + i)})`;
      ctx.fillRect(Math.floor(x), Math.floor(y), 1, 1);
    }
  }

  function drawTiles(ctx, cx, cy) {
    const L = sim.lvl;
    const tx0 = Math.max(0, Math.floor(cx / TILE)), tx1 = Math.min(L.w - 1, Math.floor((cx + VIEW_W) / TILE));
    const ty0 = Math.max(0, Math.floor(cy / TILE)), ty1 = Math.min(L.h - 1, Math.floor((cy + VIEW_H) / TILE));
    const solid = (x, y) => x < 0 || x >= L.w || y < 0 || (y < L.h && L.tiles[y * L.w + x] === TILES.SOLID);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = L.tiles[ty * L.w + tx];
        const x = tx * TILE - Math.round(cx), y = ty * TILE - Math.round(cy);
        if (t === TILES.SOLID) {
          ctx.fillStyle = P.rock; ctx.fillRect(x, y, TILE, TILE);
          // texture speckles
          if (hash(tx, ty) > 0.6) { ctx.fillStyle = P.rockDark; ctx.fillRect(x + 1 + Math.floor(hash(ty, tx) * 5), y + 2 + Math.floor(hash(tx + 9, ty) * 4), 2, 1); }
          // lit edges where the block meets air
          if (!solid(tx, ty - 1)) { ctx.fillStyle = P.rockLight; ctx.fillRect(x, y, TILE, 2); ctx.fillStyle = P.accent; if (hash(tx, ty + 50) > 0.7) ctx.fillRect(x + 2, y - 1, 1, 1); }
          if (!solid(tx - 1, ty)) { ctx.fillStyle = P.rockDark; ctx.fillRect(x, y, 1, TILE); }
          if (!solid(tx + 1, ty)) { ctx.fillStyle = P.rockDark; ctx.fillRect(x + TILE - 1, y, 1, TILE); }
          if (!solid(tx, ty + 1) && ty + 1 < L.h) { ctx.fillStyle = P.rockDark; ctx.fillRect(x, y + TILE - 1, TILE, 1); }
        } else if (t === TILES.ONEWAY) {
          ctx.fillStyle = P.plank; ctx.fillRect(x, y, TILE, 2);
          ctx.fillStyle = '#8a6a3f'; ctx.fillRect(x, y + 2, TILE, 1); ctx.fillRect(x + 3, y + 3, 1, 2);
        } else if (t === TILES.SPIKE_UP || t === TILES.SPIKE_DOWN) {
          ctx.fillStyle = P.spike;
          for (let i = 0; i < 2; i++) {
            const bx = x + i * 4;
            if (t === TILES.SPIKE_UP) { ctx.fillRect(bx + 1, y + 4, 2, 1); ctx.fillRect(bx + 1, y + 5, 2, 3); ctx.fillRect(bx, y + 6, 4, 2); }
            else { ctx.fillRect(bx, y, 4, 2); ctx.fillRect(bx + 1, y + 2, 2, 2); }
          }
        } else if (t === TILES.SPRING) {
          const k = springT[ty * L.w + tx] > 0;
          ctx.fillStyle = '#7a6a9a'; ctx.fillRect(x + 1, y + 7, 6, 1);
          ctx.fillStyle = '#b8b0d8'; ctx.fillRect(x + 2, y + (k ? 3 : 5), 1, k ? 4 : 2); ctx.fillRect(x + 5, y + (k ? 3 : 5), 1, k ? 4 : 2);
          ctx.fillStyle = P.spring; ctx.fillRect(x, y + (k ? 2 : 4), TILE, 2);
        } else if (t === TILES.CRUMBLE) {
          const c = sim.crumbles[ty * L.w + tx];
          if (c && c.broken) {
            ctx.fillStyle = 'rgba(156,122,91,0.25)'; ctx.fillRect(x + 1, y + 1, 6, 6);
          } else {
            const shakeX = c && c.t >= 0 ? Math.round((Math.random() - 0.5) * 2) : 0;
            ctx.fillStyle = P.crumble; ctx.fillRect(x + shakeX, y, TILE, TILE);
            ctx.fillStyle = P.crumbleDark; ctx.fillRect(x + shakeX + 2, y + 2, 1, 3); ctx.fillRect(x + shakeX + 3, y + 4, 2, 1); ctx.fillRect(x + shakeX + 5, y + 1, 1, 2);
            ctx.fillStyle = '#c49a72'; ctx.fillRect(x + shakeX, y, TILE, 1);
          }
        }
      }
    }
  }

  function drawObjects(ctx, cx, cy) {
    const L = sim.lvl, t = titleT;
    // moving platforms
    for (const m of sim.platforms) {
      const x = Math.round(m.x - cx), y = Math.round(m.y - cy);
      ctx.fillStyle = '#4fd1c5'; ctx.fillRect(x, y, m.w, 2);
      ctx.fillStyle = '#2b7f8a'; ctx.fillRect(x, y + 2, m.w, 2);
      ctx.fillStyle = '#a5fff4'; for (let i = 2; i < m.w; i += 6) ctx.fillRect(x + i, y, 2, 1);
    }
    // gems
    for (const g of sim.gems) {
      if (g.got) continue;
      const x = g.tx * TILE - Math.round(cx) + 4, y = g.ty * TILE - Math.round(cy) + 4 + Math.round(Math.sin(t * 3 + g.tx) * 1.5);
      const w = Math.max(1, Math.round(Math.abs(Math.cos(t * 2 + g.ty)) * 3));
      ctx.fillStyle = 'rgba(111,247,210,0.25)'; ctx.fillRect(x - 4, y - 4, 8, 8);
      ctx.fillStyle = P.gem; ctx.fillRect(x - w, y - 1, w * 2, 2); ctx.fillRect(x - 1, y - 3, 2, 6);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, y - 2, 1, 1);
    }
    // checkpoints
    L.checkpoints.forEach((k, i) => {
      const on = sim.checkpointsHit[i];
      const x = k.tx * TILE - Math.round(cx), y = k.ty * TILE - Math.round(cy);
      ctx.fillStyle = '#d8d0ff'; ctx.fillRect(x + 1, y - 6, 1, 14);
      ctx.fillStyle = on ? P.flagOn : P.flag;
      const wave = Math.round(Math.sin(t * 6) * 1);
      ctx.fillRect(x + 2, y - 6, 5, 2); ctx.fillRect(x + 2, y - 4 + wave, 4, 2);
    });
    // exit portal
    const ex = L.exit.tx * TILE - Math.round(cx) + 4, ey = L.exit.ty * TILE - Math.round(cy) + 2;
    for (let r = 7; r > 0; r -= 2) {
      ctx.fillStyle = `rgba(255,227,138,${0.12 + 0.06 * (7 - r) + 0.05 * Math.sin(t * 4 + r)})`;
      ctx.fillRect(ex - Math.round(r * 0.6), ey - r, Math.round(r * 1.2), r * 2);
    }
    ctx.fillStyle = P.exit; ctx.fillRect(ex - 1, ey - 3 + Math.round(Math.sin(t * 5)), 2, 2);
  }

  function drawPlayer(ctx, cx, cy, alpha) {
    const p = sim.player;
    if (ghostRun && mode === 'play') {
      const k = Math.floor(sim.time * 30) * 2;
      if (k + 1 < ghostRun.length && ghostRun[k] >= 0) {
        ctx.fillStyle = 'rgba(255,227,138,0.35)';
        ctx.fillRect(Math.round(ghostRun[k] - cx), Math.round(ghostRun[k + 1] - cy), C.PW, C.PH);
      }
    }
    if (p.dead) return;
    const px = prevPX + (p.x - prevPX) * alpha, py = prevPY + (p.y - prevPY) * alpha;
    // dash afterimages
    for (const g of ghosts) {
      ctx.fillStyle = `rgba(87,214,255,${g.life * 3})`;
      ctx.fillRect(Math.round(g.x - cx), Math.round(g.y - cy), C.PW, C.PH);
    }
    const w = Math.round(C.PW * look.sqx), h = Math.round(C.PH * look.sqy);
    const x = Math.round(px - cx + (C.PW - w) / 2), y = Math.round(py - cy + C.PH - h);
    const hair = p.canDash ? P.dashReady : P.dashUsed;
    // body
    ctx.fillStyle = P.body; ctx.fillRect(x, y + 2, w, h - 2);
    // glowing crown shows whether the dash is ready
    ctx.fillStyle = hair; ctx.fillRect(x, y, w, 3);
    ctx.fillRect(p.facing > 0 ? x - 1 : x + w, y + 1, 1, 2);
    // eyes (blink now and then)
    const blink = (Math.floor(titleT * 10) % 37) === 0;
    ctx.fillStyle = P.eye;
    const ex = p.facing > 0 ? x + w - 3 : x + 1;
    if (!blink) { ctx.fillRect(ex, y + 3, 1, 2); ctx.fillRect(ex + 2, y + 3, 1, 2); }
    else ctx.fillRect(ex, y + 4, 3, 1);
    // feet
    ctx.fillStyle = '#b8b0d8'; ctx.fillRect(x, y + h - 1, 2, 1); ctx.fillRect(x + w - 2, y + h - 1, 2, 1);
  }

  function drawParticles(ctx, cx, cy) {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x - cx), Math.round(p.y - cy), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------------------------------------
  // Text (on the full-resolution canvas)
  // ---------------------------------------------------------------------------------------------
  function text(str, x, y, size, color, align, alpha) {
    sctx.globalAlpha = alpha === undefined ? 1 : alpha;
    sctx.font = `bold ${Math.round(size * scale)}px ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace`;
    sctx.textAlign = align || 'left'; sctx.textBaseline = 'middle';
    sctx.fillStyle = 'rgba(0,0,0,0.55)';
    sctx.fillText(str, offX + x * scale + Math.max(1, scale / 2), offY + y * scale + Math.max(1, scale / 2));
    sctx.fillStyle = color; sctx.fillText(str, offX + x * scale, offY + y * scale);
    sctx.globalAlpha = 1;
  }
  function panel(x, y, w, h) {
    sctx.fillStyle = 'rgba(12,10,30,0.82)';
    sctx.fillRect(offX + x * scale, offY + y * scale, w * scale, h * scale);
    sctx.strokeStyle = 'rgba(167,159,214,0.6)'; sctx.lineWidth = Math.max(1, scale / 2);
    sctx.strokeRect(offX + x * scale, offY + y * scale, w * scale, h * scale);
  }
  // Level hints are written for keyboards; on touch, name the on-screen buttons instead.
  const touchHint = h => h.replace('Arrows / WASD to move, Z or Space to jump', 'D-pad to move, JUMP to jump')
    .replace('X or Shift to dash in any direction', 'DASH + a d-pad direction dashes that way');
  const fmt = t => t === undefined ? '--:--.--' : `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;

  // ---------------------------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------------------------
  function draw(alpha) {
    const ctx = wctx;
    ctx.imageSmoothingEnabled = false;
    if (sim && mode !== 'title') {
      const cx = Math.round(cam.x + cam.sx), cy = Math.round(cam.y + cam.sy);
      drawBackground(ctx, cx, cy);
      drawTiles(ctx, cx, cy);
      drawObjects(ctx, cx, cy);
      drawPlayer(ctx, cx, cy, mode === 'play' ? alpha : 1);
      drawParticles(ctx, cx, cy);
      if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash * 2})`; ctx.fillRect(0, 0, VIEW_W, VIEW_H); }
    } else {
      drawBackground(ctx, titleT * 20, 0);
    }
    sctx.fillStyle = '#07060f'; sctx.fillRect(0, 0, screen.width, screen.height);
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(world, offX, offY, VIEW_W * scale, VIEW_H * scale);
    drawUI();
  }

  function drawTouch() {
    if (!touchUsed) return;
    const overlay = touchZone === 'overlay';
    for (const b of TOUCH_BTNS) {
      if (b.a === 'pause' && !pauseShown()) continue;
      const locked = b.a === 'dash' && mode === 'play' && sim && !sim.lvl.abilities.dash;
      const on = touchHeld[b.a] && !locked;
      const r = Math.min(b.w, b.h) * 0.22;
      sctx.globalAlpha = locked ? 0.35 : 1;
      sctx.beginPath();
      if (sctx.roundRect) sctx.roundRect(b.x, b.y, b.w, b.h, r); else sctx.rect(b.x, b.y, b.w, b.h);
      sctx.fillStyle = on ? 'rgba(111,247,210,0.45)' : overlay ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.08)';
      sctx.fill();
      sctx.strokeStyle = on ? 'rgba(111,247,210,0.9)' : 'rgba(167,159,214,0.55)';
      sctx.lineWidth = Math.max(1.5, b.w * 0.03); sctx.stroke();
      sctx.fillStyle = on ? '#ffffff' : 'rgba(244,241,255,0.85)';
      sctx.font = `bold ${Math.round(Math.min(b.w, b.h) * (b.label.length > 2 ? 0.24 : 0.38))}px ui-monospace, Menlo, Consolas, monospace`;
      sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
      sctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
      if (locked) {                       // a strike line: dash isn't available in this level
        sctx.beginPath(); sctx.moveTo(b.x + b.w * 0.18, b.y + b.h * 0.82); sctx.lineTo(b.x + b.w * 0.82, b.y + b.h * 0.18);
        sctx.strokeStyle = 'rgba(255,95,162,0.9)'; sctx.lineWidth = Math.max(2, b.w * 0.05); sctx.stroke();
      }
      sctx.globalAlpha = 1;
    }
  }

  function drawUI() {
    drawUIInner();
    drawTouch();
  }

  function drawUIInner() {
    const touch = touchUsed;
    const mute = touch ? (save.muted ? 'sound off (pause menu)' : 'sound on') : save.muted ? 'M: sound off' : 'M: sound on';
    if (mode === 'title') {
      const bob = Math.sin(titleT * 2) * 2;
      text('DRIFTLIGHT', VIEW_W / 2, 58 + bob, 22, P.text, 'center');
      text('a precision platformer', VIEW_W / 2, 80, 6, P.accent, 'center');
      text(touch ? 'Tap to start' : 'Press Z / Space to start', VIEW_W / 2, 118, 7, P.text, 'center', 0.6 + 0.4 * Math.sin(titleT * 4));
      text(touch ? 'D-pad: move   JUMP: jump   DASH: dash (from level 5)   II: pause' : 'Move: arrows/WASD   Jump: Z/Space   Dash: X/Shift   Pause: Esc', VIEW_W / 2, 150, 4.5, P.dim, 'center');
      text((touch ? '' : 'Gamepad and touch supported   ') + mute, VIEW_W / 2, 160, 4.5, P.dim, 'center');
      return;
    }
    if (mode === 'select') {
      panel(30, 14, 260, 152);
      text('SELECT LEVEL', VIEW_W / 2, 26, 9, P.text, 'center');
      LEVELS.forEach((L, i) => {
        const col = i % 3, row = Math.floor(i / 3);
        const x = 42 + col * 80, y = 40 + row * 38;
        const locked = i >= save.unlocked, sel = i === selectIndex;
        sctx.fillStyle = sel ? 'rgba(111,247,210,0.18)' : 'rgba(255,255,255,0.04)';
        sctx.fillRect(offX + x * scale, offY + y * scale, 76 * scale, 34 * scale);
        if (sel) { sctx.strokeStyle = P.accent; sctx.lineWidth = Math.max(1, scale / 2); sctx.strokeRect(offX + x * scale, offY + y * scale, 76 * scale, 34 * scale); }
        text(`${i + 1}`, x + 5, y + 7, 7, locked ? P.dim : P.accent);
        text(locked ? 'locked' : L.name, x + 14, y + 7, 4.6, locked ? P.dim : P.text);
        if (!locked) {
          text('best ' + fmt(save.best[i]), x + 5, y + 18, 4.3, P.dim);
          const md = medalFor(i, save.best[i]);
          if (md) text('\u25CF', x + 70, y + 18, 6, MEDAL_COLOR[md], 'right');
          const total = (L.map.join('').match(/o/g) || []).length;
          text(`gems ${save.gems[i] || 0}/${total}`, x + 5, y + 27, 4.3, (save.gems[i] || 0) === total ? P.gem : P.dim);
        }
      });
      text(touch ? 'D-pad: choose   JUMP or tap: play   DASH: back' : 'Arrows: choose   Z: play   X: back   ' + mute, VIEW_W / 2, 160, 4.5, P.dim, 'center');
      return;
    }
    // In-level HUD
    if (sim) {
      sctx.fillStyle = 'rgba(10,8,26,0.55)';
      sctx.fillRect(offX + 2 * scale, offY + 2 * scale, 150 * scale, 10 * scale);
      text(`${sim.levelIndex + 1}. ${sim.lvl.name}`, 5, 7, 4.6, P.text);
      text(fmt(sim.time), 78, 7, 4.6, P.accent);
      text(`x${sim.deaths}  gems ${sim.gemsGot}/${sim.gems.length}`, 112, 7, 4.3, P.dim);
      if (hintTimer > 0 && mode === 'play') {
        const a = Math.min(1, hintTimer);
        sctx.globalAlpha = a * 0.6; sctx.fillStyle = '#0a081a';
        sctx.fillRect(offX, offY + (VIEW_H - 15) * scale, VIEW_W * scale, 14 * scale); sctx.globalAlpha = 1;
        text(touch ? touchHint(sim.lvl.hint) : sim.lvl.hint, VIEW_W / 2, VIEW_H - 8, 4.6, P.text, 'center', a);
      }
      if (unlockBanner > 0 && mode === 'play') {
        const a = Math.min(1, unlockBanner);
        panel(80, 40, 160, 26);
        text(unlockText, VIEW_W / 2, 53, 7, P.exit, 'center', a);
      }
    }
    if (mode === 'pause') {
      panel(95, 40, 130, 100);
      text('PAUSED', VIEW_W / 2, 52, 9, P.text, 'center');
      PAUSE_ITEMS.forEach((it, i) => {
        const label = it === 'Sound' ? (save.muted ? 'Sound: off' : 'Sound: on') : it;
        text((i === menuIndex ? '> ' : '  ') + label, 112, 70 + i * 13, 6, i === menuIndex ? P.accent : P.text);
      });
    } else if (mode === 'clear') {
      const c = clearInfo;
      panel(80, 36, 160, 108);
      text('LEVEL CLEAR', VIEW_W / 2, 50, 9, P.accent, 'center');
      text('time   ' + fmt(c.time) + (c.newBest ? '  new best!' : ''), 96, 70, 5.5, c.newBest ? P.exit : P.text);
      text('best   ' + fmt(c.best), 96, 82, 5.5, P.dim);
      const md = medalFor(c.i, c.time);
      text(`deaths ${c.deaths}`, 96, 94, 5.5, P.text);
      text(`${md} medal`, 224, 94, 5.5, MEDAL_COLOR[md], 'right');
      text(`gold ${MEDALS[c.i][0]}s  silver ${MEDALS[c.i][1]}s`, 224, 106, 4.2, P.dim, 'right');
      text(`gems   ${c.gems}/${c.total}`, 96, 106, 5.5, c.gems === c.total ? P.gem : P.text);
      const next = c.i + 1 < LEVELS.length ? 'next level' : 'finish';
      text(touch ? 'Tap: ' + next + '   (retry from the pause menu)' : 'Z: ' + next + '   R: retry', VIEW_W / 2, 128, 5, P.text, 'center', 0.6 + 0.4 * Math.sin(titleT * 4));
    } else if (mode === 'end') {
      panel(50, 30, 220, 120);
      const total = LEVELS.reduce((a, _, i) => a + (save.best[i] || 0), 0);
      const gems = LEVELS.reduce((a, _, i) => a + (save.gems[i] || 0), 0);
      const gemsAll = LEVELS.reduce((a, L) => a + (L.map.join('').match(/o/g) || []).length, 0);
      text('YOU REACHED THE LIGHT', VIEW_W / 2, 50, 9, P.exit, 'center');
      text('sum of best times  ' + fmt(total), VIEW_W / 2, 76, 6, P.text, 'center');
      text(`gems collected  ${gems}/${gemsAll}`, VIEW_W / 2, 90, 6, gems === gemsAll ? P.gem : P.text, 'center');
      text('Thanks for playing!', VIEW_W / 2, 110, 6, P.accent, 'center');
      text(touch ? 'Tap: level select' : 'Z: level select', VIEW_W / 2, 132, 5, P.dim, 'center');
    }
  }

  // Expose a tiny hook for automated browser tests (start a level, read state).
  window.__driftlight = { startLevel: i => startLevel(i), tick: now => frame(now), get sim() { return sim; }, get mode() { return mode; },
    get touch() { return { zone: touchZone, buttons: TOUCH_BTNS, pad: PAD, held: touchHeld, used: touchUsed, offX, offY, scale, gameW: VIEW_W * scale, gameH: VIEW_H * scale }; },
    get banner() { return unlockBanner > 0 ? unlockText : ''; }, get save() { return save; } };

  // Optional deep links: #level=3 jumps straight into a level, #select opens level select.
  if (/touch/.test(location.hash)) { touchUsed = true; resize(); }   // preview the on-screen controls on desktop
  const m = /level=(\d+)/.exec(location.hash);
  if (m) { const i = Math.min(LEVELS.length, Math.max(1, +m[1])) - 1; save.unlocked = Math.max(save.unlocked, i + 1); startLevel(i); }
  else if (location.hash === '#select') mode = 'select';

  requestAnimationFrame(frame);
})();
