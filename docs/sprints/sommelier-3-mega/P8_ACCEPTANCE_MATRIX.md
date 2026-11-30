# Sommelier V1+ — P8 acceptance matrix

Written 2026-11-29, before any paid run. One row per part, in three separate columns that are never mixed: what
**code and tests** prove (technical validation), what the **paid AI measurement** must show (`P8_MEASUREMENT_PLAN.md`,
stop rules §9), and what only **people** can judge (§8 of that plan). A part goes to Production only when all three
are met for it. Nothing here claims equivalence: a measurement either detects a regression, needs a person, or detects
none — and "none detected" is not evidence that there is none (stop rule a).

States: `met` (evidence named), `open` (not started), `waiting` (blocked on a named owner decision or person).

## 1. Per part

| Part              | Technical validation                                                                                                                            | AI quality measurement (paid, needs budget approval)                                                                                                                                     | Human assessment                                                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `check` (P3)      | **met**: merged in #128; unit and review suites; V1 byte for byte unchanged with every part off (1,008-run baseline proof); full CI green       | **open**: v7 against v6, dish-clustered, on main (100), holdout-dev and holdout-test; no regression detected on all three measures (a); no invented cellar fact shown (b); refs as asked | **open**: a person reviews every removed sentence plus 100 kept ones (false-positive rate); every flagged regression          |
| `annotate` (P4)   | **met**: merged in #129; the app's serving facts lead over model text (numbers only); stored-answer validation                                  | **open**: probe set (16 scenarios): no contradicted serving claim shown (c); share trimmed or replaced reported with its interval                                                        | **waiting**: the wine professional reviews the serving and decanting tables and a sample of 50 annotations                    |
| `quantities` (P5) | **met**: merged in #129; guests and pours deterministic, tested; sequence mode for menus                                                        | **open**: probe set, guests scenarios: no contradicted claim shown (c); ordinary-question cost ≤ +10% (d)                                                                                | **waiting**: the wine professional checks the pour and bottle rules                                                           |
| `menu` (P6)       | **met**: merged in #133; unit, review and journey suites; sommelier e2e green; full CI green on dd989a4                                         | **open**: 18-menu set, V1 against `menu`, per course; ≤ 1 model call per menu and ≤ 1.5 × the median V1 question (≤ 8 courses) (d); no regression detected (a)                           | **open**: the wine professional scores every course of the 18 menus (`menu-courses.csv`, step 3); 3–5 users try it on a phone |
| `fallback` (P7)   | **met**: merged in #141 (full CI green on be714fb): the engine answers when the model cannot; free measurement in its favour; off in Production | **open**: only as part of the v6/v7 runs where a model call fails (e: failed calls ≤ 5%); not compared as advice                                                                         | **waiting**: the wine professional reviews the engines' knowledge (D-49). **Off in Production until then**                    |

## 2. Release gates (all parts)

| Gate                                                                               | Kind      | State                                                              |
| ---------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------ |
| P3–P7 on `main`, every part off by default, not reachable via `CELLR_FEATURES=all` | technical | met (#128, #129, #133, #141); monitoring #160                      |
| Final integration pull request (combined tests, journey test, P8 tooling, report)  | technical | open; prepared after P7 is on `main`                               |
| Full CI, including all 14 end-to-end shards, on `main` after the last merge        | technical | open                                                               |
| Paid runs approved (proposal $5, reservation $4.14, estimate $2.53 high)           | owner     | **waiting** — the proposal is not a payment authorisation          |
| Stop rules a–e pass, or every stop is reviewed by a person                         | AI        | open                                                               |
| Human holdout: 40 exploratory + 60 definitive, blind, written by people            | human     | **waiting** for the people (D-44)                                  |
| One wine professional named and reviewing                                          | human     | **waiting**                                                        |
| 3–5 real users on a phone and a desktop, Dutch and English, in Preview             | human     | **waiting**; needs a Preview deployment with `CELLR_SOMMELIER` set |
| Read-only check that Production does not set `CELLR_SOMMELIER`                     | technical | open                                                               |

## 3. GO / NO-GO per step

| Step                                     | Verdict                                                                                   |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| Merge P6 and P7 with every part off      | **GO** per pull request, on green full CI (the agent reports it per PR; the owner merges) |
| `annotate`, `quantities` in Preview      | **GO** for an owner trial: they do not change what the model is asked                     |
| `check`, `menu` for real people          | **NO-GO** until the paid comparison has run and been read (§1, columns 2 and 3)           |
| `fallback` in Production                 | **NO-GO** until the wine professional's review (D-49)                                     |
| Any claim of "better" or "as good as" V1 | **NO-GO**: the plan detects regressions; it does not prove equivalence                    |
| Activation order once gates are met      | `check` → `annotate` + `quantities` → `menu` → `fallback`, each watched for a week        |

## 4. Uncertainty that stays after P8

- The smallest drop each set can detect is in `P8_POWER_ANALYSIS.md` (main set: 10 points first bottle right, 5 no
  poor bottle, 7 useful answer). Smaller regressions can pass unseen.
- One wine professional is one opinion; their scores are reported as theirs, not as ground truth.
- The holdout's dishes are written by a few people; the results hold for dishes like theirs.
- Model drift: a later snapshot of the same model is not re-measured unless the owner asks.
