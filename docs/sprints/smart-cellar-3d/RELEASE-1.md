# Smart Cellar 3D — Release 1 (visual): Quick Add completion and the final 3D polish

Owner decision (2026-12-06): **GO for Release 1 = #134 + #200.** Released the same day. **Accepted on a physical iPhone
by the owner (2026-12-06): all six acceptance checks passed. Release 1 is closed.** This file holds no production
observation, identifier, URL or setting value (the repository is public, `CLAUDE.md`); the observed values are kept by
the owner.

## 1. What went live

| PR   | Merge commit | What                                                                                                                                                                                                                                                                                                                             |
| ---- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #134 | `dc4ab02`    | Sprint 7.2 completed on the current `main`: glass placeholder bottles without a plus, **Add bottle** above the furniture on every path, focus follows adding, Quick Add in the existing 3D view for places from before templates where its pinned grid gives an exact spot ([`SPRINT-7.2-REPORT.md`](./SPRINT-7.2-REPORT.md) §9) |
| #200 | `9dcd13a`    | Sprint 10 polish: camera never inside the furniture, keyline rings legible on every finish, aim help for a finger on dense racks, no loading jump, 44 px place chips ([`SPRINT-10-3D-POLISH-REPORT.md`](./SPRINT-10-3D-POLISH-REPORT.md))                                                                                        |

**No migration, no setting, no feature flag changed.** Both ride on the Smart Cellar gates that were already open in
production. The Rack Builder compare-and-swap (#130), Shared Racks (#131, #143) and depth (#132) are **not** part of
this release and stay unmerged. #121 and #135 are superseded by #134 and #200.

Merged with merge commits (not squashed), so that #200 could be retargeted onto `main` after #134 without carrying
#134's diff again.

## 2. Checks before each merge

- `main` unchanged since the integrated stack was verified; each pull request `mergeable/clean`; every required check
  green on its head, the real Supabase stack and the backup round trip included.
- The whole end-to-end suite (all shards) had run green on the integrated stack the same day.
- After #134: `main`'s full CI on the merge commit, every end-to-end shard included, **23 of 23 green** before #200
  was merged.
- Production before the first merge: the deployment of the previous `main` ready and marked as a rollback candidate;
  no runtime errors in the preceding 24 hours; read-only counts and checksums of bottles, their positions, places and
  zones taken as the baseline (values kept by the owner).

## 3. Deployment

`main` is built by Vercel on every merge (`docs/BETA-OPERATIONS.md` §5). Both merges built and became the production
deployment without an error. The last production deployment before Release 1 (`5e7d44d`, built 2026-12-04 15:39 UTC)
stays available as a ready production deployment; see §5 for how to return to it.

These deployments fell inside the 72-hour watch of the X-Wines catalogue release (Phase D,
`docs/sprints/ratings/ACTIVATION.md`, 2026-12-04 10:58 UTC to 2026-12-07 ~11:00 UTC). No runtime error was recorded
before or after them; a fresh deployment starts new instances, so the search route's first requests afterwards are cold
starts in the sense of that watch's stop rule. Recorded here so the watch's release record can name them.

## 4. Production checks after deploying (2026-12-06)

| Check                                                                                                                                                                            | Result                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| The production deployment runs the merge commit of #200 (its tree equals #200's head)                                                                                            | yes                                                                                           |
| Signed out: the cellar redirects to sign-in; the sign-in page and the manifest load; the Smart Cellar and racks APIs refuse without a session (401)                              | yes                                                                                           |
| Signed out, in a browser at 375×667 (iPhone SE), iPhone 13 and desktop: no console error, no sideways scroll                                                                     | yes                                                                                           |
| Runtime errors since the deployments                                                                                                                                             | none                                                                                          |
| Existing data (read-only): counts and checksums of bottles, their positions and status, places and zones identical to the baseline; migration history unchanged; depth still off | identical                                                                                     |
| The signed-in flows (Quick Add, glass bottles without a plus, places from before templates, bottle inspection, mobile layout) on the exact released code                         | covered by `main`'s full end-to-end run on each merge commit (local stack, phone and desktop) |

**The owner's acceptance on a physical iPhone (2026-12-06): passed.** The signed-in checks on production could not be
run from here (they need the owner's account, and a test account would have changed production data). The owner ran
the iPhone acceptance on production and reported **all six acceptance checks passed**. The checklist handed over for it
(Sprint 7.2 report §11, Sprint 10 report §8):

1. Cellar → 3D, on the smallest phone: **Add bottle** visible above the furniture without scrolling.
2. Add bottle: empty spots are see-through bottles, **no plus anywhere**; a drag turns the camera and chooses nothing.
3. Tap a spot → "A bottle without a place" → confirm → the bottle stands on that spot → **Undo**.
4. A place from before templates: the same glass bottles and the same sheet; or the list where the place is ambiguous.
5. A dense rack: a first tap may zoom in and say "Tap the spot again"; the second tap chooses.
6. Outside adding, tap a bottle: it is taken out for inspection as before.
7. Close and reopen the installed app: everything still there.

## 5. Rollback

The app only: nothing in the database changed with Release 1, so there is nothing else to undo.

- **Back to before Release 1 (`5e7d44d`):** Vercel → Deployments → the production deployment of `5e7d44d` built
  **2026-12-04 15:39 UTC** → **Promote to Production**. Vercel offers _Instant Rollback_ only for its most recent rollback candidates; after
  Release 1's three production deployments (`dc4ab02`, `9dcd13a`, and the documentation merge `8d08305`) the
  deployment of `5e7d44d` is no longer one, so promoting it is the way back (it rebuilds nothing and needs no
  redeploy). `docs/BETA-OPERATIONS.md` §5 names both.
  **Not** the earlier production deployment of the same commit (15:12 UTC): it was built before
  `sommelier_interactive` was added to production's `CELLR_FEATURES` (15:39 UTC), and a deployment keeps the settings
  it was built with, so promoting it would also switch Sommelier Interactive off.
- **Back to the previous Release 1 deployment** (`9dcd13a`, the same app as `8d08305`): _Instant Rollback_.
- **Only the writes in doubt:** `CELLR_SMART_CELLAR=read` and a redeploy stop every placement write and keep the views.

After any rollback, re-run the owner's phone checks of §4.
