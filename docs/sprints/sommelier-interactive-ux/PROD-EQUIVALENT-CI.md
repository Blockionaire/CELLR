# Proposal: a production-equivalent end-to-end profile in CI

Status: **proposal, not built.** It needs the owner's GO, and one decision from the owner (§3).

## 1. The gap

Every switch that is on in production is tested in CI, but never all together:

| Server (playwright.config.ts) | Switches                                                                   | What it proves                                            |
| ----------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------- |
| 3100 default                  | none                                                                       | the app with everything off                               |
| 3101 features                 | `all` + named switches, every Sommelier part, Smart Cellar gates asked for | each new feature on its own; a by-hand "features: on" run |
| 3103 milestone 1              | the three catalogue switches of milestone 1, Bulk Scan behind Premium      | milestone 1 as people see it                              |
| 3104 interactive              | `sommelier_interactive`, the Sommelier parts production runs               | this release                                              |

Production's combination is the union of 3103 and 3104, with production's Smart Cellar gates, and without the
Premium policy for Bulk Scan. No server runs that union. A fault that only shows when two of these are on together
(a wine found by the search, then counted, reserved and served by the interactive Sommelier, with ratings on its
page) is not caught. The 3101 server is not a substitute: it also turns on `check`, `menu`, `fallback`, the community
and the scan resolver, which production does not run, and about 14 default-behaviour tests fail there by design or
for reasons not yet explained (RELEASE.md, "Dependency on Wine Intelligence").

## 2. Proposal

1. **One profile, one file.** `apps/web/e2e/profiles/production.ts` exports the approved production combination as
   an environment record: `CELLR_FEATURES`, `CELLR_SOMMELIER`, the Smart Cellar gates, and nothing else (no scan beta,
   no Bulk Scan policy, as production). It describes the **approved** configuration, the outcome of recorded
   decisions, not an observation of production. Every activation changes it in the same pull request as its release
   record (a line in the activation checklists). That also gives R-GOV-1 its "approved configuration" to compare
   against later.
2. **A sixth server**, port 3105, `{ ...APP_ENV, ...PRODUCTION_PROFILE }`. The same build, the local stack and the
   local OpenAI-compatible mock: no production credentials, no production data, no paid AI. It starts only in the core
   suite (`E2E_SUITE` is not `3d`), so the 3D shards do not pay for it.
3. **One cross-feature journey**, `e2e/production-profile.spec.ts`, phone and desktop, on local test data made by the
   spec, as the existing specs do:
   - find a wine with the wine search and add it, with three bottles, a magnum and one reserved for an occasion;
   - its page shows the external ratings and the sources panel;
   - Sommelier: "Heb ik genoeg … voor 6 personen?" gives a stock answer with the interactive card, the planner at
     6 ("Begonnen bij 6 personen") and a verdict that matches the counted bottles, reserved ones excluded;
   - a pairing question gives cards with the serving card (annotations) and the drinking-window timeline;
   - "Waarom deze wijn?" sends exactly one question to the mock; opening cards and the planner send none;
   - a reload keeps the conversation and its cards; Tonight shows the reserved bottle's note;
   - every page passes the axe rules the suite already uses.
4. **What is off stays off.** On the same server: no menu or label check entry, the AI-down path answers as V1 does
   (no `fallback`), no community reviews, no scan resolver, no scan beta. These are the negative half of "equivalent".
5. **A unit test for the profile** (`e2e/profiles/production.test.ts`, run with the unit tests): every name is known
   to `parseFeatures` and the Sommelier parser, every `REQUIRES` is met, no named-only switch is implied, and the
   3103 and 3104 servers stay subsets of the profile. When someone changes one server and not the profile, it fails.

Not proposed: running the whole suite, or a copy of existing specs, against 3105. That would duplicate CI for little
gain; each feature alone is already tested on its own server, and the new spec tests them together.

## 3. The owner's decision: where the profile's values live

The repository is public and holds no production values (`CLAUDE.md`). The profile is a list of switch names that are
not secret, but they are production's.

- **A (recommended): in the repository**, as the approved configuration, reviewed in pull requests. The 3103
  server already does this for milestone 1. Reproducible on any machine, testable by the unit test, works for pull
  requests from forks.
- **B: a GitHub Actions variable** read by the config. Nothing in the repository, but not reproducible locally without
  copying it. The unit test cannot see it, a pull request cannot change it under review, and it is one more place that
  can drift.

## 4. Cost and duration

| Item                        | Estimate                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GitHub Actions minutes      | €0: the repository is public, so standard hosted runners cost nothing                                                               |
| AI                          | €0: the local mock answers                                                                                                          |
| Extra server per core shard | 5–15 s start-up and about 300 MB memory, inside the 16 GB runner                                                                    |
| The new spec                | 2–4 min of test time (two projects), in one core shard                                                                              |
| Wall-clock of a CI run      | +0–3 min. Today's run takes 21 min (longest core shard). If the spec lands in that shard: about 24 min, within the 30 min job limit |
| Unit test                   | under a second                                                                                                                      |
| Building it                 | about one working day: profile, server, spec, unit test, activation-checklist lines, register edges, CI proof                       |

## 5. Parallel workstreams

`playwright.config.ts` is also changed by open pull requests #131, #132, #143 and #208, and `ci.yml` by #131, #132,
#198, #208, #214 and #215. This proposal adds one server entry and one constant to the config, and does not touch
`ci.yml`. The profile lives in its own file, so a conflict is at most a few lines. Shared Racks (#131, #143) and depth
(#132) add Smart Cellar gates. They stay out of the profile until the owner activates them, and when they are
activated their pull request changes the profile.
