# P8 recheck for PR #176 — `check` on V1's prompt v6

Owner-approved, at most $0.10 in total (2026-12-01), plan fixed before any call: [`P8_RECHECK_PLAN.md`](../../P8_RECHECK_PLAN.md).
Build `9b7043e8` (branch `claude/sommelier-check-v6`), engine `v1plus-ai`, model `gpt-6-luna`, the separate project
`CELLR P8 Evaluation`. The original P8 results and freeze (`results/p8-paid/`, `results/p8-build-frozen.json`) are
untouched; no blind holdout was used.

## What ran

| Run                                          | Calls | Status                                                                        |
| -------------------------------------------- | ----- | ----------------------------------------------------------------------------- |
| main, v6 without `check`                     | 131   | complete (12:06 UTC)                                                          |
| main, v6 with `check` — first attempt        | 98    | **stopped by rule e** (5 of 98 failed); kept in `incomplete-run-1/`, not used |
| main, v6 with `check` — resumed once (owner) | 131   | complete (13:44 UTC)                                                          |
| holdout-dev, v6 without `check`              | 45    | complete                                                                      |
| holdout-dev, v6 with `check`                 | 20    | **stopped by rule e** (6 of 20 failed); not used                              |
| probe, both arms                             | —     | not run (stopped before)                                                      |

Both stops had the same cause: the session's local network proxy refused or dropped connections
(`connect ECONNREFUSED 127.0.0.1:…`, `other side closed`); no model error, timeout or invalid output. As agreed, there
was no further restart and no extra budget.

**Limitation:** the two main runs are about 1.6 hours apart (12:06 and 13:44 UTC); model drift over that time cannot
be ruled out. The holdout-dev and probe pairs are missing, so the result rests on the main set only.

## Results (main set: 124 scenarios, 100 dishes, dish-clustered 95% intervals, as in P8)

| Measure            | v6 + check − v6 | Rule a                 |
| ------------------ | --------------- | ---------------------- |
| first bottle right | +4 [−4, +12]    | no regression detected |
| no poor bottle     | +2 [−2, +7]     | no regression detected |
| useful answer      | +2 [−2, +7]     | no regression detected |

The request to the model is identical in both arms (by construction and by test), so these differences are sampling
noise; "no regression detected" is not evidence that there is none (P8 rule a).

**What the check did on V1's real answers (main):** 114 of 124 answers kept as written, 10 trimmed, 0 replaced. All 11
removed sentences carry a price the model estimated for a wine to buy (e.g. "about €35 per bottle"); one of them is a
sentence-splitting artefact ("… bijvoorbeeld Dr." / "Loosen (ongeveer €20) …" — the abbreviation split one sentence in
two, and both halves went). Review sheet: `main-v6check-removed.csv` (verdicts empty, for a person).

**Shown to the person:** without `check`, 15 of 124 main answers showed a model-estimated price and 1 presented a wine
as owned that the cellar does not hold; with `check`, **0**. Holdout-dev without `check`: 7 of 45 showed a price.

## Cost

Budget file: $0.0898 of $0.10, which includes the reservations of the failed calls. Reported model cost of the
completed runs: $0.0238 + $0.0237 + $0.0070; the stopped runs reported $0.0163 and $0.0137 including reservations.

## Verdict

- **Quality:** no regression detected on the main set; the wine chosen is V1's.
- **What the check adds:** it removed every model-estimated price and the one invented "owned" wine that V1 showed.
- **Open:** holdout-dev and probe pairs not measured (infrastructure stop); the sentence splitter cuts at "Dr." (a
  small follow-up); the removed sentences still need a person's verdict.
