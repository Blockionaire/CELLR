# Preview isolation: only Production touches production

Owner decision, 2026-12-13. It holds for all of CELLR, not for one sprint.

**The rule.** CELLR's production database, and every credential that reaches production data or production spend, is
available to Vercel's **Production** environment only. Every Preview deployment (each pull request gets one) runs on
the **staging** Supabase project with staging's own keys, a separate model key and a small budget. Nobody signs in
with a real cellar on a preview, because a preview has no real cellar to show.

This file says how that is enforced, which variable belongs where, what the owner sets by hand, how the separation is
proved, and how a version is reviewed on a phone. It records no value, address, project reference or observation of a
hosted environment: the repository is public (`CLAUDE.md`). The dataset a reviewer sees on staging, and how it is
seeded and reset, is described in `docs/review-environment/REVIEW-DATASET.md` (it arrives with the dataset's own pull
request).

## 1. Four layers

| #   | Layer                                                                                                                                                                                                                                                      | Where                                                                  | What it stops                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | **The credentials are not there.** Production's database address, keys and model key are defined for the Production environment only; Preview has staging's                                                                                                | Vercel → Project → Environment Variables (§3, set by the owner)        | Everything: code on a branch cannot use a key its deployment was never given         |
| 2   | **The build refuses.** `next.config.ts` calls `assertBuildIsolation`: a build configured with the production database's address needs positive proof that it is a Vercel production deployment. A preview, a custom environment or an unmarked build fails | `apps/web/src/lib/database-isolation.ts`, `apps/web/next.config.ts`    | A variable that is ticked for Preview again by mistake: the deployment is never made |
| 3   | **The server refuses.** `getPublicEnv()`, the one place the address is read, throws on a deployment that says it is not production. Missing markers are not judged here, so production itself can never be taken down by this check                        | `apps/web/src/lib/public-env.ts`                                       | A deployment that got past the build some other way                                  |
| 4   | **The page says where you are.** A hosted database that is not production shows a "Staging" pill on every page. Nothing on production, nothing on the local stack                                                                                          | `apps/web/src/ui/environment-badge.tsx`, `apps/web/src/app/layout.tsx` | A person mistaking a preview for the real app, or the other way round                |

Around them: Vercel Authentication stays on for every Preview (`docs/SETUP.md` §5.5), so a preview is not public.

**What the code cannot do.** Layers 2 and 3 judge the database _address_ the app is configured with
(`PRODUCTION_DATABASE_HOSTS`, a list in code). They cannot see which project a secret key belongs to, and a branch can
delete the check from its own code. Layer 1 is the separation; the rest makes mistakes loud.

**Checked automatically.** Every pull request runs:

- `apps/web/src/lib/database-isolation.test.ts` and `public-env.test.ts`: the rule, case by case;
- `node apps/web/scripts/preview-isolation-check.mjs` (CI job "Format · lint · types · unit tests"): the real
  `next build`, started as a preview, as a custom environment and without markers, each configured with the production
  address, must stop while loading its configuration. No secret, no network.

And every Preview build on Vercel checks itself (layer 2): a red Vercel deployment with "Preview isolation" in its
build log means a Preview variable points at production. Fix the variable; never the check.

## 2. Which database a deployment gets

| Deployment                                            | Database                         | Label     |
| ----------------------------------------------------- | -------------------------------- | --------- |
| Production (a push to `main`)                         | production                       | none      |
| Preview of any branch                                 | staging                          | "Staging" |
| Preview of a branch with its own branch-scoped values | what that branch names (staging) | "Staging" |
| `next dev`, the end-to-end suites, the demo           | the local stack on this machine  | none      |

Staging keeps production's migrations. A branch that adds a migration cannot be reviewed on a preview until that
migration is on staging; it is tested on the local stack and in CI (`docs/MIGRATIONS.md`).

## 3. The variables, one by one

"Production" and "Preview" are Vercel's environments. A variable is entered **per environment**: one entry that is
ticked for both is what this document exists to prevent, for everything in the first table.

### 3.1 Different value per environment (never one shared entry)

| Variable                                       | Production              | Preview                                                                       |
| ---------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                     | the production project  | the staging project                                                           |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`         | production's            | staging's                                                                     |
| `SUPABASE_SERVICE_ROLE_KEY` (Sensitive)        | production's secret key | staging's secret key                                                          |
| `OPENAI_API_KEY` (Sensitive)                   | the production key      | a key of a separate test project at the provider, with an enforced hard limit |
| `AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD` | production's amounts    | small amounts                                                                 |
| `CELLR_ADMIN_USER_IDS`                         | production's user ids   | the reviewers' user ids **in staging** (ids differ per project)               |
| `CELLR_SCAN_BETA_USER_IDS` (when used)         | production's user ids   | staging's, or unset                                                           |

### 3.2 Production only (never defined for Preview)

| Variable                                                                                                                                                                                                                                | Why                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `CELLR_SMART_CELLAR_PRODUCTION_DATABASE`                                                                                                                                                                                                | Authorizes the production release; ignored on a preview, and has no business there                     |
| `CELLR_HEALTH_PING_URL`, `CELLR_HEALTH_READY_TOKEN`, `CELLR_HEALTH_ROUND_SECRET`, `CELLR_HEALTH_GITHUB_TOKEN`, `CELLR_HEALTH_GITHUB_REPO`, `CELLR_HEALTH_VERCEL_TOKEN`, `CELLR_HEALTH_VERCEL_TEAM_ID`, `CELLR_HEALTH_VERCEL_PROJECT_ID` | Health rounds and their tokens observe production; a preview must not ping or read as it               |
| `CRON_SECRET`                                                                                                                                                                                                                           | Vercel runs cron jobs on Production only                                                               |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`                                                                                                                                                                                | Push goes to real people's devices. A preview either has none or a key pair of its own                 |
| Any credential of the Privacy Recovery Ledger (cloud access keys, bucket names)                                                                                                                                                         | Write-once evidence about real people. Never for Preview; a rehearsal uses its own account or the stub |

### 3.3 Preview only

| Variable                            | Value                                                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `DESIGN_GALLERY`                    | `1` (the galleries open on a preview; on Production they open nothing whatever is set)                                 |
| `CELLR_SMART_CELLAR_WRITE_DATABASE` | the exact host of the staging project, so layouts can be saved there (`apps/web/src/lib/smart-cellar-write-target.ts`) |

### 3.4 The same in both, so a preview shows what production shows

Feature switches and tuning carry no secret and reach no data. Give Preview **production's current values**, and change
both together when a feature is released, or a review judges an app that production does not serve:

`CELLR_FEATURES`, `CELLR_SOMMELIER`, `CELLR_SMART_CELLAR`, `CELLR_SMART_CELLAR_3D`, `CELLR_SMART_CELLAR_BUILDER`,
`CELLR_SMART_CELLAR_PLACEMENT`, `CELLR_SMART_CELLAR_ADVICE`, `CELLR_BULK_SCAN`, `CELLR_BULK_SCAN_INTRO_BATCHES`,
`CELLR_SCAN_BETA`, `CELLR_SCAN_ALLOWANCE_FREE`, `CELLR_SCAN_ALLOWANCE_PREMIUM`, `CELLR_COMMUNITY_WEIGHT`,
`CELLR_EXTERNAL_WEIGHT_CAP`, `AI_MODEL_VISION`, `AI_MODEL_CHAT`, `AI_MODEL_ADVICE`, `AI_REASONING_EFFORT`.

A feature that is being _tried_ before release gets its switch on one branch only (a branch-scoped Preview value), as
`docs/sprints/sommelier-3-mega/STAGING_PREVIEW.md` does. Branch-scoped values override the general Preview value.

### 3.5 Never on Vercel

`AI_BASE_URL` and `CELLR_DEMO_ORIGINS` belong to the local stack and the local demo. `VERCEL`, `VERCEL_ENV` and
`VERCEL_TARGET_ENV` are set by Vercel itself ("Automatically expose System Environment Variables" must stay on: the
gates and layer 2 read them); `NODE_ENV` is set by Next.

### 3.6 A new variable

Before adding one, decide which table it belongs to and add it there in the same pull request. A credential is
entered per environment, marked Sensitive, and never ticked for Production and Preview together. If it reaches
production data, production spend or real people, it belongs in §3.2 or gets a staging counterpart in §3.1.

## 4. What the owner sets by hand (once)

The agent changes no hosted setting and never sees a secret. Values go from the provider's dashboard straight into
Vercel, never into a chat, a file or a log. Changes apply to **new** deployments only.

| #   | Step                                                                                                                                                                                                              | Check                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | Read-only first: list the variables per environment (names only; never `vercel env pull`)                                                                                                                         | You know which entries are ticked for Production and Preview together             |
| 2   | For every such shared entry of §3.1: edit it and untick **Preview**. The value and Production are untouched. If Vercel asks for the value of a Sensitive entry again, have it at hand before you start, or cancel | The entry shows Production only. Production keeps running: nothing was redeployed |
| 3   | Add the Preview entries of §3.1 with staging's values (Supabase → the **staging** project → Project Settings → API Keys). Where a Preview-only entry already exists, replace its value                            | Each §3.1 name has one Production entry and one Preview entry                     |
| 4   | Add §3.3 and the Preview copies of §3.4                                                                                                                                                                           | The Preview list has every §3.4 name that Production has                          |
| 5   | Leave branch-scoped entries of existing staging branches as they are                                                                                                                                              | Those branches keep their own values                                              |
| 6   | Project → Settings → Git: **Git Fork Protection on**. The repository is public; a pull request from a fork must not get a deployment with any key without your authorization                                      | The setting reads "enabled"                                                       |
| 7   | Staging's sign-up allow-list holds the reviewers only (`private.allowed_signups`), and its Auth providers are e-mail only                                                                                         | `STAGING_PREVIEW.md` B2 and B3                                                    |
| 8   | Prove it: §5                                                                                                                                                                                                      | —                                                                                 |
| 9   | Then, not before: the deployments and credentials of §6                                                                                                                                                           | —                                                                                 |

Between step 2 and step 3 a new Preview build fails ("Missing or invalid environment variables"). That is the safe
direction; nothing in production changes at any step.

## 5. Proving the separation

Once after §4, and again whenever a §3.1 variable was touched.

| #   | Check                                                                  | Expected                                                                                                          |
| --- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | The variable list, per environment (names and environments only)       | No §3.1 or §3.2 credential is ticked for Preview with a production value; §3.2 names have no Preview entry        |
| 2   | Push any commit to a pull request and open its new Preview             | The build is green and every page shows the "Staging" pill                                                        |
| 3   | Sign in on that Preview with an allow-listed staging address           | Staging's `select count(*) from auth.users` or sign-in time changes; production's does not                        |
| 4   | In the browser's network panel on the Preview                          | Requests to Supabase, where there are any (pictures), go to the staging project's host; none goes to production's |
| 5   | Add a bottle on the Preview                                            | The row is in staging; production has no new row at that time                                                     |
| 6   | The CI step "Only a production build may have the production database" | Green on the pull request                                                                                         |
| 7   | Production itself, after the next release                              | No pill; sign-in and the cellar work as before                                                                    |

Checks 3 and 5 are read-only counts on production; nobody writes there to prove anything.

## 6. After the switch: old deployments and old credentials

A deployment keeps the variables it was built with. Changing the Preview variables does not change deployments that
already exist.

- **Deployments.** Every Preview deployment made before §4 that ran on production values is deleted, or left to the
  project's retention policy if that removes it soon. Production deployments stay (they are the rollback points), and
  so do the previews of branches that already had staging values. Deleting is the owner's decision, per the hard rules.
- **Credentials.** A key that was defined for Preview has been readable by the build and the server of every branch.
  If Preview used a production key of its own, revoke that key at the provider: nothing in Production uses it. If it
  was the same key as Production's, rotate at a calm moment: create the new key, enter it for Production, redeploy,
  check sign-in and one AI feature, then revoke the old one. Whether and when is the owner's decision; no rotation
  happens without it.

## 7. Reviewing a version, on a desk or on a phone

Every pull request's Preview is a staging preview, so any of them can be reviewed. For a fixed address that always
shows the version the owner asked to see:

1. The branch **`staging/review`** is a pointer, never worked on. It is moved to the commit to be reviewed
   (`git push origin <commit>:refs/heads/staging/review`, with the owner's go-ahead; moving it sideways needs a forced
   push of that one branch). It has no variables of its own. `staging/sommelier` belongs to other acceptance work and
   is not touched.
2. Vercel builds it and serves it at that branch's stable address ("branch URL" on the deployment's page). The
   address stays the same every time the branch moves. It is not recorded in this repository.
3. On the phone: open the address in Safari, pass Vercel Authentication once with your own Vercel account, sign in to
   CELLR with your staging address, check for the "Staging" pill. Scenarios and resetting them:
   `REVIEW-DATASET.md` in this folder.
4. For the home-screen app: Share → Add to Home Screen from that address. Whether the installed app stays signed in
   behind Vercel Authentication is checked on the device and recorded with the review; production's protection is
   never loosened to make it work.

A review on staging does not show your own cellar or production's speed, and it shows production's features only as
far as §3.4 is kept.

## 8. Other work in flight

- A branch that does not yet contain this change still gets staging through layer 1; it only lacks the pill and the
  checks until it merges `main`.
- Work that validates against a hosted project of its own (a temporary validation project, a restore rehearsal) uses
  that project's values on its own branch, branch-scoped, and is not affected.
- Tools that talk to staging directly (`scripts/catalog-tools`, the manual staging workflow) have their own guard
  (`staging-guard.ts`, `approved-targets.json`) and are unchanged.
