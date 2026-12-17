# Extreme Rally Navigator v1.1.2 Preview 2

## Multi-stage integrity — build 2026.12.17.2

- IMPORT STAGE CSV updates the selected stage and preserves every other stage's instructions. Stable IDs and stage ownership prevent repeated numbers in different stages from changing the wrong boundary.
- CSV rows may include `instruction_id` for an existing instruction and `stage_id` for the selected stage. Ambiguous matches, missing referenced rows, duplicate IDs and positions outside the stage are rejected before saving.
- Reverse creation copies every stage and zone, including manual route-km and stage-ODO boundaries. Existing reverse copies can be retained while creating a fresh complete copy. Review each reversed stage's ODO convention, notes and start time before confirming it.
- Simulation seeds its initial position and timestamp, so an instruction or DZ at the exact start is confirmed at the starting timestamp on the first movement.
- Offline activation keeps the current complete cache and the latest complete predecessor, removes older app caches, and preserves newer pending installations and unrelated caches.
- Integration checks exercise CSV import, reference preservation, IndexedDB save/reload, reverse generation and simulation together, plus repeated offline release lifecycles.

The release branch remains separate from `main` until review. See [the release workflow](docs/RELEASE.md).

## Preview hardening — build 2026.12.17.1

- Restores the complete navigation, GPX, motion and storage modules after the partial replacements on v1.1.
- Reverses directional pacenotes, headings and control kinds; review free-text notes and reverse stage setup before use.
- Requires moving, consecutive GPS fixes to confirm event crossings and interpolates crossing times. Unobserved crossings remain missed.
- Retires missed speed zones with an explicit timing uncertainty indicator.
- Keeps the current turn until GPS confirms it; screen prediction only smooths distance.
- Accumulates short movement steps without removing stationary-drift and teleport protections.
- Requires a fresh fix for recce markers. Serializes marker and GPS updates and commits each fix with its session snapshot atomically.
- Adds IMPORT CSV to Setup. Blank route distances fall back to stage distances; configured instruction boundaries are remapped by number.
- Activates offline updates only after all essential downloads succeed. Updates wait until app windows close and retain the previous cache.
- Shows offline readiness in Setup and adds regression coverage for these cases.

Check the header for V1.1.2-preview.2. Open the preview online and wait for **Ready for offline use** before testing offline. To apply an update, close every window for that preview and reopen it. This preview still needs field validation on the intended phone and GNSS receiver.

Production build based directly on the proven v1.1.0 Recce Recorder release.

## v1.1.1 Turn-call correction

- Recovers locally defined corners when a valid turn sits beside sparse GPX geometry.
- Keeps the sparse-corner safeguard generic; it is not tied to a named waypoint or test route.
- Shows the true upcoming turn in `NEXT` while the main panel still says `CONTINUE`.
- Switches `NEXT` to the following turn only after the upcoming call becomes active in the main panel.

## v1.1.0 Recce Recorder

- Records a new route without requiring an organiser GPX.
- Reuses the v1.0.6 stationary-drift and impossible-teleport filters.
- Stores every observed fix and its accept/hold/reject reason in IndexedDB.
- Survives accidental closure: an interrupted recording returns as a paused recce.
- Creates a new GPX track segment after pauses or GNSS outages instead of silently drawing a continuous track.
- Adds one-tap left, right, caution, SS start/finish, crest, junction, DZ, FZ and note markers.
- Allows marker type, turn direction, severity, label and note correction during review.
- Explicit recce turn markers become high-confidence pacenote calls in Rally mode.
- Shows route distance, accepted points, GNSS segment count, GPS quality and gap warnings before save.
- Saves the result directly into Navigator and also exports a standards-compatible GPX 1.1 file.
- Runs fully offline after the PWA shell has been cached.
- Keeps Recce controls out of the live Rally cockpit.

## v1.0.6 GPS hardening

- Separates every observed GNSS fix from movement accepted for route and distance calculations.
- Locks route progress and actual distance after a confirmed stationary period, while continuing to receive fresh GPS timestamps.
- Releases the stationary lock immediately on credible device speed or after coherent movement confirmation when device speed is unavailable.
- Rejects duplicate, stale, inaccurate and physically impossible fixes before they can corrupt navigation or stage statistics.
- Uses a rally-safe 250 km/h plausibility ceiling without interfering with long GNSS outages or the existing tunnel-rejoin system.
- Records motion state, fix decision, rejection reason, inter-fix gap, implied speed and stationary duration in exported run logs.

## What is fixed

- Continuous segment projection instead of nearest-GPX-point snapping.
- Guarded, monotonic route progress. A normal fix cannot jump more than the physical continuity envelope.
- Automatic rejoin after three coherent fixes when the forward movement is physically plausible.
- Explicit confirmation only for an implausible or ambiguous large rejoin.
- Calls crossed during an unobserved GNSS gap are recorded as missed; an old call is not left onscreen indefinitely.
- Faster speed response and 200 ms screen extrapolation between GNSS callbacks.
- Track-generated calls clear at bend entry instead of remaining after the turn.
- Sparse GPX vertices generate low-confidence calls instead of silently deleting the turn.
- Adaptive off-route threshold using GNSS accuracy and GPX segment spacing.
- Recovery bearing remains visible with ODO, speed, stage time, correction and end-stage controls.
- Optional stage start/finish positions, official ODO at start and first roadbook instruction.
- Live `SET ODO`, `SET ODO + ROUTE` and `SET INSTRUCTION` controls.
- Multiple stage profiles inside one leg GPX.
- Multiple DZ/FZ zones per stage, entered by stage ODO, full-route km or instruction.
- Automatic reverse-route creation.
- Route-specific setups frozen when a stage starts.
- Per-fix run logs written directly to IndexedDB. Interrupted runs remain exportable after reopening the app.
- One-second hold to end, followed by elapsed time, actual distance, average speed and filtered top speed.
- Portrait cockpit scales to short and tall phone screens without scrolling during a normal live stage.
- Wake lock is reacquired after Android releases it.
- Offline shell and compiled assets are pre-cached by the service worker.
- Legacy v0.4/v0.5 route data is migrated once when available.

## Important limitation

A PDF roadbook is not automatically converted into reliable instructions. Tulip drawings and printed ODO values cannot be safely inferred from arbitrary PDFs in the browser. The physical roadbook remains the master.

For app roadbook markers, import a prepared CSV. See `examples/roadbook-template.csv`. Required columns:

- `number`
- either `route_km` or `stage_km`

Optional columns: `label`, `note`, `kind`, `heading`. Valid kinds are `START`, `FINISH`, `STOP`, `DZ`, `FZ`, or `ROADBOOK`.

## Complete replacement deployment

1. Keep a ZIP backup of the current GitHub repository.
2. Delete the current repository contents on the deployment branch.
3. Extract this package.
4. Upload **the contents inside this folder** to the repository root. `package.json` must sit at the root—not inside another nested folder.
5. Commit once and let Vercel deploy.
6. Confirm the Vercel build ends with `Compiled successfully` and `Finished TypeScript`.
7. Open the deployed URL online once, close every older installed PWA/tab, then reopen it. This lets the new service worker cache the v1 shell.
8. The header must show `V1.1.2-preview.2` before testing. Exported logs record build `2026.12.17.2`.

Do not mix v0.11 files with this source tree. There is only one `navigator-app.tsx`, under `app/`.

## Local verification

```bash
npm install
npm run test:core
npm run build
```

## Rally setup logic

- `START · ROUTE KM`: position of the SS start within the full leg GPX.
- `FINISH · ROUTE KM`: optional SS finish within the full leg GPX.
- `ODO AT START`: official roadbook ODO at that start; usually `0.00` when the roadbook resets.
- `FIRST ROADBOOK INSTRUCTION`: optional instruction cursor at SS start.
- Add another stage profile when one GPX contains more than one SS.
- Add every DZ/FZ independently. `STAGE ODO KM` follows the official displayed ODO; `ROUTE KM` follows the complete GPX.

## Live correction logic

- `SET DISPLAY ODO`: changes only the displayed official ODO. Route matching continues untouched.
- `SET ODO + ROUTE`: use only at a known roadbook point. It realigns route progress and records intervening calls as missed.
- `SET INSTRUCTION ONLY`: changes the roadbook cursor without altering ODO or route matching.

This remains an assistant, not a replacement for the official roadbook, the navigator or safe judgement.
