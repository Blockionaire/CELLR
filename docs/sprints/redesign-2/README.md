# Redesign 2.0 · premium UI and UX

One coherent evolution of CELLR's own design system, screen by screen, in phases the owner approves one at a time.
No library migration and no new runtime dependency: the existing tokens, primitives, bottle artwork and themes
(Maison, light; Noir, dark) are extended. This folder is the plan of record; `docs/01-design-overhaul-plan.md` is the
record of the first overhaul and is superseded.

## Status

| Phase | Scope                                                                       | State                                                                                                       |
| ----- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 0     | Read-only audit, library research, plan                                     | done, approved 2026-12-10                                                                                   |
| 1a    | Baseline (pictures, measurements), visual regression harness                | merged 2026-12-11 (#205)                                                                                    |
| 1b    | Design System 2.0: tokens and primitives, opt-in                            | merged 2026-12-11 (#206)                                                                                    |
| 1c    | Six interactive screen prototypes in `/design`                              | merged 2026-12-11 (#207)                                                                                    |
| 1d    | Visual excellence: several directions per screen, reference register        | merged 2026-12-11 (#209), with decisions (`DECISIONS.md`)                                                   |
| 2a    | Foundation and accessibility: `ink-3` in Noir, the strict gate on `/design` | merged 2026-12-13 (#210)                                                                                    |
| 2b    | App shell, navigation and system states (`DECISIONS.md` §3)                 | merged 2026-12-13 (#211)                                                                                    |
| 2c    | Home, the Editorial direction on the real data (`DECISIONS.md` §3)          | approved in substance 2026-12-13, changed after the review (`PHASE-2C.md` §10), in review again; not merged |
| P3    | Performance: only the translations a page needs go to the browser           | built as its own draft pull request after 2c (`P3-TRANSLATIONS.md`); not merged                             |
| 3     | Cellar, wine page, wishlist, history, racks, chrome around 3D               | not started                                                                                                 |
| 4     | Scanner, adding a bottle, Sommelier, Tonight, Purchase check                | not started                                                                                                 |
| 5     | Insights, taste profile, journal, ratings, catalogue record, friends        | not started                                                                                                 |
| 6     | Account, onboarding, sign-in, import, admin (tokens only), remaining pages  | not started                                                                                                 |
| 7     | Consistency sweep, budgets, full accessibility and end-to-end run, report   | not started                                                                                                 |

Every phase starts only after the owner has approved the one before it. Phase 1 changes no production route: new
tokens and primitives are opt-in, and a screen moves to them in its own phase. Phase 2 is built in separate
pull requests (2a, 2b, 2c); none of it is merged or deployed without a new approval. 2a and 2b were merged on the
owner's go of 2026-12-13, one at a time (`DECISIONS.md` §5).

## Documents

| File                                               | What it is                                                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [BASELINE.md](BASELINE.md)                         | Pictures and lab measurements before any change; budgets; problems that exist today                                              |
| [VISUAL-REGRESSION.md](VISUAL-REGRESSION.md)       | The `/design` snapshot check: what it covers, how to run it, when a picture may change                                           |
| [ROUTE-REGISTER.md](ROUTE-REGISTER.md)             | Every route: state today, proposed change, phase, status. This is the sprint's scope                                             |
| [RISK-REGISTER.md](RISK-REGISTER.md)               | Risks, measures and their state                                                                                                  |
| [DECISIONS.md](DECISIONS.md)                       | The owner's decisions after phase 1d: the direction per screen, phase 2's scope, what every changed route must show              |
| [MERGE-PREFLIGHT.md](MERGE-PREFLIGHT.md)           | The preflight before phase 1 is merged: what was found and repaired, deployment behaviour, rollback, the merge step by step      |
| [PERFORMANCE-REGISTER.md](PERFORMANCE-REGISTER.md) | The performance problems that exist today: phase, owner and acceptance criterion per line                                        |
| [DESIGN-SYSTEM-2.md](DESIGN-SYSTEM-2.md)           | Tokens and primitives 2.0, the chart kit, what was deferred and why, admin reuse                                                 |
| [PROVENANCE.md](PROVENANCE.md)                     | Where new interface code comes from and under which licence                                                                      |
| [PROTOTYPES.md](PROTOTYPES.md)                     | The six screen prototypes: how to view them, what they show, how they are checked                                                |
| [PHASE-1D.md](PHASE-1D.md)                         | Phase 1d: the variants and their verdicts, what is kept, the gate, `ink-3`, the checks                                           |
| [PHASE-2A.md](PHASE-2A.md)                         | Phase 2a: the third ink in Noir, the gate on `/design`, the contrast of every text token, before and after of every page         |
| [PHASE-2B.md](PHASE-2B.md)                         | Phase 2b: loading states per page, the connection notice, the offline page, the logo and shared script, what was kept            |
| [PHASE-2C.md](PHASE-2C.md)                         | Phase 2c: Home leads with a bottle of the cellar and its reason, the figures in one line, lit glass in Noir, what was kept       |
| [P3-TRANSLATIONS.md](P3-TRANSLATIONS.md)           | P3: three layers of messages for the browser, the results per route, navigation and loading, how a missing translation is caught |
| [REFERENCE-REGISTER.md](REFERENCE-REGISTER.md)     | External interface references: what was looked at, licence, what was done with it                                                |
| `baseline/screens/`                                | The fold of the six core screens before the redesign (Dutch, both themes)                                                        |
| `baseline/perf/`                                   | Raw results of the measurements, every run                                                                                       |

The Phase 0 report (audit, library comparison, design direction) was delivered to the owner as a document outside
the repository; what later phases need from it is in the files above.

## Rules that hold in every phase

- **Presentation only.** No change to business logic, domain calculations, AI prompts, API contracts, database,
  authorisation, billing, feature gates, rate limits or privacy behaviour. A change in behaviour that a design
  needs (filter state in the URL, for one) is proposed separately and built only after approval.
- **No new runtime dependency** without approval. External components are read, not installed; anything taken
  over is MIT-licensed, adapted to CELLR's tokens and listed in the provenance register with its notice.
- **Honest UI.** No made-up progress, no simulated AI reasoning, no invented scores, trends or match percentages.
  Every animated number shows a real value.
- **Both themes, both languages, phone first.** Maison and Noir, Dutch and English, 360 px wide and up, reduced
  motion respected, WCAG 2.2 AA.
- **Nothing moves unseen.** Before and after pictures for every route a pull request touches; a changed snapshot is
  named in the pull request; budgets in `BASELINE.md` are checked.
- **The gate of every pull request:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, the
  architecture register (CLAUDE.md), and the end-to-end specs of every flow touched, run locally because the
  end-to-end suite does not run on pull requests.
- **No merge, deploy, flag change or production action** without the owner's explicit approval.

## Where this plan is deliberately simpler than the brief

- No snap points for sheets until a prototype shows a screen needs them.
- No virtualisation library for the cellar: measure first (done, `BASELINE.md` P1, P2, P9), then try
  `content-visibility` and deferring work before reaching for a dependency.
- No primitives library for Tooltip and Menu: the browser's Popover API first.
- No admin redesign: token alignment is enough for an internal tool.
- No streaming UI for the Sommelier: the backend does not stream, and the brief rules out a new AI architecture.
