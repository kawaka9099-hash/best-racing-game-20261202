// cars.js — the three cars and how they move.
// Physics is a velocity-vector model: the engine pushes along the nose, the
// tyres kill sideways slide (grip), and the handbrake loosens that grip so
// the car drifts. Different cars trade top speed against grip and punch.

import { angleDiff, clamp } from './random.js';

export const CAR_SPECS = [
  {
    id: 'comet',
    name: 'COMET',
    tag: 'Balanced all-rounder',
    color: '#ffcf3d',
    dark: '#c78d12',
    topSpeed: 640,
    accel: 560,
    grip: 8.5,
    turn: 2.55,
    drift: 1.0,
    shape: 'dart',
  },
  {
    id: 'falcon',
    name: 'FALCON',
    tag: 'Top speed, loose tail',
    color: '#ff4d5e',
    dark: '#a81f2e',
    topSpeed: 720,
    accel: 500,
    grip: 6.2,
    turn: 2.35,
    drift: 1.25,
    shape: 'wedge',
  },
  {
    id: 'badger',
    name: 'BADGER',
    tag: 'Grips hard, punches out',
    color: '#39c6ff',
    dark: '#1478a8',
    topSpeed: 590,
    accel: 660,
    grip: 10.5,
    turn: 2.85,
    drift: 0.8,
    shape: 'box',
  },
];

export const RIVAL_COLORS = ['#7dff6a', '#ff8a3d', '#c07dff', '#ff6fb5', '#7dffe0', '#e8e8e8', '#ffb3c1'];
export const RIVAL_NAMES = ['VEX', 'JUNO', 'PIKE', 'NOVA', 'ORIN', 'SABLE', 'MIRA'];

export function makeCar(spec, name, isPlayer) {
  return {
    spec,
    name,
    isPlayer,
    x: 0,
    y: 0,
    angle: 0,
    vx: 0,
    vy: 0,
    speed: 0, // forward speed along the nose
    nearIndex: 0, // last centreline sample, so progress tracking stays local
    steer: 0, // smoothed steering input -1..1
    drifting: false,
    offTrack: false,
    onBoost: false,
    boostTimer: 0,
    lap: 0,
    started: false, // set once the car crosses the line to begin lap 1
    progress: 0, // distance along the lap, 0..trackLength
    maxProgress: 0, // furthest along this lap (anti-cut guard)
    totalProgress: 0, // lap * length + progress, for ranking
    position: 8,
    raceTime: 0,
    lapStart: 0,
    lastLap: 0,
    bestLap: Infinity,
    lapTimes: [],
    finished: false,
    finishTime: 0,
    wrongWay: false,
    wrongWayTimer: 0,
    scrape: 0, // 0..1 wall-scrape intensity for sparks + sound
    smokeTimer: 0,
  };
}

// One fixed physics step. `input` is { throttle, brake, steer, drift } with
// steer in -1..1. `surface` is { offTrack, onBoost } from the track query.
export function stepCar(car, input, surface, dt) {
  const spec = car.spec;
  const fwdX = Math.cos(car.angle);
  const fwdY = Math.sin(car.angle);
  const rightX = -fwdY;
  const rightY = fwdX;

  let vFwd = car.vx * fwdX + car.vy * fwdY;
  let vLat = car.vx * rightX + car.vy * rightY;

  // Steering smooths toward the input so the car feels weighty, not twitchy.
  const steerTarget = clamp(input.steer, -1, 1);
  car.steer += (steerTarget - car.steer) * Math.min(1, dt * 10);

  const speedRatio = clamp(Math.abs(vFwd) / spec.topSpeed, 0, 1);
  const driftFactor = input.drift && Math.abs(vFwd) > 120 ? 1 : 0;
  car.drifting = driftFactor === 1;
  // Steering stays authoritative at speed but never dies at a standstill, so
  // a car nosed into the wall can always turn itself back onto the road.
  const steerAuthority = clamp(0.35 + speedRatio * 0.65, 0, 1);
  const turnRate = spec.turn * (1 - 0.55 * speedRatio) * (1 + 0.55 * driftFactor * spec.drift);
  const turnSign = vFwd >= 0 ? 1 : -1;
  car.angle += car.steer * turnRate * steerAuthority * turnSign * dt;

  // Recompute axes after the turn.
  const nfx = Math.cos(car.angle);
  const nfy = Math.sin(car.angle);
  const nrx = -nfy;
  const nry = nfx;
  vFwd = car.vx * nfx + car.vy * nfy;
  vLat = car.vx * nrx + car.vy * nry;

  // Engine, brake, reverse.
  let top = spec.topSpeed;
  if (surface.offTrack) top *= 0.62;
  if (car.boostTimer > 0) {
    top *= 1.35;
    car.boostTimer -= dt;
  }
  if (input.throttle > 0 && vFwd < top) {
    vFwd += spec.accel * input.throttle * dt * (surface.offTrack ? 0.55 : 1);
  }
  if (input.brake > 0) {
    if (vFwd > 30) vFwd -= 950 * input.brake * dt;
    else vFwd -= 300 * input.brake * dt; // reverse
    if (vFwd < -220) vFwd = -220;
  }
  // Drag and rolling resistance.
  vFwd -= vFwd * (surface.offTrack ? 0.65 : 0.22) * dt;
  if (Math.abs(vFwd) < 4 && input.throttle === 0) vFwd = 0;
  if (vFwd > top + 60) vFwd -= (vFwd - (top + 60)) * Math.min(1, dt * 2);

  // Grip kills sideways slide; drifting loosens it a lot, and a drift bleeds speed.
  const grip = car.drifting ? spec.grip * 0.22 : spec.grip;
  vLat *= Math.exp(-grip * dt);
  if (car.drifting) vFwd -= Math.abs(vLat) * 0.35 * dt * 60 * 0.016;

  car.vx = nfx * vFwd + nrx * vLat;
  car.vy = nfy * vFwd + nry * vLat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = vFwd;
  car.offTrack = surface.offTrack;
  car.onBoost = surface.onBoost;
}

// Push two overlapping cars apart and trade a little speed. Returns true on contact.
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = 46;
  if (d >= min || d < 0.001) return false;
  const nx = dx / d;
  const ny = dy / d;
  const push = (min - d) / 2;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  // Exchange a slice of the closing speed along the contact normal.
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const impulse = -rel * 0.45;
    a.vx -= nx * impulse;
    a.vy -= ny * impulse;
    b.vx += nx * impulse;
    b.vy += ny * impulse;
  }
  return true;
}

// Keep a car on the circuit. The wall is a soft runoff, not a trap: past the
// edge a spring pulls the car back toward the asphalt and a hard barrier sits
// 45px further out, so missing a corner costs time but never strands the car.
export function clampToTrack(car, track) {
  const near = track.nearest(car.x, car.y, car.nearIndex);
  car.nearIndex = near.index;
  const lat = track.lateral(car.x, car.y, near);
  const limit = track.halfWidth + 6;
  const over = Math.abs(lat) - limit;
  if (over <= 0) return 0;
  const h = track.heading[near.index];
  const side = Math.sign(lat);
  const nx = -Math.sin(h) * side;
  const ny = Math.cos(h) * side;
  if (over > 45) {
    car.x -= nx * (over - 45);
    car.y -= ny * (over - 45);
  }
  // Kill the velocity component pushing into the wall, keep the rest.
  const intoWall = car.vx * nx + car.vy * ny;
  if (intoWall > 0) {
    car.vx -= nx * intoWall * 1.1;
    car.vy -= ny * intoWall * 1.1;
  }
  // Spring back toward the road.
  car.vx -= nx * over * 1.2;
  car.vy -= ny * over * 1.2;
  return clamp(over / 30 + Math.abs(car.speed) / 900, 0, 1);
}

// Feed the car's lap bookkeeping from its nearest track sample. Call after moving.
export function updateLap(car, track, dt) {
  const near = track.nearest(car.x, car.y, car.nearIndex);
  car.nearIndex = near.index;
  const prev = car.progress;
  car.progress = near.progress;
  // Wrapped past the start line?
  if (prev > track.length * 0.85 && car.progress < track.length * 0.15) {
    if (!car.started) {
      // First crossing only starts lap 1; it is not a completed lap.
      car.started = true;
      car.lapStart = car.raceTime;
      car.maxProgress = 0;
      car.totalProgress = car.progress;
      return { crossed: true, lapDone: false };
    }
    if (car.maxProgress > track.length * 0.7) {
      car.lap += 1;
      const lapTime = car.raceTime - car.lapStart;
      car.lastLap = lapTime;
      car.lapTimes.push(lapTime);
      if (lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapStart = car.raceTime;
      car.maxProgress = 0;
    } else {
      // Crossed the line without covering the lap: ignore it.
      car.progress = prev;
      return { crossed: false, lapDone: false };
    }
    car.maxProgress = Math.max(car.maxProgress, car.progress);
    car.totalProgress = car.lap * track.length + car.progress;
    return { crossed: true, lapDone: true };
  }
  if (car.progress > car.maxProgress) car.maxProgress = car.progress;
  car.totalProgress = car.lap * track.length + car.progress;
  // Wrong way: progress shrinking while moving forward for a while.
  const delta = car.progress - prev;
  if (car.speed > 60 && delta < -2) {
    car.wrongWayTimer += dt;
  } else {
    car.wrongWayTimer = Math.max(0, car.wrongWayTimer - dt * 2);
  }
  car.wrongWay = car.wrongWayTimer > 0.8;
  return { crossed: false, lapDone: false };
}

export { angleDiff };
