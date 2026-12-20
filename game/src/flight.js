// flight.js — the ski-plane flight model: throttle, pitch, roll, rudder,
// stall, ground contact, crash and landing judgement. No rendering here.

import { RUNWAY, RINGS, RING_RADIUS, clamp } from './world.js';

export const STALL_SPEED = 24;      // m/s — below this the nose drops
export const MAX_SPEED = 78;        // m/s at full throttle, level
export const TAKEOFF_SPEED = 30;

export function newPlane() {
  return {
    x: RUNWAY.x, y: RUNWAY.y + 2.2, z: RUNWAY.zNear - 30,
    heading: 0,           // radians, 0 = north (-z), clockwise from above
    pitch: 0, roll: 0,
    speed: 0, throttle: 0,
    vy: 0, airborne: false, stalled: false,
    propAngle: 0, groundRoll: 0,
  };
}

export function forwardVector(p) {
  const cp = Math.cos(p.pitch);
  return {
    x: Math.sin(p.heading) * cp,
    y: Math.sin(p.pitch),
    z: -Math.cos(p.heading) * cp,
  };
}

// input: {throttleUp, throttleDown, pitchUp, pitchDown, rollLeft, rollRight,
//         rudderLeft, rudderRight, mousePitch, mouseRoll} booleans / -1..1
// Returns events: 'ring' index, 'crash' reason, 'landed' grade, 'takeoff'.
export function stepFlight(p, input, dt, world, ringsDone) {
  const events = [];
  dt = Math.min(dt, 0.05);

  if (input.throttleUp) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (input.throttleDown) p.throttle = clamp(p.throttle - dt * 0.7, 0, 1);
  if (typeof input.throttleSet === 'number') p.throttle = clamp(input.throttleSet, 0, 1);

  // Pitch and roll answer the stick, then ease back toward level.
  const pitchIn = (input.pitchUp ? 1 : 0) - (input.pitchDown ? 1 : 0) + (input.mousePitch || 0);
  const rollIn = (input.rollRight ? 1 : 0) - (input.rollLeft ? 1 : 0) + (input.mouseRoll || 0);
  const authority = clamp(p.speed / 45, 0.25, 1);
  p.pitch = clamp(p.pitch + pitchIn * dt * 0.85 * authority, -0.62, 0.58);
  if (!pitchIn) p.pitch += ((p.speed < 42 ? -0.035 : 0.02) - p.pitch) * dt * 0.7;
  p.roll = clamp(p.roll + rollIn * dt * 1.9 * authority, -1.05, 1.05);
  if (!rollIn) p.roll += (0 - p.roll) * dt * 1.6;

  // Rudder yaws gently and skids the nose.
  const rudder = (input.rudderRight ? 1 : 0) - (input.rudderLeft ? 1 : 0);
  p.heading += rudder * dt * 0.22 * authority;

  // Banked flight turns; steeper bank, faster turn.
  if (p.airborne) p.heading += Math.sin(p.roll) * dt * (p.speed / 95);

  // Speed: engine thrust against drag, gravity along the flight path.
  const thrust = p.throttle * 15.5;
  const drag = 0.0034 * p.speed * p.speed + (p.airborne ? 0 : 1.1);
  const gravity = -Math.sin(p.pitch) * 9.8 * (p.airborne ? 1 : 0.25);
  p.speed = clamp(p.speed + (thrust - drag + gravity) * dt, 0, MAX_SPEED + 22);
  p.propAngle += dt * (4 + p.throttle * 55);

  // Stall: too slow in the air, the nose drops and the plane sinks.
  p.stalled = p.airborne && p.speed < STALL_SPEED;
  if (p.stalled) {
    p.pitch = clamp(p.pitch - dt * 0.9, -0.55, 0.58);
    p.roll += Math.sin(p.propAngle * 0.7) * dt * 0.35;
  }

  const f = forwardVector(p);
  const sink = (p.stalled ? (STALL_SPEED - p.speed) * 0.55 : 0) +
    (p.airborne ? clamp((40 - p.speed) * 0.14, 0, 3) : 0); // low-speed lift loss
  const prevY = p.y;
  p.x += f.x * p.speed * dt;
  p.z += f.z * p.speed * dt;
  p.vy = f.y * p.speed - sink;
  p.y += p.vy * dt;
  p.x = clamp(p.x, -1900, 1900);
  p.z = clamp(p.z, -2300, 900);
  p.y = Math.min(p.y, 620);

  // Ground contact.
  const groundY = world.terrainHeight(p.x, p.z) + 2.2;
  if (p.y <= groundY) {
    const onRunway = Math.abs(p.x - RUNWAY.x) < RUNWAY.width + 6 &&
      p.z > RUNWAY.zFar - 30 && p.z < RUNWAY.zNear + 30;
    const sinkRate = Math.min(0, (p.y - prevY) / Math.max(dt, 0.001));
    if (p.airborne) {
      const steep = Math.abs(p.roll) > 0.5 || p.pitch < -0.34;
      if (sinkRate < -11 || steep) {
        events.push({ type: 'crash', reason: steep ? 'You cartwheeled on the snow — wings level to land.' : 'You came down too hard and broke a ski strut.' });
        p.y = groundY; p.speed = 0; p.throttle = 0; p.airborne = false;
        return events;
      }
      if (p.speed > 62) {
        events.push({ type: 'crash', reason: 'Too fast on touchdown — the skis dug in and flipped you.' });
        p.y = groundY; p.speed = 0; p.throttle = 0; p.airborne = false;
        return events;
      }
      const grade = sinkRate > -2.2 ? 'Feather' : sinkRate > -5 ? 'Smooth' : 'Bumpy';
      events.push({ type: 'landed', grade, onRunway, sinkRate });
    }
    p.y = groundY;
    p.airborne = false;
    p.pitch += (0 - p.pitch) * dt * 6;
    p.roll += (0 - p.roll) * dt * 6;
    // Steering on the snow with rudder keys while rolling.
    if (p.speed > 2) p.heading += rudder * dt * 0.5 * clamp(p.speed / 25, 0, 1);
    if (p.throttle < 0.08) p.speed = Math.max(0, p.speed - dt * 7);
  } else if (!p.airborne && p.speed >= TAKEOFF_SPEED && p.pitch > 0.05) {
    p.airborne = true;
    events.push({ type: 'takeoff' });
  } else if (p.y > groundY + 1.2) {
    p.airborne = true;
  }

  // Rescue rings: fly through the glowing gate to drop supplies to the camp.
  if (p.airborne && ringsDone < RINGS.length) {
    const r = RINGS[ringsDone];
    const d = Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z);
    if (d < RING_RADIUS + 3) events.push({ type: 'ring', index: ringsDone });
  }
  return events;
}

export function altitudeAgl(p, world) {
  return Math.max(0, p.y - world.terrainHeight(p.x, p.z));
}

export function headingDegrees(p) {
  const deg = (p.heading * 180 / Math.PI) % 360;
  return (deg + 360) % 360;
}
