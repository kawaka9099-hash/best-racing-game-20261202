// render.js — everything the eye sees, drawn on one canvas.
// The canvas is a fixed 1280x720 stage (CSS scales it to the window), so the
// HUD lands in the same place in every screenshot. The world is drawn
// through a camera that follows the player; the HUD is drawn in screen space.

import { clamp, formatTime, makeRng } from './random.js';
import { trackOutline } from './tracks.js';
import { CAR_SPECS } from './cars.js';

export const STAGE_W = 1280;
export const STAGE_H = 720;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const renderer = {
    skids: [], // { x1, y1, x2, y2, alpha }
    particles: [], // { x, y, vx, vy, life, maxLife, size, kind }
    hotspots: [],
  };

  // Effect randomness comes from one seeded stream so a seeded run renders
  // byte-identical frames. Reseed it for every deterministic run.
  let effectRng = makeRng(99);
  renderer.setEffectSeed = function setEffectSeed(seed) {
    effectRng = makeRng(seed);
  };
  const grassTile = document.createElement('canvas');
  grassTile.width = 256;
  grassTile.height = 256;
  {
    const g = grassTile.getContext('2d');
    const rng = makeRng(4242);
    g.fillStyle = '#3f7a37';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const shade = rng.range(-14, 14);
      g.fillStyle = shade > 0 ? `rgba(255,255,210,${0.05 + shade / 300})` : `rgba(0,40,0,${0.06 + -shade / 300})`;
      g.fillRect(rng.range(0, 256), rng.range(0, 256), rng.range(1, 4), rng.range(1, 4));
    }
  }
  const grassPattern = ctx.createPattern(grassTile, 'repeat');

  renderer.addSkid = function addSkid(x1, y1, x2, y2) {
    renderer.skids.push({ x1, y1, x2, y2, alpha: 0.55 });
    if (renderer.skids.length > 900) renderer.skids.splice(0, renderer.skids.length - 900);
  };

  renderer.spawnSmoke = function spawnSmoke(x, y) {
    renderer.particles.push({
      x, y,
      vx: (effectRng.next() - 0.5) * 20, vy: (effectRng.next() - 0.5) * 20,
      life: 0.7, maxLife: 0.7, size: 9, kind: 'smoke',
    });
  };

  renderer.spawnSparks = function spawnSparks(x, y, nx, ny) {
    for (let i = 0; i < 3; i++) {
      renderer.particles.push({
        x, y,
        vx: nx * (60 + i * 40) + (effectRng.next() - 0.5) * 60,
        vy: ny * (60 + i * 40) + (effectRng.next() - 0.5) * 60,
        life: 0.35, maxLife: 0.35, size: 2.5, kind: 'spark',
      });
    }
  };

  renderer.clearEffects = function clearEffects() {
    renderer.skids.length = 0;
    renderer.particles.length = 0;
  };

  function updateEffects(dt) {
    for (const s of renderer.skids) s.alpha -= dt * 0.12;
    renderer.skids = renderer.skids.filter((s) => s.alpha > 0.02);
    for (const p of renderer.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'smoke') p.size += dt * 26;
    }
    renderer.particles = renderer.particles.filter((p) => p.life > 0);
  }

  // --- world drawing ---

  function drawTrack(track) {
    const pts = track.centre;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Shoulder.
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.strokeStyle = '#2c2f38';
    ctx.lineWidth = track.width + 18;
    ctx.stroke();
    // Asphalt.
    ctx.strokeStyle = '#434855';
    ctx.lineWidth = track.width;
    ctx.stroke();
    // Asphalt shading: a lighter inner band.
    ctx.strokeStyle = '#4a4f5e';
    ctx.lineWidth = track.width - 26;
    ctx.stroke();
    // Centre dashes.
    ctx.setLineDash([26, 34]);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.setLineDash([]);
    // Edge lines: two polylines offset to either side of the centreline.
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 5;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const h = track.heading[i];
        const ex = p[0] - Math.sin(h) * side * (track.halfWidth - 7);
        const ey = p[1] + Math.cos(h) * side * (track.halfWidth - 7);
        if (i === 0) ctx.moveTo(ex, ey);
        else ctx.lineTo(ex, ey);
      });
      ctx.closePath();
      ctx.stroke();
    }
    // Kerbs on the tight corners: red/white blocks on both edges.
    for (let i = 0; i < track.count; i += 2) {
      if (Math.abs(track.curve[i]) < 0.055) continue;
      const p = pts[i];
      const h = track.heading[i];
      const nx = -Math.sin(h);
      const ny = Math.cos(h);
      const alt = Math.floor(i / 2) % 2 === 0;
      ctx.fillStyle = alt ? '#e23b3b' : '#f2f2f2';
      for (const side of [-1, 1]) {
        const ex = p[0] + nx * side * (track.halfWidth + 4);
        const ey = p[1] + ny * side * (track.halfWidth + 4);
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(h);
        ctx.fillRect(-7, -7, 14, 14);
        ctx.restore();
      }
    }
    drawStartLine(track);
    drawBoostPads(track);
  }

  function drawStartLine(track) {
    const p = track.pointAt(0);
    const nx = -Math.sin(p.heading);
    const ny = Math.cos(p.heading);
    const half = track.halfWidth;
    const rows = 2;
    const cols = 8;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const along = (r - 0.5) * 12;
        const across = -half + (c + 0.5) * ((half * 2) / cols);
        const x = p.x + Math.cos(p.heading) * along + nx * across;
        const y = p.y + Math.sin(p.heading) * along + ny * across;
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f5f5f5' : '#161616';
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.heading);
        ctx.fillRect(-6, -half / cols, 12, (half * 2) / cols);
        ctx.restore();
      }
    }
  }

  function drawBoostPads(track) {
    for (const pad of track.pads) {
      const p = track.pointAt(pad.progress);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ctx.fillStyle = 'rgba(0,229,255,0.85)';
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(-58 + k * 0, -52 + k * 34);
        ctx.lineTo(-30, -52 + k * 34 + 22);
        ctx.lineTo(-58, -52 + k * 34 + 44);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      // Pad label, readable in stills.
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ctx.fillStyle = 'rgba(0,229,255,0.9)';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BOOST', 0, -track.halfWidth + 22);
      ctx.restore();
    }
  }

  function drawScenery(track) {
    for (const item of track.scenery) {
      if (item.kind === 'tree') {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath();
        ctx.ellipse(item.x + 4, item.y + 5, item.size * 0.9, item.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = item.shade > 0.95 ? '#2c6b28' : '#245c22';
        ctx.beginPath();
        ctx.arc(item.x, item.y, item.size * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3d8a35';
        ctx.beginPath();
        ctx.arc(item.x - item.size * 0.2, item.y - item.size * 0.2, item.size * 0.45, 0, Math.PI * 2);
        ctx.fill();
      } else if (item.kind === 'bush') {
        ctx.fillStyle = '#4c8a3d';
        ctx.beginPath();
        ctx.arc(item.x, item.y, item.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (item.kind === 'tyres') {
        ctx.fillStyle = '#1d1d1d';
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.arc(item.x + (k - 1) * item.size * 0.7, item.y, item.size * 0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#2e2e2e';
        }
      } else {
        // Grandstand: a block with a crowd of dots.
        ctx.fillStyle = '#8a8f9a';
        ctx.fillRect(item.x - 42, item.y - 16, 84, 32);
        ctx.fillStyle = '#5d636f';
        ctx.fillRect(item.x - 42, item.y - 16, 84, 8);
        const rng = makeRng(Math.floor(item.x) + Math.floor(item.y));
        const cols = ['#ff5d5d', '#ffd23d', '#3dc6ff', '#f2f2f2', '#7dff6a'];
        for (let k = 0; k < 16; k++) {
          ctx.fillStyle = cols[Math.floor(rng.next() * cols.length)];
          ctx.fillRect(item.x - 38 + (k % 8) * 10, item.y - 4 + Math.floor(k / 8) * 9, 6, 6);
        }
      }
    }
  }

  function drawSkidsAndParticles() {
    ctx.lineCap = 'round';
    for (const s of renderer.skids) {
      ctx.strokeStyle = `rgba(20,20,20,${s.alpha})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
    for (const p of renderer.particles) {
      if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(220,220,220,${(p.life / p.maxLife) * 0.45})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = `rgba(255,180,60,${p.life / p.maxLife})`;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        ctx.stroke();
      }
    }
  }

  function drawCar(car, isPlayer) {
    const spec = car.spec;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    if (isPlayer) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, -22 + 3, -12 + 4, 46, 24, 8);
    ctx.fill();
    // Body by silhouette: dart is long-nosed, wedge is wide-tailed, box is square.
    ctx.fillStyle = spec.dark;
    if (spec.shape === 'dart') {
      ctx.beginPath();
      ctx.moveTo(26, 0);
      ctx.lineTo(12, -12);
      ctx.lineTo(-20, -12);
      ctx.lineTo(-24, 0);
      ctx.lineTo(-20, 12);
      ctx.lineTo(12, 12);
      ctx.closePath();
      ctx.fill();
    } else if (spec.shape === 'wedge') {
      ctx.beginPath();
      ctx.moveTo(24, -6);
      ctx.lineTo(10, -14);
      ctx.lineTo(-24, -13);
      ctx.lineTo(-24, 13);
      ctx.lineTo(10, 14);
      ctx.lineTo(24, 6);
      ctx.closePath();
      ctx.fill();
    } else {
      roundRect(ctx, -24, -13, 48, 26, 7);
      ctx.fill();
    }
    ctx.fillStyle = spec.color;
    if (spec.shape === 'dart') {
      ctx.beginPath();
      ctx.moveTo(24, 0);
      ctx.lineTo(10, -10);
      ctx.lineTo(-18, -10);
      ctx.lineTo(-21, 0);
      ctx.lineTo(-18, 10);
      ctx.lineTo(10, 10);
      ctx.closePath();
      ctx.fill();
    } else if (spec.shape === 'wedge') {
      ctx.beginPath();
      ctx.moveTo(22, -5);
      ctx.lineTo(9, -12);
      ctx.lineTo(-21, -11);
      ctx.lineTo(-21, 11);
      ctx.lineTo(9, 12);
      ctx.lineTo(22, 5);
      ctx.closePath();
      ctx.fill();
    } else {
      roundRect(ctx, -22, -11, 44, 22, 6);
      ctx.fill();
    }
    // Cockpit, spoiler, nose stripe, headlights.
    ctx.fillStyle = '#16202e';
    roundRect(ctx, -4, -7, 14, 14, 4);
    ctx.fill();
    ctx.fillStyle = spec.dark;
    ctx.fillRect(-25, -13, 5, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(-21, -9, 42, 3);
    ctx.fillStyle = '#fff6c0';
    ctx.fillRect(22, -8, 3, 4);
    ctx.fillRect(22, 4, 3, 4);
    // Number roundel.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-8, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 8px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.position || '?'), -8, 0.5);
    ctx.restore();
    // Name tag above rivals, YOU above the player.
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const label = isPlayer ? 'YOU' : car.name;
    const w = ctx.measureText(label).width + 12;
    ctx.fillStyle = isPlayer ? 'rgba(255,207,61,0.95)' : 'rgba(10,14,20,0.72)';
    roundRect(ctx, car.x - w / 2, car.y - 52, w, 20, 10);
    ctx.fill();
    ctx.fillStyle = isPlayer ? '#1a1a1a' : '#fff';
    ctx.fillText(label, car.x, car.y - 38);
  }

  // --- HUD ---

  function panel(x, y, w, h, alpha) {
    ctx.fillStyle = `rgba(8,12,20,${alpha === undefined ? 0.66 : alpha})`;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
  }

  function drawHud(state) {
    const { player, cars, track, raceTime } = state;
    ctx.textBaseline = 'alphabetic';
    // Top-left: lap + times.
    panel(16, 14, 218, 96);
    ctx.fillStyle = '#8fa3b8';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('LAP', 30, 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(`${Math.min(player.lap + 1, track.def.laps)} / ${track.def.laps}`, 30, 66);
    ctx.fillStyle = '#8fa3b8';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(`TIME  ${formatTime(raceTime)}`, 30, 90);
    ctx.fillText(`BEST  ${formatTime(player.bestLap)}`, 30, 106 - 4);
    // Top-centre: position.
    panel(STAGE_W / 2 - 90, 14, 180, 64);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8fa3b8';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('POSITION', STAGE_W / 2, 36);
    ctx.fillStyle = '#ffcf3d';
    ctx.font = 'bold 32px system-ui, sans-serif';
    ctx.fillText(`${player.position}${ordinal(player.position)}  /  ${cars.length}`, STAGE_W / 2, 66);
    // Top-right: minimap.
    const mw = 210;
    const mh = 132;
    const mx = STAGE_W - mw - 16;
    const my = 14;
    panel(mx - 6, my - 6, mw + 12, mh + 30);
    ctx.fillStyle = '#8fa3b8';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(track.def.name, mx, my + mh + 14);
    drawMinimap(track, cars, player, mx, my, mw, mh);
    // Bottom-right: speedometer.
    const kmh = Math.round(Math.abs(player.speed) * 0.32);
    panel(STAGE_W - 226, STAGE_H - 108, 210, 92);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.fillText(String(kmh), STAGE_W - 66, STAGE_H - 46);
    ctx.fillStyle = '#8fa3b8';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('km/h', STAGE_W - 30, STAGE_H - 46);
    const barW = 178;
    const frac = clamp(Math.abs(player.speed) / player.spec.topSpeed, 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    roundRect(ctx, STAGE_W - 210, STAGE_H - 36, barW, 10, 5);
    ctx.fill();
    ctx.fillStyle = player.onBoost ? '#00e5ff' : player.drifting ? '#ff8a3d' : '#ffcf3d';
    if (frac > 0.01) {
      roundRect(ctx, STAGE_W - 210, STAGE_H - 36, barW * frac, 10, 5);
      ctx.fill();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = player.onBoost ? '#00e5ff' : '#8fa3b8';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(player.onBoost ? 'BOOST!' : player.drifting ? 'DRIFT' : player.offTrack ? 'OFF TRACK — SLOW' : 'GRIP', STAGE_W - 210, STAGE_H - 88);
    // Bottom-left: position tower.
    const order = [...cars].sort((a, b) => b.totalProgress - a.totalProgress);
    panel(16, STAGE_H - 34 - order.length * 22 - 26, 172, order.length * 22 + 30);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8fa3b8';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText('FIELD', 30, STAGE_H - 34 - order.length * 22 - 26 + 18);
    order.forEach((car, i) => {
      const y = STAGE_H - 34 - order.length * 22 - 26 + 36 + i * 22;
      if (car.isPlayer) {
        ctx.fillStyle = 'rgba(255,207,61,0.25)';
        roundRect(ctx, 22, y - 14, 160, 20, 5);
        ctx.fill();
      }
      ctx.fillStyle = car.isPlayer ? '#ffcf3d' : '#dfe6ee';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText(`${i + 1}`, 30, y);
      ctx.fillStyle = car.spec.color;
      ctx.fillRect(52, y - 9, 10, 10);
      ctx.fillStyle = car.isPlayer ? '#ffffff' : '#c8d2de';
      ctx.font = `${car.isPlayer ? 'bold' : 'normal'} 13px system-ui, sans-serif`;
      ctx.fillText(car.isPlayer ? 'YOU' : car.name, 70, y);
      if (car.lap > 0 || car.finished) {
        ctx.fillStyle = '#8fa3b8';
        ctx.font = '11px system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(car.finished ? 'FIN' : `L${car.lap + 1}`, 176, y);
        ctx.textAlign = 'left';
      }
    });
    // Centre messages.
    if (state.message) {
      ctx.textAlign = 'center';
      ctx.fillStyle = state.message.color || '#ffffff';
      ctx.font = `bold ${state.message.big ? 84 : 40}px system-ui, sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 18;
      ctx.fillText(state.message.text, STAGE_W / 2, state.message.big ? 330 : 300);
      ctx.shadowBlur = 0;
      if (state.message.sub) {
        ctx.font = 'bold 20px system-ui, sans-serif';
        ctx.fillStyle = '#dfe6ee';
        ctx.fillText(state.message.sub, STAGE_W / 2, state.message.big ? 380 : 340);
      }
    }
    if (state.showWrongWay) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff4d5e';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText('⚠ WRONG WAY — TURN AROUND', STAGE_W / 2, 210);
    }
  }

  function ordinal(n) {
    if (n === 1) return 'st';
    if (n === 2) return 'nd';
    if (n === 3) return 'rd';
    return 'th';
  }

  function drawMinimap(track, cars, player, x, y, w, h) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of track.centre) {
      minX = Math.min(minX, p[0]);
      minY = Math.min(minY, p[1]);
      maxX = Math.max(maxX, p[0]);
      maxY = Math.max(maxY, p[1]);
    }
    const scale = Math.min((w - 16) / (maxX - minX), (h - 16) / (maxY - minY));
    const ox = x + (w - (maxX - minX) * scale) / 2 - minX * scale;
    const oy = y + (h - (maxY - minY) * scale) / 2 - minY * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.lineJoin = 'round';
    ctx.beginPath();
    track.centre.forEach((p, i) => {
      const px = p[0] * scale + ox;
      const py = p[1] * scale + oy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = '#5a6272';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#c8d2de';
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const car of cars) {
      ctx.fillStyle = car.isPlayer ? '#ffcf3d' : car.spec.color;
      ctx.beginPath();
      ctx.arc(car.x * scale + ox, car.y * scale + oy, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // --- screens ---

  function drawTitle(state) {
    const { trackIndex, carIndex, hover } = state.selection;
    // Backdrop: dusk gradient + a big ghost of the selected track.
    const grad = ctx.createLinearGradient(0, 0, 0, STAGE_H);
    grad.addColorStop(0, '#171233');
    grad.addColorStop(0.55, '#3a1c4d');
    grad.addColorStop(1, '#c65a2e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = '#ffd23d';
    ctx.lineWidth = 26;
    ctx.lineJoin = 'round';
    const outline = trackOutline(trackIndex, 900, 420, 30);
    ctx.beginPath();
    outline.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0] + 560, p[1] + 250) : ctx.lineTo(p[0] + 560, p[1] + 250)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffcf3d';
    ctx.font = 'bold 76px system-ui, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24;
    ctx.fillText('APEX EMBER GP', STAGE_W / 2, 118);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffe9b0';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('Eight cars. Three laps. One sunset. No brakes on the last corner.', STAGE_W / 2, 152);

    renderer.hotspots.length = 0;
    // Track cards.
    const tracks = state.selection.tracks;
    const cardW = 300;
    const cardH = 196;
    const gap = 24;
    const totalW = tracks.length * cardW + (tracks.length - 1) * gap;
    let cx = (STAGE_W - totalW) / 2;
    const cy = 196;
    tracks.forEach((t, i) => {
      const selected = i === trackIndex;
      const hov = hover === `track-${i}`;
      ctx.fillStyle = selected ? 'rgba(255,207,61,0.16)' : 'rgba(8,12,20,0.72)';
      roundRect(ctx, cx, cy, cardW, cardH, 14);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffcf3d' : hov ? '#ffffff' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = selected ? 3 : 1.5;
      roundRect(ctx, cx, cy, cardW, cardH, 14);
      ctx.stroke();
      const ol = trackOutline(i, cardW - 40, 92, 6);
      ctx.strokeStyle = '#8fa3b8';
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ol.forEach((p, k) => (k === 0 ? ctx.moveTo(p[0] + cx + 20, p[1] + cy + 12) : ctx.lineTo(p[0] + cx + 20, p[1] + cy + 12)));
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#ff4d5e';
      ctx.beginPath();
      ctx.arc(ol[0][0] + cx + 20, ol[0][1] + cy + 12, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(t.name, cx + 20, cy + 140);
      ctx.fillStyle = '#c8d2de';
      ctx.font = '15px system-ui, sans-serif';
      ctx.fillText(`${t.place}  ·  par ${t.par.slice(3)}`, cx + 20, cy + 166);
      ctx.fillStyle = '#8fa3b8';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText(t.blurb, cx + 20, cy + 186 - 4);
      renderer.hotspots.push({ x: cx, y: cy, w: cardW, h: cardH, id: `track-${i}` });
      cx += cardW + gap;
    });

    // Car cards.
    const cars = CAR_SPECS;
    const ccW = 300;
    const ccH = 132;
    const cTotal = cars.length * ccW + (cars.length - 1) * gap;
    let ccx = (STAGE_W - cTotal) / 2;
    const ccy = 420;
    cars.forEach((spec, i) => {
      const selected = i === carIndex;
      const hov = hover === `car-${i}`;
      ctx.fillStyle = selected ? 'rgba(255,207,61,0.16)' : 'rgba(8,12,20,0.72)';
      roundRect(ctx, ccx, ccy, ccW, ccH, 14);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffcf3d' : hov ? '#ffffff' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = selected ? 3 : 1.5;
      roundRect(ctx, ccx, ccy, ccW, ccH, 14);
      ctx.stroke();
      // Mini car drawing.
      ctx.save();
      ctx.translate(ccx + 62, ccy + 52);
      ctx.scale(1.5, 1.5);
      ctx.rotate(0);
      ctx.fillStyle = spec.dark;
      roundRect(ctx, -24, -13, 48, 26, 7);
      ctx.fill();
      ctx.fillStyle = spec.color;
      roundRect(ctx, -22, -11, 44, 22, 6);
      ctx.fill();
      ctx.fillStyle = '#16202e';
      roundRect(ctx, -4, -7, 14, 14, 4);
      ctx.fill();
      ctx.fillStyle = spec.dark;
      ctx.fillRect(-25, -13, 5, 26);
      ctx.restore();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText(spec.name, ccx + 118, ccy + 40);
      ctx.fillStyle = '#c8d2de';
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(spec.tag, ccx + 118, ccy + 62);
      // Stat bars: speed / accel / grip.
      const stats = [
        ['SPEED', spec.topSpeed / 720],
        ['PUNCH', spec.accel / 660],
        ['GRIP', spec.grip / 10.5],
      ];
      stats.forEach((s, k) => {
        const y = ccy + 82 + k * 16;
        ctx.fillStyle = '#8fa3b8';
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.fillText(s[0], ccx + 20, y);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        roundRect(ctx, ccx + 70, y - 9, 200, 8, 4);
        ctx.fill();
        ctx.fillStyle = spec.color;
        roundRect(ctx, ccx + 70, y - 9, 200 * clamp(s[1], 0, 1), 8, 4);
        ctx.fill();
      });
      renderer.hotspots.push({ x: ccx, y: ccy, w: ccW, h: ccH, id: `car-${i}` });
      ccx += ccW + gap;
    });

    // Start button + footer.
    const bw = 300;
    const bh = 56;
    const bx = (STAGE_W - bw) / 2;
    const by = 592;
    const hovStart = hover === 'start';
    ctx.fillStyle = hovStart ? '#ffd95e' : '#ffcf3d';
    roundRect(ctx, bx, by, bw, bh, 28);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('START RACE  ▶', STAGE_W / 2, by + 37);
    renderer.hotspots.push({ x: bx, y: by, w: bw, h: bh, id: 'start' });
    ctx.fillStyle = '#e8e2d5';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('ENTER race   ·   1 / 2 / 3 track   ·   Q / W / E car   ·   ↑↓←→ drive   ·   SPACE drift   ·   M sound', STAGE_W / 2, 684);
  }

  function drawResults(state) {
    const { results, player } = state;
    ctx.fillStyle = 'rgba(8,10,18,0.82)';
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffcf3d';
    ctx.font = 'bold 54px system-ui, sans-serif';
    ctx.fillText(player.position === 1 ? '🏆  YOU WIN THE SUNSET!' : 'RACE COMPLETE', STAGE_W / 2, 96);
    ctx.fillStyle = '#dfe6ee';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText(
      `${state.track.def.name}  ·  ${state.track.def.place}  ·  your best lap ${formatTime(player.bestLap)}`,
      STAGE_W / 2,
      132,
    );
    // Standings table.
    const tw = 640;
    const tx = (STAGE_W - tw) / 2;
    const rowH = 44;
    const ty = 168;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(ctx, tx, ty, tw, results.length * rowH + 52, 14);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8fa3b8';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('POS', tx + 24, ty + 30);
    ctx.fillText('DRIVER', tx + 90, ty + 30);
    ctx.fillText('BEST LAP', tx + 330, ty + 30);
    ctx.fillText('GAP', tx + 500, ty + 30);
    results.forEach((row, i) => {
      const y = ty + 52 + i * rowH;
      if (row.isPlayer) {
        ctx.fillStyle = 'rgba(255,207,61,0.22)';
        roundRect(ctx, tx + 8, y - 26, tw - 16, rowH - 6, 8);
        ctx.fill();
      }
      ctx.fillStyle = i === 0 ? '#ffcf3d' : '#ffffff';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText(`${i + 1}${ordinal(i + 1)}`, tx + 24, y);
      ctx.fillStyle = row.color;
      ctx.fillRect(tx + 66, y - 14, 12, 12);
      ctx.fillStyle = row.isPlayer ? '#ffffff' : '#dfe6ee';
      ctx.font = `${row.isPlayer ? 'bold' : 'normal'} 20px system-ui, sans-serif`;
      ctx.fillText(row.isPlayer ? 'YOU' : row.name, tx + 90, y);
      ctx.fillStyle = '#c8d2de';
      ctx.font = '18px system-ui, sans-serif';
      ctx.fillText(formatTime(row.bestLap), tx + 330, y);
      ctx.fillText(row.gap, tx + 500, y);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('R — race again    ·    ENTER — next track    ·    T — change car', STAGE_W / 2, ty + 52 + results.length * rowH + 44);
    ctx.fillStyle = '#8fa3b8';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('Tip: brake before the corner, not in it — and ride the cyan BOOST pads on the straights.', STAGE_W / 2, ty + 52 + results.length * rowH + 76);
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(8,10,18,0.6)';
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px system-ui, sans-serif';
    ctx.fillText('PAUSED', STAGE_W / 2, 340);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillStyle = '#c8d2de';
    ctx.fillText('P to resume  ·  R to restart the race', STAGE_W / 2, 384);
  }

  renderer.draw = function draw(state, dt) {
    updateEffects(dt);
    ctx.clearRect(0, 0, STAGE_W, STAGE_H);
    if (state.screen === 'title') {
      drawTitle(state);
      return;
    }
    if (state.screen === 'results') {
      drawResults(state);
      return;
    }
    const { track, cars, player } = state;
    // Camera: follow the player, zoomed to show the road ahead.
    const zoom = 0.66;
    const camX = player.x - STAGE_W / 2 / zoom;
    const camY = player.y - STAGE_H / 2 / zoom;
    ctx.save();
    ctx.fillStyle = grassPattern;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.translate(STAGE_W / 2, STAGE_H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-player.x, -player.y);
    // Cull scenery far outside the view is skipped: the track is small enough to draw whole.
    drawScenery(track);
    drawTrack(track);
    drawSkidsAndParticles();
    const order = [...cars].sort((a, b) => a.y - b.y);
    for (const car of order) drawCar(car, car === player);
    ctx.restore();
    // Speed vignette at high speed + off-track tint.
    if (Math.abs(player.speed) > 520) {
      const g = ctx.createRadialGradient(
        STAGE_W / 2, STAGE_H / 2, STAGE_H * 0.42,
        STAGE_W / 2, STAGE_H / 2, STAGE_H * 0.75,
      );
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${clamp((Math.abs(player.speed) - 520) / 400, 0, 0.35)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    }
    if (player.offTrack) {
      ctx.fillStyle = 'rgba(120,90,20,0.10)';
      ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    }
    drawHud(state);
    if (state.screen === 'paused') drawPaused();
  };

  return renderer;
}
