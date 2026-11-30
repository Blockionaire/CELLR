# Sommelier V1+ — one shielded Preview on the staging database

The test environment of [`ACCEPTANCE_RUN.md`](ACCEPTANCE_RUN.md) step 2, as steps the **owner** carries out in Vercel
and Supabase. The agent changes no configuration, creates no deployment and pushes no branch for it. Names only: no
value, URL, project ref or key is written in this repository. Every step has a check; a step whose check fails is not
followed by the next one.

**Why it is isolated.** The app talks to exactly one Supabase project, the one in `NEXT_PUBLIC_SUPABASE_URL`, with that
project's keys. Pointing one Preview branch at the staging project gives it staging's database, Auth, Storage and
`pg_cron`, and the platform AI budget lives in that same database (`ai_budget_holds`, `ai_usage`), so it is staging's
budget, not production's. The model key is separate by a separate variable. Nothing in the app reaches a second
project.

**Read-only facts about staging (2026-11-29):** marked `staging` by `catalog_target_identity()`; migrations to 0055
(the Sommelier needs 0046); one test user; synthetic households; no kept conversations, AI usage or stored files; no
foreign servers; three local purge jobs. **The sign-up allow-list is empty, so anyone may sign up**: step B2 comes
before anyone gets the URL.

## A. Before you start (decide, no change)

| #   | What                                                                                                                                                  | Check                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| A1  | One branch name for the test Preview, e.g. `staging/sommelier`, made later from `main` with P3–P7 on it                                               | written down; it is not `main` and not a `claude/*` branch                                |
| A2  | The testers' e-mail addresses (you, the wine professional, 3–5 users)                                                                                 | a list; it stays out of the repository                                                    |
| A3  | A **separate project at the model provider** for this test, with its own API key                                                                      | the provider's dashboard shows a project that is not the one Production's key belongs to  |
| A4  | That project's **monthly spend limit with "Enforce a hard limit" switched on** (F1), set on the **project**, not the organisation, e.g. a few dollars | the project's limits page shows the hard limit enforced; a limit without it only monitors |

## B. Supabase: the staging project

| #   | Step                                                                                                                                                                                                                                                                                      | Check                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Open the **staging** project (its name says staging). In its SQL editor: `select public.catalog_target_identity();`                                                                                                                                                                       | `{"environment": "staging", …}`. Anything else: stop, you are in the wrong project                                                                             |
| B2  | Add every tester: `insert into private.allowed_signups (entry, note) values ('name@example.com', 'tester 1');` (one row per address; never a whole domain you do not own)                                                                                                                 | `select count(*) from private.allowed_signups;` equals the number of testers, and `select public.check_signup_allowed('someone-else@example.com');` is `false` |
| B3  | _Authentication → Sign In / Providers:_ e-mail on; every other provider off                                                                                                                                                                                                               | only e-mail is enabled                                                                                                                                         |
| B4  | _Authentication → URL Configuration:_ **Site URL** = the branch's stable Preview address (step C4 gives it; Vercel's "branch URL", not a single deployment's URL). **Redirect URLs**: only that address with `/**`; remove any wildcard such as `*.vercel.app` and any production address | the list holds exactly one entry, the branch address; the Site URL is the same host                                                                            |
| B5  | _Authentication → Emails / SMTP:_ note whether staging uses the built-in sender; it sends only a few e-mails an hour                                                                                                                                                                      | if testers will sign in at the same time, a custom SMTP sender is set, or sign-ins are spread out                                                              |
| B6  | _Storage:_ the buckets are those of the migrations (`bottle-art`, `bottle-images`, `bottle-submissions`, `catalog-labels`, `tasting-images`, `user-avatars`, `wine-labels`), all seven private (read on staging 2026-11-29)                                                               | each bucket shows "private"                                                                                                                                    |
| B7  | _Project Settings → API Keys:_ copy staging's URL, publishable key and secret key into Vercel (step C2) **directly**, never into a chat or a file                                                                                                                                         | —                                                                                                                                                              |

## C. Vercel: one branch-scoped Preview

Every variable below is added for the **Preview** environment **with the Git branch set to the A1 branch**, so it
overrides the general Preview value for that branch only. Never tick Production, never "all Preview branches".

| #   | Step                                                                                                                                                                                                                                                                                                                                                                                                         | Check                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| C1  | Read-only first: `vercel env ls production` and `vercel env ls preview` (names only; never `vercel env pull`), and fill in `PRODUCTION_READINESS.md` §8.1                                                                                                                                                                                                                                                    | `CELLR_SOMMELIER` has no Production row; `CELLR_FEATURES` names no `sommelier_*` switch                         |
| C2  | **Project-level** variables (_Project → Settings → Environment Variables_, not the team's Shared Environment Variables; F2), Preview, branch = A1: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (Sensitive) = **staging's** values from B7                                                                                                                | filtered on the branch, the three names show "Preview" with the branch named; none of them is a shared variable |
| C3  | Branch-scoped: `OPENAI_API_KEY` (Sensitive) = the A3 key; `AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD` = small amounts (e.g. 1 and 5); `CELLR_SOMMELIER` = the phase's parts (start: `annotate,quantities`, `PRODUCTION_READINESS.md` §3); `CELLR_FEATURES` = empty; `CELLR_ADMIN_USER_IDS` = your staging user id (after D1)                                                                           | the same filter shows these names for the branch only                                                           |
| C4  | Now create the branch from `main` and push it (or ask the agent to, with your go-ahead). The `NEXT_PUBLIC_*` values are compiled in, so the first build of the branch must come **after** C2                                                                                                                                                                                                                 | _Deployments_ shows one Preview for the branch; its "branch URL" is the address for B4                          |
| C5  | Go through every other Preview variable that is **not** overridden for the branch (`vercel env ls preview`): each either has no production meaning (model names, effort) or gets a branch value. At least: `DESIGN_GALLERY` empty; `CELLR_SMART_CELLAR_WRITE_DATABASE` empty or staging's host; `CELLR_ADMIN_USER_IDS` staging's id (C3). Then read F3: the allow-list is not a protection of the deployment | a written list of the remaining Preview names, each marked "harmless" or "overridden"                           |

## D. Prove the isolation (before testers get the URL)

| #   | Step                                                                                                           | Check                                                                                                                                                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Sign in on the branch address with your own (allow-listed) address; create a household                         | **staging** `select count(*) from auth.users;` went up by one; in **production**, the same query (read-only) did not change                                                                                         |
| D2  | Try to sign in with an address that is not on the list                                                         | refused; staging's `auth.users` count did not change                                                                                                                                                                |
| D3  | In the browser's network panel, look at the requests to Supabase                                               | they go to staging's host (compare with staging's _Project Settings → API_), never production's                                                                                                                     |
| D4  | Add two bottles by hand; ask the Sommelier one question (e.g. a serving question)                              | staging `select task, status, count(*) from public.ai_usage group by 1, 2;` shows the call; production's `ai_usage` has no row at that time; the A3 project shows the usage, Production's provider project does not |
| D5  | Check the part is on: the serving question shows the app's facts under the card                                | facts visible; on Production the same question shows none                                                                                                                                                           |
| D6  | Logs: in the branch's runtime logs, filter on `"event":"sommelier_answer"` (after the monitoring PR is merged) | one line per answer, `parts` equals C3's value; no `ai_budget_unguarded` line (if there is one with `unconfigured`, C3's budget variables are missing)                                                              |

Only when D1–D6 hold: send the testers the address and their forms (`ACCEPTANCE_RUN.md` steps 5–8).

## F. Four things that are easy to get wrong (checked against the providers' documentation, 2026-11-30)

**F1. A provider limit only blocks when it is a hard limit.** The provider has monthly spend limits per organisation
and per project; a limit **without** "Enforce a hard limit" only monitors, and spend alerts never stop requests. With
the hard limit on, requests billed to that project fail with `429` (`project_spend_limit_exceeded`). Enforcement is
not instantaneous, so recorded spend can go slightly over. Set it on the **test project only**: an organisation hard
limit would stop Production's traffic too. Check: the project's limits page says the hard limit is enforced. The app
answers a `429` like any model failure (the plain answer, or the fallback where it is on), so reaching the limit is
safe for testers.

**F2. Branch-specific Preview variables override; shared ones cannot.** Vercel: "Any branch-specific variables will
override other preview environment variables with the same name", and a project-level variable always overrides a
team's Shared Environment Variable of the same name. Shared variables **cannot** be branch-specific, so every staging
value of C2–C3 is a **project-level** variable with the branch set. A variable that is not overridden keeps its general
Preview value on this branch too (C5). Changes apply only to new deployments: redeploy the branch after every change.
Check: D3 and D4 prove which database and which key the running deployment uses; the variable list alone does not.

**F3. The allow-list protects sign-up, not the deployment.** Staging's allow-list (B2) decides who can create an
account and sign in; behind sign-in, row-level security keeps households apart. It does **not** hide the Preview: its
address is reachable by anyone who has it, and it appears on public pull requests when the branch has one. Without
signing in, a visitor is sent to the sign-in page (`src/proxy.ts`), and the API routes authenticate every request themselves: no cellar, no Sommelier, no data. What remains public is the sign-in page, static assets and, if it is left on, the design gallery (C5). Hiding the whole deployment needs Vercel's deployment protection: Vercel Authentication (testers would need a
Vercel account, and it applies to every Preview of the project) or Password Protection (Pro plan, a paid add-on per
project; not on Hobby). Decide which you need; without one, the Preview is "sign-in protected", not "protected".
Check: open the branch address in a private window without signing in: no cellar data, no Sommelier.

**F4. The testers' budget and the P8 evaluation budget stay apart.** Two different meters, two different approvals:

|                     | Staging tests (owner, wine professional, users)                   | P8 evaluation (paid runs)                                                        |
| ------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Who calls the model | the staging Preview, with the A3 key                              | the evaluation harness, from where the owner lets it run                         |
| Bounded by          | the A3 project's hard limit (F1) and staging's `AI_BUDGET_*` (C3) | the guard's budget file, `--total-usd 5` (plan §5), and that account's own limit |
| Approved by         | the owner, when setting A4 and C3                                 | the owner's yes in `P8_MEASUREMENT_PLAN.md` §7 (given 2026-11-30, at most $5)    |

The $5 covers the P8 runs only, never the testers. Use a different provider project for each, or at least read them
apart on the provider's usage page per project. Check: after D4, the usage appears under the A3 project only.

## E. Phases and rollback on staging

- **Next phase:** edit `CELLR_SOMMELIER` for the branch (`check,annotate,quantities`, then `…,menu`, optionally
  `…,fallback` for the owner only), redeploy the branch, repeat D5–D6. `check` and `menu` are only shown to testers
  once the paid comparison has been read (`RELEASE_DASHBOARD.md`).
- **Stop everything:** delete the branch-scoped `CELLR_SOMMELIER` and redeploy, or remove the branch's deployment.
  Nothing in production changes either way.
- **Afterwards:** remove the testers from `private.allowed_signups` and the branch-scoped variables; revoke the A3
  key. Staging's kept conversations expire after 7 days by the purge job.

## What this does not cover

Production. Nothing here changes a Production variable, the production database or Production's model key, and no
step activates a part on Production. That is `PRODUCTION_READINESS.md` §4, each phase with the owner's own approval.
