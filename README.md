# Neon Harbor Kart

Eight karts, three laps, one harbour at sunset.
**Neon Harbor Kart** is a complete kart racer in static browser files:
a pseudo-3D circuit around a neon-lit bay — lighthouse sweep,
container-yard esses, a bridge climb, the market hairpin and a fast
dockyard run home — against seven named rivals with their own colours,
racing lines and pace.

- **A real race, start to finish.** You start eighth on a staggered
  grid under red start lights, fight through the pack over three laps,
  and cross a chequered finish line to a full results table and an
  S–D grade. The HUD always shows your position, lap, race clock,
  last/best lap, speed, held item and a progress strip with every
  kart on it, so you always know who you are chasing.
- **Items that change the race.** Glowing ? boxes sit in rows across
  the road. **BOOST** fires exhaust flames and lifts your top speed
  by a third. **BUBBLE** sends a homing soap bubble floating ahead
  that pops the first rival it touches into a spin. **STAR** gives
  five seconds of sparkle, speed and contact that spins anyone you
  touch. Trailing racers draw stronger items; leaders draw defence.
- **Driving with consequences.** Curves throw the kart outward, grass
  and harbour apron drag you down to a crawl, bumping a slower kart
  costs you speed, and the market hairpin punishes a flat-out entry.
  Rivals brake for corners, take the racing line, fire their own
  boosts and boost pads, and rubber-band just enough to keep the pack
  honest but beatable.
- **Drift for mini-turbos.** Hold SHIFT (or X) while steering to slide
  through a corner: blue sparks charge a mini-turbo, orange sparks a
  super mini-turbo, and releasing the drift spends it. Tuck in behind
  a rival to charge a slipstream burst. Glowing chevron boost pads
  (eight of them) sit on the racing line out of the big corners.
  A live standings tower keeps all eight names in view.
- **Look and sound.** Sunset gradient sky, ringed sun, lit harbour
  skyline, a turning ferris wheel, glittering sea, palms, lamps,
  shipping containers, market tents, buoys, chequered flags and
  NEON HARBOR arches with bunting. Karts are drawn with helmets,
  spoilers, exhausts and boost flames; confetti falls on the finish.
  Engine hum follows your speed; pickups and laps chime. All
  synthesized, zero network requests, no external assets.

Controls: ↑/W accelerate, ↓/S brake, ←→/A/D steer, SPACE use item,
SHIFT/X drift (release for a mini-turbo), P pause, R restart, M mute,
or click/tap the sides to steer.
Best result persists locally.

Play locally: `node serve.ts` then open http://localhost:8080
(or just open `game/index.html`).
Hand in: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
Self-test: `node tools/selftest.mjs` (an autopilot drives the real
physics through a full three-lap race; items, collisions, offroad
and the finish judgement are all checked headlessly).

Source layout: `game/src/logic.js` (pure rules shared by browser and
self-test: track, physics, AI, items, laps, positions),
`game/src/main.js` (pseudo-3D rendering, karts, harbour scenery, HUD,
sound, input, screenshot staging), `game/style.css`, `game/index.html`.

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/q295273425/neon-harbor-kart/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/q295273425/neon-harbor-kart/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

Built for the [make.fun kart racer bounty](https://make.fun/bounty/best-kart-racer-game-20261222-1600).
