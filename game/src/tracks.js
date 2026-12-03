// tracks.js — the three circuits: their shape, geometry and lap logic.
// A track is a closed centreline. Control points are smoothed with a
// Catmull-Rom spline into a dense polyline, then every point carries its
// distance along the lap so cars, laps and positions all read off one ruler.

import { clamp, makeRng } from './random.js';

export const TRACK_WIDTH = 230;
export const HALF_WIDTH = TRACK_WIDTH / 2;

// Control points are in world units; y grows downwards. Each loop closes on itself.
const TRACK_DEFS = [
  {
    id: 'harbor',
    name: 'HARBOR LOOP',
    place: 'Sunset Bay Marina',
    laps: 3,
    par: '00:25.000',
    blurb: 'Fast sweepers, one hairpin.',
    width: 230,
    points: [
      [1750, 1470], [2350, 1380], [2850, 1180],
      [3150, 900], [3050, 560], [2620, 330], [2050, 260], [1500, 300],
      [1050, 480], [760, 820], [720, 1150], [700, 1500], [1150, 1500],
    ],
  },
  {
    id: 'canyon',
    name: 'CANYON SWITCHBACKS',
    place: 'Red Rock Canyon',
    laps: 3,
    par: '00:30.000',
    blurb: 'S-bends where braking wins.',
    width: 215,
    points: [
      [1250, 1520], [1750, 1380], [2050, 1050], [1850, 760],
      [1450, 700], [1250, 950], [1550, 1180], [2150, 1150], [2650, 900],
      [2950, 560], [2650, 300], [1950, 250], [1250, 320], [820, 620],
      [640, 1020], [650, 1450],
    ],
  },
  {
    id: 'marina',
    name: 'NEON MARINA',
    place: 'Night Docks',
    laps: 3,
    par: '00:37.000',
    blurb: 'Long straights, late braking.',
    width: 225,
    points: [
      [1400, 1480], [2100, 1420], [2700, 1150], [3050, 800],
      [2900, 480], [2400, 330], [1800, 420], [1500, 700], [1850, 950],
      [2400, 900], [2750, 650], [2300, 480], [1700, 480], [1150, 600],
      [800, 950], [700, 1450],
    ],
  },
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Resample one control loop into a dense, evenly spaced centreline.
function buildCentreline(control, stepTarget) {
  const n = control.length;
  const raw = [];
  const perSegment = 24;
  for (let i = 0; i < n; i++) {
    const p0 = control[(i - 1 + n) % n];
    const p1 = control[i];
    const p2 = control[(i + 1) % n];
    const p3 = control[(i + 2) % n];
    for (let k = 0; k < perSegment; k++) {
      raw.push(catmullRom(p0, p1, p2, p3, k / perSegment));
    }
  }
  // Walk the raw polyline and keep points spaced about stepTarget apart.
  const pts = [raw[0]];
  let acc = 0;
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    acc += d;
    if (acc >= stepTarget) {
      pts.push(b);
      acc = 0;
    }
  }
  return pts;
}

export function buildTrack(defIndex, seed) {
  const def = TRACK_DEFS[defIndex];
  // The world is roomier than the control points suggest: scale the loop up
  // so a lap takes about half a minute instead of twenty seconds.
  const WORLD_SCALE = 1.5;
  const scaled = def.points.map((p) => [p[0] * WORLD_SCALE, p[1] * WORLD_SCALE]);
  const centre = buildCentreline(scaled, 26);
  const count = centre.length;
  const dist = new Float64Array(count + 1);
  for (let i = 1; i <= count; i++) {
    const a = centre[i - 1];
    const b = centre[i % count];
    dist[i] = dist[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const length = dist[count];
  // Heading and curvature at every centreline point.
  const heading = new Float64Array(count);
  const curve = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const a = centre[(i - 1 + count) % count];
    const b = centre[(i + 1) % count];
    heading[i] = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const h0 = Math.atan2(centre[i][1] - a[1], centre[i][0] - a[0]);
    const h1 = Math.atan2(b[1] - centre[i][1], b[0] - centre[i][0]);
    let d = h1 - h0;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    curve[i] = d;
  }
  // Boost pads: two short stretches on the longest straights (lowest curvature runs).
  const pads = pickBoostPads(centre, dist, curve, length);
  // Scenery: seeded trees, tyre stacks and grandstands placed off the asphalt.
  const rng = makeRng(seed * 7919 + defIndex * 131 + 17);
  const scenery = scatterScenery(centre, dist, curve, length, def.width, rng);

  const track = {
    def,
    defIndex,
    centre,
    count,
    dist,
    length,
    heading,
    curve,
    width: def.width,
    halfWidth: def.width / 2,
    pads,
    scenery,
    // Nearest centreline sample to a world point. With a hint (the car's last
    // sample) the search stays in a window around it, so a track that folds
    // back near itself can never snap the car across to the other section.
    // Without a hint (first placement) it scans the whole lap.
    nearest(x, y, hint) {
      if (typeof hint === 'number') {
        let best = hint;
        let bestD = Infinity;
        for (let k = -48; k <= 48; k++) {
          const i = (hint + k + count) % count;
          const dx = centre[i][0] - x;
          const dy = centre[i][1] - y;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        return { index: best, distance: Math.sqrt(bestD), progress: dist[best] };
      }
      let best = 0;
      let bestD = Infinity;
      const stride = 8;
      for (let i = 0; i < count; i += stride) {
        const dx = centre[i][0] - x;
        const dy = centre[i][1] - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      for (let k = -stride; k <= stride; k++) {
        const i = (best + k + count) % count;
        const dx = centre[i][0] - x;
        const dy = centre[i][1] - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return { index: best, distance: Math.sqrt(bestD), progress: dist[best] };
    },
    pointAt(progress) {
      const p = ((progress % length) + length) % length;
      let lo = 0;
      let hi = count;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (dist[mid] < p) lo = mid + 1;
        else hi = mid;
      }
      const i = clamp(lo, 1, count);
      const t = (p - dist[i - 1]) / Math.max(1e-6, dist[i] - dist[i - 1]);
      const a = centre[i - 1];
      const b = centre[i % count];
      return {
        x: a[0] + (b[0] - a[0]) * t,
        y: a[1] + (b[1] - a[1]) * t,
        heading: heading[i % count],
        index: i % count,
      };
    },
    // Signed lateral offset from the centreline: + is to the left of travel.
    lateral(x, y, near) {
      const i = near.index;
      const h = heading[i];
      const dx = x - centre[i][0];
      const dy = y - centre[i][1];
      return -dx * Math.sin(h) + dy * Math.cos(h);
    },
  };
  return track;
}

function pickBoostPads(centre, dist, curve, length) {
  // Score every 60-sample window by straightness; take the two best windows
  // that are far apart on the lap.
  const scored = [];
  const window = 60;
  for (let start = 0; start < centre.length; start += 10) {
    let c = 0;
    for (let k = 0; k < window; k++) c += Math.abs(curve[(start + k) % centre.length]);
    scored.push({ start, score: c });
  }
  scored.sort((a, b) => a.score - b.score);
  const pads = [];
  for (const s of scored) {
    const p = dist[s.start];
    if (pads.every((q) => Math.abs(((p - q.progress + length * 1.5) % length) - length / 2) > length * 0.22)) {
      pads.push({ progress: p, length: 170 });
      if (pads.length === 2) break;
    }
  }
  return pads.sort((a, b) => a.progress - b.progress);
}

function scatterScenery(centre, dist, curve, length, width, rng) {
  const items = [];
  const half = width / 2;
  const tries = 900;
  for (let n = 0; n < tries && items.length < 150; n++) {
    const i = rng.int(0, centre.length - 1);
    const side = rng.chance(0.5) ? 1 : -1;
    const off = half + rng.range(70, 420);
    const h = Math.atan2(
      centre[(i + 1) % centre.length][1] - centre[(i - 1 + centre.length) % centre.length][1],
      centre[(i + 1) % centre.length][0] - centre[(i - 1 + centre.length) % centre.length][0],
    );
    const x = centre[i][0] + Math.cos(h + (side * Math.PI) / 2) * off;
    const y = centre[i][1] + Math.sin(h + (side * Math.PI) / 2) * off;
    // Keep clear of the track itself: check a few nearby centreline samples.
    let clear = true;
    for (let k = -6; k <= 6; k += 3) {
      const j = (i + k + centre.length) % centre.length;
      if (Math.hypot(centre[j][0] - x, centre[j][1] - y) < half + 46) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    const roll = rng.next();
    items.push({
      x,
      y,
      kind: roll < 0.62 ? 'tree' : roll < 0.8 ? 'tyres' : roll < 0.92 ? 'bush' : 'stand',
      size: rng.range(14, 34),
      shade: rng.range(0.75, 1.1),
    });
  }
  return items;
}

export function trackList() {
  return TRACK_DEFS.map((d, i) => ({ index: i, id: d.id, name: d.name, place: d.place, laps: d.laps, par: d.par, blurb: d.blurb }));
}

// A tiny outline of the centreline, scaled into a box, for track-select cards
// and the minimap. Returns points in box coordinates.
export function trackOutline(defIndex, boxW, boxH, pad) {
  const def = TRACK_DEFS[defIndex];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of def.points) {
    minX = Math.min(minX, p[0]);
    minY = Math.min(minY, p[1]);
    maxX = Math.max(maxX, p[0]);
    maxY = Math.max(maxY, p[1]);
  }
  const scale = Math.min((boxW - pad * 2) / (maxX - minX), (boxH - pad * 2) / (maxY - minY));
  const ox = pad + (boxW - pad * 2 - (maxX - minX) * scale) / 2 - minX * scale;
  const oy = pad + (boxH - pad * 2 - (maxY - minY) * scale) / 2 - minY * scale;
  return def.points.map((p) => [p[0] * scale + ox, p[1] * scale + oy]);
}
