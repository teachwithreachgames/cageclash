# Cage Clash

3v3 street soccer in a cage. No keepers, small goals, three-minute games, and the walls and roof are in play.
A tie at full time goes to a golden goal. Built from the RHL hockey game's engine, as a separate game.

## Running it
The 3D players load from `assets/`, so the game must be served by a web server (GitHub Pages, like RHL, works).
Opened straight from disk it falls back to simple capsule players. Everything else is bundled: three.js r128 is in `lib/`.

## Modes
- **Quick match**: pick your club, the opponent and the level (Easy, Normal, Hard).
- **Knockout cup**: eight clubs, quarter-final, semi-final, final. Lose once and you're out. Progress is saved in the browser.
- **Men's / Women's**: the same eight clubs, each with its own squad.

## Controls
| Keyboard | Controller | Action |
|---|---|---|
| WASD / arrows | Left stick | Run |
| Space | A | Shoot (hold for power). Without the ball: tackle, or slide when running |
| J | X | Pass. Without the ball: switch player |
| L | B | Lob pass, or chip the goal when close |
| K / Shift | RT / RB | Sprint |
| I | Y | Skill move (quick cut) |
| C | | Switch camera (side on / behind your team) |
| P / Esc | Start | Pause |
Touch screens get a stick and five buttons. Tall phone screens use the behind-the-team camera.

## Files
- `src/core.js`: settings (`CFG`), sound, the cage, goals, turf, floodlights, crowd
- `src/rig.js`: players, kit painting, hair, kicks/headers/slides animated in code
- `src/teams.js`: the eight clubs and their players (all fictional)
- `src/play.js`: movement, ball physics, shooting, passing, tackles, headers, player controls
- `src/ai.js`: computer players (press, last player back, marking, support runs)
- `src/game.js`: match flow, menus, cup, HUD, cameras, controller, main loop

## Tuning
Most feel settings live in `CFG` at the top of `src/core.js` (cage size, goal size, match length, speeds, bounce).
Computer difficulty is the `DIFF` table at the top of `src/ai.js`. Scoring is mainly set by `BLOCK_R` (how wide a
body blocks a shot) and each level's `shoot` threshold.
