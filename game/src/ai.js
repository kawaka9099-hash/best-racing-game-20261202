// ai.js — the rival drivers.
// Each rival chases a point up the road on its own lane, brakes for corners
// it can see coming, and rubber-bands to the player so the field stays close
// for a whole race instead of spreading out and going quiet.

import { angleDiff, clamp } from './random.js';

export function makeRival(car, skill, lane) {
  return {
    car,
    skill, // 0..1, higher is faster and cleaner
    lane, // lateral offset from the centreline, -1..1 of half width
    laneTimer: 0,
    targetLane: lane,
    brakeTimer: 0,
  };
}

// Pick a target speed from the road ahead: slow for the bend that is coming,
// not the one already under the nose.
function cornerSpeed(rival, track, near) {
  const car = rival.car;
  const look = 340 + Math.abs(car.speed) * 0.55;
  const ahead = track.pointAt(near.progress + look);
  const ahead2 = track.pointAt(near.progress + look * 1.9);
  let bend = Math.abs(angleDiff(ahead.heading, track.heading[near.index]));
  bend += Math.abs(angleDiff(ahead2.heading, ahead.heading)) * 0.7;
  // bend is radians of heading change over the lookahead; map to a speed cap.
  const cap = 700 - bend * 620;
  return clamp(cap, 250, 720);
}

export function driveRival(rival, track, cars, player, dt, difficulty) {
  const car = rival.car;
  const near = track.nearest(car.x, car.y, car.nearIndex);
  car.nearIndex = near.index;
  const lat = track.lateral(car.x, car.y, near);

  // Wander the lane a little; change lanes on a fixed cadence per rival so
  // seeded runs stay identical (no Math.random anywhere in the game).
  rival.laneTimer -= dt;
  if (rival.laneTimer <= 0) {
    rival.laneTimer = 4;
    const nudge = ((rival.skill * 977 + rival.car.name.length * 131) % 10) / 10 - 0.5;
    rival.targetLane = clamp(rival.targetLane + nudge * 0.5, -0.62, 0.62);
  }
  rival.lane += (rival.targetLane - rival.lane) * Math.min(1, dt * 0.6);

  // Aim at a point up the road on the rival's lane.
  const lookAhead = 150 + Math.abs(car.speed) * 0.45;
  const target = track.pointAt(near.progress + lookAhead);
  const tx = target.x - Math.sin(target.heading) * rival.lane * track.halfWidth * 0.8;
  const ty = target.y + Math.cos(target.heading) * rival.lane * track.halfWidth * 0.8;
  const wantAngle = Math.atan2(ty - car.y, tx - car.x);
  let steer = clamp(angleDiff(wantAngle, car.angle) * 2.4, -1, 1);

  // Don't ram the car ahead: ease off or sidestep when close.
  for (const other of cars) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const dist = Math.hypot(dx, dy);
    const aheadDot = dx * Math.cos(car.angle) + dy * Math.sin(car.angle);
    if (dist < 95 && aheadDot > 0) {
      steer += (dx * -Math.sin(car.angle) + dy * Math.cos(car.angle)) > 0 ? -0.45 : 0.45;
      steer = clamp(steer, -1, 1);
    }
  }

  // Target speed: skill, corner ahead, lap ramp, and the rubber band.
  let targetSpeed = (car.spec.topSpeed * (0.86 + rival.skill * 0.12)) * difficulty;
  targetSpeed = Math.min(targetSpeed, cornerSpeed(rival, track, near));
  if (player && !player.finished) {
    const gap = player.totalProgress - car.totalProgress;
    if (gap > 500) targetSpeed *= 1.06; // rival behind: hunt the player down
    else if (gap < -700) targetSpeed *= 0.96; // rival ahead: don't vanish
  }
  // Off the racing line (wide through a corner) costs speed, like a real mistake.
  if (Math.abs(lat) > track.halfWidth * 0.72) targetSpeed *= 0.94;

  const throttle = car.speed < targetSpeed ? 1 : 0;
  const brake = car.speed > targetSpeed + 25 ? 1 : 0;
  return { throttle, brake, steer, drift: false };
}

// The player auto-driver used by screenshot mode and the attract demo: same
// brain, but with the player's car and a steadier lane.
export function driveAuto(car, track, cars, dt) {
  const fake = { car, skill: 0.85, lane: 0, laneTimer: 0, targetLane: 0 };
  const input = driveRival(fake, track, cars, null, dt, 1.0);
  // Auto-driver brakes a touch earlier so its line looks clean in stills.
  return input;
}
