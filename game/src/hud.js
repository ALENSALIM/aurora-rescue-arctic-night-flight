// hud.js — 2D overlay: flight HUD, compass tape, minimap, cockpit gauges,
// title / pause / win / crash screens. Drawn over the WebGL world.

import { RINGS, RUNWAY, fjordCenterX, clamp } from './world.js';
import { headingDegrees, STALL_SPEED } from './flight.js';

const INK = '#eaf4ff', DIM = 'rgba(190,215,245,0.75)';
const AMBER = '#ffb340', CYAN = '#4fe3ff', GREEN = '#5df08a', RED = '#ff5a4e';

export function formatTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function panel(ctx, x, y, w, h, r = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(6,16,38,0.62)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,190,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
function label(ctx, text, x, y, size = 15, color = DIM, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px "Segoe UI", Arial, sans-serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

// Always-on HUD: altitude / speed / heading, rings, timer, throttle, minimap.
export function drawHud(ctx, W, H, game) {
  const p = game.plane;
  const alt = Math.max(0, Math.round(p.y - game.world.terrainHeight(p.x, p.z)));
  const spd = Math.round(p.speed * 3.6);
  const hdg = Math.round(headingDegrees(p));

  // Top-left instrument cluster.
  panel(ctx, 18, 16, 300, 104);
  label(ctx, 'ALT', 38, 40, 14); label(ctx, `${alt} m`, 92, 40, 27, INK, 'left', 700);
  label(ctx, 'SPD', 38, 74, 14); label(ctx, `${spd} km/h`, 92, 74, 27, p.stalled ? RED : INK, 'left', 700);
  label(ctx, 'HDG', 38, 104, 14); label(ctx, `${String(hdg).padStart(3, '0')}°`, 92, 104, 22, INK, 'left', 700);
  // Throttle bar.
  label(ctx, 'THR', 205, 104, 13);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(240, 97, 62, 13);
  ctx.fillStyle = p.throttle > 0.85 ? AMBER : GREEN;
  ctx.fillRect(240, 97, 62 * p.throttle, 13);

  // Compass tape across the top centre.
  drawCompass(ctx, W / 2, 44, headingDegrees(p));

  // Rings + timer, top-right beside the minimap.
  panel(ctx, W - 342, 16, 324, 104);
  label(ctx, `SUPPLY RINGS  ${game.ringsDone} / ${RINGS.length}`, W - 322, 40, 19, INK, 'left', 700);
  for (let i = 0; i < RINGS.length; i++) {
    ctx.beginPath();
    ctx.arc(W - 306 + i * 34, 72, 11, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = i < game.ringsDone ? GREEN : i === game.ringsDone ? (i % 2 ? CYAN : AMBER) : 'rgba(200,220,245,0.35)';
    ctx.stroke();
  }
  label(ctx, formatTime(game.elapsed), W - 40, 102, 20, INK, 'right', 700);
  label(ctx, game.cockpit ? 'COCKPIT · C' : 'CHASE · C', W - 322, 102, 13, DIM);

  drawMinimap(ctx, W - 196, 134, 178, 238, game);

  // Objective line + distance to the next ring / runway.
  const target = game.ringsDone < RINGS.length ? RINGS[game.ringsDone] : { x: RUNWAY.x, y: RUNWAY.y, z: 300 };
  const dist = Math.round(Math.hypot(p.x - target.x, p.z - target.z));
  const what = game.ringsDone < RINGS.length
    ? `Drop supplies at ${RINGS[game.ringsDone].camp} — ${dist} m`
    : `All camps supplied! Land on the snow runway — ${dist} m`;
  if (game.mode === 'fly' || game.mode === 'pause') {
    const oy = game.cockpit ? H - 276 : H - 64;
    panel(ctx, W / 2 - 280, oy, 560, 44, 12);
    label(ctx, what, W / 2, oy + 22, 19, INK, 'center', 600);
  }

  // Direction arrow to the target, under the compass.
  const bearing = Math.atan2(target.x - p.x, -(target.z - p.z));
  let rel = bearing - p.heading;
  ctx.save();
  ctx.translate(W / 2, 96); ctx.rotate(rel);
  ctx.beginPath();
  ctx.moveTo(0, -13); ctx.lineTo(9, 10); ctx.lineTo(0, 4); ctx.lineTo(-9, 10); ctx.closePath();
  ctx.fillStyle = game.ringsDone < RINGS.length && game.ringsDone % 2 ? CYAN : AMBER;
  ctx.fill();
  ctx.restore();

  if (p.stalled && game.mode === 'fly') {
    const blink = Math.floor(game.time * 3) % 2 === 0;
    if (blink) {
      panel(ctx, W / 2 - 170, 150, 340, 52, 12);
      label(ctx, '⚠ STALL — nose down, add power', W / 2, 177, 21, RED, 'center', 800);
    }
  }
  if (game.banner && game.time < game.banner.until) {
    ctx.save();
    ctx.globalAlpha = clamp((game.banner.until - game.time) / 0.5, 0, 1);
    label(ctx, game.banner.text, W / 2, 210, 34, game.banner.color || INK, 'center', 800);
    if (game.banner.sub) label(ctx, game.banner.sub, W / 2, 248, 19, DIM, 'center', 600);
    ctx.restore();
  }
  if (game.muted) label(ctx, 'MUTED · M', 24, H - 30, 14, DIM);
}

function drawCompass(ctx, cx, cy, hdg) {
  panel(ctx, cx - 190, cy - 26, 380, 52, 12);
  ctx.save();
  ctx.beginPath(); ctx.rect(cx - 182, cy - 24, 364, 48); ctx.clip();
  const pxPerDeg = 3.4;
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const x = cx + (deg - hdg + (deg - hdg > 180 ? -360 : deg - hdg < -180 ? 360 : 0)) * pxPerDeg;
    if (x < cx - 185 || x > cx + 185) continue;
    const major = deg % 45 === 0;
    ctx.strokeStyle = major ? INK : DIM; ctx.lineWidth = major ? 2.4 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, cy + 8); ctx.lineTo(x, cy + (major ? 20 : 15)); ctx.stroke();
    if (major) {
      const name = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[deg];
      label(ctx, name, x, cy - 10, 17, deg === 0 ? AMBER : INK, 'center', 700);
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(cx, cy + 24); ctx.lineTo(cx - 8, cy + 34); ctx.lineTo(cx + 8, cy + 34); ctx.closePath();
  ctx.fillStyle = AMBER; ctx.fill();
}

function drawMinimap(ctx, x, y, w, h, game) {
  panel(ctx, x, y, w, h, 12);
  const sx = v => x + (v + 950) / 1900 * w;
  const sz = v => y + (v + 1950) / 2750 * h;
  // Fjord channel.
  ctx.beginPath();
  for (let z = 700; z >= -1950; z -= 90) {
    const px = sx(fjordCenterX(z)), py = sz(z);
    z === 700 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.strokeStyle = 'rgba(90,170,240,0.55)'; ctx.lineWidth = 15; ctx.lineCap = 'round'; ctx.stroke();
  // Runway + village.
  ctx.fillStyle = '#fff';
  ctx.fillRect(sx(RUNWAY.x) - 2, sz(RUNWAY.zFar), 4, sz(RUNWAY.zNear) - sz(RUNWAY.zFar));
  ctx.beginPath(); ctx.arc(sx(-40), sz(430), 4, 0, Math.PI * 2);
  ctx.fillStyle = AMBER; ctx.fill();
  // Rings.
  RINGS.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(sx(r.x), sz(r.z), i === game.ringsDone ? 7 : 5, 0, Math.PI * 2);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = i < game.ringsDone ? GREEN : i === game.ringsDone ? (i % 2 ? CYAN : AMBER) : 'rgba(210,230,250,0.6)';
    ctx.stroke();
  });
  // Plane arrow.
  const p = game.plane;
  ctx.save();
  ctx.translate(sx(p.x), sz(p.z)); ctx.rotate(p.heading);
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath();
  ctx.fillStyle = '#ff7a1a'; ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.restore();
  label(ctx, 'FJORD MAP', x + 12, y + 16, 12, DIM);
}

// Cockpit view: a lit instrument panel across the bottom of the screen.
export function drawCockpit(ctx, W, H, game) {
  const p = game.plane;
  const top = H - 212;
  // Panel body with a glareshield curve.
  const grad = ctx.createLinearGradient(0, top, 0, H);
  grad.addColorStop(0, '#1c2739'); grad.addColorStop(1, '#0a101d');
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, top + 46);
  ctx.quadraticCurveTo(W / 2, top - 34, W, top + 46);
  ctx.lineTo(W, H); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
  // Windscreen pillars.
  ctx.fillStyle = 'rgba(10,16,28,0.9)';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(64, 0); ctx.lineTo(150, top + 30); ctx.lineTo(0, top + 60); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(W, 0); ctx.lineTo(W - 64, 0); ctx.lineTo(W - 150, top + 30); ctx.lineTo(W, top + 60); ctx.closePath(); ctx.fill();
  // Orange nose cowling peeking over the panel.
  ctx.beginPath();
  ctx.ellipse(W / 2, top + 26, 190, 44, 0, Math.PI, Math.PI * 2);
  ctx.fillStyle = '#e8640f'; ctx.fill();
  ctx.beginPath();
  ctx.ellipse(W / 2, top + 20, 120, 30, 0, Math.PI, Math.PI * 2);
  ctx.fillStyle = '#f57d22'; ctx.fill();

  const cy = top + 118;
  gauge(ctx, W / 2 - 330, cy, 74, 'AIRSPEED', 'km/h', p.speed * 3.6, 0, 300,
    v => v < STALL_SPEED * 3.6 ? RED : INK);
  gauge(ctx, W / 2 - 165, cy, 74, 'ALTITUDE', 'm',
    Math.max(0, p.y - game.world.terrainHeight(p.x, p.z)), 0, 500, () => INK);
  drawHorizon(ctx, W / 2, cy, 80, p.pitch, p.roll);
  gauge(ctx, W / 2 + 165, cy, 74, 'HEADING', 'deg', headingDegrees(p), 0, 360, () => CYAN, true);
  // Throttle quadrant.
  const qx = W / 2 + 320;
  label(ctx, 'THROTTLE', qx, cy - 82, 14, DIM, 'center', 700);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.roundRect(qx - 20, cy - 62, 40, 132, 10); ctx.fill();
  ctx.fillStyle = p.throttle > 0.85 ? AMBER : GREEN;
  const th = 132 * p.throttle;
  ctx.beginPath(); ctx.roundRect(qx - 20, cy + 70 - th, 40, th, 10); ctx.fill();
  label(ctx, `${Math.round(p.throttle * 100)}%`, qx, cy + 92, 19, INK, 'center', 700);
  // Warning lamps.
  const lamps = [
    ['STALL', p.stalled, RED], ['RING', game.ringsDone < RINGS.length, AMBER],
    ['GEAR SKI', true, GREEN], ['AURORA', true, CYAN],
  ];
  lamps.forEach(([name, on, color], i) => {
    const lx = W / 2 - 430 + i * 0; // stacked at far left
    const ly = top + 66 + i * 40;
    ctx.beginPath(); ctx.arc(96, ly, 9, 0, Math.PI * 2);
    ctx.fillStyle = on ? color : 'rgba(255,255,255,0.14)'; ctx.fill();
    if (on) { ctx.shadowColor = color; ctx.shadowBlur = 14; ctx.fill(); ctx.shadowBlur = 0; }
    label(ctx, name, 114, ly, 14, on ? INK : DIM);
    void lx;
  });
}

function gauge(ctx, cx, cy, r, title, unit, value, min, max, colorOf, compass = false) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#0d1626'; ctx.fill();
  ctx.strokeStyle = 'rgba(150,205,255,0.55)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r - 9, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(150,205,255,0.16)'; ctx.lineWidth = 1.5; ctx.stroke();
  const frac = clamp((value - min) / (max - min), 0, 1);
  const start = compass ? -Math.PI / 2 : Math.PI * 0.75;
  const sweep = compass ? Math.PI * 2 : Math.PI * 1.5;
  for (let i = 0; i <= 10; i++) {
    const a = start + sweep * i / 10;
    const inner = r - (i % 5 === 0 ? 22 : 15);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
    ctx.strokeStyle = DIM; ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.4; ctx.stroke();
  }
  if (compass) {
    ['N', 'E', 'S', 'W'].forEach((n, i) => {
      const a = -Math.PI / 2 + i * Math.PI / 2;
      label(ctx, n, cx + Math.cos(a) * (r - 34), cy + Math.sin(a) * (r - 34), 17,
        n === 'N' ? AMBER : INK, 'center', 700);
    });
  }
  const na = start + sweep * frac;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(na) * 14, cy - Math.sin(na) * 14);
  ctx.lineTo(cx + Math.cos(na) * (r - 18), cy + Math.sin(na) * (r - 18));
  ctx.strokeStyle = colorOf(value); ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#dfeaf8'; ctx.fill();
  label(ctx, title, cx, cy + r * 0.52, 13, DIM, 'center', 700);
  label(ctx, `${Math.round(value)} ${unit}`, cx, cy + r * 0.74, 16, INK, 'center', 700);
}

function drawHorizon(ctx, cx, cy, r, pitch, roll) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy); ctx.rotate(-roll);
  const dy = clamp(pitch, -0.6, 0.6) * r * 1.5;
  ctx.fillStyle = '#2d6db4'; ctx.fillRect(-r * 1.6, -r * 1.6 + dy, r * 3.2, r * 1.6);
  ctx.fillStyle = '#e8f0fa'; ctx.fillRect(-r * 1.6, dy, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, dy); ctx.lineTo(r * 1.6, dy); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.6;
  for (const off of [-36, -18, 18, 36]) {
    ctx.beginPath(); ctx.moveTo(-26, dy + off); ctx.lineTo(26, dy + off); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(150,205,255,0.55)'; ctx.lineWidth = 3; ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = AMBER; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 44, cy); ctx.lineTo(cx - 14, cy); ctx.lineTo(cx - 14, cy + 10);
  ctx.moveTo(cx + 44, cy); ctx.lineTo(cx + 14, cy); ctx.lineTo(cx + 14, cy + 10);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fillStyle = AMBER; ctx.fill();
  label(ctx, 'ATTITUDE', cx, cy + r * 0.72, 13, 'rgba(20,40,70,0.85)', 'center', 700);
}

// ---------- full screens ----------
export function drawTitle(ctx, W, H, game) {
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(3,10,28,0.88)');
  grad.addColorStop(0.55, 'rgba(3,10,28,0.55)');
  grad.addColorStop(1, 'rgba(3,10,28,0.08)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  label(ctx, 'AURORA RESCUE', 70, 118, 72, INK, 'left', 800);
  label(ctx, 'Arctic Night Flight', 74, 172, 34, CYAN, 'left', 600);
  const lines = [
    'Eight camps are stranded on the frozen fjord under the aurora.',
    'Fly the orange ski-plane through every glowing ring to drop',
    'their supplies, then land back on the snow runway by the village.',
  ];
  lines.forEach((t, i) => label(ctx, t, 74, 226 + i * 30, 20, 'rgba(225,240,255,0.92)'));
  drawRouteSketch(ctx, 74, 336, 330, 218, game);
  const controls = [
    'Shift / W — throttle up      Ctrl / S — throttle down',
    '↑ ↓ pitch      ← → or A / D roll      Q / E rudder',
    'C camera      P pause      M mute      R restart',
    'Mouse: drag to steer, wheel for throttle',
  ];
  controls.forEach((t, i) => label(ctx, t, 74, 596 + i * 27, 17, DIM));
  // Start button (also Enter / click anywhere).
  const bx = W - 430, by = H - 150, bw = 340, bh = 78;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 18);
  ctx.fillStyle = '#e8640f'; ctx.fill();
  ctx.strokeStyle = '#ffd9ae'; ctx.lineWidth = 2.5; ctx.stroke();
  label(ctx, '▶  START RESCUE', bx + bw / 2, by + bh / 2, 30, '#fff', 'center', 800);
  game.startButton = { x: bx / W, y: by / H, w: bw / W, h: bh / H };
}

function drawRouteSketch(ctx, x, y, w, h, game) {
  panel(ctx, x, y, w, h, 14);
  label(ctx, 'RESCUE ROUTE', x + 16, y + 22, 14, DIM, 'left', 700);
  const sx = v => x + 18 + (v + 520) / 1240 * (w - 36);
  const sz = v => y + 34 + (v + 1850) / 2450 * (h - 52);
  ctx.beginPath();
  for (let z = 600; z >= -1850; z -= 110) {
    const px = sx(fjordCenterX(z)), py = sz(z);
    z === 600 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.strokeStyle = 'rgba(90,170,240,0.5)'; ctx.lineWidth = 13; ctx.lineCap = 'round'; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(sx(RUNWAY.x), sz(440));
  RINGS.forEach(r => ctx.lineTo(sx(r.x), sz(r.z)));
  ctx.lineTo(sx(RUNWAY.x), sz(300));
  ctx.strokeStyle = 'rgba(255,210,130,0.85)'; ctx.lineWidth = 2.2;
  ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
  RINGS.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(sx(r.x), sz(r.z), 6.5, 0, Math.PI * 2);
    ctx.lineWidth = 3; ctx.strokeStyle = i % 2 ? CYAN : AMBER; ctx.stroke();
  });
  label(ctx, '✈ runway', sx(RUNWAY.x) + 8, sz(440), 13, INK);
  void game;
}

export function drawPause(ctx, W, H) {
  ctx.fillStyle = 'rgba(3,9,24,0.55)'; ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 240, H / 2 - 130, 480, 260, 20);
  label(ctx, 'PAUSED', W / 2, H / 2 - 74, 44, INK, 'center', 800);
  label(ctx, 'The aurora waits for no one — well, just this once.', W / 2, H / 2 - 26, 17, DIM, 'center');
  label(ctx, 'P / Esc — resume      R — restart      M — mute', W / 2, H / 2 + 30, 18, INK, 'center', 600);
  label(ctx, 'Shift/W throttle · arrows pitch & roll · Q/E rudder · C camera', W / 2, H / 2 + 72, 15, DIM, 'center');
}

export function drawWin(ctx, W, H, game) {
  ctx.fillStyle = 'rgba(3,12,26,0.45)'; ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 320, 120, 640, 470, 22);
  label(ctx, 'ALL CAMPS SUPPLIED!', W / 2, 188, 46, GREEN, 'center', 800);
  label(ctx, 'Eight crates dropped under the aurora, and you brought her home.', W / 2, 238, 19, DIM, 'center');
  const stars = game.landingGrade === 'Feather' ? 3 : game.landingGrade === 'Smooth' ? 2 : 1;
  for (let i = 0; i < 3; i++)
    label(ctx, i < stars ? '★' : '☆', W / 2 + (i - 1) * 86, 316, 72, i < stars ? AMBER : 'rgba(200,220,245,0.35)', 'center', 800);
  const rows = [
    ['Flight time', formatTime(game.elapsed)],
    ['Supply rings', `${game.ringsDone} / ${RINGS.length}`],
    ['Landing grade', `${game.landingGrade} touchdown`],
  ];
  rows.forEach(([k, v], i) => {
    label(ctx, k, W / 2 - 220, 404 + i * 44, 20, DIM);
    label(ctx, v, W / 2 + 220, 404 + i * 44, 22, INK, 'right', 700);
  });
  label(ctx, 'Press R or Enter to fly the rescue again', W / 2, 556, 19, CYAN, 'center', 600);
}

export function drawCrash(ctx, W, H, game) {
  ctx.fillStyle = 'rgba(20,5,8,0.5)'; ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 320, 170, 640, 360, 22);
  label(ctx, 'DOWN IN THE SNOW', W / 2, 244, 46, RED, 'center', 800);
  label(ctx, game.crashReason || 'The fjord wins this round.', W / 2, 306, 20, INK, 'center');
  label(ctx, `Rings delivered: ${game.ringsDone} / ${RINGS.length}   ·   Time ${formatTime(game.elapsed)}`,
    W / 2, 360, 20, DIM, 'center');
  label(ctx, 'The camps still need you. Press R or Enter to retry.', W / 2, 440, 20, CYAN, 'center', 600);
}
