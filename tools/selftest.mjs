// Headless self-test: drives the real race logic with an autopilot and
// checks laps, items, positions, collisions and the finish judgement.
import {
  SEG_LEN, MAX_SPEED, TOTAL_LAPS, createRace, stepRace, useItem, grantItem,
  findSegment, computePositions, raceProgress, gradeFor, fmtTime,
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
