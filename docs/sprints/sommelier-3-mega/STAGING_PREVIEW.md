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

| #   | What                                                                                                       | Check                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A1  | One branch name for the test Preview, e.g. `staging/sommelier`, made later from `main` with P3–P7 on it    | written down; it is not `main` and not a `claude/*` branch                               |
| A2  | The testers' e-mail addresses (you, the wine professional, 3–5 users)                                      | a list; it stays out of the repository                                                   |
| A3  | A **separate project at the model provider** for this test, with its own API key                           | the provider's dashboard shows a project that is not the one Production's key belongs to |
| A4  | That project's **monthly limit that blocks** requests when reached (not only an alert), e.g. a few dollars | the limits page says requests are refused at the limit; note the amount                  |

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

| #   | Step                                                                                                                                                                                                                                                                                                                               | Check                                                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| C1  | Read-only first: `vercel env ls production` and `vercel env ls preview` (names only; never `vercel env pull`), and fill in `PRODUCTION_READINESS.md` §8.1                                                                                                                                                                          | `CELLR_SOMMELIER` has no Production row; `CELLR_FEATURES` names no `sommelier_*` switch     |
| C2  | Branch-scoped: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (Sensitive) = **staging's** values from B7                                                                                                                                                                          | in _Environment Variables_, filtered on the branch, the three names show "Preview (branch)" |
| C3  | Branch-scoped: `OPENAI_API_KEY` (Sensitive) = the A3 key; `AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD` = small amounts (e.g. 1 and 5); `CELLR_SOMMELIER` = the phase's parts (start: `annotate,quantities`, `PRODUCTION_READINESS.md` §3); `CELLR_FEATURES` = empty; `CELLR_ADMIN_USER_IDS` = your staging user id (after D1) | the same filter shows these names for the branch only                                       |
| C4  | Now create the branch from `main` and push it (or ask the agent to, with your go-ahead). The `NEXT_PUBLIC_*` values are compiled in, so the first build of the branch must come **after** C2                                                                                                                                       | _Deployments_ shows one Preview for the branch; its "branch URL" is the address for B4      |
| C5  | Deployment protection: keep testers' access limited. With Vercel Authentication off (`docs/SETUP.md`), the B2 allow-list is the gate; if your plan offers password protection or shareable links for Preview, use them for this branch                                                                                             | an address not on the list cannot sign in (D2)                                              |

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
