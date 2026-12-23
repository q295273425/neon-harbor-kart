// Neon Harbor Kart — pure race logic shared by the browser game and the
// headless self-test. No DOM, no rendering: track building, kart physics,
// AI rivals, item boxes, laps, positions and the finish judgement.

export const SEG_LEN = 200;          // world units per road segment
export const RUMBLE = 3;             // segments per rumble-strip colour swap
export const ROAD_W = 2100;          // half-width of the road surface
export const LANES = 3;
export const MAX_SPEED = SEG_LEN * 17;      // ~3400 u/s flat out, ~65 s laps
export const ACCEL = MAX_SPEED / 4.2;
export const BRAKE = -MAX_SPEED * 0.9;
export const DECEL = -MAX_SPEED / 6;
export const OFFROAD_DECEL = -MAX_SPEED * 0.85;
export const OFFROAD_LIMIT = MAX_SPEED / 3.4;
export const CENTRIFUGAL = 0.31;
export const TOTAL_LAPS = 3;
export const ITEMS = ['boost', 'bubble', 'star'];
export const driftTier = (charge) => (charge >= 1.6 ? 2 : charge >= 0.7 ? 1 : 0);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const clamp01 = (v) => clamp(v, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const overlap = (x1, w1, x2, w2, pct = 1) => {
  const half = pct / 2;
  return !(x1 + w1 * half < x2 - w2 * half || x1 - w1 * half > x2 + w2 * half);
};

// Deterministic RNG so the self-test and screenshots are reproducible.
export function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------- track ---
// A harbour circuit: start straight past the grandstand, lighthouse sweep,
// container-yard esses, bridge climb, market hairpin, home straight.
const COURSE = [
  // [enter, hold, leave, curve, hill]
  [25, 25, 25, 0, 0],        // start / finish straight
  [30, 30, 30, 2, 8],        // lighthouse sweep right, gentle rise
  [25, 25, 25, -3, -6],      // container esses left
  [25, 25, 25, 3, 4],        // esses right
  [35, 35, 35, 1, 26],       // bridge climb
  [30, 30, 30, -2, -22],     // bridge descent, harbour view
  [20, 20, 20, -5, 0],       // market hairpin (tight left)
  [30, 30, 30, 2, 10],       // ferris-wheel rise
  [25, 25, 25, -1, -12],     // drop to the docks
  [30, 30, 30, 4, 0],        // dockyard fast right
  [25, 25, 25, -2, 6],       // final kink
  [20, 20, 20, 0, -6],       // home straight
];

export function buildTrack(seed = 20261223) {
  const rng = makeRng(seed);
  const segments = [];
  let y = 0;
  const lastY = () => (segments.length ? segments[segments.length - 1].p2.world.y : 0);
  function addSegment(curve, yEnd) {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      p1: { world: { y: lastY(), z: n * SEG_LEN }, camera: {}, screen: {} },
      p2: { world: { y: yEnd, z: (n + 1) * SEG_LEN }, camera: {}, screen: {} },
      sprites: [],
      karts: [],
      boxes: [],
      pad: null,      // boost-pad lane offset, or null
      padCool: 0,     // seconds until the pad can fire again
      fog: 0,
      clip: 0,
      looped: false,
      color: Math.floor(n / RUMBLE) % 2 ? 'dark' : 'light',
    });
  }
  function addRoad(enter, hold, leave, curve, hill) {
    const startY = lastY();
    const endY = startY + hill * SEG_LEN;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++)
      addSegment(curve * (n / enter), lerp(startY, endY, n / total));
    for (let n = 0; n < hold; n++)
      addSegment(curve, lerp(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++)
      addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
  }
  for (const [e, h, l, c, hill] of COURSE) addRoad(e, h, l, c, hill);
  // Flatten the seam so the loop joins smoothly.
  const total = segments.length;
  for (let n = 0; n < 12; n++) {
    const seg = segments[total - 1 - n];
    const t = n / 12;
    seg.p2.world.y = lerp(0, seg.p2.world.y, t);
    seg.p1.world.y = lerp(0, seg.p1.world.y, t);
  }
  segments[0].color = 'start';
  segments[1].color = 'start';
  segments[2].color = 'start';
  for (let n = 0; n < RUMBLE; n++) segments[total - 1 - n].color = 'finish';

  // Roadside dressing: palms, lamps, crates, billboards, harbour props.
  const props = ['palm', 'lamp', 'crate', 'sign', 'barrel', 'buoy', 'tent', 'flag'];
  for (let n = 10; n < total; n += 2) {
    const seg = segments[n];
    if (rng() < 0.82) seg.sprites.push({ kind: props[(rng() * props.length) | 0], offset: -(2.0 + rng() * 2.9) });
    if (rng() < 0.82) seg.sprites.push({ kind: props[(rng() * props.length) | 0], offset: 2.0 + rng() * 2.9 });
    if (n % 45 === 0) seg.sprites.push({ kind: 'arch', offset: 0 });
  }
  // Item-box rows across the road, several per lap.
  const boxRows = [];
  for (let n = 60; n < total - 30; n += 85) {
    const seg = segments[n];
    for (const off of [-0.55, 0, 0.55]) seg.boxes.push({ offset: off, taken: 0 });
    boxRows.push(n);
  }
  // Boost pads on the racing line out of the big corners: hit one for a
  // short turbo. Lane alternates so the fast line is a choice, not a rail.
  const padRows = [];
  const padLanes = [-0.45, 0.45, 0, -0.45, 0.45, 0, -0.45, 0.45];
  for (let n = 105, i = 0; n < total - 40; n += 110, i++) {
    segments[n].pad = padLanes[i % padLanes.length];
    padRows.push(n);
  }
  return { segments, length: total * SEG_LEN, boxRows, padRows };
}

export function findSegment(track, z) {
  const n = track.segments.length;
  const idx = Math.floor(z / SEG_LEN) % n;
  return track.segments[(idx + n) % n];
}

// ---------------------------------------------------------------- racers --
export const RIVALS = [
  { name: 'Pippa', color: '#ff5d8f', skill: 0.965 },
  { name: 'Marco', color: '#ffb703', skill: 0.955 },
  { name: 'Suki', color: '#4361ee', skill: 0.945 },
  { name: 'Bruno', color: '#80ed99', skill: 0.93 },
  { name: 'Lola', color: '#c77dff', skill: 0.92 },
  { name: 'Finn', color: '#ff9770', skill: 0.905 },
  { name: 'Ada', color: '#ffd60a', skill: 0.89 },
];

export function createRace(seed = 20261223) {
  const track = buildTrack(seed);
  const rng = makeRng(seed ^ 0x9e3779b9);
  const player = {
    isPlayer: true, name: 'You', color: '#00e5ff',
    z: 0, x: 0, speed: 0, lap: 1, finished: false, finishTime: 0,
    item: null, boostT: 0, shieldT: 0, starT: 0, spinT: 0, offroad: false,
    bestLap: 0, lapStart: 0, lastLap: 0,
    drifting: 0, driftCharge: 0, wasDrifting: false,
    draftT: 0, draftCool: 0, drafting: false,
  };
  const rivals = RIVALS.map((r, i) => ({
    ...r, isPlayer: false,
    // staggered grid ahead of the player, two per row
    z: (8 + Math.floor(i / 2) * 6) * SEG_LEN,
    x: i % 2 === 0 ? -0.45 : 0.45,
    speed: 0, lap: 1, finished: false, finishTime: 0,
    wobble: rng() * Math.PI * 2, spinT: 0, boostT: 0,
    itemT: 12 + rng() * 18, // rivals spend their own boosts too
  }));
  return {
    track, player, rivals, racers: [player, ...rivals],
    state: 'countdown', countT: 3.2, time: 0, rng,
    message: '', messageT: 0, bubbles: [], position: 8,
  };
}

export function raceProgress(race, r) {
  return (r.lap - 1) * race.track.length + r.z;
}

export function computePositions(race) {
  const sorted = [...race.racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return raceProgress(race, b) - raceProgress(race, a);
  });
  sorted.forEach((r, i) => { r.place = i + 1; });
  race.position = race.player.place;
  return sorted;
}

// Rubber-banding keeps the pack honest but beatable: rivals far ahead ease
// off a touch, rivals far behind press. Skill still decides the order.
function rivalTargetSpeed(race, r) {
  const gap = raceProgress(race, r) - raceProgress(race, race.player);
  let f = r.skill;
  if (gap > 9000) f -= Math.min(0.05, (gap - 9000) / 400000);
  if (gap < -9000) f += Math.min(0.035, (-gap - 9000) / 500000);
  const seg = findSegment(race.track, r.z);
  const curveSlow = 1 - Math.min(0.34, Math.abs(seg.curve) * 0.055);
  return MAX_SPEED * f * curveSlow * (r.boostT > 0 ? 1.18 : 1);
}

function wrapZ(race, r, dz) {
  const len = race.track.length;
  const before = r.z;
  r.z += dz;
  if (r.z >= len) {
    r.z -= len;
    if (!r.finished) {
      if (r.lap >= TOTAL_LAPS) {
        r.finished = true;
        r.finishTime = race.time;
        if (r.isPlayer) {
          r.lastLap = race.time - r.lapStart;
          if (!r.bestLap || r.lastLap < r.bestLap) r.bestLap = r.lastLap;
        }
      } else {
        r.lap += 1;
        if (r.isPlayer) {
          r.lastLap = race.time - r.lapStart;
          r.lapStart = race.time;
          if (!r.bestLap || r.lastLap < r.bestLap) r.bestLap = r.lastLap;
        }
      }
    }
  }
  return before;
}

export function grantItem(race) {
  const p = race.player;
  if (p.item) return null;
  // Trailing racers draw stronger items, leaders draw defence.
  const roll = race.rng();
  p.item = race.position >= 6 ? (roll < 0.55 ? 'star' : 'boost')
    : race.position >= 3 ? ITEMS[(race.rng() * 3) | 0]
    : (roll < 0.6 ? 'bubble' : 'boost');
  return p.item;
}

export function useItem(race) {
  const p = race.player;
  if (!p.item || race.state !== 'racing') return null;
  const item = p.item;
  p.item = null;
  if (item === 'boost') p.boostT = 2.4;
  if (item === 'star') { p.starT = 5; p.boostT = Math.max(p.boostT, 5); }
  if (item === 'bubble') {
    // A soap bubble floats ahead and pops on the first rival it touches.
    race.bubbles.push({ z: p.z + SEG_LEN * 2, x: p.x, lap: p.lap, life: 6, owner: p });
  }
  return item;
}

// input: {left,right,up,down} booleans. dt seconds (clamped by caller).
export function stepRace(race, input, dt) {
  const p = race.player;
  if (race.state === 'countdown') {
    race.countT -= dt;
    if (race.countT <= 0) { race.state = 'racing'; p.lapStart = 0; race.message = 'GO!'; race.messageT = 1; }
    return race;
  }
  if (race.state !== 'racing') return race;
  race.time += dt;
  if (race.messageT > 0) race.messageT -= dt;

  // --- player physics ---
  const seg = findSegment(race.track, p.z);
  const speedPct = p.speed / MAX_SPEED;
  const dx = dt * 2.1 * speedPct;
  const startZ = p.z;
  if (p.spinT > 0) {
    p.spinT -= dt;
    p.drifting = 0; p.driftCharge = 0; p.wasDrifting = false;
    p.speed = Math.max(0, p.speed - MAX_SPEED * 1.4 * dt);
  } else {
    // Drift: hold drift while steering at speed to charge a mini-turbo.
    // Tier 1 (blue sparks) at 0.7 s, tier 2 (orange) at 1.6 s; releasing
    // the drift spends the charge as boost. Grass kills the charge.
    const steerDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    // steering starts the drift; holding drift keeps it. Counter-steering
    // against the drift stalls the charge, so a straight cannot be farmed.
    const canDrift = input.drift && p.speed > MAX_SPEED * 0.45 && Math.abs(p.x) <= 1.05 &&
      (steerDir !== 0 || p.drifting !== 0);
    if (canDrift) {
      if (!p.wasDrifting) { p.drifting = steerDir; p.driftCharge = 0; }
      if (steerDir === 0 || steerDir === p.drifting) p.driftCharge += dt;
    } else if (p.wasDrifting) {
      // only letting go of drift spends the charge; sliding onto the
      // grass or dropping speed with drift still held loses it
      if (!input.drift) {
        if (p.driftCharge >= 1.6) {
          p.boostT = Math.max(p.boostT, 1.9);
          race.message = 'SUPER MINI-TURBO!'; race.messageT = 1.2;
        } else if (p.driftCharge >= 0.7) {
          p.boostT = Math.max(p.boostT, 1.0);
          race.message = 'MINI-TURBO!'; race.messageT = 1.0;
        }
      }
      p.drifting = 0; p.driftCharge = 0;
    }
    p.wasDrifting = !!canDrift;
    if (p.drifting) {
      // the kart slides toward the drift direction; steering only trims it
      p.x += dx * 0.22 * p.drifting + dx * 0.18 * steerDir;
    } else {
      if (input.left) p.x -= dx;
      if (input.right) p.x += dx;
    }
    p.x -= dx * speedPct * seg.curve * CENTRIFUGAL * (p.drifting ? 0.55 : 1);
    const top = MAX_SPEED * (p.boostT > 0 ? 1.32 : 1);
    if (input.up) p.speed += ACCEL * dt * (p.boostT > 0 ? 1.7 : 1);
    else if (input.down) p.speed += BRAKE * dt;
    else p.speed += DECEL * dt;
    p.offroad = Math.abs(p.x) > 1;
    if (p.offroad && p.speed > OFFROAD_LIMIT) p.speed += OFFROAD_DECEL * dt;
    p.speed = clamp(p.speed, 0, Math.max(top, p.speed - MAX_SPEED * 0.55 * dt));
  }
  p.x = clamp(p.x, -2.4, 2.4);
  if (p.boostT > 0) p.boostT -= dt;
  if (p.starT > 0) p.starT -= dt;
  wrapZ(race, p, p.speed * dt);

  // --- item boxes on the segment we just crossed ---
  const crossed = findSegment(race.track, startZ);
  for (const box of crossed.boxes) {
    if (box.taken <= 0 && !p.item && overlap(p.x, 0.55, box.offset, 0.5, 1) && p.speed > 0) {
      box.taken = 6;
      const got = grantItem(race);
      if (got) { race.message = got.toUpperCase() + '!'; race.messageT = 1.2; }
    }
  }
  for (const seg2 of race.track.segments)
    for (const b of seg2.boxes) if (b.taken > 0) b.taken = Math.max(0, b.taken - dt);

  // --- boost pads ---
  for (const n of race.track.padRows) {
    const s2 = race.track.segments[n];
    if (s2.padCool > 0) s2.padCool = Math.max(0, s2.padCool - dt);
  }
  if (crossed.pad !== null && crossed.padCool <= 0 && p.speed > 0 &&
      overlap(p.x, 0.6, crossed.pad, 0.62, 1)) {
    crossed.padCool = 4;
    p.boostT = Math.max(p.boostT, 1.15);
    race.message = 'BOOST PAD!'; race.messageT = 0.9;
  }

  // --- slipstream: tuck in behind a rival to charge a draft burst ---
  p.drafting = false;
  if (p.draftCool > 0) p.draftCool -= dt;
  if (p.spinT <= 0 && p.speed > MAX_SPEED * 0.55 && Math.abs(p.x) <= 1) {
    for (const r of race.rivals) {
      const dz = raceProgress(race, r) - raceProgress(race, p);
      if (dz > SEG_LEN * 1.6 && dz < SEG_LEN * 9 && Math.abs(r.x - p.x) < 0.38) {
        p.drafting = true; break;
      }
    }
  }
  if (p.drafting && p.draftCool <= 0) {
    p.draftT += dt;
    if (p.speed < MAX_SPEED * 1.08) p.speed = Math.min(MAX_SPEED * 1.08, p.speed + ACCEL * 0.35 * dt);
    if (p.draftT >= 0.8) {
      p.draftT = 0; p.draftCool = 5;
      p.boostT = Math.max(p.boostT, 1.25);
      race.message = 'SLIPSTREAM!'; race.messageT = 1.1;
    }
  } else if (!p.drafting) p.draftT = Math.max(0, p.draftT - dt * 2);

  // --- kart-to-kart bumps (same segment neighbourhood) ---
  for (const r of race.rivals) {
    const dz = (r.z - p.z + race.track.length) % race.track.length;
    const near = dz < SEG_LEN * 1.1 || dz > race.track.length - SEG_LEN * 0.6;
    if (near && r.lap === p.lap && overlap(p.x, 0.62, r.x, 0.62, 1)) {
      if (p.starT > 0) { r.spinT = 1.6; r.speed *= 0.35; }
      else if (p.speed > r.speed) { p.speed = r.speed * 0.82; p.x += (p.x < r.x ? -0.06 : 0.06); }
    }
  }

  // --- rivals ---
  for (const r of race.rivals) {
    if (r.spinT > 0) { r.spinT -= dt; r.speed = Math.max(0, r.speed - MAX_SPEED * dt); }
    else {
      const target = rivalTargetSpeed(race, r);
      r.speed += clamp(target - r.speed, -MAX_SPEED * 0.7 * dt, ACCEL * 0.92 * dt);
    }
    if (r.boostT > 0) r.boostT -= dt;
    // rivals fire their own boosts on straights, more often when behind
    r.itemT -= dt;
    if (r.itemT <= 0) {
      const behind = raceProgress(race, r) < raceProgress(race, p);
      r.itemT = behind ? 9 + race.rng() * 12 : 16 + race.rng() * 18;
      if (r.spinT <= 0 && Math.abs(findSegment(race.track, r.z).curve) < 3.2)
        r.boostT = Math.max(r.boostT, 1.7);
    }
    // rivals use boost pads they cross, too
    const rSeg = findSegment(race.track, r.z);
    if (rSeg.pad !== null && rSeg.padCool <= 0 && overlap(r.x, 0.6, rSeg.pad, 0.62, 1)) {
      rSeg.padCool = 4;
      r.boostT = Math.max(r.boostT, 1.15);
    }
    for (const o of race.rivals) {
      if (o === r) continue;
      const dz = (o.z - r.z + race.track.length) % race.track.length;
      if (dz < SEG_LEN * 0.9 && Math.abs(o.x - r.x) < 0.5) r.x += (r.x < o.x ? -1 : 1) * dt * 0.7;
    }
    // racing line: drift toward the inside of the coming curve, with wobble
    const ahead = findSegment(race.track, r.z + SEG_LEN * 14);
    const line = clamp(-ahead.curve * 0.14, -0.62, 0.62) + Math.sin(race.time * 0.7 + r.wobble) * 0.12;
    r.x += clamp(line - r.x, -dt * 0.85, dt * 0.85);
    wrapZ(race, r, r.speed * dt);
  }

  // --- bubbles ---
  for (const b of race.bubbles) {
    b.life -= dt;
    // gentle homing toward the nearest rival ahead on the same lap
    let prey = null, preyDz = SEG_LEN * 40;
    for (const r of race.rivals) {
      const dz = (r.z - b.z + race.track.length) % race.track.length;
      if (r.lap === b.lap && dz < preyDz) { prey = r; preyDz = dz; }
    }
    if (prey) b.x += clamp(prey.x - b.x, -dt * 1.1, dt * 1.1);
    b.z += MAX_SPEED * 1.28 * dt;
    if (b.z >= race.track.length) { b.z -= race.track.length; b.lap += 1; }
    for (const r of race.rivals) {
      const dz = (r.z - b.z + race.track.length) % race.track.length;
      const near = dz < SEG_LEN || dz > race.track.length - SEG_LEN * 0.6;
      if (b.life > 0 && near && overlap(b.x, 0.7, r.x, 0.62, 1) && r.lap === b.lap) {
        r.spinT = 1.8; r.speed *= 0.3; b.life = 0;
        race.message = r.name + ' popped!'; race.messageT = 1.4;
      }
    }
  }
  race.bubbles = race.bubbles.filter((b) => b.life > 0);

  computePositions(race);
  if (p.finished) race.state = 'finished';
  return race;
}

export function gradeFor(place, time) {
  if (place === 1) return 'S';
  if (place <= 3) return 'A';
  if (place <= 5) return 'B';
  if (place <= 7) return 'C';
  return 'D';
}

export function fmtTime(t) {
  if (!t && t !== 0) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}
