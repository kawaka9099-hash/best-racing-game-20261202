// main.js — the race itself: screens, countdown, laps, positions, effects.
// One fixed timestep (1/60s) drives physics; rendering follows each frame.
// Shot mode (?shot=...) runs the same code with a seeded, scripted driver so
// screenshots are exact replays, not live play.

import { buildTrack, trackList } from './tracks.js';
import { CAR_SPECS, RIVAL_COLORS, RIVAL_NAMES, makeCar, stepCar, collideCars, clampToTrack, updateLap } from './cars.js';
import { makeRival, driveRival, driveAuto } from './ai.js';
import { makeAudio } from './audio.js';
import { makeInput } from './input.js';
import { createRenderer, STAGE_W, STAGE_H } from './render.js';
import { clamp, formatTime } from './random.js';

const DT = 1 / 60;
const TOTAL_LAPS = 3;

export function createGame(canvas) {
  const input = makeInput(canvas);
  const renderer = createRenderer(canvas);
  const audio = makeAudio();
  const game = {
    screen: 'title',
    selection: { trackIndex: 0, carIndex: 0 },
    track: null,
    cars: [],
    rivals: [],
    player: null,
    raceTime: 0,
    countdown: 0,
    countdownStep: -1,
    message: null,
    messageTimer: 0,
    results: null,
    paused: false,
    muted: false,
    shotMode: null,
    seed: 7,
    finished: false,
    finishTimer: 0,
  };

  // --- race setup ---

  function gridSlot(track, index, total) {
    // Two columns behind the start line, player last on the grid.
    const row = Math.floor(index / 2);
    const col = index % 2;
    const p = track.pointAt(track.length - 90 - row * 62);
    const lat = (col === 0 ? -0.42 : 0.42) * track.halfWidth;
    return {
      x: p.x - Math.sin(p.heading) * lat,
      y: p.y + Math.cos(p.heading) * lat,
      angle: p.heading,
    };
  }

  function buildRace(trackIndex, carIndex, seed) {
    const track = buildTrack(trackIndex, seed);
    const cars = [];
    const playerSpec = CAR_SPECS[carIndex];
    const player = makeCar(playerSpec, 'YOU', true);
    cars.push(player);
    const rivalSpecs = [0, 1, 2, 0, 1, 2, 0].map((s, i) => ({
      ...CAR_SPECS[s],
      color: RIVAL_COLORS[i],
      dark: '#333333',
    }));
    const rivals = [];
    for (let i = 0; i < 7; i++) {
      const rival = makeCar(rivalSpecs[i], RIVAL_NAMES[i], false);
      cars.push(rival);
      // Grid order is shuffled by seed: rivals ahead of the player, mixed skill.
      const skill = 0.55 + ((seed * 31 + i * 47) % 40) / 100;
      rivals.push(makeRival(rival, clamp(skill, 0.55, 0.95), (i % 3 - 1) * 0.35));
    }
    // Place on the grid: player 8th, rivals in seeded order ahead.
    const order = [player, ...rivals.map((r) => r.car)];
    const gridOrder = [...rivals.map((r) => r.car), player];
    gridOrder.forEach((car, i) => {
      const slot = gridSlot(track, i, 8);
      car.x = slot.x;
      car.y = slot.y;
      car.angle = slot.angle;
      car.vx = 0;
      car.vy = 0;
      car.lap = 0;
      car.started = false;
      car.progress = 0;
      car.maxProgress = 0;
      car.totalProgress = 0;
      car.raceTime = 0;
      car.lapStart = 0;
      car.bestLap = Infinity;
      car.lapTimes = [];
      car.finished = false;
      car.finishTime = 0;
      car.position = i + 1;
    });
    // Progress is measured from the start line; grid sits just behind it.
    for (const car of order) {
      const near = track.nearest(car.x, car.y);
      car.nearIndex = near.index;
      car.progress = near.progress;
      car.maxProgress = near.progress;
      car.totalProgress = near.progress;
    }
    game.track = track;
    game.cars = order;
    game.rivals = rivals;
    game.player = player;
    game.raceTime = 0;
    game.results = null;
    game.finished = false;
    game.finishTimer = 0;
    renderer.clearEffects();
    renderer.setEffectSeed(seed * 101 + 5);
  }

  function startCountdown() {
    game.screen = 'countdown';
    game.countdown = 3.6;
    game.countdownStep = 4;
    game.message = { text: '3', big: true };
    game.messageTimer = 0;
  }

  function startRace() {
    buildRace(game.selection.trackIndex, game.selection.carIndex, game.seed);
    startCountdown();
  }

  // --- per-frame race step ---

  function surfaceFor(car) {
    const near = game.track.nearest(car.x, car.y, car.nearIndex);
    car.nearIndex = near.index;
    const lat = Math.abs(game.track.lateral(car.x, car.y, near));
    const offTrack = lat > game.track.halfWidth;
    let onBoost = false;
    for (const pad of game.track.pads) {
      const d = ((near.progress - pad.progress + game.track.length) % game.track.length);
      if (d < pad.length && Math.abs(lat) < game.track.halfWidth * 0.8) onBoost = true;
    }
    return { offTrack, onBoost };
  }

  function stepRace(dt, playerInput) {
    const track = game.track;
    const player = game.player;
    game.raceTime += dt;
    for (const car of game.cars) car.raceTime = game.raceTime;

    // Difficulty ramps with the lap: rivals get a touch quicker each lap.
    const difficulty = 1 + (player.lap * 0.02);

    // Drive everyone.
    for (let i = 0; i < game.cars.length; i++) {
      const car = game.cars[i];
      if (car.finished) continue;
      const surface = surfaceFor(car);
      let input;
      if (car === player) {
        input = playerInput;
      } else {
        const rival = game.rivals[i - 1];
        input = driveRival(rival, track, game.cars, player, dt, difficulty);
      }
      const prevX = car.x;
      const prevY = car.y;
      stepCar(car, input, surface, dt);
      const scrape = clampToTrack(car, track);
      car.scrape = scrape;
      if (surface.onBoost && car.boostTimer <= 0) car.boostTimer = 1.4;
      if (car.boostTimer > 0 && surface.onBoost) car.boostTimer = Math.max(car.boostTimer, 0.4);
      const lapEvent = updateLap(car, track, dt);
      if (lapEvent.lapDone) {
        if (car === player) {
          if (car.lap < TOTAL_LAPS) {
            setMessage(car.lap === TOTAL_LAPS - 1 ? 'FINAL LAP' : `LAP ${car.lap + 1}`, false, 1.6);
            audio.lapChime();
          }
        }
      }
      // Skid marks + smoke while drifting or scraping.
      if (car.drifting && Math.abs(car.speed) > 150) {
        const bx = car.x - Math.cos(car.angle) * 20;
        const by = car.y - Math.sin(car.angle) * 20;
        const px = -Math.sin(car.angle);
        const py = Math.cos(car.angle);
        renderer.addSkid(bx + px * 10, by + py * 10, prevX - Math.cos(car.angle) * 20 + px * 10, prevY - Math.sin(car.angle) * 20 + py * 10);
        renderer.addSkid(bx - px * 10, by - py * 10, prevX - Math.cos(car.angle) * 20 - px * 10, prevY - Math.sin(car.angle) * 20 - py * 10);
        if (car === player || Math.abs(car.speed) > 300) renderer.spawnSmoke(bx, by);
      }
      if (scrape > 0.5) {
        const near = track.nearest(car.x, car.y, car.nearIndex);
        car.nearIndex = near.index;
        const h = track.heading[near.index];
        const lat = track.lateral(car.x, car.y, near);
        const side = Math.sign(lat);
        renderer.spawnSparks(
          car.x - Math.sin(h) * side * 20,
          car.y + Math.cos(h) * side * 20,
          -Math.sin(h) * side, Math.cos(h) * side,
        );
      }
      if (car.lap >= TOTAL_LAPS && !car.finished) {
        car.finished = true;
        car.finishTime = game.raceTime;
        if (car === player) {
          audio.finish();
          setMessage('FINISH!', true, 0);
          game.finished = true;
          game.finishTimer = 1.6;
        }
      }
    }

    // Car-to-car contact.
    for (let i = 0; i < game.cars.length; i++) {
      for (let j = i + 1; j < game.cars.length; j++) {
        if (collideCars(game.cars[i], game.cars[j])) {
          if (game.cars[i] === player || game.cars[j] === player) audio.bump();
        }
      }
    }

    // Positions from total progress.
    const order = [...game.cars].sort((a, b) => b.totalProgress - a.totalProgress);
    order.forEach((car, i) => {
      car.position = i + 1;
    });
    if (game.finished) {
      game.finishTimer -= dt;
      if (game.finishTimer <= 0) showResults();
    }
  }

  function setMessage(text, big, seconds, sub) {
    game.message = { text, big, sub: sub || null };
    game.messageTimer = seconds;
  }

  function showResults() {
    const track = game.track;
    const player = game.player;
    // Anyone not finished gets a projected gap from their progress shortfall.
    const order = [...game.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    const winnerTime = order[0].finishTime || game.raceTime;
    // The table is the final word on position: freeze every car's position to it.
    order.forEach((car, i) => {
      car.position = i + 1;
    });
    game.results = order.map((car) => {
      let gap;
      if (car.finishTime) gap = car === order[0] ? formatTime(car.finishTime) : `+${(car.finishTime - winnerTime).toFixed(3)}s`;
      else {
        // Projected finish: time still on the clock plus the road left at ~550 px/s.
        const projected = game.raceTime + (TOTAL_LAPS * track.length - car.totalProgress) / 550;
        gap = `+${(projected - winnerTime).toFixed(1)}s*`;
      }
      return {
        name: car.name,
        color: car.spec.color,
        isPlayer: car.isPlayer,
        bestLap: car.bestLap,
        gap,
      };
    });
    game.screen = 'results';
    game.message = null;
  }

  // --- screens ---

  function stepTitle() {
    const hover = input.hoverHotspot();
    game.selection.hover = hover;
    const clicked = input.clickedHotspot();
    if (clicked) {
      if (clicked.startsWith('track-')) game.selection.trackIndex = Number(clicked.slice(6));
      else if (clicked.startsWith('car-')) game.selection.carIndex = Number(clicked.slice(4));
      else if (clicked === 'start') {
        audio.unlock();
        startRace();
      }
    }
    if (input.wasPressed('1')) game.selection.trackIndex = 0;
    if (input.wasPressed('2')) game.selection.trackIndex = 1;
    if (input.wasPressed('3')) game.selection.trackIndex = 2;
    if (input.wasPressed('q')) game.selection.carIndex = 0;
    if (input.wasPressed('w')) game.selection.carIndex = 1;
    if (input.wasPressed('e')) game.selection.carIndex = 2;
    if (input.wasPressed('Enter')) {
      audio.unlock();
      startRace();
    }
  }

  function stepCountdown(dt) {
    game.countdown -= dt;
    const step = Math.ceil(game.countdown);
    if (step !== game.countdownStep && step > 0) {
      game.countdownStep = step;
      game.message = { text: String(step), big: true };
      audio.countTick();
    }
    if (game.countdown <= 0) {
      game.screen = 'race';
      game.message = { text: 'GO!', big: true };
      game.messageTimer = 0.8;
      audio.countGo();
    }
  }

  function stepRaceScreen(dt) {
    if (input.wasPressed('p', 'Escape')) {
      game.paused = !game.paused;
    }
    if (game.paused) return;
    const drive = input.drive();
    stepRace(dt, drive);
    audio.engine(Math.abs(game.player.speed), game.player.drifting, game.player.scrape);
    if (input.wasPressed('r')) startRace();
    if (game.messageTimer > 0) {
      game.messageTimer -= dt;
      if (game.messageTimer <= 0 && game.screen === 'race') game.message = null;
    }
  }

  function stepResults() {
    if (input.wasPressed('r')) {
      audio.unlock();
      startRace();
    } else if (input.wasPressed('Enter')) {
      game.selection.trackIndex = (game.selection.trackIndex + 1) % 3;
      audio.unlock();
      startRace();
    } else if (input.wasPressed('t')) {
      game.screen = 'title';
    }
  }

  function currentMessage() {
    if (game.screen === 'countdown' || game.screen === 'race') return game.message;
    return null;
  }

  game.frame = function frame(dt) {
    if (input.wasPressed('m')) {
      game.muted = !game.muted;
      audio.setMuted(game.muted);
    }
    if (game.screen === 'title') stepTitle();
    else if (game.screen === 'countdown') stepCountdown(dt);
    else if (game.screen === 'race') stepRaceScreen(dt);
    else if (game.screen === 'results') stepResults();

    const state = {
      screen: game.paused && game.screen === 'race' ? 'paused' : game.screen,
      selection: {
        trackIndex: game.selection.trackIndex,
        carIndex: game.selection.carIndex,
        hover: input.hoverHotspot(),
        tracks: trackList(),
      },
      track: game.track,
      cars: game.cars,
      player: game.player,
      raceTime: game.raceTime,
      message: currentMessage(),
      showWrongWay: game.screen === 'race' && game.player && game.player.wrongWay,
      results: game.results,
      muted: game.muted,
    };
    input.hotspots = renderer.hotspots;
    renderer.draw(state, dt);
    input.hotspots = renderer.hotspots;
    input.consumePressed();
  };

  // --- deterministic screenshot mode ---

  game.runShot = function runShot(mode, seed, trackIndex) {
    game.shotMode = mode;
    game.seed = seed;
    const track = trackIndex || 0;
    input.hotspots = [];
    if (mode === 'title') {
      game.screen = 'title';
      game.selection.trackIndex = 0;
      game.selection.carIndex = 1;
      renderer.draw({
        screen: 'title',
        selection: { trackIndex: 0, carIndex: 1, hover: null, tracks: trackList() },
        track: null, cars: [], player: null, raceTime: 0,
        message: null, showWrongWay: false, results: null, muted: false,
      }, 0);
    } else if (mode === 'race' || mode === 'action' || mode === 'results') {
      buildRace(track, 1, seed);
      game.screen = 'race';
      game.message = null;
      const steps = mode === 'results' ? 60 * 260 : mode === 'action' ? 60 * 16 : 60 * 24;
      for (let s = 0; s < steps; s++) {
        let drive = driveAuto(game.player, game.track, game.cars, DT);
        if (mode === 'action' && s > 60 * 9 && s < 60 * 12) {
          // Hold the handbrake through one corner: drift smoke + skid marks.
          drive = { ...drive, drift: true, steer: drive.steer * 1.4 };
        }
        stepRace(DT, drive);
        if (game.screen === 'results') break;
      }
      if (mode === 'results' && game.screen !== 'results') {
        // The auto-driver finished the laps: force the results screen.
        game.player.lap = TOTAL_LAPS;
        game.player.finished = true;
        game.player.finishTime = game.raceTime;
        showResults();
      }
      const state = {
        screen: game.screen,
        selection: { trackIndex: track, carIndex: 1, hover: null, tracks: trackList() },
        track: game.track,
        cars: game.cars,
        player: game.player,
        raceTime: game.raceTime,
        message: game.screen === 'race' ? { text: '', big: false } : null,
        showWrongWay: false,
        results: game.results,
        muted: true,
      };
      // Clear any stray countdown/GO message so the still is clean.
      state.message = null;
      renderer.draw(state, 0);
    }
    document.title = 'shot-ready';
    window.__shotDone = true;
  };

  return game;
}

// --- boot ---

const canvas = document.getElementById('game');
const params = new URLSearchParams(window.location.search);
const game = createGame(canvas);
window.__game = game; // play-test hook: state inspection only, never used by the game
if (params.has('shot')) {
  const seed = Number(params.get('seed') || '7');
  const track = Math.min(2, Math.max(0, Number(params.get('track') || '0')));
  game.runShot(params.get('shot'), seed, track);
} else {
  let last = performance.now();
  let acc = 0;
  function loop(now) {
    const elapsed = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += elapsed;
    while (acc >= DT) {
      game.frame(DT);
      acc -= DT;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
