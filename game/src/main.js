// main.js — Aurora Rescue game state, camera work, and the main loop.
// Modes: title (attract flight) → fly → pause / win / crash.

import { buildWorld, RINGS, RUNWAY, clamp, angleLerp, lerp } from './world.js';
import { newPlane, stepFlight, forwardVector } from './flight.js';
import { Renderer } from './render3d.js';
import { Input } from './input.js';
import { SoundBank } from './audio.js';
import { drawHud, drawCockpit, drawTitle, drawPause, drawWin, drawCrash } from './hud.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7) >>> 0;
const shot = params.get('shot');

const glCanvas = document.getElementById('gl');
const hudCanvas = document.getElementById('hud');
const hudCtx = hudCanvas.getContext('2d');

const world = buildWorld(seed);
const renderer = new Renderer(glCanvas, world);
const sound = new SoundBank();

const game = {
  world,
  mode: 'title',
  plane: newPlane(),
  ringsDone: 0,
  crates: [],
  elapsed: 0,
  time: 0,
  cockpit: false,
  muted: false,
  banner: null,
  crashReason: '',
  landingGrade: 'Smooth',
  startButton: null,
  camera: { eye: [0, 60, 620], target: [0, 40, 0], up: [0, 1, 0] },
  camPos: null, camTarget: null,
  stallBeepAt: 0,
};

function resetRun() {
  game.plane = newPlane();
  game.ringsDone = 0;
  game.crates = [];
  game.elapsed = 0;
  game.banner = null;
  game.camPos = null;
}
function startRun() {
  sound.ensure();
  resetRun();
  game.mode = 'fly';
  showBanner('Rescue run started', 'Throttle up with Shift — rotate at 110 km/h', '#5df08a', 3.4);
}
function showBanner(text, sub, color, seconds = 2.6) {
  game.banner = { text, sub, color, until: game.time + seconds };
}

const input = new Input(glCanvas, {
  onKey(key) {
    if (key === 'enter' || key === ' ') {
      if (game.mode === 'title' || game.mode === 'win' || game.mode === 'crash') startRun();
    } else if (key === 'r') {
      if (game.mode !== 'title') startRun();
    } else if (key === 'c') {
      game.cockpit = !game.cockpit;
    } else if (key === 'm') {
      game.muted = !game.muted;
      sound.setMuted(game.muted);
    } else if (key === 'p' || key === 'escape') {
      if (game.mode === 'fly') game.mode = 'pause';
      else if (game.mode === 'pause') game.mode = 'fly';
    }
  },
  onPointer(nx, ny) {
    sound.ensure();
    if (game.mode === 'title') {
      const b = game.startButton;
      if (!b || (nx >= b.x && nx <= b.x + b.w && ny >= b.y && ny <= b.y + b.h)) startRun();
    } else if (game.mode === 'win' || game.mode === 'crash') startRun();
  },
  onWheel(delta) {
    if (game.mode === 'fly')
      game.plane.throttle = clamp(game.plane.throttle + delta, 0, 1);
  },
});

// Attract-mode flight for the title screen: a gentle circuit over the fjord.
function titleFlight(dt) {
  const p = game.plane;
  const t = game.time * 0.055;
  const cx = 60, cz = -620, radius = 560;
  const nx = cx + Math.cos(t) * radius, nz = cz + Math.sin(t) * radius;
  p.heading = Math.atan2(nx - p.x, -(nz - p.z));
  p.x = nx; p.z = nz;
  p.y = 175 + Math.sin(game.time * 0.4) * 16;
  p.pitch = Math.cos(game.time * 0.4) * 0.05;
  p.roll = -0.42;
  p.speed = 52; p.throttle = 0.72; p.airborne = true;
  p.propAngle += dt * 42;
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === 'takeoff') {
      showBanner('Airborne!', 'Follow the beacon to the first ring', '#4fe3ff', 2.2);
    } else if (ev.type === 'ring') {
      game.ringsDone = ev.index + 1;
      const camp = world.camps[ev.index];
      game.crates.push({ x: game.plane.x, y: game.plane.y - 4, z: game.plane.z, vy: 0, spin: 0, landed: false, camp });
      sound.ringChime(ev.index);
      if (game.ringsDone >= RINGS.length)
        showBanner('All 8 camps supplied!', 'Bring her home — land on the snow runway', '#5df08a', 3.6);
      else
        showBanner(`Supplies away — ${camp.name}`, `${game.ringsDone} of ${RINGS.length} camps reached`, '#ffb340', 2.6);
    } else if (ev.type === 'landed') {
      sound.snowHiss();
      if (ev.onRunway && game.ringsDone >= RINGS.length) {
        game.landingGrade = ev.grade;
        game.mode = 'win';
        sound.fanfare();
      } else if (ev.onRunway) {
        showBanner(`${ev.grade} touchdown`, 'More camps are waiting — throttle up and go again', '#4fe3ff', 3);
      } else {
        showBanner(`${ev.grade} landing on the ice`, 'Roll out, turn around, and take off again', '#4fe3ff', 3);
      }
    } else if (ev.type === 'crash') {
      game.crashReason = ev.reason;
      game.mode = 'crash';
      sound.thud();
    }
  }
}

function updateCrates(dt) {
  for (const crate of game.crates) {
    if (crate.landed) continue;
    crate.vy = Math.min(crate.vy + dt * 9, 13); // parachute descent
    crate.y -= crate.vy * dt;
    crate.spin += dt * 0.7;
    // Drift toward the camp it was dropped for.
    crate.x = lerp(crate.x, crate.camp.x, dt * 0.35);
    crate.z = lerp(crate.z, crate.camp.z, dt * 0.35);
    const gy = Math.max(0, world.terrainHeight(crate.x, crate.z)) + 1.8;
    if (crate.y <= gy) { crate.y = gy; crate.landed = true; }
  }
}

function updateCamera(dt) {
  const p = game.plane;
  const f = forwardVector(p);
  let eye, target, up = [0, 1, 0];
  if (game.cockpit && game.mode !== 'title') {
    eye = [p.x + f.x * 1.5, p.y + 2.1, p.z + f.z * 1.5];
    target = [p.x + f.x * 120, p.y + 2.1 + f.y * 120, p.z + f.z * 120];
    const cr = Math.cos(p.roll), sr = Math.sin(p.roll);
    up = [sr * Math.cos(p.heading), cr, sr * Math.sin(p.heading)];
    game.camera = { eye, target, up };
    game.camPos = eye; game.camTarget = target;
    return;
  }
  // Chase camera: behind and above, smoothed so it never fights the pilot.
  const back = game.mode === 'title' ? 40 : 34;
  const desired = [
    p.x - Math.sin(p.heading) * back,
    p.y + 11 + Math.max(0, -p.pitch) * 14,
    p.z + Math.cos(p.heading) * back,
  ];
  const look = [p.x + f.x * 55, p.y + 3 + f.y * 30, p.z + f.z * 55];
  if (!game.camPos) { game.camPos = desired; game.camTarget = look; }
  const k = 1 - Math.exp(-dt * (game.mode === 'title' ? 2.2 : 4.2));
  game.camPos = game.camPos.map((v, i) => lerp(v, desired[i], k));
  game.camTarget = game.camTarget.map((v, i) => lerp(v, look[i], 1 - Math.exp(-dt * 6)));
  // Never sink the camera under the snow.
  const floorY = world.terrainHeight(game.camPos[0], game.camPos[2]) + 3.5;
  if (game.camPos[1] < floorY) game.camPos[1] = floorY;
  game.camera = { eye: game.camPos, target: game.camTarget, up };
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  for (const canvas of [glCanvas, hudCanvas]) {
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
  }
}
window.addEventListener('resize', resize);
resize();

// Screenshot staging (?shot=…): deterministic poses for the entry's images.
function stageShot(name) {
  const p = game.plane;
  game.crates = [];
  if (name === 'title') {
    game.mode = 'title';
    game.time = 26;
    titleFlight(0.016);
    game.ringsDone = 0;
  } else if (name === 'chase') {
    game.mode = 'fly'; game.cockpit = false; game.elapsed = 96;
    game.ringsDone = 1;
    Object.assign(p, { x: -98, y: 124, z: -268, heading: 0.31, pitch: 0.03, roll: -0.30, speed: 54, throttle: 0.78, airborne: true });
    game.crates = [{ x: -30, y: 60, z: -400, vy: 8, spin: 0.4, landed: false, camp: world.camps[0] }];
    showBanner('Supplies away — Camp Aila', '1 of 8 camps reached', '#ffb340', 99);
  } else if (name === 'cockpit') {
    game.mode = 'fly'; game.cockpit = true; game.elapsed = 402;
    game.ringsDone = 8;
    Object.assign(p, { x: RUNWAY.x + 4, y: 58, z: -330, heading: Math.PI - 0.02, pitch: -0.06, roll: 0.04, speed: 41, throttle: 0.34, airborne: true });
  } else if (name === 'win') {
    game.mode = 'win'; game.cockpit = false; game.elapsed = 487;
    game.ringsDone = 8; game.landingGrade = 'Feather';
    Object.assign(p, { x: RUNWAY.x, y: RUNWAY.y + 2.2, z: 330, heading: 0, pitch: 0, roll: 0, speed: 0, throttle: 0, airborne: false });
    game.crates = world.camps.map(camp => ({
      x: camp.x, y: Math.max(0, world.terrainHeight(camp.x, camp.z)) + 1.8, z: camp.z,
      vy: 0, spin: 0.3, landed: true, camp,
    }));
  }
  game.camPos = null;
  updateCamera(10); // snap the camera into place
}
if (shot) stageShot(shot);

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (game.mode !== 'pause') {
    game.time += dt;
    if (game.mode === 'title') {
      titleFlight(dt);
    } else if (game.mode === 'fly') {
      game.elapsed += dt;
      const events = stepFlight(game.plane, input.snapshot(), dt, world, game.ringsDone);
      handleEvents(events);
      if (game.plane.stalled && game.time > game.stallBeepAt) {
        sound.stallWarning();
        game.stallBeepAt = game.time + 0.85;
      }
    } else if (game.mode === 'win' || game.mode === 'crash') {
      game.plane.propAngle += dt * 2;
      game.plane.speed = Math.max(0, game.plane.speed - dt * 9);
    }
    updateCrates(dt);
    updateCamera(dt);
    sound.update(game.plane.throttle, game.plane.speed, game.plane.airborne);
  }

  renderer.render({
    plane: game.plane, ringsDone: game.ringsDone, crates: game.crates,
    camera: game.camera, cockpit: game.cockpit && game.mode !== 'title',
  }, game.mode === 'pause' ? 0 : dt);

  const W = hudCanvas.width, H = hudCanvas.height;
  hudCtx.clearRect(0, 0, W, H);
  hudCtx.save();
  hudCtx.scale(W / 1280, H / 720);
  if (game.mode === 'title') {
    drawTitle(hudCtx, 1280, 720, game);
  } else {
    if (game.cockpit) drawCockpit(hudCtx, 1280, 720, game);
    drawHud(hudCtx, 1280, 720, game);
    if (game.mode === 'pause') drawPause(hudCtx, 1280, 720);
    if (game.mode === 'win') drawWin(hudCtx, 1280, 720, game);
    if (game.mode === 'crash') drawCrash(hudCtx, 1280, 720, game);
  }
  hudCtx.restore();
}
requestAnimationFrame(frame);

// Test hooks: the playtest drives the real game through these.
window.__game = {
  game, world, startRun, stageShot,
  step(inputOverride, seconds) {
    const steps = Math.max(1, Math.round(seconds / (1 / 60)));
    for (let i = 0; i < steps; i++) {
      game.time += 1 / 60;
      if (game.mode === 'fly') {
        game.elapsed += 1 / 60;
        handleEvents(stepFlight(game.plane, inputOverride, 1 / 60, world, game.ringsDone));
      }
      updateCrates(1 / 60);
    }
    updateCamera(1);
    return this.state();
  },
  state() {
    const p = game.plane;
    return {
      mode: game.mode, ringsDone: game.ringsDone, elapsed: game.elapsed,
      x: p.x, y: p.y, z: p.z, speed: p.speed, throttle: p.throttle,
      heading: p.heading, pitch: p.pitch, roll: p.roll,
      airborne: p.airborne, stalled: p.stalled, cockpit: game.cockpit,
      crashReason: game.crashReason, landingGrade: game.landingGrade,
    };
  },
};
