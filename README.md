# Apex Ember GP

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/kawaka9099-hash/best-racing-game-20261202/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/kawaka9099-hash/best-racing-game-20261202/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

A complete top-down circuit racer that plays offline in a desktop browser.
Eight cars, three laps, one sunset — brake before the corner, not in it.

## Play

```sh
node serve.ts
# open http://localhost:8080
```

- **Arrows / WASD** — drive · **Space** — drift (handbrake) · **R** — restart
- **P** — pause · **M** — mute · **Enter** — start / next track

## The game

- **Three circuits**, each with its own shape and character: Harbor Loop
  (fast sweepers + one hairpin), Canyon Switchbacks (a snake of S-bends),
  Neon Marina (long straights, late-braking chicanes).
- **Three cars that play differently**: Comet (balanced), Falcon (fastest,
  loose tail), Badger (grips hard, punches out of corners).
- **A real field**: seven AI rivals with their own lanes, skill and
  rubber-banding, so the pack stays close for a whole race and the last lap
  still matters. Difficulty ramps lap by lap.
- **Racing depth**: braking zones that reward going in slow, drift with skid
  marks and smoke, cyan BOOST pads on the straights, off-track slowdown,
  wall scrapes with sparks, car-to-car contact, wrong-way warnings.
- **Full race flow**: title → track & car select → 3-2-1-GO countdown →
  live HUD (lap, position, time, best lap, speedometer, minimap, position
  tower) → results table with gaps and best laps → instant restart.
- **Sound, synthesised live** with WebAudio (engine hum, skid, countdown,
  lap chime, finish fanfare). No audio files, no network requests.

## Layout

- `game/` — the playable game, plain static files (`index.html` + ES modules)
- `game/src/` — one job per file: `tracks.js` (circuits + lap geometry),
  `cars.js` (car specs + physics), `ai.js` (rival drivers), `render.js`
  (canvas drawing + HUD + screens), `audio.js` (synth sound),
  `input.js` (keyboard + mouse), `main.js` (race flow), `random.js`
  (seeded RNG), `main.js` (race flow + deterministic screenshot mode)
- `screenshots/` — real renders of the game's own code
- `main.ts` — the make.fun entry program (copies `game/` + `screenshots/`,
  writes `dossier.json`)
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

## Screenshots

Deterministic, from the game's own shot mode (same code, seeded driver):

```sh
node serve.ts
# open http://localhost:8080/?shot=title&seed=7
# open http://localhost:8080/?shot=race&seed=7
# open http://localhost:8080/?shot=action&seed=7
# open http://localhost:8080/?shot=results&seed=7
```

Re-running any shot mode with the same seed renders the same frame.

## License

MIT — see [LICENSE](LICENSE).
