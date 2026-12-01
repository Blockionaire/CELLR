# Sommelier pull requests — status, evidence and closing proposals

2026-11-29, updated 2026-12-01 (#133 and #141 merged; #160 monitoring and #164 P8 tooling merged). Checked against `origin/main` at `378e1fc`, `claude/sommelier-v1plus-p6` at `dd989a4` (#133) and
`claude/sommelier-v1plus-p7` at `6d32e05` (#141), and the heads of the old stack branches (`claude/sommelier-3-s5-social`
… `claude/sommelier-3-s11-v1plus`). GitHub states were read on the same day. Nothing was commented, closed, merged,
labelled or deleted: every action below is the owner's. It supersedes nothing in
[`V1PLUS_REPORT.md`](V1PLUS_REPORT.md) §6 and §9: those were checked, and they hold (details in §3).

## 1. All Sommelier pull requests

"Behind" counts commits on `main` that the branch does not have. "Conflicts" is a trial merge (`git merge-tree`), not a
judgement of how hard the conflict is.

| PR   | What                                                     | GitHub state (2026-11-29)                                                                              | Delivered, or taken over (evidence)                                                                                                                                                                                                     | Proposal                                  | Precondition                                                                    |
| ---- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------- |
| #90  | S0: architecture, benchmark, baseline                    | Merged 2026-11-21                                                                                      | `scripts/sommelier-eval/` (benchmark, scenarios, scoring)                                                                                                                                                                               | Merged                                    | –                                                                               |
| #91  | S1+S2: food and pairing engines                          | Merged 2026-11-21                                                                                      | `packages/domain/src/food/`, `packages/domain/src/pairing-engine/`                                                                                                                                                                      | Merged                                    | –                                                                               |
| #93  | S3+S4: the engines in the app                            | Merged 2026-11-21 into a stale base (`claude/sommelier-3-s2-food-pairing`), so not on `main` by itself | Restored to `main` by #111                                                                                                                                                                                                              | Merged (via #111)                         | –                                                                               |
| #111 | S3+S4 to `main` (restores #93)                           | Merged 2026-11-21                                                                                      | `apps/web/src/server/sommelier/intelligence.ts` (the engines' plan, P7's fallback source), `packages/domain/src/sommelier-plan.ts`, `packages/domain/src/experiences/{serving,quantity,menu}.ts`                                        | Merged                                    | –                                                                               |
| #94  | S5: social sommelier, migration 0051                     | **Open, not marked draft**, base `main` (125 behind)                                                   | Nothing taken                                                                                                                                                                                                                           | **Keep as a draft, outside this release** | Owner sets it to draft (§4)                                                     |
| #95  | S6: premium experiences, the plan in a browser           | Open draft, base `claude/sommelier-3-s5-social`                                                        | By #129: serving refinements and quantity/keeping routing. By #133: `parseMenu` (§2.4)                                                                                                                                                  | **Close after #133 merges**               | Done: #133 is merged; close now, keeping its branch (#97 is based on it)        |
| #97  | S7: outcome learning, migration 0052                     | Open draft, base `claude/sommelier-3-s6-experiences`                                                   | Nothing taken                                                                                                                                                                                                                           | **Keep as a draft, outside this release** | None (already draft). Its base branch must not be deleted while it is open (§4) |
| #98  | S8: release documents                                    | Closed (not merged) by the owner 2026-11-23                                                            | Superseded by P1 (#122)                                                                                                                                                                                                                 | Done                                      | –                                                                               |
| #100 | S9: holdout sets, paid V1-with-AI harness, friend cellar | Open draft, base `claude/sommelier-3-s8-release`                                                       | By #123: `scripts/sommelier-eval/engines/v1-ai.ts`, `paid.ts` + `paid.test.ts`, `sets.ts`, `scenarios-holdout.ts`, `dishes-holdout.ts` (the two holdout files are byte-identical to the S9 branch)                                      | **Close now**                             | None (#123 is merged)                                                           |
| #104 | S10: hybrid, dish reader, second opinion, quality        | Open draft, base `claude/sommelier-3-s9-quality`                                                       | By #123: `scripts/sommelier-eval/quality.ts` + `quality.test.ts` (by-bottle measures), `human-holdout.ts` + `human-holdout/README.md` (the frame)                                                                                       | **Close now**                             | None (#123 is merged)                                                           |
| #106 | S11: variant E guard (shadow), clustered statistics      | Open draft, base `claude/sommelier-3-s10-hybrid`                                                       | By #123: `scripts/sommelier-eval/stats.ts` + `stats.test.ts`, `compare.ts`, `vectors.ts`, the human holdout's escrow and seal. #141 builds on `compare.ts` and `stats.ts` (`scripts/sommelier-eval/fallback.test.ts`)                   | **Close now**                             | None (#123 is merged). Advised first: fix the dangling reference in §2.5        |
| #122 | P1: V1+ closeout documents                               | Merged 2026-11-23                                                                                      | `docs/sprints/sommelier-3-mega/SOMMELIER_CLOSEOUT.md`, `DECISIONS.md` (D-46–D-53)                                                                                                                                                       | Merged                                    | –                                                                               |
| #123 | P2: V1-with-AI evaluation, `CELLR_SOMMELIER`             | Merged 2026-11-23                                                                                      | `packages/domain/src/sommelier-parts.ts`; the eval files listed under #100, #104 and #106                                                                                                                                               | Merged                                    | –                                                                               |
| #128 | P3: `check`                                              | Merged 2026-11-24                                                                                      | `packages/domain/src/sommelier-check.ts`, `apps/web/src/server/ai/prompts/sommelier-v7.ts`                                                                                                                                              | Merged                                    | –                                                                               |
| #129 | P4+P5: `annotate`, `quantities`                          | Merged 2026-11-25                                                                                      | `packages/domain/src/sommelier-annotate.ts`, `experiences/annotate.ts`, `sommelier-quantities.ts`; the #95 port in commit `f27f5ca`                                                                                                     | Merged                                    | –                                                                               |
| #133 | P6: `menu`                                               | Merged 2026-11-29 (`c3875c5`)                                                                          | `packages/domain/src/food/parse.ts` `parseMenu`, `food/menu-context.ts`, `sommelier-menu.ts` (`checkMenuAnswer`, `compareRequest`), `apps/web/src/server/ai/prompts/sommelier-menu.ts`, `apps/web/src/features/sommelier/menu-view.tsx` | **Merged**                                | —                                                                               |
| #141 | P7: `fallback`                                           | Merged 2026-11-30 (`0439b69`)                                                                          | `apps/web/src/server/sommelier/parts/fallback.ts`, `scripts/sommelier-eval/engines/v1-fallback.ts`, `fallback.test.ts`, `e2e/sommelier-fallback.spec.ts`                                                                                | **Merged**                                | —                                                                               |

Also open: tracking issue #89 ("Sommelier 3.0 — tracking issue (phases S0–S8)"). Its text still describes the S0–S8
stack as the plan and names migrations 0048/0049. Updating or closing it is the owner's call; it is not touched here.

## 2. Verification of what V1PLUS_REPORT §6 says was taken

### 2.1 #100 (S9) — verified

| Claimed                           | On `main`                                                                                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The V1-with-AI harness            | `scripts/sommelier-eval/engines/v1-ai.ts`: V1 through the app's own provider, pricing and engine (`@/server/ai/openai`, `./baseline`)                                           |
| The spending guard                | `scripts/sommelier-eval/paid.ts` (`PAID_PHRASE = "owner-approved"`, a key required), `paid.test.ts`; hardened after #123 in `a191841` (a total budget over runs)                |
| The holdout sets                  | `scripts/sommelier-eval/sets.ts`, `scenarios-holdout.ts`, `dishes-holdout.ts`: blob-identical to the S9 branch                                                                  |
| Not taken: S9 rule tuning         | Confirmed: `packages/domain/src/pairing-engine/assess.ts` and `knowledge/index.ts` on `main` and on P7 are the S8 versions; `pairing-engine/styles.ts` does not exist on `main` |
| Not taken: friend cellar and 0053 | Confirmed: no `sommelier_friend_cellar` migration on `main`                                                                                                                     |

Also not taken, and not named in §6: `scripts/sommelier-eval/analyze.ts` (failure analysis). It is explicitly listed as
not ported in [`progress/P2.md`](progress/P2.md) §1, so it is deferred, not lost.

### 2.2 #104 (S10) — verified

| Claimed                                       | On `main`                                                                                                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| By-bottle quality measures                    | `scripts/sommelier-eval/quality.ts` ("QUALITY PER BOTTLE AND PER PLACE (S10)"), `quality.test.ts`                                                                               |
| The human-holdout frame                       | `scripts/sommelier-eval/human-holdout.ts`, `human-holdout/README.md` (begun in S10, escrow added in S11)                                                                        |
| Not taken: dish reader, second opinion, cache | Confirmed absent: `server/sommelier/dish-reader.ts`, `pairing-reviewer.ts`, `dish-cache.ts`, `packages/domain/src/food/reading.ts`, `food/route.ts`, `pairing-engine/review.ts` |

Also not taken, and not named in §6: `engines/hybrid.ts`, `selection-study.ts`, `self-knowledge.ts`, `expert-sheet.ts`,
and the documents `EXPERT_REVIEW.md`, `HYBRID_EVALUATION.md`, `DISH_CACHE.md`. The scripts are listed as not ported in
`progress/P2.md` §1. The expert sheet's purpose (a blind check by a wine professional, R-01) is taken up by the P8
review forms prepared on the integration branch (`docs/sprints/sommelier-3-mega/review/`), not yet on `main`.

### 2.3 #106 (S11) — verified

| Claimed                          | On `main` (and P7)                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dish-clustered statistics        | `scripts/sommelier-eval/stats.ts` ("COMPARING TWO ENGINES ON THE SAME SCENARIOS (S11)"), `stats.test.ts`, `vectors.ts`                            |
| The comparison tool, used by P7  | `scripts/sommelier-eval/compare.ts`; on P7 extended, and imported via `./stats` by `scripts/sommelier-eval/fallback.test.ts`                      |
| Not taken: the guard (variant E) | Confirmed absent: `packages/domain/src/pairing-engine/guard.ts`, `apps/web/src/server/sommelier/v1-guard.ts`, `guard-effect.ts`, `guard-study.ts` |

Also not taken, and not named in §6: the shadow plumbing in `server/sommelier/conversation.ts` and
`features/sommelier/plan-metrics.ts` (part of the guard), and the documents `HUMAN_EVALUATION_PROTOCOL.md` and
`V1PLUS_ARCHITECTURE.md` (superseded by the closeout and, for the protocol, by `review/holdout-instructions.md` on the
integration branch).

### 2.4 #95 (S6) — verified, with one remark

| Claimed                                 | Where                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Serving refinements (#129)              | `main`, `packages/domain/src/experiences/serving.ts`: an unknown age is "optional" air, not prescribed; the profile's decanting only where `airable` (not sparkling, rosé, dessert, sediment or 15+ years), capped at 240 min; `basis: "profile"` only when temperature and decanting both are. Tests in `serving.test.ts`. Ported in `f27f5ca` |
| Quantity and keeping routing (#129)     | `main`, `packages/domain/src/sommelier-route.ts`: `NEEDS`, `ALREADY_OPEN`, the revised quantity phrases ("enough of", "kom ik uit"); tests in `sommelier-route.test.ts`. Ported in `f27f5ca`                                                                                                                                                    |
| `parseMenu` (P6)                        | Only on `claude/sommelier-v1plus-p6`: `packages/domain/src/food/parse.ts` `parseMenu`, `MAX_COURSES = 8`; called by `food/menu-context.ts` `menuContext`. Not on `main` — hence "close after #133"                                                                                                                                              |
| Not taken: orchestration, `planMenu`    | Confirmed: #95's `planExperience` in `server/sommelier/intelligence.ts` is not on `main`; `main` keeps the S3/S4 `planMenu` (`experiences/menu.ts`), which no app code calls, without #95's search for fewer repeated wines                                                                                                                     |
| Not taken: `asksPairing`, `asksWhichOf` | Confirmed absent; P6 uses the existing `offersChoice` and `compareRequest` in `packages/domain/src/sommelier-menu.ts` (two named cellar wines)                                                                                                                                                                                                  |
| Not taken: the plan's experience fields | Confirmed: `SommelierPlanSchema` on `main` has no `keeping`, `coursesCut` or `unread`. V1+ has its own typed contract with the same bounds: `BottleAnnotationSchema` in `packages/domain/src/sommelier-annotate.ts` (0–25 °C, ≤ 240 min, basis `own`/`profile`/`style`)                                                                         |

Remark: `askedFor` returns `"quantity"` with #95's `NEEDS` rule, but no V1+ code acts on that kind (`annotationEmphasis`
and `servingFactsBlock` only use `"serving"` and `"keeping"`; P5 reads guest counts with `guestsIn`). The routing is on
`main` and tested, and today only stops "how many bottles do I have" from reading as a quantity question.

Also not taken, and not named in §6: wine-to-food in the plan (`dishesFor` stays on `main`, unwired), the plan-view
rendering of the experiences, and the additions to `e2e/sommelier-plan.spec.ts`. All three belong to the engines'
orchestration, which is not taken.

### 2.5 Found: dangling references on `main`

`scripts/sommelier-eval/human-holdout/README.md` (on `main` and on the integration branch) points to
`docs/sprints/sommelier-3-mega/HUMAN_EVALUATION_PROTOCOL.md` (line 10) and to `analyze.ts` (line 75). Neither exists
on `main`; both live only on the #106 and #100 branches. Closing those PRs keeps the branches, so nothing is lost, but
the README should point to `review/holdout-instructions.md` once the P8 review forms are on `main`, and drop or
qualify the `analyze.ts` sentence. A one-line documentation fix; not made here.

## 3. V1PLUS_REPORT §6 and §9

Every "taken" claim in §6 and §9 was found in the code (§2). The "not taken" lists are correct but not exhaustive; the
extra items above are all either listed as not ported in `progress/P2.md` or part of what §6 calls the engines'
orchestration. No factual error, so §6 and §9 are left as they are.

Not part of §6/§9, and stale since it was written: §1's table says `menu` and `fallback` are "prepared, not opened";
they are #133 and #141.

## 4. #94 and #97: kept as drafts, outside this release

- **#94** (social sommelier) is **not marked draft on GitHub**, targets `main` directly and is 125 commits behind. Its
  migration `supabase/migrations/20261129000051_social_sommelier.sql` now has **the same version** as `main`'s
  `20261129000051_catalog_ratings.sql`: merged as it is, it would put two migrations with one version on `main`. Reason
  to keep it out: it needs the engine to choose, the consent wording and a security review first (D-48). Proposal: the
  owner marks it draft; if the social project starts, the migration gets a new number (a new migration, `docs/MIGRATIONS.md`).
- **#97** (outcome learning) is a draft, based on `claude/sommelier-3-s6-experiences` (#95's branch). Its migration
  `20261130000052_sommelier_learning.sql` shares its version with `main`'s `20261130000052_community_reviews.sql`.
  Reason to keep it out: outcomes are kept without expiry or export and need an engine plan (closeout §4.4). Because it is
  stacked on #95's branch, **closing #95 must not delete that branch** (GitHub closes a pull request whose base branch
  is deleted). The same holds for the bases of #100, #104 and #106 if they were to stay open.

The deferred friend-cellar migration on #100's branch, `20261201000053_sommelier_friend_cellar.sql`, likewise shares its
version with `main`'s `20261201000053_catalog_record_page.sql`. The numbers 0051–0053 named for these projects in
`DECISIONS.md` (D-48) and the closeout are therefore taken on `main`; any revival needs new numbers.

## 5. Closing comments (drafts, for the owner to post)

Each block is the comment text as it would be posted.

### #100 — close now

```markdown
Closed as taken over. On `main` since #123 (P2): the V1-with-AI evaluation through the app's own service
(`scripts/sommelier-eval/engines/v1-ai.ts`), the spending guard (`paid.ts`, refuses without the owner's phrase and a
key, with a total budget over runs), and the holdout sets (`sets.ts`, `scenarios-holdout.ts`, `dishes-holdout.ts`,
unchanged from this branch).

Not taken: the S9 rule tuning of the engines, because in V1+ the model chooses the wine and the engines answer only
when there is no model; the failure-analysis tool `analyze.ts`, which serves engine development; the friend cellar
and its migration, deferred with the social sommelier (D-48). That migration's version is now used on `main` by
another migration, so a later social release needs a new one.

Remaining risk: the holdout labels are AI-written and not yet reviewed by a wine professional (R-01). The branch
stays as a reference.

---

_Generated by [Claude Code](https://claude.ai/code)_
```

### #104 — close now

```markdown
Closed as taken over. On `main` since #123 (P2): the by-bottle quality measures (`scripts/sommelier-eval/quality.ts`)
and the frame for the human holdout (`human-holdout.ts` and its README).

Not taken: the AI dish reader, the second opinion (variant D), the dish cache and the hybrid engine. Measured on this
branch, they gave no gain over the engine alone and cost extra model calls. The selection and self-knowledge studies
and the expert sheet stay here too; the blind check by a wine professional is being prepared for the release
instead (P8).

Remaining risk: unchanged from #100, the labels are AI-written (R-01). The branch stays as a reference.

---

_Generated by [Claude Code](https://claude.ai/code)_
```

### #106 — close now

```markdown
Closed as taken over. On `main` since #123 (P2): the dish-clustered statistics (`scripts/sommelier-eval/stats.ts`,
`vectors.ts`), the paired comparison tool (`compare.ts`), which the fallback's measurement (P7, #141) builds on, and
the escrow and seal for the human holdout.

Not taken: the guard (variant E) with its shadow metrics. It was only measured without the model and needs a shadow
run of its own; it is written down as a later project (closeout §4.4). The V1+ architecture proposed here is what
P3 to P7 built (#128, #129, #133, #141).

The branch stays: the guard code and the original human-evaluation protocol live only here.

---

_Generated by [Claude Code](https://claude.ai/code)_
```

### #95 — close after #133 is merged

```markdown
Closed as taken over. By #129 (P4, P5): the serving refinements (no forced air for sparkling, rosé, sweet or 15+
year-old wines; "known about this wine" only when temperature and decanting both are) and the quantity and keeping
routing (`NEEDS`, `ALREADY_OPEN`), with their tests. By #133 (P6): `parseMenu`, which splits a menu into at most
eight courses for V1's one call.

Not taken: the engines' orchestration of the experiences and `planMenu`'s new search, because in V1+ the model
chooses the wine for each course; `asksPairing` and `asksWhichOf`, replaced by recognising two named cellar wines;
the plan's own experience fields, replaced by V1+'s card facts (`sommelier-annotate.ts`, same bounds).

The branch stays: #97 is stacked on it.

---

_Generated by [Claude Code](https://claude.ai/code)_
```

## Closeout (2026-12-01)

Every open Sommelier pull request, its proposed final state and what must happen first. Nothing is merged or closed
without the owner's explicit approval. Before an old PR is closed, its valuable parts are captured in
[`SOMMELIER_2_BACKLOG.md`](SOMMELIER_2_BACKLOG.md) (36 items) and its branch is kept as a reference.

| PR   | What                                                              | On `main`?          | Proposed final state                                               | Before that                                                                                                           |
| ---- | ----------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| #169 | Go-live audit, private beta plan, 2.0 backlog, docs               | no                  | **Merge**                                                          | green checks; owner's approval                                                                                        |
| #170 | Refs read the same everywhere; usage record never loses an answer | no                  | **Merge** (beta)                                                   | green full CI (done); owner's approval                                                                                |
| #171 | Question box, answer opens at its top, wait line                  | no                  | **Merge** (beta)                                                   | green full CI (done); owner's approval                                                                                |
| #172 | P8 results                                                        | no                  | **Merge**                                                          | green checks; owner's approval                                                                                        |
| #173 | One deadline per request (stacked on #170)                        | no                  | **Merge** (beta) after #170                                        | retarget to `main` after #170; full CI                                                                                |
| #174 | V1 golden, wiring and route tests, timing by counts               | no                  | **Merge**                                                          | full CI; owner's approval                                                                                             |
| #175 | Realistic-cellar measurement of the check                         | no                  | **Merge**                                                          | full CI; owner's approval                                                                                             |
| new  | `check` on prompt v6, menu reasons always checked                 | no                  | **Open, then merge** after a targeted re-measure                   | the re-measure needs the owner's paid approval                                                                        |
| new  | Serving and quantity fixes (dry sherries, bottle size)            | no                  | **Open, then merge** before `annotate`/`quantities` reach the beta | full CI                                                                                                               |
| #94  | 3.0 social sommelier (migration …0051 clashes)                    | no                  | **Keep as draft**, outside the release (D-47)                      | set to draft; renumber its migrations before any revival                                                              |
| #95  | 3.0 experiences                                                   | partly (#129, #133) | **Close** after capture                                            | 2.0 backlog captured; keep the branch (it is #97's base)                                                              |
| #97  | 3.0 outcome learning (migration …0052 clashes)                    | no                  | **Keep as draft**, outside the release (D-47)                      | keep #95's branch; renumber before any revival                                                                        |
| #100 | 3.0 S9 quality                                                    | partly (#123)       | **Close** after capture                                            | 2.0 backlog captured (S9 engine fixes, benchmark defects, privacy decisions D-19..D-45); keep the branch and its base |
| #104 | 3.0 S10 hybrid                                                    | partly (#123)       | **Close** after capture                                            | 2.0 backlog captured (`conservativePicks`, the dish router; the S10 paid comparison cited by D-46); keep the branch   |
| #106 | V1+ S11 variant E, statistics                                     | partly (#123, #141) | **Close** after capture                                            | 2.0 backlog captured; keep the branch                                                                                 |

Evidence that `main` cites but that lives only on old branches (`results/s10-paid-comparison.json`,
`s9-ai-comparison.json`, `FINAL_REPORT.md`): keep those branches, or copy the files to `main` (2.0 backlog S2-1).
