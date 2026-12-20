# Aurora Rescue — Arctic Night Flight

[![make.fun](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/ALENSALIM/aurora-rescue-arctic-night-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/ALENSALIM/aurora-rescue-arctic-night-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)

Eight camps are stranded on a frozen Arctic fjord under dancing aurora
ribbons. You pilot a bright orange-and-white ski-plane on a night rescue
run: fly through eight glowing rings arcing over the ice to drop supply
crates to each camp, then land back on the marked snow runway beside the
lit village.

A complete original flight game in raw WebGL — no libraries, no network,
no audio files. Snow-covered ridges, a cracked-ice fjord, pine forests, a
village with warm windows, a lighthouse sweeping the ice, falling snow,
stars and a full moon, all rendered from static files.

## Play

Serve `game/` with any static HTTP server and open it in a desktop browser:

```sh
node serve.ts   # then open http://localhost:8080
```

## Controls

- **Shift / W** throttle up, **Ctrl / S** throttle down (mouse wheel trims)
- **↑ / ↓** pitch, **← / →** or **A / D** roll, **Q / E** rudder
- Mouse drag steers; **C** toggles chase / cockpit camera
- **P / Esc** pause, **M** mute, **R** restart

Mind the stall: too slow and the nose drops. Land slow, level and gentle —
Feather, Smooth or Bumpy — and the stars are yours.

## Layout

- `game/` — the playable game (`index.html` + ES modules under `game/src/`)
- `main.ts` — Node 22 hand-in program; copies `game/` + `screenshots/` to
  the output directory and writes `dossier.json` via `vendor/makefun-game.ts`
- `screenshots/` — real 1280×720 renders of the game

Built for the [make.fun best flight game bounty](https://make.fun/bounty/best-flight-game-20261220-1200).
MIT licensed.
