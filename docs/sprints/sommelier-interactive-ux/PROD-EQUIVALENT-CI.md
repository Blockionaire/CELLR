# Production-equivalent end-to-end CI

Status: **built** (branch `claude/prod-equivalent-ci`, register 1.24.0). Not merged: it needs the owner's separate GO,
and the repository secret of §3 must exist **before** it is merged (§3.3). This replaces the proposal of 2026-12-13;
the owner chose an Actions setting over a file in the repository (§3.1).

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
and only when a profile is configured.

## 2. What is built

| Part                                               | What it does                                                                                                                                                                        |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/e2e/profiles/production-profile.ts`      | Reads the profile (`resolveProfile`), validates it with the application's own parsers (`parseFeatures`, `parseSommelierParts`), checks drift; holds the committed SYNTHETIC profile |
| `apps/web/e2e/profiles/servers.ts`                 | The switches of 3103 and 3104, used by `playwright.config.ts` and by the drift check, so the check compares with exactly what those servers run                                     |
| `apps/web/scripts/e2e-profile-check.ts`            | The CLI CI runs before the build (`tsx`): prints `profile valid (N keys)` or the rule that failed, never a value                                                                    |
| `apps/web/src/test/e2e-production-profile.test.ts` | Unit tests with synthetic profiles, in the required unit job; they need no secret                                                                                                   |
| `apps/web/playwright.config.ts`                    | Server 3105 = `{ ...APP_ENV, ...profile }`; an invalid profile stops the run with the rule that failed                                                                              |
| `apps/web/e2e/production-profile.spec.ts`          | The module checks (desktop) and the cross-feature journey (phone and desktop), §4                                                                                                   |
| `.github/workflows/ci.yml`                         | The e2e job reads the secret in one place (job `env`), checks it as its own step right after install, and offers `profile: synthetic` on a run started by hand                      |

### 2.1 Validation (the CLI, the config and the spec use the same function)

- One JSON object of environment variable name → string, at most 2,000 characters.
- Allowed names only: `CELLR_FEATURES`, `CELLR_SOMMELIER`, `CELLR_SMART_CELLAR`, `CELLR_SMART_CELLAR_3D`,
  `CELLR_SMART_CELLAR_BUILDER`, `CELLR_SMART_CELLAR_PLACEMENT`, `CELLR_SMART_CELLAR_ADVICE`, `CELLR_BULK_SCAN`,
  `CELLR_SCAN_BETA`. Anything else (a credential, a URL, a database setting such as
  `CELLR_SMART_CELLAR_PRODUCTION_DATABASE`, a user id list) is refused, and its name is not printed either.
- No value holds `:`, `/`, `@` or `\` (no URL, path or address), and none is longer than 400 characters (what
  `parseFeatures` reads).
- `CELLR_FEATURES`: only known names; `all` is refused (every switch is named); a switch named without the one it needs
  (`community_reviews` without `catalog_ratings`, a Sommelier 3.0 switch without `sommelier_engine`,
  `scan_record_text` without `scan_resolver`) is refused, since it would silently stay off.
- `CELLR_SOMMELIER`: only known parts. `CELLR_SMART_CELLAR`: `off`, `read` or `write`; the other gates a short on/off
  value. `CELLR_BULK_SCAN`: `open` or `premium`. `CELLR_SCAN_BETA`: only the scanner beta switches.
- **Drift**: every feature 3103 or 3104 switches on is on in the profile, and 3104's Sommelier parts are exactly the
  profile's. (3103's `CELLR_BULK_SCAN=premium` is a deliberate test choice and is not compared.)

Messages say which key or rule failed and how many names, never a value: for instance
`E2E_PRODUCTION_PROFILE is invalid: CELLR_FEATURES: 1 unknown feature name(s); see docs/…`.

### 2.2 Missing or invalid: a failure, never a fallback

- **CI, core e2e shards (push to `main`, nightly, by hand):** the step "Production-equivalent profile · valid, and no
  drift between the test servers" fails before anything is built, with
  `E2E_PRODUCTION_PROFILE is missing: … see docs/sprints/sommelier-interactive-ux/PROD-EQUIVALENT-CI.md`. Were that step
  bypassed, the spec itself fails in CI rather than skip. The 3D shards do not use the profile.
- **Locally:** without a profile, 3105 is not started and the spec is skipped with that reason; an invalid profile
  stops Playwright with the rule that failed.
- **The synthetic profile** is used only when asked for by name: `E2E_PROFILE_SOURCE=synthetic`, which CI sets only for
  a run started by hand with `profile: synthetic`. Push and the nightly run always use the approved profile. It is
  clearly not production's combination: it switches on `purchase_intel`, which stays off until its own approved
  activation.

## 3. The approved profile: a repository secret

### 3.1 Decision: a secret, not a configuration variable

The owner's brief says "a GitHub Actions variable". It is built as a **secret** named `E2E_PRODUCTION_PROFILE`,
because the owner also requires that the production configuration never appears in CI logs: a configuration variable
is printed in plain text in each step's `env:` block, while a secret is masked (`***`) everywhere. Nothing else
changes: it is read in exactly one place (`ci.yml`, the `e2e` job's `env`), so moving to a variable is a one-line
change (`vars.` for `secrets.`) if the owner prefers that after all.

What a secret costs, compared with a variable: it cannot be read back in the GitHub interface, only replaced (keep the
approved value in the internal activation record, not in this repository); and secrets are not given to workflows
triggered from forks. The e2e job does not run on pull requests at all, so that changes nothing today.

### 3.2 Format

One line of JSON, names → strings, the switches exactly as they are set on Production. Placeholder values only:

```json
{ "CELLR_FEATURES": "feature_a,feature_b", "CELLR_SOMMELIER": "part_a,part_b" }
```

Add a Smart Cellar gate or `CELLR_BULK_SCAN` / `CELLR_SCAN_BETA` only when Production has it set. Leave out every
other variable, above all `CELLR_SMART_CELLAR_PRODUCTION_DATABASE` (refused). Keep it on one line: GitHub masks a
secret line by line, and one line keeps the whole value masked as one string.

### 3.3 How the owner sets it (once, before this is merged)

Either in the browser: **GitHub → the repository → Settings → Secrets and variables → Actions → Secrets → New
repository secret**, name `E2E_PRODUCTION_PROFILE`, value the one-line JSON of §3.2 with Production's real switches.

Or from the owner's own machine (never from CI, never pasted into a chat, an issue or a commit):

```bash
gh secret set E2E_PRODUCTION_PROFILE --repo Blockionaire/CELLR
```

`gh` then asks for the value on the terminal; paste the one line and press Enter. To check it without revealing it,
start CI by hand on a branch that has this change (Actions → CI → Run workflow, `profile: approved`): the step
"Production-equivalent profile" prints `profile valid (N keys)`.

**Order matters.** Once this is on `main`, every push to `main` and every nightly run fails at that step until the
secret exists. Set it first, then merge.

### 3.4 Every future activation (and every deactivation)

1. The activation record (the release document of that feature) names the switch and the owner's GO, as today.
2. **In the same change**, the owner updates `E2E_PRODUCTION_PROFILE` to the new approved switches (§3.3), and the
   record says so ("E2E_PRODUCTION_PROFILE updated", never the value).
3. If the new switch belongs to a test server too (3103, 3104), that server and the profile move together, or the drift
   check fails.
4. A module this spec cannot show yet (§4.1, "coverage missing") gets its on-check in
   `e2e/production-profile.spec.ts` before the activation: with only the secret changed, CI fails on purpose.
5. A CI run by hand (`profile: approved`) proves the new profile: valid, no drift, and the features together.
6. CI only reads the secret. Nothing in CI writes a production variable or a secret, and the profile is never copied
   from CI to production: the hosting configuration is set by hand, by the owner, as before.

The line for every activation checklist: _"E2E_PRODUCTION_PROFILE updated in the same change (PROD-EQUIVALENT-CI.md
§3.4), and a CI run by hand with `profile: approved` is green."_ It is in the Smart Cellar release
(`docs/sprints/smart-cellar-3d/PRODUCTION-RELEASE.md` §9). The other checklists (`docs/sprints/ratings/ACTIVATION.md`,
`C5-OWNER-CHECKLIST.md`, `docs/sprints/wine-intelligence-mega/RELEASE_CHECKLIST.md`,
`docs/sprints/scanner-2/RELEASE.md`, this folder's `RELEASE.md`) are changed by open pull requests; the line is added
there after those merge, to avoid conflicts.

## 4. What the spec proves

### 4.1 Every known module against the profile (desktop; one test whose title lists every module)

| Module                                                   | On: shown                                                         | Off: proven                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------- |
| `wine_search`                                            | the add screen's field is the combobox                            | it is the classic searchbox                       |
| `catalog_ratings`                                        | `/about/ratings` opens                                            | "We couldn't find that page."                     |
| `sources_panel`                                          | `GET /wines/{id}/sources` answers                                 | 404                                               |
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

### 4.3 Nothing of the profile in a log

The titles are static. With the approved profile in CI, a failure says only which module or stage did not match
("module purchase_intel: does not match the approved profile, or …"), with no trace, and the pages are closed before
Playwright writes its error context, so no page snapshot is kept (checked by a deliberately broken local run in CI
mode). Locally, or with the synthetic profile, the original error and the trace are kept for debugging. The CLI prints
counts and key names only.

### 4.4 Limits (stated, not hidden)

- **The Smart Cellar cannot be mirrored.** Production opens it only on a Vercel production deployment whose database
  host matches (`lib/smart-cellar-release.ts`); an unmarked local build stays closed whatever the gates say. 3105
  carries the gates; their effect is covered by 3102 and the 3D suite.
- **The secret is an approved copy, not an observation.** CI proves how the approved profile behaves; it cannot see
  whether production still runs it (R-CFG-1 and R-GOV-1 stay open).
- **Coverage missing** for the community, `scan_record_text` and the Sommelier 3.0 switches: none is active, and the
  spec fails as soon as the profile turns one on.
- **Drift is one-way by design.** The profile may hold more than 3103 and 3104 (each tests a part of production); 3101
  (`all`) and 3102 (preview) are not compared.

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
| CI impact              | +2.6 min wall clock on one measured run, §6.1                                                |

### 6.1 Measured CI impact

Run 49246901021 (by hand on this branch, `profile: synthetic`, 2026-12-14), against `main`'s run 49122480624 (push,
2026-12-13). One run each, so runner noise is not averaged out.

| Measure                         | Before (49122480624) | After (49246901021) | Difference        |
| ------------------------------- | -------------------- | ------------------- | ----------------- |
| Wall clock of the run           | 21.3 min             | 23.9 min            | +2.6 min          |
| Longest core shard              | 21.1 min (shard 4)   | 23.7 min (shard 5)  | +2.6 min          |
| Core shards, shortest – longest | 13.2 – 21.1 min      | 12.9 – 23.7 min     |                   |
| Profile check step              | –                    | 1 s                 | +1 s per shard    |
| The new spec's own test time    | –                    | 16 s + 30 s + 21 s  | about 67 s in all |
| Job timeout                     | 30 min               | 30 min              | unchanged         |

The spec itself costs about a minute of test time (two shards, two workers each). Most of the +2.6 min is the
shards' new split: Playwright shards by test count, so three more tests move the boundaries, and shard 5 got slower
tests than before (shard 4, the longest before, went from 21.1 to 20.8 min). Within the target of 3 minutes, with
6 min of room under the 30 min job limit. If a later run shows the longest shard creeping up, the remedy is the one
`ci.yml` already names: an eighth core shard. Cost: €0 (public repository, standard runners; the fake model).
