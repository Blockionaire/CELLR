# Production-equivalent end-to-end CI

Status: **built; owner's GO of 2026-12-14** (pull request 221, register 1.24.0). The owner chose a repository secret
over an Actions variable (§3.1), and merges only after a run by hand with `profile: approved` is green on the final
head (§3.3). Which parts are production-equivalent and which are covered elsewhere: §4.4.

## 1. The gap it closes

Every switch that is on in production was tested in CI, but never all together:

| Server (playwright.config.ts) | Switches                                                                   | What it proves                                            |
| ----------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------- |
| 3100 default                  | none                                                                       | the app with everything off                               |
| 3101 features                 | `all` + named switches, every Sommelier part, Smart Cellar gates asked for | each new feature on its own; a by-hand "features: on" run |
| 3102 preview                  | a Vercel preview with the Smart Cellar gates                               | the Smart Cellar where it may open                        |
| 3103 milestone 1              | the three catalogue switches of milestone 1, Bulk Scan behind Premium      | milestone 1 as people see it                              |
| 3104 interactive              | `sommelier_interactive`, the Sommelier parts production runs               | the interactive Sommelier                                 |
| **3105 production profile**   | **exactly the approved profile** (§3), nothing more                        | **the active features together, and every other off**     |

3105 is the same build over the same local stack and the same fake model as the other five: synthetic data made by the
specs, no production credentials or data, no paid AI call. It starts in the core suite only (`E2E_SUITE` is not `3d`),
and only when a valid profile is configured. It gets `APP_ENV` (the local stack's throwaway keys) without
`DESIGN_GALLERY` (a test aid, not a production switch), plus the profile's switches.

## 2. What is built

| Part                                               | What it does                                                                                                                                                                        |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/e2e/profiles/production-profile.ts`      | Reads the profile (`resolveProfile`), validates it with the application's own parsers (`parseFeatures`, `parseSommelierParts`), checks drift; holds the committed SYNTHETIC profile |
| `apps/web/e2e/profiles/servers.ts`                 | The switches of 3103 and 3104, used by `playwright.config.ts` and by the drift check, so the check compares with exactly what those servers run                                     |
| `apps/web/scripts/e2e-profile-check.ts`            | The CLI of CI's `e2e-profile` job (`tsx`): prints `profile valid` or the rule that failed, never a value or a count                                                                 |
| `apps/web/src/test/e2e-production-profile.test.ts` | Unit tests with synthetic profiles, in the required unit job; they need no secret                                                                                                   |
| `apps/web/playwright.config.ts`                    | Server 3105 = `{ ...APP_ENV, DESIGN_GALLERY: "", ...profile }`; the raw secret is blanked for every server (each inherits the runner's environment)                                 |
| `apps/web/e2e/production-profile.spec.ts`          | The module checks (desktop) and the cross-feature journey (phone and desktop), §4                                                                                                   |
| `.github/workflows/ci.yml`                         | The secret is given to two steps only (the core shards' Playwright step and the `e2e-profile` job); `profile: synthetic` on a run started by hand; this spec's results not uploaded |

### 2.1 Validation (the CLI, the config and the spec use the same function)

- One line of JSON, an object of environment variable name → string, at most 2,000 characters. A key written twice is
  refused (`JSON.parse` would silently keep the last).
- Allowed names only: `CELLR_FEATURES`, `CELLR_SOMMELIER`, `CELLR_SMART_CELLAR`, `CELLR_SMART_CELLAR_3D`,
  `CELLR_SMART_CELLAR_BUILDER`, `CELLR_SMART_CELLAR_PLACEMENT`, `CELLR_SMART_CELLAR_ADVICE`, `CELLR_BULK_SCAN`,
  `CELLR_SCAN_BETA`. Anything else (a credential, a URL, a database setting such as
  `CELLR_SMART_CELLAR_PRODUCTION_DATABASE`, a user id list) is refused; neither its name nor how many there are is
  printed.
- No value holds `:`, `/`, `@` or `\` (no URL, path or address). No value is longer than what its parser reads (400
  for `CELLR_FEATURES`, 200 for `CELLR_SOMMELIER` and `CELLR_SCAN_BETA`), so nothing is cut silently.
- `CELLR_FEATURES`: only known names; `all` is refused (every switch is named); a switch named without the one it needs
  (`community_reviews` without `catalog_ratings`, a Sommelier 3.0 switch without `sommelier_engine`,
  `scan_record_text` without `scan_resolver`) is refused, since it would silently stay off.
- `CELLR_SOMMELIER`: only known parts.
- The other settings, each by its explicit allowlist (exactly what the code reads), or empty: `CELLR_SMART_CELLAR`
  `off`, `read`, `write`; `CELLR_SMART_CELLAR_3D`, `_BUILDER`, `_PLACEMENT`, `_ADVICE` `0` or `1`; `CELLR_BULK_SCAN`
  `open`, `premium`; `CELLR_SCAN_BETA` only the scanner beta switches.
- **Drift, one-way**: no feature and no Sommelier part that 3103 or 3104 switches on may be off in the profile. The
  profile may hold more: each server tests a part of production, and production's future values never have to be
  written into the public `servers.ts`. (3103's `CELLR_BULK_SCAN=premium` is a deliberate test choice and is not
  compared.)

Messages say which key or rule failed, never a value or a number: for instance
`E2E_PRODUCTION_PROFILE is invalid: CELLR_FEATURES: an unknown feature name; see docs/…`.

### 2.2 Missing or invalid: a failure, never a fallback

- **CI (push to `main`, nightly, by hand):** the job "End to end · production-equivalent profile" fails with the rule,
  for instance `E2E_PRODUCTION_PROFILE is missing: … see docs/sprints/sommelier-interactive-ux/PROD-EQUIVALENT-CI.md`,
  and the job "End to end · whole app against the local stack" (the one result to look at) fails with it. The seven
  core shards still run every other spec, so one missing secret does not hide the rest of the suite; their
  production-profile spec fails on its own (3105 is not started without a valid profile, and the spec never skips in
  CI). The 3D shards do not use the profile.
- **Locally:** without a profile, 3105 is not started and the spec is skipped with that reason; an invalid profile
  makes the spec fail with the rule that was broken.
- **The synthetic profile** is used only when asked for by name: `E2E_PROFILE_SOURCE=synthetic`, which CI sets only for
  a run started by hand with `profile: synthetic`. Push and the nightly run always use the approved profile. It is
  clearly not production's combination: it switches on `purchase_intel`, `scan_resolver` and the Sommelier parts
  `check` and `menu`, which stay off until their own approved activation. That also exercises their on-paths (§4.5).

## 3. The approved profile: a repository secret

### 3.1 Decision: a secret, not a configuration variable

The owner's brief says "a GitHub Actions variable". It is built as a **secret** named `E2E_PRODUCTION_PROFILE`,
because the owner also requires that the production configuration never appears in CI logs: a configuration variable
is printed in plain text in each step's `env:` block, while a secret is masked (`***`) everywhere. Nothing else
changes: it is read in two steps of `ci.yml` (the core shards' Playwright step and the `e2e-profile` job), never by
install, build or the bundle check; moving to a variable is `vars.` for `secrets.` in those two places, if the owner
prefers that after all.

What a secret costs, compared with a variable: it cannot be read back in the GitHub interface, only replaced (keep the
approved value in the internal activation record, not in this repository), and it keeps no readable history, so it is
no audit trail on its own; and secrets are not given to workflows triggered from forks. The e2e jobs do not run on
pull requests at all, so that changes nothing today.

**An option for the owner:** store it as an _environment_ secret of a GitHub Environment that only `main` may use.
Then no other branch's workflow can read it at all. The trade-off: a CI run by hand on a branch (to prove a new
profile before merging, §3.4 step 5) can no longer use the approved profile; it would be proven on `main` only.

### 3.2 Format

One line of JSON, names → strings, the switches exactly as they are set on Production. Placeholder values only:

```json
{ "CELLR_FEATURES": "feature_a,feature_b", "CELLR_SOMMELIER": "part_a,part_b" }
```

Add a Smart Cellar gate or `CELLR_BULK_SCAN` / `CELLR_SCAN_BETA` only when Production has it set. Leave out every
other variable, above all `CELLR_SMART_CELLAR_PRODUCTION_DATABASE` (refused). It must be one line (a second line is
refused): GitHub masks a secret line by line, and one line keeps the whole value masked as one string.

### 3.3 How the owner sets it (once, before this is merged)

Either in the browser: **GitHub → the repository → Settings → Secrets and variables → Actions → Secrets → New
repository secret**, name `E2E_PRODUCTION_PROFILE`, value the one-line JSON of §3.2 with Production's real switches.

Or from the owner's own machine (never from CI, never pasted into a chat, an issue or a commit):

```bash
gh secret set E2E_PRODUCTION_PROFILE --repo Blockionaire/CELLR
```

`gh` then asks for the value on the terminal; paste the one line and press Enter. To check it without revealing it,
start CI by hand on a branch that has this change (Actions → CI → Run workflow, `profile: approved`): the job "End to
end · production-equivalent profile" prints `profile valid`.

**Order matters.** Once this is on `main`, every push to `main` and every nightly end-to-end result is red until the
secret exists. Set it first, then merge.

### 3.4 Every future activation (and every deactivation)

1. The activation record (the release document of that feature) names the switch and the owner's GO, as today.
2. **In the same change**, the owner updates `E2E_PRODUCTION_PROFILE` to the new approved switches (§3.3), and the
   record says so ("E2E_PRODUCTION_PROFILE updated", never the value). The record, not the secret, is the history.
3. If the change also belongs on a test server (3103, 3104), the server may only gain what the profile has: a switch
   on 3103 or 3104 that the profile lacks fails the drift check.
4. A module this spec cannot show yet (§4.1, "coverage missing") gets its on-check in
   `e2e/production-profile.spec.ts` before the activation: with only the secret changed, CI fails on purpose.
5. A CI run by hand (`profile: approved`) proves the new profile: valid, no drift, and the features together.
6. CI only reads the secret. Nothing in CI writes a production variable or a secret, and the profile is never copied
   from CI to production: the hosting configuration is set by hand, by the owner, as before.

The line for every activation checklist: _"E2E_PRODUCTION_PROFILE updated in the same change (PROD-EQUIVALENT-CI.md
§3.4), and a CI run by hand with `profile: approved` is green."_ It is in the Smart Cellar release
(`docs/sprints/smart-cellar-3d/PRODUCTION-RELEASE.md` §9) and in this folder's `RELEASE.md` (Activation, step 4, the
owner's rule of 2026-12-14 for every production feature flag). The other checklists
(`docs/sprints/ratings/ACTIVATION.md`, `C5-OWNER-CHECKLIST.md`, `docs/sprints/wine-intelligence-mega/RELEASE_CHECKLIST.md`,
`docs/sprints/scanner-2/RELEASE.md`) are changed by open pull requests 204 and 198; the line is added there after
those merge, to avoid conflicts. Until then the rule in `RELEASE.md` applies to them as well.

## 4. What the spec proves

### 4.1 Every known module against the profile (desktop; one test whose title lists every module)

The checks are two tables typed by the domain's own `Feature` and `SommelierPart`: a switch or part added to the
domain does not compile until it has a check here (its on-behaviour, or "coverage missing").

| Module                                                   | On: shown                                                         | Off: proven                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------- |
| `wine_search`                                            | the add screen's field is the combobox                            | it is the classic searchbox                       |
| `catalog_ratings`                                        | `/about/ratings` opens                                            | "We couldn't find that page."                     |
| `sources_panel`                                          | `GET /wines/{id}/sources` answers 200                             | it does not (404)                                 |
| `purchase_intel`                                         | Koopcheck's comparison carries `knowledge`                        | it does not                                       |
| `scan_resolver`                                          | a scan's answer carries `resolution`                              | it does not                                       |
| `sommelier_interactive`                                  | the answer carries `interactive`                                  | it does not                                       |
| Sommelier `check`, `annotate`, `quantities`              | the answer carries `check`, `annotations`, `quantity`             | it does not                                       |
| Sommelier `menu`                                         | a menu question gets `menu`                                       | it does not                                       |
| Sommelier `fallback`                                     | with the model down, a `plan`                                     | V1's plain answer (`ai-down`), no plan            |
| `community_reviews`                                      | **coverage missing**: fails when on                               | publishing a review is 404                        |
| `scan_record_text`                                       | **coverage missing**: fails when on                               | needs `scan_resolver` (refused without it)        |
| `sommelier_engine`, `_buying`, `_social`, `_experiences` | **coverage missing**: fails when on                               | the model answers once, no plan                   |
| `all`                                                    | refused by the validator                                          | `purchase_intel` and `scan_resolver` off prove it |
| V1's decision                                            | the wines, their order and the verdict equal the default server's |                                                   |

### 4.2 The journey (phone and desktop)

A fictitious public source with one rated record; the wine search finds it and adds a 75 cl bottle through the screen;
a magnum is added beside it and kept for "Christmas dinner". The wine page shows "Based on 120 ratings" and credits the
source. The Sommelier answers a pairing question with the interactive card: its serving facts, "Do I have enough?"
and the planner listing the magnum, with no request and no model call; "Why this wine?" sends exactly one request and
one model call, naming the wine; a stock follow-up is counted by the app (no model call) with its own card and
planner; a reload keeps the conversation and asks nothing again. Tonight, with the model down, shows "1 of 2 kept for
Christmas dinner". axe (the suite's WCAG 2.1 AA rules) passes on the add screen, the wine page, the Sommelier (card,
planner, stock answer) and Tonight. The four switches this needs are on in every valid profile (the drift rule), so
the journey has no branch that depends on the profile.

### 4.3 Nothing of the profile in a log or an artifact

Four layers, because Playwright writes more than the error message:

1. **Messages.** The titles are static. With the approved profile in CI, a failure says only which module or stage
   did not match ("module purchase_intel: does not match the approved profile, or …"). Every step that can fail,
   setup included, runs inside `check()`, which closes the pages before it throws, and traces are off.
2. **No page snapshot.** Playwright 1.64 writes an ARIA snapshot of the open page into `error-context.md` when a test
   fails, also on a timeout, where `check()` never gets to close anything. The spec sets
   `PLAYWRIGHT_NO_COPY_PROMPT=1` for its own tests when the approved profile runs in CI (and puts it back after). That
   switch is Playwright-internal and undocumented, so it is not the only guard.
3. **Not uploaded.** `ci.yml` uploads `apps/web/test-results` without `production-profile-*/**`, this spec's result
   folders: whatever Playwright writes for it stays on the runner.
4. **No server output.** With the approved profile in CI, 3105's error output is not passed to the log, and the raw
   secret reaches no server's environment (it is blanked for all of them; 3105 gets only the switches).

Locally, or with the synthetic profile, layers 1 and 2 are off so the original error and the trace help debugging.
Layer 3 always applies, so a failing synthetic run in CI is debugged by running the spec locally (§5). The CLI prints
`profile valid` or a rule, nothing else.

### 4.4 Production-equivalent, and what is covered elsewhere

The owner asked for this line to be drawn explicitly (2026-12-14). "Production-equivalent" means: the same build, with
the approved profile's switches, through the same code paths; the data, the database and the model are the local
stand-ins.

| Area                                                                 | On 3105                                                                                                                         | Production-equivalent?                                                                                                                                                                               |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The `CELLR_FEATURES` switches the profile turns on                   | each shown on, and the journey uses them together                                                                               | **yes**                                                                                                                                                                                              |
| The Sommelier parts (`CELLR_SOMMELIER`) and `sommelier_interactive`  | each part shown on or off; the interactive card, planner, "why" and stock follow-up together                                    | **yes**, with the stand-in model (production's prompts and code, not its model's answers)                                                                                                            |
| Modules that are off (community, Sommelier 3.0, unused parts, `all`) | proven off by behaviour, not skipped                                                                                            | **yes**                                                                                                                                                                                              |
| The Smart Cellar gates (`CELLR_SMART_CELLAR*`)                       | validated and carried, but the Smart Cellar stays closed: it opens only on a Vercel production deployment with its own database | **no.** Covered elsewhere: 3102 (a preview with the gates), the 3D suite, `lib/smart-cellar-release.test.ts` and the as-deployed database test `supabase/tests/99_smart_cellar_as_deployed.test.sql` |
| `CELLR_BULK_SCAN`                                                    | validated and carried                                                                                                           | **partly**: its behaviour is asserted on 3103                                                                                                                                                        |
| `CELLR_SCAN_BETA`                                                    | validated; no effect (the profile refuses user ids)                                                                             | **no**                                                                                                                                                                                               |
| The real model, its cost, latency and limits; production data        | the stand-in model and synthetic data                                                                                           | **no**: production monitoring, not CI                                                                                                                                                                |
| Whether production still runs the approved profile                   | not observable from CI                                                                                                          | **no**: R-CFG-1 stays open                                                                                                                                                                           |

### 4.5 Limits (stated, not hidden)

- **The Smart Cellar cannot be mirrored.** Production opens it only on a Vercel production deployment whose database
  host matches (`lib/smart-cellar-release.ts`); an unmarked local build stays closed whatever the gates say. 3105
  carries the gates; their effect is covered by 3102 and the 3D suite.
- **`CELLR_SCAN_BETA` has no effect on 3105.** It needs `CELLR_SCAN_BETA_USER_IDS`, a list of user ids, which the
  profile refuses; so no test person is ever in the beta.
- **The secret is an approved copy, not an observation.** CI proves how the approved profile behaves; it cannot see
  whether production still runs it, nor whether the secret is set at all (R-CFG-1 and R-GOV-1 stay open).
- **Coverage missing** for the community, `scan_record_text` and the Sommelier 3.0 switches: none is active, and the
  spec fails as soon as the profile turns one on.
- **On-paths depend on the profile that runs.** The approved profile only ever shows the off-path of modules that are
  off. The synthetic profile adds the on-paths of `purchase_intel`, `scan_resolver`, `check` and `menu`, but only on a
  run by hand with `profile: synthetic`. `fallback`'s on-path is exercised by no profile here (it changes Tonight's
  answer when the model is down; e2e/sommelier-fallback.spec.ts covers it on 3101).
- **Drift between `servers.ts` and the secret shows on `main` only.** The end-to-end jobs do not run on pull requests,
  so a pull request that adds a switch to 3103 or 3104 passes its own checks, and the drift is reported by the next
  run on `main` (or a run by hand on the branch, which is the activation procedure's step 5).
- **Drift is one-way by design.** The profile may hold more than 3103 and 3104; 3101 (`all`) and 3102 (preview) are
  not compared.

## 5. Running it locally

```bash
pnpm build
```

```bash
E2E_PROFILE_SOURCE=synthetic E2E_SUITE=core pnpm --filter @cellr/web exec playwright test production-profile
```

With the approved profile instead, set `E2E_PRODUCTION_PROFILE` in the shell only (never in a committed file).

## 6. Cost and duration

| Item                   | Result                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| GitHub Actions minutes | €0: the repository is public, so standard hosted runners cost nothing                        |
| AI                     | €0: the local mock answers                                                                   |
| Local test time        | the three tests in about 1.3 min on two workers (module checks ~25 s, each journey ~30–40 s) |
| CI impact              | about +1.6 to +2.6 min wall clock on the measured runs, §6.1                                 |

### 6.1 Measured CI impact

Runs by hand on this branch with `profile: synthetic`, against `main`'s run 49122480624 (push, 2026-12-13). One run
each, so runner noise is not averaged out.

| Measure                      | Before (49122480624) | First build (49246901021) | After review (49255553758) |
| ---------------------------- | -------------------- | ------------------------- | -------------------------- |
| Wall clock of the run        | 21.3 min             | 23.9 min (+2.6)           | 22.9 min (+1.6)            |
| Longest core shard           | 21.1 min (shard 4)   | 23.7 min (shard 5)        | 22.7 min (shard 2)         |
| Profile check job            | –                    | inside the shards, 1 s    | own job, 30 s, in parallel |
| The new spec's own test time | –                    | about 67 s in all         | about the same             |
| Job timeout                  | 30 min               | 30 min                    | unchanged                  |

The spec itself costs about a minute of test time (two shards, two workers each). Most of the difference is the
shards' new split: Playwright shards by test count, so three more tests move the boundaries, and one shard got slower
tests than before. The profile check now runs as its own small job beside the shards (30 s, install included),
not inside them. If a later run shows the longest shard creeping up, the remedy is the one `ci.yml` already names: an
eighth core shard. Cost: €0 (public repository, standard runners; the fake model).
