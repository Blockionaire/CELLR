# P8 paid run — notes

- **Build:** frozen at `c5926890` (`results/p8-build-frozen.json`); every step ran on that commit plus results only.
- **Provider project:** the separate evaluation project confirmed by the owner (2026-11-30); the run's environment
  sent no other OpenAI credential. Served model: `gpt-6-luna` for every call (each summary's `servedModels`).
- **Budget guard:** one budget file outside the repository, `--total-usd 5`. Recorded total after steps 1–2:
  $0.2377 across 33 runs, of which $0.0527 is the reservation of a first start that never reached the provider
  (below).
- **First start, 2026-12-01 09:43 UTC: stopped by rule e (failed calls, 20 of 20).** Node's built-in `fetch` did
  not use the environment's HTTPS proxy, so no request reached the provider (0 tokens in or out). Reviewed: no method,
  budget or stop rule changed; the run's environment was given `NODE_USE_ENV_PROXY=1`; the incomplete files were kept
  outside the repository; step 1 was started again at 09:44.
- **Steps 1 and 2:** completed (exit 0), 09:44–10:31 UTC. No further stop rule fired.
- **Step 3 (free):** blind vectors copied, review sheets written (`review/`), results report section 2 written into
  `P8_RESULTS_TEMPLATE.md`. The cost check ran last and reported its criterion **not met** (exit 1): a result,
  saved in `cost-check.json`, not a stop rule.
- **Not run:** the definitive human holdout (its own approval).
