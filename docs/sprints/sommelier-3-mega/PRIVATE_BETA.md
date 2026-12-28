# Sommelier V1+ — private beta fast track

Owner decision 2026-12-01: the production app is, for now, used only by the owner and a small group of testers.
Sommelier V1+ goes to that group first; a public launch (and the App Store) follows later. This document sets the
two release gates apart and proposes the fastest safe first activation, from evidence.

## 1. Two gates

| Gate                 | What it requires                                                                                                                                                                                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PRIVATE BETA GO**  | Technically stable on `main` (full CI); access limited to the beta group; no detected quality regression for the parts switched on; cost bounded (budgets and a blocking provider limit); rollback tested once; monitoring readable; the owner's explicit approval per activation.                                  |
| **PUBLIC LAUNCH GO** | Everything above, plus: the full acceptance run (ACCEPTANCE_RUN.md), 3–5 external users, the wine professional's review of every kind of advice shown (incl. the fallback's knowledge, D-49), the definitive blind holdout, a longer monitoring period per phase (PRODUCTION_READINESS.md §4), App Store readiness. |

**The wine professional's review list, still open.** Besides the Sommelier's parts (§2) it includes the iPhone app's
"What do we drink with dinner": the dishes with their tips, classic grapes and colours in
`packages/domain/src/dinner/dishes.ts`, and the grapes and regions in `packages/domain/src/dinner/grapes.ts`. No AI and
no switch: it ships with the line that these are rules of thumb and a suggestion only, and a correction needs a new
version of the app.

Not relaxed for the beta: privacy and household isolation, authorisation, the budget guard, the stop rules, and the
rule that a part whose paid measurement detected a regression is not switched on.

## 2. Facts (2026-12-01)

**Who the beta reaches.** A part switched on in `CELLR_SOMMELIER` reaches every account of the deployment; there is
no per-user switch. That is acceptable for the beta only while every production account belongs to the beta group
and new sign-ups are limited to it. The owner confirms both read-only (no values are written here, the repository is
public): every account's address is on `private.allowed_signups`, and the list holds single addresses, no domain
entry (`select count(*) from auth.users u where not private.is_signup_allowed(u.email)` returns 0).

**Production AI.** The served model per call is recorded in `ai_usage`; it must be the model P8 measured
(`gpt-6-luna`). The reasoning effort, whether `AI_BUDGET_*` are set, and the provider project's hard limit are not
visible from the database: the owner's form, PRODUCTION_READINESS.md §8.1.

**P8 (paid, frozen build `c5926890`; results PR #172).**

| Part                | Measured                                                                                                                                                                                                                                                                                                                                                                                                      | Beta verdict                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `check` (prompt v7) | **Regression detected** on the main set: first bottle right −6 [−13, 0], no poor bottle −5 [−9, 0]; holdout-dev no poor bottle −5 [−9, −2]; holdout-test none. The check itself removed nothing; no invented cellar fact was shown (0 of 393 on main). The cards were not lost (fewer empty answers than v6): the model **chooses differently** under prompt v7 (more poor bottles: 0.10 vs 0.05 per answer). | **NO-GO** as measured. The regression is the prompt, not the check: see §4.                            |
| `annotate`          | Prompt unchanged for ordinary questions (by design, pinned by tests); serving questions get the app's facts. Probe: contradicted serving claims shown 0 of 48; one answer trimmed.                                                                                                                                                                                                                            | **GO candidate** (no change to the wine chosen; facts labelled as rules of thumb where they are)       |
| `quantities`        | Counted in code; no prompt change for ordinary questions; probe as above.                                                                                                                                                                                                                                                                                                                                     | **GO candidate**                                                                                       |
| `menu`              | One call per menu (0 menus over). Courses right by the cards: 60.5% vs V1's 59.9% (same); courses with a poor wine 15% when read as courses. Cost criterion not met in relative terms (median 2.2×, max 6.1× a V1 question; ordinary +12.7%), absolute ≈ $0.0002–0.0005 per menu.                                                                                                                             | **GO candidate** if the owner accepts the relative cost for the beta (the absolute cost is negligible) |
| `fallback`          | Not measured as advice; needs the wine professional (D-49).                                                                                                                                                                                                                                                                                                                                                   | **Off**                                                                                                |

## 3. Proposal: first activation

**Beta step 1:** `CELLR_SOMMELIER=annotate,quantities` (optionally `,menu` — see the cost decision). These leave
the wine V1 chooses exactly as it is today (the prompt changes only for serving, keeping and guests questions, and
for a menu), so the measured V1 quality holds; what they add is facts and counts from the app's own data. `check`
waits (§4); `fallback` stays off.

This reverses the owner's preferred order (`check` first) because P8 detected a regression for `check` and none for
the others. It is the only combination the evidence supports today.

## 4. `check`: the fastest route back

The check's value is that it removes invented facts; its cost was prompt v7, which changes the model's choice. Two
routes, both small:

1. **Check without v7 (recommended).** Keep prompt v6 when `check` is on and run the check on V1's own words. It
   already reads wine names, vintages and counts without refs (the realistic-cellar measurement: 0 of 53 correct
   sentences removed, 49 of 54 wrong ones caught; PR #175). The wine chosen is then V1's by construction. Needs one
   code change (S-CORE) and a short paid re-measure of the check's removals on v6 text (estimate: well under $0.10).
2. **A revised v7** that keeps V1's selection instructions intact, then the same v6/v7 comparison again (≈ $0.20).

## 5. What has to happen, in order

| #   | Step                                                                                                                                                                            | Who                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 1   | Merge #169 (docs), #171 (UX), #172 (P8 results); #170 (refs) and #173 (deadline) recommended before the beta, #174 and #175 any time                                            | owner approves each merge   |
| 2   | Production form §8.1: model and effort (row 8), `AI_BUDGET_*` (rows 3–4), a blocking hard limit on Production's provider project (row 5)                                        | owner                       |
| 3   | Smoke test on staging (STAGING_PREVIEW.md D1–D6) with `annotate,quantities[,menu]` — optional for the private beta; it costs a staging build and the test project's budget only | owner approves the push     |
| 4   | Note the current production deployment (rollback target); set `CELLR_SOMMELIER` on Production; redeploy                                                                         | owner                       |
| 5   | First-use test on Production with the owner's account: a pairing question, a serving question, a question for 6 people, a menu; check the log lines                             | owner, agent reads the logs |
| 6   | Watch a week: `sommelier_answer` lines, `ai_usage`, thumbs; the stop criteria of PRODUCTION_READINESS.md §4 apply                                                               | agent prepares, owner reads |

**Rollback:** delete `CELLR_SOMMELIER` (or remove a name) on Production and redeploy, or promote the noted
deployment. Kept answers still draw without the parts; no migration is involved.
