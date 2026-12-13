# Redesign 2.0 · merge preflight of phase 1 (#205, #206, #207, #209)

Run on 2026-12-11 at the owner's request, before any merge. During the preflight nothing was merged or deployed,
and no hosted setting was changed. It ended with a request for the owner's separate go for the merges and the
deployments they cause. **That go was given the same day and the four pull requests are merged: §10.**

## 1. Outcome

The stack was **not ready as delivered**: its pull-request checks were green, but the first full end-to-end run on
it failed four existing tests, and the prototypes' classes had put the stylesheet of every route over its budget.
Both are repaired in the stack (§3). After the repair every check in §4 is green.

What the owner must know before saying go:

1. **A merge to `main` is a production deployment** (§6). Four merges are four deployments, minutes apart.
2. The repairs added commits to all four branches; the pull requests show them (§3).
3. Three things could not be verified from here and are named in §9.

## 2. State that was checked

| What                            | Finding                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `main`                          | `8e86d6d` (merge of #130), unchanged since the stack was cut: every branch of the stack has it as its merge base                           |
| The four pull requests          | all draft, all mergeable without conflict, each based on the one before; #205 on `main`                                                    |
| Completeness                    | each branch contains the one before it (checked by ancestry); the top of the stack is exactly `main` plus the four                         |
| Other open pull requests        | 15. None touches a file under `features/design`, `app/design`, `ui/charts` or the new primitives. Shared files: §8                         |
| Release in progress on `main`   | Smart Cellar release 2: #130 is merged and deployed; migration 0065 is **not applied** and has its own approval. The stack touches neither |
| Branch protection               | seven required checks, none of them the end-to-end run; no required review; branches are not deleted on merge                              |
| New runtime dependencies        | none: `package.json` gains two scripts, the lockfile is unchanged                                                                          |
| Migrations, flags, env, API, AI | none touched. `server/env.ts` gains one reader (`isPrototypeGalleryEnabled`) of variables that already exist                               |

## 3. What the preflight found and repaired

| #   | Finding                                                                                                                                                 | Cause                                                                                                                                                                  | Repair, and where                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | `e2e/admin-system.spec.ts` failed: on the architecture map the wishlist was no longer outside the scan service's trace                                  | The register edge "CI verifies the foundation" (1a) joined CI to everything the foundation reaches: a trace that leads to CI covered 68 of 70 components instead of 47 | The edge is removed; the visual regression stays named in the CI component, as the end-to-end run is. **#205**                                                                                                                         |
| F2  | `e2e/smoke.spec.ts` gallery audit failed in both themes: the count on a filter chip under 4.5:1 in Maison; the third ink on raised tiles 4.43:1 in Noir | A count drawn at 70% opacity in the new `ChipGroup`; `ink-3` on `raised` in two gallery tiles                                                                          | The count is set apart by weight and size, at the chip's ink; the tiles use the second ink. 8 gallery pictures retaken in **#206**, 4 of the 1c cellar in **#207** (two of them once more in **#209**, which had its own copy)         |
| F3  | `e2e/smoke.spec.ts` "a toast from inside a sheet" failed                                                                                                | The test took the page's only `[popover]` to be the toast; the gallery now also holds a menu and two tooltips                                                          | The test names the toast's own host; what it asserts is unchanged. **#206**                                                                                                                                                            |
| F4  | None of F1 to F3 could be seen on a pull request: the end-to-end suite runs on `main`, nightly and by hand                                              | Risk R2, as predicted                                                                                                                                                  | The gallery's accessibility audit now also runs in the design suite, which runs on every pull request (**#206**). The full suite was run by hand on the top of the stack (§4)                                                          |
| F5  | The stylesheet every route loads was **29.3 KB** over the wire: baseline 24.4 KB, budget +4 KB. 3.3 KB of it were classes only the prototypes use       | Tailwind reads every source file into one stylesheet                                                                                                                   | `app/root.css` is that stylesheet without the prototypes' sources; the prototypes load the utilities layer themselves (`prototypes.css`). **26.0 KB**, and no prototype picture changed by it. A unit test guards the wiring. **#209** |

One more failure in that run is **not explained**: `e2e/insights.spec.ts:113` (desktop) reported a page without a
`<title>` during its accessibility audit, twice in one CI job. The same test passed on `main` in the two runs
before, passes on the phone project, and passed here in 9 of 10 local runs on the stack (the tenth, run four at a time, failed on a text that had not arrived yet, not on the title). The stack touches no
file of that page. In the run of §4 it passed at the first attempt on desktop and on the phone. The cause was not
found; it stays recorded as not reproduced (risk R28), and is looked into if it returns on `main`.

## 4. Checks on the repaired stack

| Check                                                                            | Result                                                                                                                                                                                            |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`                  | passes: 2,745 unit tests in the web app, 3 of them new (the stylesheet wiring)                                                                                                                    |
| Architecture: inventory regenerated, `vitest run src/server/system`, impact read | inventory unchanged; 27 passed; the impact shows only what phase 1 added; register 1.23.3, reviewed 2026-12-11                                                                                    |
| Production build                                                                 | builds                                                                                                                                                                                            |
| Design suite (pictures, accessibility, behaviour of the prototypes)              | 156 passed, 14 skipped by design. No picture changed through the stylesheet split                                                                                                                 |
| The end-to-end specs that had failed, locally against the local stack            | 70 passed, 2 skipped (`smoke`, `admin-system`, `insights`; phone and desktop)                                                                                                                     |
| The whole end-to-end suite in CI on the top of the stack (by hand, 14 shards)    | passes on `174e12b`: all 14 shards green; 1,514 passed, 223 skipped, 0 failed, 1 flaky (`e2e/cellar3d.spec.ts:298` on the phone project, a 3D spec the stack does not touch, passed on its retry) |
| Pull-request checks on the four heads                                            | green on `3127c37` (#205), `6547710` (#206), `5c1eef2` (#207) and `174e12b` (#209); the commit after `174e12b` changes documents only                                                             |

## 5. What production routes get from the stack

No production route file is changed. What every route shares, and what changed in it:

| Shared file                                    | Change                                                                        | Effect on an existing screen                |
| ---------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------- |
| `app/layout.tsx`                               | imports `root.css` instead of `globals.css`                                   | none: `root.css` is `globals.css`           |
| `app/globals.css`                              | one line: imports `design-system-2.css`                                       | new custom properties and utilities, unused |
| `ui/button.tsx`, `ui/cn.ts`                    | a `tonal` variant, two icon sizes; new token names taught to the class merger | none unless asked for                       |
| `ui/page-header.tsx`, `sheet.tsx`, `stars.tsx` | opt-in props (`compact`, `footer`, `digitKeys`), all off by default           | none: drawn exactly as before without them  |
| `ui/icons.tsx`, `ui/motion.ts`                 | additions only                                                                | none                                        |
| `server/env.ts`                                | `isPrototypeGalleryEnabled()`                                                 | none                                        |

The code of the prototypes is in one JavaScript chunk that only `/design/prototypes/[screen]` names (checked in the
build's route manifests). Weights, measured on the production build with `e2e/redesign-perf.spec.ts`
(`PARTS=weight`; raw result of the last column in `preflight/weight.json`), bytes over the wire:

| What                                      | Baseline (1a) |     Stack as delivered | Stack after the repair | Budget        |
| ----------------------------------------- | ------------: | ---------------------: | ---------------------: | ------------- |
| JavaScript shared by every page           |       320,534 |                321,628 |                321,628 | +10 KB        |
| Stylesheet of every page                  |        24,442 |                 29,309 |                 26,042 | +4 KB         |
| JavaScript named in the HTML, worst route |             — | +0.88% (taste profile) |                 +0.88% | +5% per route |

`/design` itself (the gallery, closed in production unless the flag is set) grew by 5.2%: it shows the new
primitives. It is not a route a user is given.

## 6. Deployment behaviour

- Every push to `main` is followed, about two minutes later, by a **Production** deployment made by the hosting
  integration, and that deployment takes over the production address by itself. This is read from the repository's
  own deployment records: the last six pushes to `main` each have one. There is no step in between that asks.
- Every push to a pull-request branch makes a **Preview** deployment. The preview of #209 was checked: a visitor
  who is not signed in to the host is sent to its sign-in page, for `/` and for `/design/prototypes`.
- CI on `main` runs the whole suite on every push, the end-to-end shards included (about 20 minutes). A second
  push while a run is in progress **cancels** that run (`concurrency`, `cancel-in-progress`). Merging the four in
  quick succession would leave only the last one tested.
- No migration, flag or environment variable is part of the stack: a deployment of it changes code only.
- What the deployed code changes for a user: nothing that can be seen. The gallery `/design` stays closed where
  `DESIGN_GALLERY` is not set, and the prototypes are closed on a production deployment whatever is set.

## 7. Rolling back

- **Before the first merge**: note the production deployment of `8e86d6d` (the one live today). It is the state
  without any of the redesign.
- **App**: the host's _Instant Rollback_ to that deployment, or _Promote to Production_ on it if it is no longer
  among the most recent candidates (as in `docs/sprints/smart-cellar-3d/RELEASE-1.md` §5). The stack holds no
  migration and writes no data, so the app rolls back freely; Smart Cellar release 2 says the same of its own state.
- **Code**: revert the merge commits on `main`, newest first (`git revert -m 1`), in a pull request. A revert is
  itself a push to `main` and deploys.
- After a rollback: the owner's usual phone check of Home, the cellar, a wine page and the scanner.

## 8. The merge, step by step (only after the owner's go)

Merge commits only, never squash or rebase: each pull request's diff is then exactly its own, and the next one
still has its ancestor on `main` (risk R26).

1. Check that `main` is still `8e86d6d`. If it moved, stop: merge `main` into the stack, bump the register above
   whatever landed (another open pull request carries 1.23.12), re-run §4.
2. Mark #205 ready for review. Merge #205 (merge commit).
3. Wait: CI on `main` green, end-to-end included; the production deployment ready; a look at production.
4. Set the base of #206 to `main` (it does not happen by itself: branches are not deleted on merge). Read its
   diff: it must be the 1b changes only. Checks on its head green. Mark ready, merge.
5. Repeat 3 and 4 for #207, then for #209.
6. After the last: the nightly run, and the register on `/admin/system` shows 1.23.3.

Files the stack shares with other open pull requests, which will need `main` merged into them afterwards:
`server/system/registry.ts` (#94, #97, #106, #126, #131, #132, #143, #148, #198, #204, #208) and
`inventory.generated.json` (the same without #126 and #204, and #100, #104), `server/env.ts` (#131, #132, #148,
#198, #208), `.github/workflows/ci.yml` (#131, #132, #198, #208), `docs/SETUP.md` (#131, #148, #204),
`apps/web/package.json` (#208), `.gitignore` (#106). None of the 15 touches `app/layout.tsx`, the stylesheets or
`e2e/smoke.spec.ts`.

## 9. Hosted configuration, and what is not verified

Reported by the owner on 2026-12-11 (read in the host's dashboard, not from code):

- `DESIGN_GALLERY`: not defined for Production; switched on for Preview in general; switched off for one staging
  branch. No custom environments.
- The host's sign-in wall is on for everything except custom domains.

Read once, read-only, during the preflight: the variable is defined for Preview only, which agrees. The database
address and its public key are one entry shared by Production and Preview (a staging branch has its own): **a
preview talks to production's database unless its branch says otherwise**, as `SETUP.md` describes. The prototypes
use no account and no database; a person who signs in to CELLR on a preview is working on production data.

Not verified:

- That `VERCEL_ENV` reaches the app on the host. The prototype gate fails closed without it (risk R25).
- That `/design/prototypes` actually opens on a preview for a signed-in reviewer. Passing the sign-in wall from
  here would have meant creating a share link, which is a hosted change.
- `docs/SETUP.md` step 5.5 advises switching the sign-in wall off. That advice predates previews that show
  unreleased work on production's database. It is left as it is here and proposed for correction in phase 2a
  (risk R23).

## 10. The merges (2026-12-11, after the owner's go)

The owner chose "merge all four, one at a time". The runbook of §8 was followed as written.

| Pull request | Merge commit on `main` | Before the next merge                                                           |
| ------------ | ---------------------- | ------------------------------------------------------------------------------- |
| #205 (1a)    | `d488dcc`              | the run on `main` green, end-to-end included; the deployment completed          |
| #206 (1b)    | `a5d20c1`              | the same, and no runtime error reported by the host since the first merge       |
| #207 (1c)    | `e4d4dcc`              | the same                                                                        |
| #209 (1d)    | `09fefe1`              | the same; the tree of `main` is the tree of the top of the stack, byte for byte |

- `main` was still `8e86d6d` before the first merge. Merge commits only.
- After each merge the next pull request's base was set to `main` by hand and its diff against the new `main` was
  compared with the diff between the two branch heads: identical each time (112, 49 and 121 files).
- The state to roll back to, if ever needed, is the deployment of `8e86d6d`: the last one before the redesign
  (§7). No deployment id or address is recorded here.
- No hosted setting was changed. Phase 2 follows in separate pull requests, none merged without a new approval.
