// Headless self-test: drives the real race logic with an autopilot and
// checks laps, items, positions, collisions and the finish judgement.
import {
  SEG_LEN, MAX_SPEED, TOTAL_LAPS, createRace, stepRace, useItem, grantItem,
  findSegment, computePositions, raceProgress, gradeFor, fmtTime, driftTier,
} from '../game/src/logic.js';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log('ok  ', name, extra); }
  else { failed++; console.log('FAIL', name, extra); }
};

function autopilot(race, dt) {
  const p = race.player;
  const seg = findSegment(race.track, p.z + SEG_LEN * 12);
  const target = Math.max(-0.72, Math.min(0.72, -seg.curve * 0.13));
  // aim for item boxes when close and empty-handed
  let aim = target;
  if (!p.item) {
    for (let n = 4; n < 40; n++) {
      const s = findSegment(race.track, p.z + SEG_LEN * n);
      const free = s.boxes.find((b) => b.taken <= 0);
      if (free) { aim = free.offset; break; }
    }
  }
  const input = {
    up: true, down: Math.abs(seg.curve) >= 5 && p.speed > MAX_SPEED * 0.72,
    left: p.x > aim + 0.04, right: p.x < aim - 0.04,
  };
  if (p.item && race.state === 'racing' && p.speed > MAX_SPEED * 0.5) useItem(race);
  stepRace(race, input, dt);
}

// track shape
{
  const race = createRace();
  check('track has segments', race.track.segments.length > 500, String(race.track.segments.length));
  check('item box rows exist', race.track.boxRows.length >= 5, String(race.track.boxRows.length));
  check('8 racers on grid', race.racers.length === 8);
  computePositions(race);
  check('player starts last on grid', race.position === 8, 'P' + race.position);
}

// countdown gates movement
{
  const race = createRace();
  for (let i = 0; i < 60; i++) stepRace(race, { up: true }, 1 / 60);
  check('no movement during countdown', race.player.speed === 0 && race.state === 'countdown');
  for (let i = 0; i < 200 && race.state === 'countdown'; i++) stepRace(race, { up: true }, 1 / 60);
  check('countdown reaches GO', race.state === 'racing');
}

// full race with autopilot: must finish 3 laps, positions sane throughout
{
  const race = createRace();
  race.state = 'racing'; race.countT = 0;
  let itemsSeen = 0, maxPlace = 0, t = 0;
  let prevItem = null;
  while (race.state === 'racing' && t < 600) {
    autopilot(race, 1 / 60);
    t += 1 / 60;
    if (race.player.item && race.player.item !== prevItem) itemsSeen++;
    prevItem = race.player.item;
    maxPlace = Math.max(maxPlace, race.position);
    if (!(race.position >= 1 && race.position <= 8)) break;
  }
  check('autopilot finishes the race', race.state === 'finished', 't=' + t.toFixed(1));
  check('finish time plausible', race.player.finishTime > 120 && race.player.finishTime < 420,
    fmtTime(race.player.finishTime));
  check('player completed all laps', race.player.lap === TOTAL_LAPS);
  check('best lap recorded', race.player.bestLap > 30, fmtTime(race.player.bestLap));
  check('items were collected', itemsSeen >= 2, 'items=' + itemsSeen);
  check('position always 1..8', race.position >= 1 && race.position <= 8, 'P' + race.position);
  const sorted = computePositions(race);
  check('standings sorted by progress/time', sorted[0].place === 1 && sorted[7].place === 8);
  console.log('   autopilot result: P' + race.position, fmtTime(race.player.finishTime),
    'grade', gradeFor(race.position, race.player.finishTime));
}

// offroad slows you down
{
  const race = createRace();
  race.state = 'racing';
  race.player.speed = MAX_SPEED; race.player.x = 1.8;
  for (let i = 0; i < 180; i++) stepRace(race, { up: true }, 1 / 60);
  check('offroad caps speed', race.player.speed < MAX_SPEED * 0.55,
    Math.round(race.player.speed / MAX_SPEED * 100) + '%');
}

// boost raises the cap, bubble pops a rival, star spins rivals on contact
{
  const race = createRace();
  race.state = 'racing';
  race.rivals.forEach((r, i) => { r.z = SEG_LEN * (200 + i * 30); }); // clear road
  race.player.item = 'boost'; useItem(race);
  race.player.speed = MAX_SPEED;
  for (let i = 0; i < 60; i++) stepRace(race, { up: true }, 1 / 60);
  check('boost exceeds top speed', race.player.speed > MAX_SPEED * 1.05,
    Math.round(race.player.speed / MAX_SPEED * 100) + '%');

  const r2 = createRace();
  r2.state = 'racing';
  r2.rivals.forEach((r, i) => { if (i > 0) r.z = SEG_LEN * (200 + i * 30); });
  r2.player.speed = MAX_SPEED * 0.8;
  const victim = r2.rivals[0];
  victim.z = r2.player.z + SEG_LEN * 8; victim.x = 0; victim.speed = MAX_SPEED * 0.5;
  r2.player.item = 'bubble'; useItem(r2);
  let popped = false;
  for (let i = 0; i < 240; i++) { stepRace(r2, { up: true }, 1 / 60); if (victim.spinT > 0) popped = true; }
  check('bubble pops the rival ahead', popped);

  const r3 = createRace();
  r3.state = 'racing';
  r3.player.item = 'star'; useItem(r3);
  const v3 = r3.rivals[1];
  v3.z = r3.player.z + SEG_LEN * 1; v3.x = 0; v3.speed = MAX_SPEED * 0.4;
  r3.player.speed = MAX_SPEED;
  stepRace(r3, { up: true }, 1 / 60);
  check('star contact spins rival', v3.spinT > 0);
}

// item grant respects position bands and never overwrites
{
  const race = createRace();
  race.position = 8;
  const got = grantItem(race);
  check('trailing draw is star or boost', got === 'star' || got === 'boost', got);
  check('grant does not overwrite held item', grantItem(race) === null);
}

// rivals actually race: after 60s the leader has covered real distance
{
  const race = createRace();
  race.state = 'racing';
  for (let i = 0; i < 3600; i++) stepRace(race, { up: true }, 1 / 60);
  const leader = Math.max(...race.rivals.map((r) => raceProgress(race, r)));
  check('rivals cover distance', leader > race.track.length * 0.55,
    (leader / race.track.length).toFixed(2) + ' laps');
  check('rivals stay on road', race.rivals.every((r) => Math.abs(r.x) <= 1.05));
}

// item boxes respawn and are not eaten while holding an item
{
  const race = createRace();
  race.state = 'racing';
  const row = race.track.boxRows[0];
  race.player.z = row * SEG_LEN; race.player.x = 0; race.player.speed = MAX_SPEED * 0.5;
  race.player.item = 'boost';
  stepRace(race, { up: true }, 1 / 60);
  check('box not eaten while holding item', race.track.segments[row].boxes[1].taken === 0);
  race.player.item = null;
  stepRace(race, { up: true }, 1 / 60);
  check('box eaten when empty-handed', race.track.segments[row].boxes[1].taken > 0 && !!race.player.item);
  for (let i = 0; i < 60 * 7; i++) stepRace(race, { up: true }, 1 / 60);
  check('box respawns after timer', race.track.segments[row].boxes[1].taken === 0);
}

// boost pads exist, fire once, then cool down
{
  const race = createRace();
  race.state = 'racing';
  check('exactly 8 boost pads on track', race.track.padRows.length === 8, String(race.track.padRows.length));
  const row = race.track.padRows[0];
  const seg = race.track.segments[row];
  race.player.z = row * SEG_LEN; race.player.x = seg.pad; race.player.speed = MAX_SPEED * 0.6;
  stepRace(race, { up: true }, 1 / 60);
  check('pad grants boost', race.player.boostT > 0.5, race.player.boostT.toFixed(2));
  check('pad cools down after firing', seg.padCool > 0);
  race.player.boostT = 0;
  stepRace(race, { up: true }, 1 / 60);
  check('pad does not refire while cooling', race.player.boostT === 0);
}

// drift charges a mini-turbo, released on letting go; grass kills it
{
  const race = createRace();
  race.state = 'racing';
  race.rivals.forEach((r, i) => { r.z = SEG_LEN * (300 + i * 30); });
  race.player.speed = MAX_SPEED * 0.9; race.player.x = 0;
  for (let i = 0; i < 60; i++) stepRace(race, { up: true, right: true, drift: true }, 1 / 60);
  check('drift charges past tier 1', driftTier(race.player.driftCharge) >= 1,
    race.player.driftCharge.toFixed(2) + 's');
  race.player.x = 0; // keep the kart centred for the release check
  stepRace(race, { up: true }, 1 / 60);
  check('releasing drift spends mini-turbo', race.player.boostT > 0.5 && race.player.driftCharge === 0,
    race.player.boostT.toFixed(2));
  const r2 = createRace();
  r2.state = 'racing';
  r2.player.speed = MAX_SPEED * 0.9; r2.player.x = 1.6; // on the grass
  for (let i = 0; i < 60; i++) stepRace(r2, { up: true, right: true, drift: true }, 1 / 60);
  check('no drift charge offroad', r2.player.driftCharge === 0);
  // counter-steering stalls the charge: no farming a straight
  const r4 = createRace();
  r4.state = 'racing';
  r4.rivals.forEach((r, i) => { r.z = SEG_LEN * (300 + i * 30); });
  r4.player.speed = MAX_SPEED * 0.9; r4.player.x = -0.6;
  for (let i = 0; i < 30; i++) stepRace(r4, { up: true, right: true, drift: true }, 1 / 60);
  const charged = r4.player.driftCharge;
  for (let i = 0; i < 90; i++) stepRace(r4, { up: true, left: true, drift: true }, 1 / 60);
  check('counter-steer stalls drift charge', r4.player.driftCharge <= charged + 0.02,
    charged.toFixed(2) + '->' + r4.player.driftCharge.toFixed(2));
  // sliding onto grass with drift held loses the charge, no turbo paid
  const r5 = createRace();
  r5.state = 'racing';
  r5.rivals.forEach((r, i) => { r.z = SEG_LEN * (300 + i * 30); });
  r5.player.speed = MAX_SPEED * 0.9; r5.player.x = 0;
  for (let i = 0; i < 60; i++) stepRace(r5, { up: true, right: true, drift: true }, 1 / 60);
  r5.player.x = 1.3; // onto the grass, drift key still held
  stepRace(r5, { up: true, right: true, drift: true }, 1 / 60);
  check('grass slide loses charge without turbo',
    r5.player.driftCharge === 0 && r5.player.boostT === 0);
}

// rivals spend boosts of their own during a race
{
  const race = createRace();
  race.state = 'racing';
  let rivalBoosts = 0;
  const was = race.rivals.map(() => false);
  for (let i = 0; i < 60 * 90; i++) {
    stepRace(race, { up: true }, 1 / 60);
    race.rivals.forEach((r, j) => {
      if (r.boostT > 0 && !was[j]) rivalBoosts++;
      was[j] = r.boostT > 0;
    });
  }
  check('rivals fire their own boosts', rivalBoosts >= 3, 'boosts=' + rivalBoosts);
}

// slipstream charges behind a rival and bursts; offset or far does not
{
  const race = createRace(); race.state = 'racing';
  const p = race.player, r = race.rivals[0];
  p.z = 20 * SEG_LEN; p.x = 0; p.speed = MAX_SPEED * 0.9; p.lap = 1;
  r.z = p.z + SEG_LEN * 5; r.x = 0.1; r.speed = MAX_SPEED * 0.9; r.lap = 1;
  for (const o of race.rivals.slice(1)) { o.z = p.z - SEG_LEN * 40; o.lap = 1; }
  let burst = false;
  for (let i = 0; i < 60 * 2; i++) {
    // hold formation so the draft can charge
    r.z = p.z + SEG_LEN * 5; r.x = p.x + 0.1; r.speed = p.speed;
    stepRace(race, { up: true }, 1 / 60);
    if (p.boostT > 0.5 && p.draftCool > 0) burst = true;
  }
  check('slipstream bursts behind rival', burst);
  const race2 = createRace(); race2.state = 'racing';
  const p2 = race2.player;
  p2.z = 20 * SEG_LEN; p2.x = -0.9; p2.speed = MAX_SPEED * 0.9;
  race2.rivals.forEach((o, i) => { o.z = p2.z + SEG_LEN * (5 + i); o.x = 0.9; o.speed = p2.speed; });
  for (let i = 0; i < 60; i++) stepRace(race2, { up: true }, 1 / 60);
  check('no slipstream when offset', p2.draftT === 0 && !p2.drafting);
  const race3 = createRace(); race3.state = 'racing';
  const p3 = race3.player, r3 = race3.rivals[0];
  p3.z = 20 * SEG_LEN; p3.x = 0; p3.speed = MAX_SPEED * 1.3; p3.boostT = 2;
  r3.z = p3.z + SEG_LEN * 5; r3.x = 0.1; r3.speed = p3.speed;
  for (const o of race3.rivals.slice(1)) { o.z = p3.z - SEG_LEN * 40; o.lap = 1; }
  stepRace(race3, { up: true }, 1 / 60);
  check('slipstream does not cap an active boost', p3.speed > MAX_SPEED * 1.2, (p3.speed / MAX_SPEED).toFixed(2));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
