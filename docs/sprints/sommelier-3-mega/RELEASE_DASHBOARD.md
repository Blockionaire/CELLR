# Sommelier V1+ — release dashboard (GO / NO-GO per part)

> **Two gates since 2026-12-01:** PRIVATE BETA GO (the owner and a small, allow-listed test group on the current
> production app) and PUBLIC LAUNCH GO (everything below, plus App Store readiness). The beta proposal, from the P8
> results: [`PRIVATE_BETA.md`](PRIVATE_BETA.md). The table below is the public-launch view.

State on 2026-12-01. Facts only; nothing below is marked done that has not happened. Every part is **off** everywhere
(`CELLR_SOMMELIER` unset by default; production configuration **not verified**, see `PRODUCTION_READINESS.md` §8.1).
Automated tests, the paid AI measurement and human assessment are separate columns and never stand in for each other.

| Question                                  | P3 `check`                                                            | P4 `annotate` | P5 `quantities` | P6 `menu`     | P7 `fallback`                                   |
| ----------------------------------------- | --------------------------------------------------------------------- | ------------- | --------------- | ------------- | ----------------------------------------------- |
| Code on `main`?                           | yes (#128)                                                            | yes (#129)    | yes (#129)      | yes (#133)    | yes (#141)                                      |
| Full CI green (all 14 end-to-end shards)? | yes                                                                   | yes           | yes             | yes (dd989a4) | yes (be714fb)                                   |
| Paid AI quality measurement passed?       | no: not run                                                           | no: not run   | no: not run     | no: not run   | n/a as advice; failed calls ≤ 5% (e) not run    |
| Human assessment done?                    | no                                                                    | no            | no              | no            | no: wine professional's knowledge review (D-49) |
| Preview accepted by the owner?            | no                                                                    | no            | no              | no            | no                                              |
| Monitoring ready?                         | yes: `sommelier_answer`, `ai_budget_unguarded` on main (#160)         | same          | same            | same          | same                                            |
| Rollback ready?                           | yes: remove the name, redeploy; no migration; kept answers still draw | yes           | yes             | yes           | yes                                             |
| **Production activation allowed?**        | **NO-GO**                                                             | **NO-GO**     | **NO-GO**       | **NO-GO**     | **NO-GO** (off until expert approval)           |

What each NO-GO waits for:

- **`check`, `menu`:** the paid comparison (v6 against v7 on the same scenarios; the 18-menu set), stop rules a–e passed
  or every stop reviewed by a person; then the human review of removed sentences and of menus.
- **`annotate`, `quantities`:** the probe set (stop rule c, cost d) and the wine professional's review of the serving,
  decanting and pour tables. A Preview trial by the owner is already **GO** (the model is asked nothing new for an
  ordinary question).
- **`fallback`:** the wine professional approves the engines' knowledge. Until then it stays off in Production
  whatever the other results are.
- **All:** the read-only configuration form (§8.1), the budget mitigation before broad release (§8.2), and a Preview with the limits of §8.3.

## Phased activation (after the gates; `PRODUCTION_READINESS.md` §4–§5)

| Phase | Production value                          | Observed for | Rollback criterion (fixed before the phase)                                                               |
| ----- | ----------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------- |
| 0     | unset (baseline week; redeploy timed)     | 7 days       | —                                                                                                         |
| 1     | `check`                                   | ≥ 7 days     | `replaced` > 5% or `trimmed` > 20% of AI answers; cost/call > baseline + 10%; any confirmed invented fact |
| 2     | `check,annotate,quantities`               | ≥ 7 days     | serving `replaced` > 5% of annotated answers; any wrong count; p95 + 300 ms                               |
| 3     | `check,annotate,quantities,menu`          | ≥ 7 days     | menu cost > 1.5 × median ordinary call; overall cost/call + 15%; empty menus > 10%                        |
| 4     | `check,annotate,quantities,menu,fallback` | ≥ 7 days     | any price or offer in a fallback answer; negative thumbs on plain answers + 10 points                     |

A week with too few answers to read (fewer than 30 kept AI answers or 20 ratings) extends the phase. The numbers are
proposals for the owner to fix before phase 1. Common stop criteria (health probe, invalid output, route errors,
thumbs) apply in every phase.
