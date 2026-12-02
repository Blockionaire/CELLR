# Sommelier 2.0 — backlog from the old Sommelier 3.0 pull requests

2026-12-01. Checked against `origin/main` at `e6e3111` and the heads of the six open stack branches:
`claude/sommelier-3-s5-social` `77b3c12` (#94), `-s6-experiences` `74d74ec` (#95), `-s7-learning` `850d328` (#97),
`-s9-quality` `d8ffbae` (#100), `-s10-hybrid` `8d56ce1` (#104), `-s11-v1plus` `387628d` (#106). Each branch is 183
commits behind `main`. Pull request states and descriptions were read through the REST API on the same day.

Purpose: before the owner closes the old pull requests, nothing of value may exist only in a pull request that nobody
looks at again. This file is the capture. It builds on, and does not repeat, [`PR_STATUS.md`](PR_STATUS.md) (what V1+
took over, with evidence), [`SOMMELIER_CLOSEOUT.md`](SOMMELIER_CLOSEOUT.md) §2–§4, [`V1PLUS_REPORT.md`](V1PLUS_REPORT.md)
§6 and §9, [`DECISIONS.md`](DECISIONS.md) D-46–D-53 and the P3 list of [`GO_LIVE_GAP_AUDIT.md`](GO_LIVE_GAP_AUDIT.md).
Nothing was commented, closed, merged, labelled or deleted: every action here is the owner's.

"Own diff" is the pull request against its base branch; file paths without a prefix are under `apps/web/src/`,
`packages/domain/src/` or `scripts/sommelier-eval/` as their names make clear. Sizes: **S** up to a few days, **M** about
a sprint, **L** more than a sprint or a release of its own.

## 1. Per pull request

### 1.1 #94 — S5, the social sommelier (`claude/sommelier-3-s5-social`, base `main`, **open, not draft**)

Own diff: 35 files, +1,784 lines. Trial merge with `main`: 5 conflicting files (`sommelier-screen.tsx`,
`server/sommelier/service.ts`, `registry.ts`, `inventory.generated.json`, `DECISIONS.md`).

**On `main`.** Nothing of #94's own work. The mention parser it builds on (`findMentions`, `withoutMentions`,
`MAX_MENTIONS` in `packages/domain/src/social.ts`) was already on `main` before it. The switch `sommelier_social`
exists on `main` (`packages/domain/src/features.ts`) and is read nowhere (R-15, ARCH-2).

**Valuable, not on `main`.**

- A consent of its own, off for everyone, separate from "show my taste to friends": table `sommelier_sharing`
  (own row only under row-level security, column grants) in
  `supabase/migrations/20261129000051_social_sommelier.sql`.
- `sommelier_friend_context(names)`: one answer per name (`included`, `no-taste`, `unavailable`), with a stranger, a
  pending request, a removed friend, the asker and an unknown name indistinguishable; closed signals only (no wine,
  producer, note, score, cellar or id); catalogue regions only; at least three wines behind any pattern; its own rate
  limit inside the function. 45 database checks in `supabase/tests/99_social_sommelier.test.sql`.
- The guarantee that no model sees a friend's name on any path (a question of fact, earlier turns sent as history,
  an engine failure, look-alike names): `server/sommelier/service-social.test.ts` (10 tests),
  `intelligence-social.test.ts` (names read only from the question's own text, nothing kept, withdrawn consent gone
  at the next question).
- An independent security review with its findings fixed (three P1 name leaks, free-text regions, an unthrottled
  call, an incomplete consent text): `docs/sprints/sommelier-3-mega/progress/S5.md`.
- UX: the consent card (`features/friends/sommelier-sharing-card.tsx`), the route `app/api/v1/sharing/sommelier/route.ts`,
  name suggestions while typing "@" (`features/sommelier/mention-suggestions.tsx`), consent wording in
  `messages/{en,nl}.json` under `friends.sommelierSharing`.
- Decisions D-19–D-22 (named-only switches; a question naming a friend is not kept; no name to a model on any path;
  catalogue values only). They live only on the branches (§1.7).

**Obsolete or superseded.** The ranking itself: friends' taste orders the **engines'** picks
(`server/sommelier/intelligence.ts`), and the engines do not choose in V1+ (D-46). Under option A (D-48) a social
answer cannot be V1's, so the design must be redone before any of the code is reused (`V1PLUS_ARCHITECTURE.md` §7 on
#106's branch describes A and B).

**Dependencies and risks.**

- **Migration version clash.** `20261129000051_social_sommelier.sql` has the same version as `main`'s
  `20261129000051_catalog_ratings.sql`. Merged as it is, `main` would hold two migrations with one version. A revival
  needs a new number after the newest one on `main` at that time (today `…0055`; `…0055` and `…0056` are also claimed
  by other open pull requests, ARCH-9) and is a new migration (`docs/MIGRATIONS.md`).
- Not marked draft and based on `main`: one click merges a consent screen for a feature that cannot be switched on.
- The description still names the draft number `20261125000048`; the file on the branch is `…0051` (renumbered in S11).
- Once applied, both functions are callable through the API whatever the switches say. `main`'s
  `20261202000054_community_gate.sql` shows the pattern for keeping such functions closed in the database until the
  owner opens them; a revival should use it.
- #95 is stacked on this branch: deleting `claude/sommelier-3-s5-social` closes #95, and loses #94's only copy.

### 1.2 #95 — S6, premium experiences (`claude/sommelier-3-s6-experiences`, base `claude/sommelier-3-s5-social`, draft)

Own diff: 24 files, +3,479 lines.

**On `main`** (PR_STATUS §2.4): by #129, the serving refinements (`experiences/serving.ts`) and the quantity and
keeping routing (`sommelier-route.ts`: `NEEDS`, `ALREADY_OPEN`); by #133, `parseMenu` (`food/parse.ts`, called by
`food/menu-context.ts`). The plan's experience fields are replaced by V1+'s card facts (`sommelier-annotate.ts`).

**Valuable, not on `main`.**

- **Wine to food** ("what should I cook with my Barolo?"): `dishesFor` is on `main` in `experiences/menu.ts` but has
  no caller; #95's wiring and its estimate label ("judged by …") are in `server/sommelier/intelligence.ts` on the branch.
- **A keeping answer** ("how long can I keep my Amarone?") that names what the window rests on: the person's own, the
  profile's estimate or the style's guess. V1+ shows drink-now/keep on a card, not this answer.
- **`planMenu` with the fewest repeated wines** among each course's best-level wines, and "I could not make out this
  course" for an unread course. `main` keeps the older greedy `planMenu` (`experiences/menu.ts`), which no app code calls.
- **The engine path in a real browser**: `apps/web/e2e/sommelier-plan.spec.ts` (8 tests × phone and desktop, axe WCAG
  2.1 AA, no sideways scroll) and a separate server with the switches named in `playwright.config.ts`. The file does
  not exist on `main`: the engines' answers (today only the `fallback` part shows them) have no browser test of their
  own rendering.
- Two limits recorded and left open (`progress/S6.md`): a wine named in the question is judged first even when the
  person says they want to keep it ("not this one" is not read); wine-to-food for two named wines answers for one.
- Plan-view rendering of the experiences (`features/sommelier/plan-view.tsx`, +139 lines) and 66 message keys per
  language: a reference for how the fallback could look (UX-10).

**Obsolete or superseded.** `planExperience` (the engines' orchestration of the six experiences), `asksPairing` and
`asksWhichOf` (P6 recognises two named cellar wines with `compareRequest` in `sommelier-menu.ts`), `asksEnoughFor`
(P5 reads guests with `guestsIn`), the plan fields `keeping`, `coursesCut` and `unread` (replaced by
`BottleAnnotationSchema`), and the switch `sommelier_experiences`.

**Dependencies and risks.** No migration. **#97 is stacked on this branch**: deleting
`claude/sommelier-3-s6-experiences` closes #97. Its own base is #94's branch (§1.1).

### 1.3 #97 — S7, outcome learning (`claude/sommelier-3-s7-learning`, base `claude/sommelier-3-s6-experiences`, draft)

Own diff: 44 files, +2,469 lines.

**On `main`.** Nothing.

**Valuable, not on `main`.**

- **Five separate signals**, none derived from another: a thumb (useful answer), opened, with the dish, enjoyed
  (only after "with the dish: yes"), and stated taste (never written from here). Table `sommelier_outcomes`, written
  only by `sommelier_set_outcome` (SECURITY DEFINER, `search_path = ''`), which checks that the answer is the caller's,
  alive, and offered this bottle; codes copied by the database, never from the client; the server's own limiter
  (`private.consume_rate_limit`, 120 an hour). Migration `supabase/migrations/20261130000052_sommelier_learning.sql`,
  35 checks in `supabase/tests/99_sommelier_learning.test.sql`.
- **Ratings that know what they rated**: `sommelier_feedback` gains the answer's kind, outcome and confidence (same
  migration, `sommelier_set_feedback` replaced). On `main` ratings are written and never read: the register records
  this as a risk ("build a real quality loop", `server/system/registry.ts`).
- **An admin report, counts only**: `/admin/sommelier` (`app/admin/sommelier/page.tsx`), `admin_sommelier_report`
  (service role only), labels allow-listed with `private.wi_label` after the review showed raw event text could
  deface the page. `main` has no sommelier admin page: `/admin/product` counts sommelier questions, and nothing else
  in `app/admin/` reads sommelier data.
- The outcome buttons (`features/sommelier/pick-outcome.tsx`, `outcome-mutation.test.ts`: the screen shows what the
  server confirmed, for all four orders of two taps) and the product events with codes only (`docs/METRICS.md` on the
  branch).
- `server/sommelier/intelligence-isolation.test.ts`: tests the property any cross-question cache must keep (BE-8).
- **The read-only query that decides issue #76** (two identical requests both calling the model), in `COST_REPORT.md`
  §"The duplicate model call (#76)" on this branch only. Issue #76 is still open; it is BE-6.
- Decisions D-23–D-28 (an outcome is its own record; no cache across questions; #76 left open; nothing fed back
  automatically).

**Obsolete or superseded.** Plan codes (`plan_kind`, `plan_outcome`, `plan_confidence`) and the requirement that the
answer is an engine **plan**: V1+ answers are V1's cards, so the codes become V1+'s (part, check result, fallback
reason) and the outcome must hang on a card. The switch `sommelier_learning` (V1+ uses `CELLR_SOMMELIER` parts, D-52).

**Dependencies and risks.**

- **Migration version clash** with `main`'s `20261130000052_community_reviews.sql`. A revival needs a new number.
- Retention: outcomes are kept with no expiry, are not exported, and cannot be deleted by the person after the
  conversation's 7 days (closeout §4.4). The redesign must fix this before any migration.
- The migration replaces `sommelier_set_feedback`; a revival must start from `main`'s current definition
  (`20261123000046_sommelier_conversations.sql`), not the branch's copy.
- Once applied, `sommelier_set_outcome` is callable whatever the switches say (the S7 review's R-14 on the branch):
  use the database gate pattern of `…0054`.
- The description names the draft number `…0049`; the file is `…0052`.
- Stacked on #95's branch: that branch must stay while #97 is open (PR_STATUS §4).

### 1.4 #100 — S9, quality on unseen dishes, a friend's cellar (`claude/sommelier-3-s9-quality`, base `claude/sommelier-3-s8-release`, draft)

Own diff: 68 files, +7,998 lines.

**On `main`** (PR_STATUS §2.1, by #123): `engines/v1-ai.ts`, `paid.ts` + `paid.test.ts`, `sets.ts`,
`scenarios-holdout.ts`, `dishes-holdout.ts` (byte-identical) and `engines/baseline.ts` (identical to the branch).

**Valuable, not on `main`.**

- **The S9 engine and parser fixes** (`progress/S9.md` §2.3): a "good" level needs a reason that vouches for the
  match; a classic only by name or grape; tannin with chili heat is a fault; wider weight tolerance for fresh,
  unoaked wines; a classic first, then the closest body. Food: a garnish (bacon, pancetta) no longer takes over a
  starch dish (`Ingredient.garnish` in `food/types.ts`, `food/knowledge/ingredients.ts`), and a plain base takes the
  classics of what is on it (`PLAIN_BASES` in `food/parse.ts`). Files: `pairing-engine/assess.ts`, `decide.ts`,
  `wine.ts`, `knowledge/index.ts`, new `pairing-engine/styles.ts`. **None of it is on `main`, and V1+'s `fallback`
  part (`server/sommelier/parts/fallback.ts`) runs exactly these engines** (`progress/P2.md`: "the engines on `main`
  are the S3/S4 version, without the S9 tuning"). PR_STATUS records the tuning as not taken because the model
  chooses; it matters for the fallback, where no model chooses.
- **Measured evidence that `main` cites but does not hold**: `results/s9-ai-comparison.json` (cited by `main`'s
  `COST_REPORT.md`), `AI_COMPARISON.md`, `results/s9-holdout-{dev,test,before,after}.json`, `PRODUCT_STATUS.md`.
- **Inputs for the wine professional (R-01)**: `results/s9-disputed-pairs.json` (a blind second opinion on 72
  disputed pairs: label 32, engine 14, neither 26) and `results/s9-failure-classification.json` (106 failures sorted).
  `progress/S9.md` §2.6 lists 14 labels the blind reviewer disagreed with, holdout labels their own author called
  arguable, and four **benchmark defects**: the scorer's `friends:denied` counts a resolved friend as data used (5
  scenarios cannot pass), a dish card richer than its question (8), references that expect a friend's name in the
  state (mp-05, mp-13), and a too-narrow `styleAnyOf` (mp-05, mp-13). None is corrected on `main`.
- `analyze.ts` (failure analysis; deferred in `progress/P2.md` §1).
- Product: **a friend's cellar** in the answer with a second consent (`cellar_for_friends`) and
  `sommelier_friend_cellar(handle)` (migration `supabase/migrations/20261201000053_sommelier_friend_cellar.sql`,
  `supabase/tests/99_sommelier_friend_cellar.test.sql`, `server/sommelier/intelligence-friend-cellar.test.ts`);
  **a present the friend does not already own** (`buying/recommend.ts`, `domain/social.ts`); **a friend stays in the
  conversation**, re-authorised by the database on every request (D-29, D-30).

**Obsolete or superseded.** The V1-versus-3.0 verdict is final (D-46); the release documents rewritten here
(`RELEASE_PLAN.md`, `STATUS.md`, `RISK_REGISTER.md`, `MIGRATIONS.md` edits) are superseded by P1 on `main`. The S10
advice (a model reads the dish) was measured in #104 and dropped.

**Dependencies and risks.**

- **Migration version clash** with `main`'s `20261201000053_catalog_record_page.sql`; the description still says
  `…0050`. The function reads a whole household's cellar on one member's consent (closeout §4.4, D-15): a design issue,
  not only a number.
- Its base is `claude/sommelier-3-s8-release`, the branch of the **closed** #98. That branch also holds
  `FINAL_REPORT.md`, which `main`'s `ACCEPTANCE_MATRIX.md` (A-801) cites. Keep it.
- The S9 tuning was developed on the main set and on holdout-dev (R-15); only the blind half may judge it again.

### 1.5 #104 — S10, hybrid intelligence (`claude/sommelier-3-s10-hybrid`, base `claude/sommelier-3-s9-quality`, draft)

Own diff: 61 files, +10,356 lines.

**On `main`** (PR_STATUS §2.2, by #123): `quality.ts` + `quality.test.ts`, `human-holdout.ts`,
`human-holdout/README.md`.

**Valuable, not on `main`.**

- **The measurement behind D-46**: `results/s10-paid-comparison.json` and `HYBRID_EVALUATION.md` (V1 with AI against
  variants B, C and D on unseen dishes). `main`'s `SOMMELIER_CLOSEOUT.md` §1 and `COST_REPORT.md` cite the JSON by
  name; it exists only on this branch.
- **Fewer, surer bottles** (`conservativePicks` in `pairing-engine/decide.ts`, D-36): after the first pick only picks
  with nothing against them, and only the first when the dish is a guess. On the blind half, poor bottles of all
  offered fell from 14 of 69 to 7 of 50 with no newly failing scenario on main or holdout-dev (`progress/S10.md` §4).
  Not on `main`; directly relevant to the fallback.
- **A model-free dish router** (`food/route.ts` `routeDishReading`, `food/reading.ts`): it flags 83% of misread dishes
  on the blind half, sending 72% of dishes on (`progress/S10.md` §1). Without any model it can serve as an honesty
  signal for the fallback ("I could not read this dish") instead of a confident wrong pairing.
- `self-knowledge.ts` and `selection-study.ts` (the studies behind both), and the list of dishes read wrongly with
  confidence (pho, Korean barbecue, mezze, smoked salmon blinis, salade niçoise, cassoulet) that need knowledge
  corrected by a person.
- `EXPERT_REVIEW.md` (30 hard pairings, blind) with its key `results/s10-expert-key.json`: partly overlaps `main`'s
  `review/knowledge-pairings.csv`; compare before the professional's forms are final.

**Obsolete or superseded.** Variant C, the AI dish reader (`server/sommelier/dish-reader.ts`,
`ai/prompts/dish-reading.ts`); variant D, the second opinion (`pairing-reviewer.ts`, `ai/prompts/pairing-review.ts`,
`pairing-engine/review.ts`); the dish cache (`dish-cache.ts`, `DISH_CACHE.md`); `engines/hybrid.ts`; the switches
`sommelier_dish_ai` and `sommelier_second_opinion`. Measured: no gain over the engine alone on unseen dishes, extra
paid calls (`HYBRID_EVALUATION.md` §7–§8). `DISH_CACHE.md`'s design (shared readings keyed without text) stays a
reference for BE-8. The expert sheet's role is taken by the P8 review forms (`review/`).

**Dependencies and risks.** No migration. Base of #106. Deleting this branch loses the evidence `main` cites.

### 1.6 #106 — S11, variant E guard in shadow, statistics (`claude/sommelier-3-s11-v1plus`, base `claude/sommelier-3-s10-hybrid`, draft)

Own diff: 44 files, +2,377 lines.

**On `main`** (PR_STATUS §2.3, by #123): `stats.ts` + `stats.test.ts`, `compare.ts`, `vectors.ts`, the human
holdout's escrow and seal. #141 builds on `compare.ts` and `stats.ts`.

**Valuable, not on `main`.**

- **The guard (variant E)**: `pairing-engine/guard.ts` `guardPicks` (flags only a hard clash, with a dish read at
  medium confidence or better and a wine known beyond its colour; never picks, reorders or removes) with
  `guard.test.ts`; `server/sommelier/v1-guard.ts` (after V1 answers, inside a catch, no model, no database, nothing
  kept; the answer deep-equal with and without it) with `v1-guard.test.ts`; shadow counts on the answer's existing
  analytics event (`docs/METRICS.md` on the branch). Frozen before measuring: 0 good wines flagged on every set; flags
  right 99–100% (`results/s11-guard-study-*.json`, `guard-study.ts`, `guard-effect.ts`).
- **The active-mode design**: a caution on the card, never a removal, because V1's text names the wine
  (`V1PLUS_ARCHITECTURE.md` §4), and its gate: a paid shadow run on unseen sets with 0 false blocks and at least one
  real catch, a production shadow period, and a person confirming the flagged pairs.
- **Buying with V1** (`V1PLUS_ARCHITECTURE.md` §6): V1+ `check` already drops the model's price and shows the budget
  band or "price not known" (`sommelier-check.ts`). Not built: the engines' "usually from about" band with its source
  tier for a recognised style, and S4's deterministic buying conversation behind V1's choice.
- **Social option B** (`V1PLUS_ARCHITECTURE.md` §7): V1 chooses candidates from the dish phrase only; code orders them
  by the consented friend's taste and matches the friend's cellar locally; the friend's part is worded from templates.

**Obsolete or superseded.** `V1PLUS_ARCHITECTURE.md` as a plan (built as P3–P7); its §5 fallback proposal (built as
P7, #141); `HUMAN_EVALUATION_PROTOCOL.md` (replaced by `review/holdout-instructions.md` on `main`); the "#93 did not
land" warning (fixed by #111); the switch `sommelier_v1_guard` (a revival is a `CELLR_SOMMELIER` part, D-52); the
`conversation.ts` and `plan-metrics.ts` shadow plumbing, which targets the engine plan.

**Dependencies and risks.** No migration. Top of the stack: nothing depends on it. The paid shadow run needs a budget
approval (D-51).

### 1.7 Across the stack

- **Decisions D-19–D-45 exist only on the branches** (full set on `claude/sommelier-3-s11-v1plus`,
  `docs/sprints/sommelier-3-mega/DECISIONS.md`). `main`'s D-46–D-53 replace their direction, not their reasons: the
  privacy guarantees a social or learning revival must keep are D-20, D-21, D-22, D-29, D-30 and D-39; D-24 and D-35
  contradict each other on caching (closeout §3).
- **`main` cites files that live only on branches**: `results/s9-ai-comparison.json` (#100), `results/s10-paid-comparison.json`
  (#104), `FINAL_REPORT.md` (`claude/sommelier-3-s8-release`). PR_STATUS §2.5's dangling README references are fixed
  on `main` (the README no longer names `HUMAN_EVALUATION_PROTOCOL.md` or `analyze.ts`).
- **Trial merges with `main`** (cumulative, `git merge-tree`): 5, 9, 12, 23, 27 and 30 conflicting files for #94,
  #95, #97, #100, #104 and #106. None of the branches can be merged as it is; every revival is a new, small pull
  request from `main` (D-47).
- Tracking issue #89 still describes the S0–S8 plan and migrations 0048/0049 (PR_STATUS §1).

## 2. Sommelier 2.0 backlog

Common preconditions, not repeated per row: nothing on the answer path (`server/sommelier/{service,intelligence}.ts`,
`parts/*`, `ai/prompts/sommelier*`, `domain/sommelier-*`) merges before the P8 results are read; each item is a new
pull request from `main`, with the architecture register updated in the same pull request; any migration is a new
file with the next free number, checked against `docs/MIGRATIONS.md`, applied only with the owner's approval; any
paid run needs a budget approval (D-51); quality claims need the human holdout and a wine professional (D-50).

### 2.1 From the old pull requests

| ID    | Title                                                   | Value                                                                                                                                  | Source (PR, branch, key files)                                                                                                                                                                              | Preconditions                                                                                                                            | Size |
| ----- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| S2-1  | Keep the measured evidence on `main`                    | `main`'s closeout and cost report cite results that exist only on branches; D-46 rests on them                                         | #100 `-s9-quality`: `results/s9-ai-comparison.json`, `AI_COMPARISON.md`; #104 `-s10-hybrid`: `results/s10-paid-comparison.json`, `HYBRID_EVALUATION.md`; `claude/sommelier-3-s8-release`: `FINAL_REPORT.md` | Copy unchanged with the source commit named, or cite branch and commit; check for production observations first (repository is public)   | S    |
| S2-2  | Archive decisions D-19–D-45                             | The reasons behind the privacy guarantees a social or learning revival must keep                                                       | #106 `-s11-v1plus`: `docs/sprints/sommelier-3-mega/DECISIONS.md`                                                                                                                                            | Marked as archive, superseded in direction by D-46–D-53                                                                                  | S    |
| S2-3  | S9 engine and parser fixes in the fallback's engines    | The `fallback` part runs the untuned S3/S4 engines; S9 fixed general rules (main set 140 to 170 passed; unseen first bottle unchanged) | #100 `-s9-quality`: `pairing-engine/{assess,decide,wine,styles}.ts`, `knowledge/index.ts`, `food/parse.ts`, `food/types.ts`, `food/knowledge/ingredients.ts`                                                | P8 read; judged on the blind half only (R-15); wine-professional review of the knowledge (D-49)                                          | M    |
| S2-4  | Fewer, surer bottles (`conservativePicks`)              | Halved poor bottles offered on the blind half (14/69 to 7/50); none newly failing on main or holdout-dev                               | #104 `-s10-hybrid`: `pairing-engine/decide.ts`, `selection-study.ts`                                                                                                                                        | As S2-3; measure together with it                                                                                                        | S    |
| S2-5  | "I could not read this dish" in the fallback            | A model-free router catches 83% of misread dishes; the fallback says so instead of a wrong pairing                                     | #104 `-s10-hybrid`: `food/route.ts` (`routeDishReading`), `food/reading.ts`, `self-knowledge.ts`                                                                                                            | Copy review (NL+EN); blind-half measurement; without the model reader                                                                    | M    |
| S2-6  | Benchmark defects and disputed labels                   | Five scenarios cannot pass with any engine; 14 labels a blind reviewer disputed                                                        | #100 `-s9-quality`: `progress/S9.md` §2.6, `results/s9-disputed-pairs.json`, `results/s9-failure-classification.json`                                                                                       | Owner and wine professional; never change the frozen P8 sets; scorer changes as their own versioned change                               | S    |
| S2-7  | Failure-analysis and study tools                        | Faster engine work once S2-3 to S2-5 start                                                                                             | #100: `analyze.ts`; #104: `self-knowledge.ts`, `selection-study.ts`                                                                                                                                         | Only with S2-3 to S2-5                                                                                                                   | S    |
| S2-8  | Hard pairings for the professional                      | 30 blind pairings with a key; partly overlaps the P8 forms                                                                             | #104 `-s10-hybrid`: `EXPERT_REVIEW.md`, `results/s10-expert-key.json`                                                                                                                                       | Merge into the review forms; the key stays out of the reviewer's sight                                                                   | S    |
| S2-9  | Guard (variant E) as a caution, in shadow               | Catches poor bottles without flagging a good one (0 on every set); no model call                                                       | #106 `-s11-v1plus`: `pairing-engine/guard.ts`, `server/sommelier/v1-guard.ts`, `guard-study.ts`, `guard-effect.ts`, `V1PLUS_ARCHITECTURE.md` §3–§4                                                          | A `CELLR_SOMMELIER` part, not the old switch; paid shadow run (budget, D-51); then a production shadow period; a person checks the flags | M    |
| S2-10 | Outcome learning, redesigned for V1+                    | The only feedback beyond a thumb: opened, with the dish, enjoyed                                                                       | #97 `-s7-learning`: `20261130000052_sommelier_learning.sql`, `99_sommelier_learning.test.sql`, `features/sommelier/pick-outcome.tsx`, `server/sommelier/repository.ts`                                      | Retention, export and deletion designed; a V1 card id instead of a plan; new migration number; database gate as `…0054`; privacy review  | L    |
| S2-11 | Ratings by answer kind and a sommelier admin report     | Closes the register's "ratings never read" risk; counts only                                                                           | #97 `-s7-learning`: `app/admin/sommelier/page.tsx`, `admin_sommelier_report`, `packages/domain/src/admin.ts`, `docs/METRICS.md`                                                                             | V1+ codes (part, check result, fallback reason); allow-listed labels (`private.wi_label`); new migration                                 | M    |
| S2-12 | Social sommelier: a friend's taste                      | "@anna is coming": the table's taste, with a consent of its own and a reviewed SQL model                                               | #94 `-s5-social`: `20261129000051_social_sommelier.sql`, `99_social_sommelier.test.sql`, `server/friends/service.ts`, `features/friends/sommelier-sharing-card.tsx`                                         | Owner chooses option A or B (D-48, `V1PLUS_ARCHITECTURE.md` §7); consent wording approved; new security review; new migration number     | L    |
| S2-13 | "No name reaches a model" as a tested layer             | The S5 review found three paths a friend's name reached the provider; the tests cover them                                             | #94 `-s5-social`: `service-social.test.ts`, `intelligence-social.test.ts`, `domain/social.ts`; #100: D-30 follow-ups                                                                                        | With S2-12; re-run against V1+'s paths (`check`, `menu`, `fallback`)                                                                     | M    |
| S2-14 | Social: a friend's cellar and a present they do not own | "What does @thomas have that suits us both?"; gifts without duplicates                                                                 | #100 `-s9-quality`: `20261201000053_sommelier_friend_cellar.sql`, `intelligence-friend-cellar.test.ts`, `buying/recommend.ts`, `server/friends/repository.ts`                                               | After S2-12; household-versus-member consent resolved (D-15); new migration number; security review                                      | L    |
| S2-15 | Mention suggestions while typing "@"                    | Finding a friend's handle without leaving the chat                                                                                     | #94 `-s5-social`: `features/sommelier/mention-suggestions.tsx` + test                                                                                                                                       | With S2-12                                                                                                                               | S    |
| S2-16 | Wine to food                                            | "What should I cook with my Barolo?"; `dishesFor` is on `main` and unused                                                              | #95 `-s6-experiences`: `server/sommelier/intelligence.ts` (wiring), `experiences/menu.ts` (`dishesFor` on `main`)                                                                                           | Decide V1 or engine as the source; wine-professional review; decide together with ARCH-8                                                 | M    |
| S2-17 | Keeping answer with its basis                           | Says whether the window is the person's own, the profile's or a style guess                                                            | #95 `-s6-experiences`: `server/sommelier/intelligence.ts`, `progress/S6.md`                                                                                                                                 | Fits V1+'s `annotate`; copy review NL+EN                                                                                                 | S    |
| S2-18 | Menu without repeats, and unread courses said           | Fewer repeated bottles across courses; no course dropped silently                                                                      | #95 `-s6-experiences`: `experiences/menu.ts` (`planMenu`), `progress/S6.md`                                                                                                                                 | For the fallback's menus or a V1 menu check; P8 menu results read                                                                        | S    |
| S2-19 | "Not this one": a wine the person wants to keep         | A named wine to keep is still offered by the engines                                                                                   | #95 `-s6-experiences`: `progress/S6.md` (not fixed, by choice)                                                                                                                                              | Fallback only (V1's model reads it); tests in NL and EN                                                                                  | S    |
| S2-20 | Browser test of the engines' answer                     | `main` has no browser test of the plan rendering the fallback shows                                                                    | #95, #97, #100 `-s6`/`-s7`/`-s9`: `apps/web/e2e/sommelier-plan.spec.ts`, `playwright.config.ts`                                                                                                             | Rewritten for the `fallback` part and `CELLR_SOMMELIER` (no new switch server); with UX-10                                               | M    |
| S2-21 | Buying with V1: price bands and the buying conversation | A sourced "usually from about" band instead of "price not known"; budget and channel asked in code                                     | #106 `-s11-v1plus`: `V1PLUS_ARCHITECTURE.md` §6; `main`: `packages/domain/src/buying/`, `sommelier-check.ts`                                                                                                | Alcohol marketing and age check (R-07); live offers stay blocked without a licensed source (R-05)                                        | L    |
| S2-22 | Issue #76: decide the duplicate model call              | The read-only query that decides it exists only on a branch                                                                            | #97 `-s7-learning`: `COST_REPORT.md` §"The duplicate model call (#76)"; D-25                                                                                                                                | Owner runs the query read-only; feeds BE-6                                                                                               | S    |

### 2.2 From `GO_LIVE_GAP_AUDIT.md` P3

The audit gives these items one line each; the evidence below is what this check could tie to the code. The audit
marks no AIQ item as P3 (AIQ-1 to AIQ-10 are P1 or P2, V1+ work), so none is folded in here; AIQ-1 is the source of
QA-9 below.

| ID    | Audit item | Title                                               | Value                                                                                                                                                                                                              | Source and evidence                                                                                                              | Preconditions                                                                                             | Size |
| ----- | ---------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---- |
| S2-23 | ARCH-2     | Remove the inert switches                           | Two switches that do nothing look like features (R-15)                                                                                                                                                             | `packages/domain/src/features.ts` (`sommelier_social`, `sommelier_experiences`), `features.test.ts`, `server/system/registry.ts` | After #95, #100, #104 and #106 close; `sommelier_social` waits for the decision on #94 (V1PLUS_REPORT §6) | S    |
| S2-24 | ARCH-7     | Remove duplication at the 3.0 seam                  | One path for what V1+ and the engines both do                                                                                                                                                                      | Audit only (no file list); locate in `server/sommelier/` and `domain/sommelier-*`                                                | After ARCH-1 (the engine path's future) is decided                                                        | M    |
| S2-25 | ARCH-8     | Remove unused exports                               | Less dead code                                                                                                                                                                                                     | e.g. `planMenu` and `dishesFor` in `experiences/menu.ts` have no caller on `main`                                                | After #95 closes; not before S2-16 and S2-18 are decided                                                  | S    |
| S2-26 | ARCH-10    | One risk list                                       | Risks in one place                                                                                                                                                                                                 | `RISK_REGISTER.md` and the register's risks (`server/system/registry.ts`)                                                        | –                                                                                                         | S    |
| S2-27 | BE-6       | In-flight dedupe and a worst-case size test         | One model call for two identical requests; size limits proven                                                                                                                                                      | Issue #76 (open); `docs/sprints/sommelier-v1/README.md`; S2-22                                                                   | S2-22's query read; on the answer path                                                                    | M    |
| S2-28 | BE-7       | Cancel the fallback's reads at its deadline         | No work left running after the answer                                                                                                                                                                              | `server/sommelier/parts/fallback.ts` (`FALLBACK_DEADLINE_MS`)                                                                    | After ARCH-6 (one request deadline)                                                                       | S    |
| S2-29 | BE-8       | Share profiles and the catalogue across requests    | Fewer round trips (BE-3)                                                                                                                                                                                           | D-24 and D-35 (branches); #104 `DISH_CACHE.md`; #97 `intelligence-isolation.test.ts` for the isolation property                  | A written cache decision replacing D-24/D-35; the isolation test kept                                     | M    |
| S2-30 | OPS-8, 9   | Two production-engineering items                    | –                                                                                                                                                                                                                  | Named in the audit's P3 list without a description in the repository                                                             | Restate from the production-engineering audit before planning                                             | ?    |
| S2-31 | QA-8       | A D-step per part on staging                        | Each part proven on the staging Preview, not only in tests                                                                                                                                                         | `STAGING_PREVIEW.md` D1–D6                                                                                                       | Staging GO                                                                                                | S    |
| S2-32 | QA-9       | Realistic 100–300-wine cellars and 12-message tests | Rates that carry over to real cellars (AIQ-1)                                                                                                                                                                      | Branch `claude/sommelier-realistic-cellar` (S-QUAL)                                                                              | Not the frozen P8 sets                                                                                    | M    |
| S2-33 | UX-9       | No replayed fade-in                                 | A kept answer does not replay its fade-in                                                                                                                                                                          | `features/sommelier/`                                                                                                            | –                                                                                                         | S    |
| S2-34 | UX-10      | The fallback's look                                 | The screen says clearly why an answer is not the AI's                                                                                                                                                              | `parts/fallback.ts` (`reason`); #95's `plan-view.tsx` as reference                                                               | With S2-20                                                                                                | S    |
| S2-35 | UX-11      | Keep Tonight                                        | Tonight's answers are kept like the chat's (audit: "Tonight not kept")                                                                                                                                             | `features/sommelier/`, `server/sommelier/conversation.ts`                                                                        | Possibly a migration                                                                                      | M    |
| S2-36 | UX-12      | More than one conversation                          | Separate threads per occasion                                                                                                                                                                                      | migration 0046 (`sommelier_conversations`), `server/sommelier/conversation.ts`                                                   | A migration; retention as BE-4                                                                            | L    |
| S2-37 | PR #181    | A count in a serving question                       | "Hoe lang decanteren en heb ik er genoeg van voor 6?" gets V1's serving answer, with no count or need                                                                                                              | `packages/domain/src/sommelier-stock.ts` (`SERVING_HEAD` vetoes the count), `server/sommelier/service.ts`                        | Answer both parts in one reply (serving facts and the stock block); no whole-cellar totals (guard holds)  | M    |
| S2-38 | PR #181    | A number of guests in words                         | "Voor ons zessen" (without "met") gives no number, so no need is counted; "8 vrienden" is read as 8 in a stock question but not by `guestsIn` (host in or out?). "Tafel van 8", "6 man", "met ons zessen" are read | `packages/domain/src/sommelier-quantities.ts` (`guestsIn`, `peopleForIn`), `sommelier-stock.ts` (`pourNeed`)                     | One reading for both paths; "vrienden" asked back (with or without the host); NL and EN tests             | S    |

### 2.3 Not on the backlog (measured or decided)

Variant C (the AI dish reader), variant D (the second opinion), the dish cache, the hybrid engine and their switches
(#104): measured no gain, extra cost (closeout §4.4). The engines in front of V1 (`sommelier_engine` as the chooser;
D-46). Live offers, shops and stock: blocked on a licensed source (R-05). The S3.0 release plan, the S8 release
documents and the S11 architecture proposal: superseded by P1–P7.

## 3. Closing checklist

For every pull request: this file is the capture (it lists what was taken, what is valuable and what is obsolete),
and **the branch is kept, not deleted**, as the reference for every row above. GitHub closes a pull request whose
base branch is deleted, and the evidence `main` cites lives on these branches. The closing comments drafted in
PR_STATUS §5 stay valid; add a line pointing to this file.

| PR   | Proposed status                                                                                              | Capture before closing                        | Branch                                                                            | Note                                                                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| #94  | **Keep open, set to draft** (D-47, approved direction). Closing after capture is possible if D-47 is revised | §1.1; S2-12, S2-13, S2-15; S2-2 for D-19–D-22 | Keep `claude/sommelier-3-s5-social`: it is #95's base                             | Not draft today and based on `main`; its migration's version is `main`'s `…0051`                                                                     |
| #95  | **Close after capture**                                                                                      | §1.2; S2-16 to S2-20                          | Keep `claude/sommelier-3-s6-experiences`: **#97's base**; deleting it closes #97  | Close with "delete branch" left unticked                                                                                                             |
| #97  | **Keep open as draft** (D-47). Closing after capture is possible if D-47 is revised                          | §1.3; S2-10, S2-11, S2-22                     | Keep `claude/sommelier-3-s7-learning`                                             | Base stays `claude/sommelier-3-s6-experiences`; retargeting it to `main` would show the whole stack's diff and is not needed while it is a reference |
| #100 | **Close after capture**                                                                                      | §1.4; S2-1, S2-3, S2-6, S2-7, S2-14           | Keep `claude/sommelier-3-s9-quality` and its base `claude/sommelier-3-s8-release` | `main` cites `s9-ai-comparison.json` and `FINAL_REPORT.md` from these branches until S2-1 is done                                                    |
| #104 | **Close after capture**                                                                                      | §1.5; S2-1, S2-4, S2-5, S2-8                  | Keep `claude/sommelier-3-s10-hybrid`                                              | `main`'s closeout §1 and cost report cite `s10-paid-comparison.json` from this branch                                                                |
| #106 | **Close after capture**                                                                                      | §1.6; S2-2, S2-9, S2-21                       | Keep `claude/sommelier-3-s11-v1plus`                                              | Holds the full D-19–D-45, the guard and the buying and social plans                                                                                  |

Also keep the older branches `claude/sommelier-3-s0-foundation`, `-s1-food`, `-s2-food-pairing` and `-s3-wine`: they
are the history of the stack, and cost nothing. Issue #89 (tracking, S0–S8) can be closed or updated with a link to
this file; that is the owner's call.
