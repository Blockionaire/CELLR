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

| #   | Layer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Where                                                                                                        | What it stops                                                                                                                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **The credentials are not there.** Production's database address, keys and model key are defined for the Production environment only; Preview has staging's                                                                                                                                                                                                                                                                                                                                                     | Vercel → Project → Environment Variables (§3, set by the owner)                                              | Everything: code on a branch cannot use a key its deployment was never given                                                                              |
| 2   | **The build refuses.** `next.config.ts` calls `assertConfigIsolation` with its phase. The development server never gets the production address, whatever its markers say. Every other build needs positive proof of a Vercel production build (the markers and the deployment's own identity) for any database but the local stack or an approved staging project: a preview, a custom environment or an unmarked build with production's address, an address no list approves or one that cannot be read fails | `apps/web/src/lib/database-isolation.ts`, `apps/web/next.config.ts`, `apps/web/src/lib/staging-databases.ts` | A variable that is ticked for Preview again by mistake, or production reached under another name (a custom domain, a proxy): the deployment is never made |
| 3   | **The server refuses.** `getPublicEnv()`, the one place the address is read, throws on a deployment that says it is not production and has production's address or one that cannot be read. Missing markers are not judged here, so production itself can never be taken down by this check                                                                                                                                                                                                                     | `apps/web/src/lib/public-env.ts`                                                                             | A deployment that got past the build some other way                                                                                                       |
| 4   | **The page says where you are.** An approved staging project shows a "Staging" pill on every page. Only that positive match: nothing on production, on the local stack, or on a database the app cannot name                                                                                                                                                                                                                                                                                                    | `apps/web/src/ui/environment-badge.tsx`, `apps/web/src/app/layout.tsx`                                       | A person mistaking a preview for the real app, or the other way round                                                                                     |

Around them: Vercel Authentication stays on for every Preview (`docs/SETUP.md` §5.5), so a preview is not public.

**What the code cannot do.** Layers 2 and 3 judge the database _address_ the app is configured with
(`PRODUCTION_DATABASE_HOSTS` and the approved staging projects, both lists in the repository). They cannot see which
project a secret key belongs to, and a branch can delete the check from its own code. Layer 1 is the separation; the
rest makes mistakes loud.

**Why an allow-list.** Production's address can only be refused in the spellings someone listed, and the same project
answers under other names too (a custom domain, a proxy). So outside a proven production build the question is not "is
this production?" but "is this a database known _not_ to be production?": a loopback address (the local stack) or an
approved staging project. The approved staging projects are the ones in `scripts/catalog-tools/approved-targets.json`,
the reviewed list the catalogue tools already use (`apps/web/src/lib/staging-databases.ts` turns each project ref
into its API host; production can never be on that list, a test enforces it). Approving another hosted project for
previews is a change to that file in a reviewed pull request, never a variable.

**One reading of the address.** Every judgement and the Supabase clients read the address through one function
(`databaseAddressIn`, `apps/web/src/lib/smart-cellar-write-target.ts`): invisible characters at either end (spaces of
every kind, line breaks, a byte order mark, zero-width characters, direction marks) are removed, and the clients are
created with exactly the address that was judged. The environment schema trims such characters by itself; read any
other way, production's address behind one would be judged "no address" and then served as production. An address that
is set but still cannot be read (credentials in it, not an http(s) URL) is "unreadable" and refused outside
production; only an absent or blank one is "no address".

### 1.1 Why the build is strict and the server is not

The two checks refuse at different prices, and each is as strict as its price allows.

- **At build (layer 2), strict.** A refusal costs one failed deployment. Whatever was live before stays live, and the
  red build says why. So any database but the local stack or an approved staging project needs _positive proof_ of a
  Vercel production build, and anything short of it is refused: a preview, a custom environment, half a marker, no
  marker, or production's markers without the deployment's own identity (`VERCEL_DEPLOYMENT_ID` or `VERCEL_URL`,
  which Vercel sets on the deployment it builds and a pulled file does not carry). The same holds for `next start`,
  which loads the same configuration.
- **While serving (layer 3), only what declares itself non-production**, and only for production's address or one
  that cannot be read. A refusal here costs every request of the deployment it happens on. If this check also
  demanded positive proof, production itself would go dark for everyone the moment a marker were absent where the
  code runs, and the only cure would be a rollback. The strict version would buy nothing in return: a deployment runs
  with the variables it was built with, the build already demanded the proof, and a deployment that declares itself a
  preview is refused in both places.

What layer 3 therefore does not catch: a server started **outside Vercel**, with no markers at all, that was built
against another database and is then handed the production address and key without loading `next.config.ts` again
(`next start` does load it, and meets layer 2; a server that only serves a finished build need not). That needs a
person who holds production's secret key on that machine. Layer 1 and §1.2 are what prevent it; a check in the
app cannot, because whoever holds the key does not need the app.

### 1.2 Development machines

There is **no exception for `next dev`**, and no marker makes one. `next.config.ts` knows its phase: the development
server is refused the production address whatever `VERCEL` and `VERCEL_ENV` say. That matters because Next loads the
`.env*` files before its configuration, and a file pulled from Vercel's Production environment carries production's
markers; on a development machine they prove nothing. A local `next build` or `next start` with such a file is refused
too: it has the markers but not the identity of a deployment Vercel built. Development runs on the local stack
(`docs/SETUP.md` §7: no Docker, no account), and a hosted check runs on staging. `next dev` may also use a project of
your own; a local `next build` or `next start` accepts only the local stack or an approved staging project.

What keeps production's credentials off a development machine in the first place:

| Measure                                                                                                                                                                                                 | Where                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Production's secret keys are entered as **Sensitive**: Vercel does not show or return a Sensitive value again, in the dashboard or through its API (which is what `vercel env pull` uses)               | Vercel, set by the owner (§3.1, §3.6)    |
| Vercel's **Development** environment (what `vercel env pull` and `vercel dev` read by default) holds no CELLR variable. Nobody runs `vercel env pull --environment=production`                          | Vercel, checked in §5 (check 8); a habit |
| `next dev` refuses the production address whatever its markers say; `next build` and `next start` without proof of a Vercel production build accept only the local stack or an approved staging project | layer 2                                  |
| The local stack needs no hosted key at all; `.env.example` says so                                                                                                                                      | `scripts/local-stack/`, `.env.example`   |
| `.env*.local` is not committed, and every pull request is scanned for secrets                                                                                                                           | `.gitignore`, CI job "Secret scan"       |
| Tools that reach a hosted database directly refuse anything but the approved staging target                                                                                                             | `scripts/catalog-tools/staging-guard.ts` |
| An agent working on this repository is never given a production value: the owner enters values in the provider's dashboards himself                                                                     | `CLAUDE.md`, §4                          |

None of this stops a person who copies production's key out of the provider's own dashboard by hand. That is why the
number of places the key exists is kept at two: the provider and Vercel's Production environment.

**Checked automatically.** Every pull request runs:

- `apps/web/src/lib/database-isolation.test.ts`, `database-address-normalisation.test.ts`,
  `next-config-isolation.test.ts`, `public-env.test.ts` and `apps/web/src/lib/staging-databases.test.ts`: the rule,
  case by case, that the clients get exactly the address that was judged, and that `next.config.ts` passes its phase;
- `node apps/web/scripts/preview-isolation-check.mjs` (CI job "Format · lint · types · unit tests"): the real
  `next build`, started as a preview, as a custom environment, without markers and with the markers of a file pulled
  from Production, and `next dev` with and without those markers, each configured with the production address;
  production's address behind invisible characters, on a preview and on `next dev`; a preview with an address no list
  approves; and a preview with credentials in production's address. Each must stop while loading its configuration
  with the expected reason, and print no production host. No secret, no network.

And every Preview build on Vercel checks itself (layer 2): a red Vercel deployment with "Preview isolation" in its
build log means a Preview variable points at production, or at a database nobody approved. Fix the variable; never
the check.

## 2. Which database a deployment gets

| Deployment                                                                                                                                       | Database                         | Label     |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | --------- |
| Production (a push to `main`)                                                                                                                    | production                       | none      |
| Preview of any branch                                                                                                                            | staging                          | "Staging" |
| Preview of a branch with its own branch-scoped values                                                                                            | what that branch names (staging) | "Staging" |
| `cellr-staging`, the second Vercel project: its Production target, from `main` (§9)                                                              | staging                          | "Staging" |
| `next dev`, the end-to-end suites, the demo                                                                                                      | the local stack on this machine  | none      |
| `next dev` on a project of your own                                                                                                              | that project                     | none      |
| `next dev` or a build given the production address                                                                                               | none: refused (§1.2)             | —         |
| A preview or a local build given any other hosted address (a project nobody approved, production under another name), or one that cannot be read | none: refused (§1)               | —         |

Staging keeps production's migrations. A branch that adds a migration cannot be reviewed on a preview until that
migration is on staging; it is tested on the local stack and in CI (`docs/MIGRATIONS.md`).

## 3. The variables, one by one

"Production" and "Preview" are Vercel's environments. A variable is entered **per environment**: one entry that is
ticked for both is what this document exists to prevent, for everything in the first table.

### 3.1 Different value per environment (never one shared entry)

| Variable                                                                                               | Production                       | Preview                                                                                                   |
| ------------------------------------------------------------------------------------------------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                                                                             | the production project           | the staging project                                                                                       |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                                                                 | production's                     | staging's                                                                                                 |
| `SUPABASE_SERVICE_ROLE_KEY` (Sensitive)                                                                | production's secret key          | staging's secret key                                                                                      |
| `OPENAI_API_KEY` (Sensitive)                                                                           | the production key               | a key of a separate test project at the provider, with an enforced hard limit                             |
| `AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD`                                                         | production's amounts             | small amounts                                                                                             |
| `AI_BUDGET_PERSON_DAILY_USD`, `AI_BUDGET_PERSON_MONTHLY_USD`, `AI_BUDGET_PERSON_START_USD` (when used) | production's amounts             | small amounts, or unset                                                                                   |
| `AI_PRICES_HOUSEHOLD_MONTHLY_USD` (when used)                                                          | production's amount              | a small amount, or unset (then the button is not there)                                                   |
| `CELLR_ADMIN_USER_IDS`                                                                                 | production's user ids            | the reviewers' user ids **in staging** (ids differ per project)                                           |
| `CELLR_SCAN_BETA_USER_IDS` (when used)                                                                 | production's user ids            | staging's, or unset                                                                                       |
| `CELLR_TURNSTILE_SITE_KEY` (when used; not secret)                                                     | the production widget's site key | the staging widget's, or unset. The secret key is in Supabase, never in Vercel (`docs/OPEN-SIGNUP.md` §6) |

### 3.2 Production only (never defined for Preview)

| Variable                                                                                                                                                                                                                                | Why                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CELLR_SMART_CELLAR_PRODUCTION_DATABASE`                                                                                                                                                                                                | Authorizes the production release; ignored on a preview, and has no business there                                                                                                                                                                                                                                 |
| `CELLR_HEALTH_PING_URL`, `CELLR_HEALTH_READY_TOKEN`, `CELLR_HEALTH_ROUND_SECRET`, `CELLR_HEALTH_GITHUB_TOKEN`, `CELLR_HEALTH_GITHUB_REPO`, `CELLR_HEALTH_VERCEL_TOKEN`, `CELLR_HEALTH_VERCEL_TEAM_ID`, `CELLR_HEALTH_VERCEL_PROJECT_ID` | Health rounds and their tokens observe production; a preview must not ping or read as it                                                                                                                                                                                                                           |
| `CRON_SECRET`                                                                                                                                                                                                                           | Vercel runs cron jobs on Production only                                                                                                                                                                                                                                                                           |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`                                                                                                                                                                                | Push goes to real people's devices. A preview either has none or a key pair of its own                                                                                                                                                                                                                             |
| `CELLR_SITE_URL`, `CELLR_PUBLIC_INDEXING`, `CELLR_APP_STORE_URL`, `CELLR_SIGNUP_TEXTS`                                                                                                                                                  | The public website's address, its search engine switch and the App Store link (docs/PUBLIC-WEBSITE.md), and what its texts say about creating an account (docs/OPEN-SIGNUP.md; words only, never access). Not secret; a preview and `cellr-staging` do without, and the switch opens nothing there whatever is set |
| Any credential of the Privacy Recovery Ledger (cloud access keys, bucket names)                                                                                                                                                         | Write-once evidence about real people. Never for Preview; a rehearsal uses its own account or the stub                                                                                                                                                                                                             |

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

Who runs CELLR, as the public privacy, terms and support pages name them, is no secret either and is the same in both:
`CELLR_LEGAL_NAME` and `CELLR_CONTACT_EMAIL` (required: without either the pages say they are a draft and are not
indexed), and the optional `CELLR_LEGAL_REGISTRATION` (left out of the pages when unset).
A preview without them shows the draft pages, which is harmless.

A feature that is being _tried_ before release gets its switch on one branch only (a branch-scoped Preview value), as
`docs/sprints/sommelier-3-mega/STAGING_PREVIEW.md` does. Branch-scoped values override the general Preview value.

### 3.5 Never on Vercel

`AI_BASE_URL` and `CELLR_DEMO_ORIGINS` belong to the local stack and the local demo. `VERCEL`, `VERCEL_ENV`,
`VERCEL_TARGET_ENV`, `VERCEL_URL` and `VERCEL_DEPLOYMENT_ID` are set by Vercel itself ("Automatically expose System
Environment Variables" must stay on: the gates and layer 2 read them); `NODE_ENV` is set by Next. Switched off, that
setting fails closed: the next Production build is refused as unmarked, and the deployment that was live stays live
until the setting is back.

### 3.6 A new variable

Before adding one, decide which table it belongs to and add it there in the same pull request. A credential is
entered per environment, marked Sensitive, and never ticked for Production and Preview together. If it reaches
production data, production spend or real people, it belongs in §3.2 or gets a staging counterpart in §3.1.

### 3.7 Spending on a preview has two limits, and only one of them is a guarantee

| Limit                                          | What it does                                                                                                                                                                                                                                                   | What it does not do                                                                                          |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD` | Before a model call, its (deliberately high) estimate is held against the day and the month in the database; a call that would cross a limit is not made (`server/ai/budget.ts`, `server/privileged/ai-budget.ts`)                                             | It is an estimate, and the five long-standing tasks go ahead when the budget is unset or cannot be checked   |
| A **hard** spend limit at the model provider   | The provider refuses requests of the test project (or of the Preview key) once its spend reaches the limit. It is set on the provider's side, on a project that is separate from production's, so staging's spend is billed and capped apart from production's | It is an alert only until "enforce a hard limit" is switched on, and recorded spend can end slightly over it |

Both are set for Preview. The provider's hard limit is the guarantee; the application budget is the first, finer line.

### 3.8 The promo website is not on Vercel

`apps/site` runs on Cloudflare as two Workers with a database each ([WEBSITE.md](../WEBSITE.md)). It never gets a variable of the
web app, and the web app none of these.

| Variable                                                                                                                    | Production                                                             | Preview                                       |
| --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------- |
| `SITE_URL`, `MAIL_FROM`                                                                                                     | the site's own address and sender                                      | the preview's, or unset                       |
| `RESEND_API_KEY` (secret)                                                                                                   | a key that may only send                                               | a key of its own, or unset (no e-mails)       |
| `PREVIEW_PASSWORD` (secret)                                                                                                 | a password of its own, while the door is closed; unset, nobody gets in | the preview's password; unset, nobody gets in |
| `ADMIN_PASSWORD` (secret)                                                                                                   | a password of its own for the signups page; unset, nobody gets in      | another password; unset, nobody gets in       |
| `CELLR_SITE_URL`, `CELLR_LEGAL_NAME`, `CELLR_CONTACT_EMAIL`, `CELLR_LEGAL_REGISTRATION`, `CELLR_LABELS` (build; not secret) | the owner's values                                                     | unset, or a trial value                       |

## 4. What the owner sets by hand (once)

The agent changes no hosted setting and never sees a secret. Values go from the provider's dashboard straight into
Vercel, never into a chat, a file or a log. Changes apply to **new** deployments only.

| #   | Step                                                                                                                                                                                                              | Check                                                                                           |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | Read-only first: list the variables per environment (names only; never `vercel env pull`). The **Development** environment holds none of them                                                                     | You know which entries are ticked for Production and Preview together, and Development is empty |
| 2   | For every such shared entry of §3.1: edit it and untick **Preview**. The value and Production are untouched. If Vercel asks for the value of a Sensitive entry again, have it at hand before you start, or cancel | The entry shows Production only. Production keeps running: nothing was redeployed               |
| 3   | Add the Preview entries of §3.1 with staging's values (Supabase → the **staging** project → Project Settings → API Keys). Where a Preview-only entry already exists, replace its value                            | Each §3.1 name has one Production entry and one Preview entry                                   |
| 3a  | At the model provider: the test project (or the Preview key) has a spend limit **with "enforce a hard limit" on**; without that switch the limit only sends an alert (§3.7)                                       | The provider shows the limit as enforced                                                        |
| 4   | Add §3.3 and the Preview copies of §3.4                                                                                                                                                                           | The Preview list has every §3.4 name that Production has                                        |
| 5   | Leave branch-scoped entries of existing staging branches as they are                                                                                                                                              | Those branches keep their own values                                                            |
| 6   | Project → Settings → Git: **Git Fork Protection on**. The repository is public; a pull request from a fork must not get a deployment with any key without your authorization                                      | The setting reads "enabled"                                                                     |
| 7   | Staging's sign-up allow-list holds the reviewers only (`private.allowed_signups`), and its Auth providers are e-mail only                                                                                         | `STAGING_PREVIEW.md` B2 and B3                                                                  |
| 8   | Prove it: §5                                                                                                                                                                                                      | —                                                                                               |
| 9   | Then, not before: the deployments and credentials of §6                                                                                                                                                           | —                                                                                               |

Between step 2 and step 3 a new Preview build fails ("Missing or invalid environment variables"). That is the safe
direction; nothing in production changes at any step.

## 5. Proving the separation

Once after §4, and again whenever a §3.1 variable was touched.

| #   | Check                                                                                                                  | Expected                                                                                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The variable list, per environment (names and environments only)                                                       | No §3.1 or §3.2 credential is ticked for Preview with a production value; §3.2 names have no Preview entry                                                  |
| 2   | Push any commit to a pull request and open its new Preview                                                             | The build is green and every page shows the "Staging" pill. A red build refused as "unapproved" means Preview's address is not the approved staging project |
| 3   | Sign in on that Preview with an allow-listed staging address                                                           | Staging's `select count(*) from auth.users` or sign-in time changes; production's does not                                                                  |
| 4   | In the browser's network panel on the Preview                                                                          | Requests to Supabase, where there are any (pictures), go to the staging project's host; none goes to production's                                           |
| 5   | Add a bottle on the Preview                                                                                            | The row is in staging; production has no new row at that time                                                                                               |
| 6   | The CI step "Only a production build may have the production database"                                                 | Green on the pull request                                                                                                                                   |
| 7   | Production itself, after the next release                                                                              | No pill; sign-in and the cellar work as before. A pill on production would mean Production is configured with the staging project                           |
| 8   | The Development environment's variable list, and the Sensitive mark on production's secret keys (names and marks only) | Development holds no CELLR variable; production's secret keys are Sensitive                                                                                 |
| 9   | The build log of the new Preview and of the next Production build                                                      | Neither was refused as "unmarked": Vercel's system variables reach the build                                                                                |
| 10  | A model call on the Preview (one label scan), then the provider's usage page                                           | The usage is on the test project, not on production's; the application budget counted it in staging                                                         |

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
- **Which kind of database key it is decides what a rotation costs.**

  | Kind                                                    | How it is replaced                                                                                                         | What users notice                                                        |
  | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
  | Secret key (`sb_secret_…`), what `.env.example` expects | Create a second key, enter it, redeploy, check, then delete the old one. Each key is named and deleted on its own          | Nothing. Deleting a key cannot be undone                                 |
  | Publishable key (`sb_publishable_…`)                    | Public by design; no rotation follows from a preview having had it                                                         | —                                                                        |
  | Legacy `service_role` and `anon` keys (long-lived JWTs) | They change only together, by rotating the project's JWT secret. Prefer: make sure nothing uses them, then deactivate them | A JWT-secret rotation signs every user out at once and can mean downtime |

  So first establish which kind each environment actually used, and whether the legacy keys are still active on the
  project although nothing needs them. A legacy key that was never given to a preview but is still active is a
  separate, standing exposure; deactivating it is its own decision.

- **What a log can and cannot show.** A preview that used production's keys looks like production in the provider's
  logs: same key, same platform. Logs are kept for days, not for the weeks a preview may have existed. Finding nothing
  is therefore not proof that nothing happened; it is recorded as "no indication found in what was still available".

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
  that project's values on its own branch, branch-scoped. Its preview builds only once that project's ref is in
  `scripts/catalog-tools/approved-targets.json` (a reviewed pull request); until then it is refused as "unapproved",
  which is the safe direction. Approving a ref there does not by itself let the catalogue tools write to it: they also
  ask the database whether it is that staging project. Or the work runs with `next dev` against that project.
- Tools that talk to staging directly (`scripts/catalog-tools`, the manual staging workflow) have their own guard
  (`staging-guard.ts`, `approved-targets.json`) and are unchanged. The app reads the same list
  (`apps/web/src/lib/staging-databases.ts`).

## 9. The fixed staging deployment for the native app (`cellr-staging`)

Vercel Authentication guards every preview URL, so the native app (`apps/mobile-expo`) cannot call one. The one fixed
staging API it can call is a second Vercel project, `cellr-staging`: the same repository, root `apps/web`, building
`main` only, with preview deployments switched off (`docs/TOOLS.md`; free on Hobby). Its URL is never written in this
repository; the native app's own `.env.local` holds it (`apps/mobile-expo/README.md`).

Its deployments are Vercel **Production** deployments (VERCEL_ENV and VERCEL_TARGET_ENV `production`) connected to the
staging project. The app recognises exactly that combination as the **staging deployment**
(`apps/web/src/lib/staging-deployment.ts`): production's markers, and a database address that is an approved staging
project (`approved-targets.json`, read through `lib/staging-databases.ts`) and not production's. Anything else on
production's markers is production, as before. What follows from it:

| Place                                                                         | On the staging deployment                                                                                                                                                                  |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Smart Cellar API, 3D renderer, Rack Builder, placement, advice                | As on a preview: each opens with its own setting; writes need `CELLR_SMART_CELLAR=write` and `CELLR_SMART_CELLAR_WRITE_DATABASE` naming the staging host (the database check is unchanged) |
| The Smart Cellar production release                                           | Never: `CELLR_SMART_CELLAR_PRODUCTION_DATABASE` opens only for production's own database                                                                                                   |
| Design galleries (`/design`, `/design/cellar-3d`, `/design/prototypes`)       | Closed, as on production: unlike a preview the address is not behind Vercel Authentication, and the native app needs no gallery                                                            |
| `CELLR_DEMO_ORIGINS`                                                          | Ignored, as on production                                                                                                                                                                  |
| Preview isolation (layers 2 and 3)                                            | Unchanged: a production build may be given any database, and the staging address is an approved one either way. The "Staging" pill shows                                                   |
| Feature switches, AI budgets, scan allowances, admin list, Sommelier, weights | No environment branch: whatever the project's variables say                                                                                                                                |

Its variables are the **Preview** ones: §3.1's Preview column (staging's address and keys, the test model key with
its hard limit, small AI budgets, staging's admin ids), §3.3's `CELLR_SMART_CELLAR_WRITE_DATABASE` (`DESIGN_GALLERY`
opens nothing there), and §3.4 as on Preview. **Nothing of §3.2**: no `CELLR_SMART_CELLAR_PRODUCTION_DATABASE`, no
`CELLR_HEALTH_*`, no production push keys, no ledger credentials.

Its crons: Vercel runs the cron in `apps/web/vercel.json` (`/api/cron/drink-reminders`, daily) on this project's
production deployments too, against staging. Without `CRON_SECRET` on the project the call is answered 503 ("not set
up"), once a day, with no log line and nothing done. That is the intended state. To test reminders on staging, give
the project a `CRON_SECRET` and a VAPID key pair of its own, never production's. The health round
(`/api/cron/health`) is called by the external heartbeat, not by Vercel; without `CELLR_HEALTH_ROUND_SECRET` and
`CRON_SECRET` it answers 503 `not_configured`, and without `CELLR_HEALTH_READY_TOKEN` `/api/health/ready` answers 404,
both without a log line.

Auth e-mails and their links come from the staging Supabase project's own settings (Site URL, redirect allow-list):
hosted configuration, not checked here.
