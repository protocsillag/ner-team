# NER-team – follow-up list

Notes from development round 2 (2026-12-22). Items 1–10 are done; what is left is under "Open after round 2".

## New features / design changes (requested by Alexander)

1. ✅ **New disaster: "Budapest Pride"** – a Pride march is being organised and the players must ban it.
   - Needs its own touch mini game (no motion sensors, plain http). Idea: march figures/rainbow flags move across the panel and the player has to stamp "BETILTVA" on each one (or drag a "Tilos" sign onto them) before they reach the other side.
   - Add texts to `content/events.json`, a host-screen banner, unit + e2e tests, screenshots (390×844 and 360×640).
2. ✅ **Disasters hit all players at the same time.**
   - Today a disaster affects a random subset (up to ⅓ of players) at random moments. Change `src/game.js` so one disaster starts on every phone simultaneously (same type, same start, same duration), and the host shows it as a team-wide event.
   - Decide the rule: does the team need every player to solve it, or does each unsolved phone cost health separately? (Suggestion: each phone that doesn't solve it in time costs health.)
   - Pause or extend command timers while a disaster is on, so everyone isn't punished twice.
3. ✅ **EU jogállamisági eljárás – make the goal obvious.**
   - Players didn't understand what to do. Show a clear instruction in large type: "Koppints a csillagokra 1-től 12-ig!", pulse/highlight the next star, show a short animated hint (finger tapping star 1) in the first second, and show a counter "5 / 12".
   - Consider fewer stars (e.g. 8) so it fits the time better.

## Known small issues (found in testing)

4. ✅ **Drag item too small to grab (all phone sizes, seen on a real phone):** in the drag control the thing you pick up (e.g. the money / company) is too small to tap, even on bigger phones. The drop targets are big enough.
   - Tip: make the draggable item much bigger everywhere (e.g. ≥ 64×64px, or fill most of the left half of the card), and enlarge its invisible hit area beyond the visible icon. Leave the drop targets as they are.
5. ✅ **Small touch targets on 360px phones:** choice tiles are ~41px tall (target: ≥44px). Option: fewer options per control on small screens, or let these controls take a double-height cell.
6. ✅ **Matolcsy map is simplified:** only 5 stylised regions, not real county borders. Option: proper simplified SVG of the 19 counties + Budapest, offering 4–5 highlighted counties per command.
7. ✅ **Tap-count pause splits the count:** the count is sent after 1s without a tap, so pausing in the middle sends two partial counts. Fix: show the target and a "Kész" confirm, or keep counting until the right number is reached / 2s idle.
8. ✅ Long choice/drag values (>12 chars) shrink to ~8px on 360px phones – keep values short or validate a lower limit in `validate-content`.
9. ✅ Emoji look depends on the phone font (fine on iOS/Android; just keep it in mind).
10. ✅ E2E logs a few non-fatal bot errors during level transitions (controls disappearing mid-gesture) – harmless, but could be cleaned up so the logs stay quiet.

## What was decided in round 2

- **Disasters (1, 2):** same type, start and duration on every connected phone. Command timers stand still until the last phone is done. Each phone that fails costs 5 health; in teams above 5 it is 3–4 each, so one disaster cannot take half the bar.
- **EU (3):** 8 stars. A wrong tap still takes back one milestone.
- **Map (6):** hand-drawn simplified borders of the 19 counties, not survey data. Vas was replaced by Győr, because Vas and Zala are too close together to tap reliably. A tap counts for the nearest highlighted county.
- **Tap count (7):** "Kész" button, or sent automatically after 2 s without a tap.
- **Long values (8):** `validate-content` warns above 11 characters on tiles and 10 on drag targets; long tile texts wrap to two lines.
- **Emoji (9):** nothing to fix, noted in the README.
- **E2E logs (10):** gestures interrupted by a level change are counted, not logged as errors.

## Open after round 2

- Not yet tried on real phones: how the drag item, the moving Pride marchers and the emoji look and feel on iOS and Android.
- Health loss and disaster frequency with 6–10 people are only tested with bots; may need tuning after a real game.
- On phones where the browser leaves less than about 600 px of height, choice tiles can still fall below 44 px.
- A phone that reloads during a disaster skips it (no penalty).

## How to pick this up

Give this file to the agent and say which items to do. Run `npm test`, `npm run validate-content`, `npm run e2e` and `npm run screenshots` afterwards.
