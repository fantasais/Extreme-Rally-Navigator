# Rally release workflow

The deployed baseline for this repair is commit `e16c7cd` on `v1.1`. Production was manually deployed from that branch while `main` remained at `92a74a6`. The multi-stage correction is prepared separately for review; it does not change the production project settings.

1. Run `npm ci`, `npm run test:core`, and `npm run build` on the exact candidate commit.
2. Deploy that candidate to preview. Check the displayed application version and offline readiness. Exercise a multi-stage GPX, repeated instruction numbers, reversed manual zones, and simulation events exactly at the start.
3. Review the pull request into `main`. Keep the existing production deployment pinned until the review and phone tests are accepted. Do not deploy the older `main` tree as a new release.
4. After acceptance, merge the reviewed changes into `main`. Verify that Vercel's configured production branch matches the agreed release branch and that the new deployment's Git SHA matches the merged commit.
5. Record the production deployment URL, full commit SHA, version, build ID, check results, and phone test results. Tag the accepted commit. Roll back using a known deployment/commit receipt rather than assuming a branch still contains the intended version.

Keeping `main` unchanged is intentional until review. A preview code fix cannot eliminate this branch divergence by itself. Deployment promotion, production branch changes and merging the pull request remain separate release decisions.

## Preview 2 data behavior

- IMPORT STAGE CSV replaces instructions only within the selected stage. Instructions in other stages remain intact.
- Optional `stage_id` must match the selected stage. Optional `instruction_id` identifies an existing instruction even if its display number changes. Numbers must be unique within an imported stage; repeated numbers across different stages are supported.
- Existing IDs and configured stage/zone references are preserved. Missing referenced rows, duplicate IDs, out-of-stage positions and ambiguous legacy ownership are rejected before any route/configuration is saved.
- Reverse creation copies every stage and every zone. Instruction boundaries are remapped; route-km and stage-ODO boundaries are reflected geometrically. Reversed start times are cleared and each stage must be reviewed in Setup. ODO conventions and free-text notes need human review.
- Existing reverse copies retain their saved setup. Creating a reverse again offers a fresh copy with the complete current setup while keeping the existing reverse route and its edits.
- Simulation seeds the known start timestamp. A start-position event is passed at that timestamp on the first movement; staying stationary does not pass it.
- Successful service-worker activation retains the current complete cache and the latest complete predecessor. Failed installs leave working caches intact. A newer installing/waiting worker's cache is preserved until it activates.
