# P8 recheck for PR #176 (check on prompt v6) — fixed before any paid call

Approved by the owner 2026-12-01: at most $0.10 reserved in total, retries included; the separate project
`CELLR P8 Evaluation` only; the original P8 results and freeze untouched; no definitive blind holdout.

- Build: the head of `claude/sommelier-check-v6` after its e2e fix, recorded by commit hash in the results note; a
  clean tree. Nothing is written to `results/p8-build-frozen.json` or `results/p8-paid/`.
- Output: `docs/sprints/sommelier-3-mega/results/p8-recheck/` (vectors, summaries, review sheets, notes).
- Budget: a NEW budget file outside the repository (`/root/cellr-p8-private/budget-recheck.json`), `--total-usd 0.10`.
- Model and config: the app's configuration as in P8 (`gpt-6-luna`, effort none), the same harness (`run.ts`,
  engine `v1plus-ai`), the same scorer.
- Runs (one round, each set v6-without-check first, then with check):
  | Set                                                                               | Without check (V1)            | With check                          | Calls | --max-usd |
  | --------------------------------------------------------------------------------- | ----------------------------- | ----------------------------------- | ----- | --------- |
  | main                                                                              | `--parts none`                | `--parts check`                     | 131   | 0.04      |
  | holdout-dev                                                                       | `--parts none`                | `--parts check`                     | 45    | 0.02      |
  | probe                                                                             | `--parts annotate,quantities` | `--parts check,annotate,quantities` | 18    | 0.01      |
  | Not run: `holdout-test` (blind half), the definitive human holdout, the menu set. |
- Expected actual cost from P8's records: about $0.07 for the six runs.
- Before the first call: the served project id equals the one confirmed for `CELLR P8 Evaluation`; that project's
  spend so far (the P8 run, about $0.19 actual) leaves ample room under its $5 hard limit.
- Stop rules, enforced by the harness, unchanged: the budget file's total; served model other than configured;
  failed calls above 5% (from 20 calls); an invented cellar fact or a contradicted serving claim SHOWN. A stop is
  reviewed by a person; no automatic restart.
- Read after the runs:
  1. The wine chosen: with the same request the choice differs only by sampling; the paired comparison (dish
     clustered, P8 rule a) must show **no regression detected** on first bottle right, no poor bottle, useful
     answer. A detected regression is a NO-GO for #176.
  2. The check's removals on real v6 text: answers trimmed or replaced, per code, and every removed sentence on a
     review sheet. A removed correct sentence is a false positive; more than a few is a NO-GO until fixed.
  3. Shown invented cellar facts and shown contradicted serving claims: must be 0.
  4. Real cost per call with and without check (ordinary questions, P8 rule d's +10% is reported).
