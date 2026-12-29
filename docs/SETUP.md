# Setting up CELLR (Supabase + Vercel)

This is the one-time setup that only you can do, because it involves your accounts and your secrets.
It takes about an hour the first time. Nothing here needs to be sent to anyone: **keys go into Vercel and your
password manager, never into chat, issues or the repository.**

You need free accounts at: **Supabase**, **Vercel**, and an email sender (**Resend** is suggested below).
You do **not** need an OpenAI key yet (that's Phase 2).

---

## 1. Create the Supabase project

_Supabase → New project_

| Field                               | Value                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------ |
| Name                                | `cellr`                                                                                    |
| Region                              | **Central EU (Frankfurt)** — closest to the Netherlands; the region can't be changed later |
| Database password                   | generate one, store it in your password manager                                            |
| **Enable Data API**                 | ✅ on (the app talks to the database through it)                                           |
| **Automatically expose new tables** | ❌ **off** — CELLR grants access explicitly, table by table                                |
| **Enable automatic RLS**            | ✅ on — a safety net: any future table is locked until a policy opens it                   |

> Why the two switches matter: with "automatically expose" on, every new table would be readable by
> anonymous visitors until someone remembers to lock it. The migrations are written to be safe either way
> (a test proves it), but turning it off removes the foot-gun.

## 2. Create the database

The database is built and changed only by the migrations in `supabase/migrations/`, applied with the Supabase CLI,
which also records what it applied. **`docs/MIGRATIONS.md` is the one procedure**: rules, deployment, checks and
recovery.

- **A new, empty project:** `docs/MIGRATIONS.md` §6. In short: `supabase link`, check with `db push --dry-run`,
  then `db push --include-seed`.
- **A project whose tables already exist** (for example, built by pasting files into the SQL Editor, as the
  production project was up to 0036): do **not** run `db push` there. It would try to run every migration again.
  Follow `docs/MIGRATIONS.md` §5. Production itself has a checked history since 2026-11-17 and holds all migrations
  since 2026-11-18: it takes new migrations through §2 only (§4, its bootstrap, is done and never runs again).

Do not paste migrations into the SQL Editor: nothing would record that they ran, and a later `db push` would run
them again.

### Updating the database later

New features sometimes need one more database step, which arrives as a new numbered file in
`supabase/migrations/`. Apply it with the deployment workflow in `docs/MIGRATIONS.md` §2, before the app that needs
it. Nothing breaks while you wait: the app notices a missing step and simply leaves that feature switched off.

What some of the steps switch on:

| File                                            | What it switches on                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `20261012000008_tastings.sql`                   | Ratings: stars, words and a note after you open a bottle ("How was it?")                       |
| `20261012000009_wishlist.sql`                   | The wishlist: wines you would like to buy, shared with your household                          |
| `20261013000010_tighten_photo_bucket.sql`       | Photo storage accepts only the sanitised JPEGs the app itself makes                            |
| `20261014000011_bottle_extras_and_insights.sql` | Where a bottle came from (bought / gift), a day to keep it for, and the AI wine profile        |
| `20261015000012_merge_wines.sql`                | Merging a wine that was entered twice                                                          |
| `20261018000013_push_reminders.sql`             | Reminders on your phone when a wine is at its best (also needs the keys below)                 |
| `20261019000014_valuations.sql`                 | What a bottle is worth, looked up on the web with sources, kept as a history (value over time) |
| `20261020000015_friends.sql`                    | Friends: an account name and friend code, friend requests, and sharing ratings/taste/cellar    |
| `20261021000016_recommendations_and_pin.sql`    | Recommending a wine to a friend, and signing in with a 6-digit PIN instead of an email code    |

`20261109000032`, `20261112000035` and `20261113000036` are repairs. A database that ran an earlier version of
`20261105000028` or `20261111000034`, or skipped `20261018000013`, kept old or missing objects. Each repair re-creates
the final definitions, changes no rows, and changes nothing on a database that ran the final versions. The CLI applies
them in order like any other step.

### Check it worked

Run this in the SQL Editor (it only reads):

```sql
select
  (select count(*) from public.grapes)                                           as grapes,                -- 160
  (select count(*) from storage.buckets
     where id in ('bottle-images','tasting-images','user-avatars','wine-labels')) as buckets,                -- 4
  (select count(*) from pg_tables
     where schemaname = 'public' and not rowsecurity)                            as tables_without_rls,    -- 0
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r','v','m','p')
       and (has_any_column_privilege('anon', c.oid, 'select,insert,update,references')
            or has_table_privilege('anon', c.oid,
                 'select,insert,update,delete,truncate,references,trigger'))) as tables_anon_can_touch, -- 0
  (select count(*) from pg_trigger
     where tgname in ('on_auth_user_created','a_enforce_signup_allowlist')
       and not tgisinternal)                                                     as auth_triggers;         -- 2
```

(The seed file lists 161 rows but `Semillon` and `Sémillon` are the same grape once accents are ignored,
so 160 are stored.)

## 3. Configure sign-in (email code)

CELLR signs people in with a **code typed into the app** (6 digits), not a magic link. (On iPhone a link tapped in
Mail opens Safari instead of the installed app, so the session lands in the wrong place.)

**Order matters: Supabase only lets you edit the email templates after custom SMTP is switched on.**

1. _Authentication → Sign In / Providers → Email_: provider **on**, **Confirm email** on,
   **Email OTP length = 6**, **expiry = 900** seconds. Leave **Allow new users to sign up** on:
   the private-beta gate (step 4) lives in the database. Don't enable other providers.
2. **Custom SMTP — do this before inviting anyone, and before editing templates.** Supabase's built-in mailer
   only delivers to your own team's addresses and allows about 2 emails per hour.
   _Resend_ (free tier): create an account → create an API key (_Sending access_), then in
   _Supabase → Authentication → Emails → SMTP Settings_ switch **Enable custom SMTP** on:

   | Field                     | Value                                                                |
   | ------------------------- | -------------------------------------------------------------------- |
   | Sender email              | an address on your verified domain, e.g. `login@mail.yourdomain.nl`  |
   | Sender name               | `CELLR`                                                              |
   | Host / Port               | `smtp.resend.com` / `465`                                            |
   | Username / Password       | `resend` / the Resend API key                                        |
   | Minimum interval per user | **30** seconds (the app's "send a new code" countdown is 30 seconds) |

   **Domain:** to email arbitrary people, add and verify a domain in Resend (_Domains → Add Domain_, a
   subdomain such as `mail.yourdomain.nl` is fine; add the DNS records exactly as shown, then _Verify_).
   **No domain yet?** Use Resend's test sender `onboarding@resend.dev` as _Sender email_: it only delivers to
   the address your Resend account was created with, which is enough to sign in yourself. Switch the field
   to your own domain later.

3. _Authentication → Emails → Templates_: edit **both** _Confirm sign up_ **and** _Magic link or OTP_
   (new users get the first, returning users the second). For each:
   - **Subject:** `Your CELLR code / Je CELLR-code`
   - **Body → Source tab:** select everything, delete it, and paste the whole of `supabase/templates/otp.html`
     (it contains `{{ .Token }}`, which becomes the code). Check the **Preview** tab: it must show the text
     below with a large number, and **no link**. If the old "Follow the link below" text is
     still there, the paste was added to the old content instead of replacing it.
   - **Save changes.**

   The e-mail is in English and Dutch at once, because Supabase sends it before CELLR knows who is signing in
   (`LANGUAGE.md`). This is what it says:

   > CELLR
   >
   > Your sign-in code:
   > Je inlogcode:
   >
   > **123456**
   >
   > Enter it in the app. It expires in 15 minutes. If you didn't ask for this, you can ignore this email.
   >
   > Vul hem in de app in. De code verloopt na 15 minuten. Heb je hier niet om gevraagd? Dan kun je deze e-mail
   > negeren.

   A project that was set up before December 2026 has the English one: change the subject and paste the file
   again, in both templates. Then sign in once with a new address and once with a known one, and look at both
   e-mails.

4. _Authentication → Rate Limits_: raise **emails per hour** (e.g. 30).
5. _Authentication → URL Configuration_: set **Site URL** to your Vercel URL (step 5). Codes don't use it,
   but Supabase requires one.

**Changing the length of the code later.** The web, the server and the iPhone app accept 6 to 8 digits
(`SIGN_IN_CODE` in `packages/domain/src/auth.ts`, the one place that says so). In this order, and only with the
owner's yes:

1. **Every version of the app in use accepts it.** A version from before this was built takes six digits only: with
   a longer code its people could then sign in with their PIN only.
2. **The web first.** Set `SIGN_IN_CODE.sent` and `otp_length` under `[auth.email]` in `supabase/config.toml` to the new
   number (a test keeps the two equal), and deploy. The web's form then sends a code by itself only at that length, and
   a 6-digit code still works with the button.
3. **Then Supabase**, staging before production: _Authentication → Sign In / Providers → Email → Email OTP length_. Try
   a code on the web and in the app, for a new and an existing account, and setting a PIN.

Going back is the other way round: Supabase first, then the web. If Supabase is changed first by mistake, nobody is
locked out: the web tries a typed code once too early and says it is wrong, but takes the whole code after that.
Do not choose more than 8: that needs `SIGN_IN_CODE.max`, and an app that knows it, first.

## 4. Private beta: who may create an account

Anyone with your URL could otherwise create an account (and, later, spend your AI budget). The gate is a
**database trigger**, so it can't be bypassed by calling Supabase directly. Manage the list in the SQL Editor
(emails must be **lower-case**):

```sql
-- allow specific people
insert into private.allowed_signups (entry, note) values
  ('merel@example.com', 'Merel'),
  ('tom@example.com',   'Tom');

-- or a whole family domain
insert into private.allowed_signups (entry) values ('@ourfamily.nl');

-- see / remove
select * from private.allowed_signups;
delete from private.allowed_signups where entry = 'tom@example.com';
```

**An empty list means sign-up is open**, so add yourself before deploying. People who already have an account
are never locked out by changes to the list. Someone not on the list sees: _"CELLR is invite-only for now,
and this email isn't on the list yet."_ (no email is sent to them).

Do not empty the list to "try it": opening sign-up for everybody has its own runbook, with what to set and check
first and how to go back: [OPEN-SIGNUP.md](OPEN-SIGNUP.md).

## 5. Deploy on Vercel

The free **Hobby** plan is meant for personal, non-commercial use, which fits a friends-and-family project.

1. _Vercel → Add New → Project →_ import `Blockionaire/cellr` (if it isn't listed: _Adjust GitHub App
   Permissions_, pick the organization, tick the repository).
2. **Root Directory must be `apps/web`**, with **"Include source files outside of the Root Directory in the Build
   Step"** on (the app uses the shared `packages/domain`). The picker on the import screen only lists folders
   that exist on the repository's default branch, so until the app is on `main` you can't pick it there:
   import with `./` (that first build fails, which is expected), then set it in _Settings → Build and
   Deployment_. `apps/web/vercel.json` already pins functions to **Frankfurt (`fra1`)**, next to the database.
   It also sets the install command to
   `pnpm install --frozen-lockfile --filter=@cellr/web... --filter=@cellr/catalog-tools`: only the web app, the
   workspace packages it depends on, and `scripts/catalog-tools` (the type check of `next build` reads
   `e2e/review-cellars.spec.ts`, which imports its review scenarios), so a build skips `apps/mobile-expo` and its
   React Native tree. Leave
   _Install Command_ in the project settings empty; the file takes precedence over it anyway.
3. _Project → Environment Variables_ (a separate menu item from _Settings → Environments_, which is
   something else), from _Supabase → Project Settings → API Keys_ and _Data API_:

   | Name                                   | Value                            | Environments        | Notes                                                                                                      |
   | -------------------------------------- | -------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------- |
   | `NEXT_PUBLIC_SUPABASE_URL`             | `https://<ref>.supabase.co`      | **per environment** | public; no trailing slash                                                                                  |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…`               | **per environment** | public by design; protected by row-level security                                                          |
   | `SUPABASE_SERVICE_ROLE_KEY`            | the **secret** key `sb_secret_…` | **per environment** | **mark as Sensitive.** Bypasses all security; only the server uses it                                      |
   | `DESIGN_GALLERY`                       | `1`                              | **Preview only**    | Opens `/design`, `/design/cellar-3d` and `/design/prototypes` on a Preview; on Production it opens nothing |

   Set these _before_ the build you care about (`NEXT_PUBLIC_*` values are compiled in).

   **Per environment** means two entries, never one entry ticked for both: Production gets the production
   project's values, Preview gets the values of a separate **staging** project. A preview builds only on a staging
   project approved in `scripts/catalog-tools/approved-targets.json` (a reviewed pull request) and refuses any other
   address, production's above all. Every variable, and which environment it belongs to:
   `docs/review-environment/PREVIEW-ISOLATION.md`. With one project and no staging yet, enter the three for
   Production only; previews then fail to build until staging exists, which is the safe direction.

4. _Settings → Build and Deployment → Node.js Version_: **22.x** (the version the project is tested on).
5. _Settings → Deployment Protection_: **leave Vercel Authentication on for Preview deployments**, and leave the
   production domain outside it, so guests reach CELLR without a Vercel account (access there is controlled by
   the sign-up allow-list). A Preview shows work that is not released; the Vercel sign-in page in front of it is
   what keeps strangers out. To look at a Preview on your phone, sign in to Vercel there, then sign in to CELLR
   with your **staging** account: a Preview runs on staging and says so with a "Staging" pill on every page
   (`docs/review-environment/PREVIEW-ISOLATION.md` §7). In _Settings → Git_, keep **Git Fork Protection** on.
6. Merge to `main`: Production deploys. Preview builds of other branches are switched off (2026-12-23, see Vercel in
   `docs/TOOLS.md`): each one counts towards the free plan's daily deployments, and when those are used up `main` does
   not deploy either. If you switch them on, builds appear under _Deployments_; open the URL.

## 6. First run — and installing it on your phone

1. Open the deployed URL → enter your email → type the code from the e-mail.
2. Create your household, enter your name. You land on Home.
3. _Profile → Invite someone_ → send the code to a second person → they sign in, choose **Join with a code**.
4. **iPhone:** Safari → Share → **Add to Home Screen**. Open it from the icon: it runs full-screen.
   **Android:** Chrome menu → **Install app**.
5. Try airplane mode: you should get the friendly _"You're offline"_ page, not a browser error.
6. Open `/design` on a Preview deployment and look at it on your phone — **tell me what feels off**
   (fonts, spacing, colour). Those are cheap to change now and expensive later.

### Turning on label scanning (optional)

Scanning reads the front label of a bottle with an AI model and fills in the wine. It needs one setting in
Vercel (_Settings → Environment Variables_, then redeploy): `OPENAI_API_KEY`. **Put the key in Vercel only; never
paste it into a chat or a file in the repository.**

"Code default" is what the app uses when the variable is not set at all. "Suggested" is only an example
value; nothing is set for you.

| Variable                                 | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Code default (unset)            | Suggested                                                                                                                                                  |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY`                         | Switches AI on. Without it, a scan still keeps the photo and you fill the wine in by hand.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | _(off)_                         |                                                                                                                                                            |
| `AI_MODEL_VISION`                        | Label scanning.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `gpt-6-luna`                    |                                                                                                                                                            |
| `AI_MODEL_CHAT`                          | Wine valuations with web search, and the fallback for `AI_MODEL_ADVICE`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `gpt-6-luna`                    |                                                                                                                                                            |
| `AI_MODEL_ADVICE`                        | Sommelier, Tonight and wine profiles.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | the value of `AI_MODEL_CHAT`    |                                                                                                                                                            |
| `AI_REASONING_EFFORT`                    | Only sent to models with a documented effort (today: `gpt-6-luna`): `none`, `low` or `medium`. Valuations with web search always use at least `low`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `none`                          |                                                                                                                                                            |
| `AI_BUDGET_DAILY_USD`                    | Platform-wide AI budget per UTC day, in US dollars (an estimate; see docs/METRICS.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | no limit                        | `5`                                                                                                                                                        |
| `AI_BUDGET_MONTHLY_USD`                  | Platform-wide AI budget per UTC month, in US dollars.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | no limit                        | `50`                                                                                                                                                       |
| `AI_BUDGET_PERSON_DAILY_USD`             | What one person may use of that budget per UTC day, in US dollars. Works beside the total, never instead of it, and needs migration 0092. Well above what one price lookup holds, or it never allows one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | unset (no limit)                | the owner decides                                                                                                                                          |
| `AI_BUDGET_PERSON_MONTHLY_USD`           | The same per UTC month. Each works without the other.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | unset (no limit)                | the owner decides                                                                                                                                          |
| `AI_BUDGET_PERSON_START_USD`             | What one person uses first, once per account: until it is used up neither their day nor their month counts (the total does). Does nothing without one of the two above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | unset (no start)                | the owner decides                                                                                                                                          |
| `AI_PRICES_HOUSEHOLD_MONTHLY_USD`        | What one household, and one person in all their households together, may spend on price look-ups per UTC month, in US dollars (docs/METRICS.md). Server only, never shown. Unset, empty, 0 or not a number: the button that looks up the prices of many wines is not offered, and a single wine's price has no bound of its own. **Migration 0090 first** (docs/MIGRATIONS.md §2k): without it the button is not offered either. A change needs a redeploy.                                                                                                                                                                                                                |
| `CELLR_ADMIN_USER_IDS`                   | Who may open the internal `/admin` dashboard: Supabase Auth user ids (UUIDs), comma-separated. Server only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | nobody (fails closed)           | your own user id                                                                                                                                           |
| `AI_BASE_URL`                            | Any OpenAI-compatible endpoint.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `https://api.openai.com/v1`     |                                                                                                                                                            |
| `CELLR_FEATURES`                         | Wine Intelligence features switched on in this deployment: `wine_search`, `scan_resolver`, `purchase_intel`, `sources_panel`, comma-separated, or `all`. Server only. See `docs/sprints/wine-intelligence-mega/EPIC.md`. The Sommelier 3.0 switches (`sommelier_engine`, `sommelier_buying`, `sommelier_social`, `sommelier_experiences`), the ratings and the community switches, `scan_record_text` (needs `scan_resolver`; see `docs/sprints/ratings/C5-OWNER-CHECKLIST.md`) and `sommelier_interactive` (the Sommelier's interactive answers) are never turned on by `all`: each must be named.                                                                        | everything off                  |                                                                                                                                                            |
| `CELLR_SCAN_BETA`                        | The scanner beta: which scanner switches the people in `CELLR_SCAN_BETA_USER_IDS` get, in addition to `CELLR_FEATURES`: `scan_resolver`, optionally with `scan_record_text`. Other names are ignored. Server only, read per request (a change needs a redeploy). See `docs/sprints/ratings/C5-OWNER-CHECKLIST.md` §7                                                                                                                                                                                                                                                                                                                                                       | nobody                          | Production: only with the owner's GO for the beta                                                                                                          |
| `CELLR_SCAN_BETA_USER_IDS`               | The scanner beta's people: Supabase Auth user ids (UUIDs), comma-separated, at most 50. Unset, empty or one malformed id: nobody (fails closed). Needs `CELLR_SCAN_BETA`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | nobody (fails closed)           | the beta testers' ids, never in the repository                                                                                                             |
| `CELLR_COMMUNITY_WEIGHT`                 | The weight of one CELLR community review in the CELLR score: an integer 1–20. Unset or invalid: the default. The page shows the weight used. See `docs/sprints/ratings/DESIGN.md` §4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 5                               |                                                                                                                                                            |
| `CELLR_EXTERNAL_WEIGHT_CAP`              | The most external ratings that count in the CELLR score: an integer 10–500. Unset or invalid: the default. The page shows the cap used.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 50                              |                                                                                                                                                            |
| `CELLR_SOMMELIER`                        | Sommelier V1+ parts switched on in this deployment: `check`, `annotate`, `quantities`, `menu`, `fallback`, comma-separated. Empty or unset: V1 answers exactly as before. Not part of `CELLR_FEATURES`; there is no `all`; unknown names are ignored and logged. Server only, read per request (a change needs a redeploy). `fallback` stays off in Production until the wine professional has approved the engines' knowledge (D-49). Phases and rollback: `docs/sprints/sommelier-3-mega/PRODUCTION_READINESS.md`.                                                                                                                                                       | _(off: V1)_                     | Production: nothing until a phase is approved; Preview: one branch only                                                                                    |
| `CELLR_SMART_CELLAR`                     | The Smart Cellar API (`/api/v1/smart-cellar`, export version 2): `read`, or `write` (reading, and saving layouts). **Writes open on Production only in the authorized release** (`CELLR_SMART_CELLAR_PRODUCTION_DATABASE`, below); otherwise only in `next dev` and on Vercel Preview, and only to a database known not to be production (the local stack, or the one named in `CELLR_SMART_CELLAR_WRITE_DATABASE`). Needs migrations `0043`-`0045` in that database. Server only. See `docs/sprints/smart-cellar-3d/SPRINT-1C-REPORT.md`.                                                                                                                                 | off (the API answers 404)       | `read` on Preview                                                                                                                                          |
| `CELLR_SMART_CELLAR_3D`                  | `1`: the cellar's 3D view uses the new storage view for places that have a template. **Internal previews, or the authorized production release**: it opens in `next dev` and on Vercel Preview, and is closed on Production unless it is the authorized release (`CELLR_SMART_CELLAR_PRODUCTION_DATABASE`). Needs `CELLR_SMART_CELLAR` to be `read` or `write` (its data comes from that API). Server only. See `docs/sprints/smart-cellar-3d/SPRINT-2B3-REPORT.md`.                                                                                                                                                                                                       | off (the existing 3D view)      | `1` on Preview, with `CELLR_SMART_CELLAR=read`                                                                                                             |
| `CELLR_SMART_CELLAR_BUILDER`             | `1`: the Rack Builder (`/cellar/builder`). **Internal previews, or the authorized production release**: `next dev` and Vercel Preview; closed on Production unless it is the authorized release (`CELLR_SMART_CELLAR_PRODUCTION_DATABASE`). Needs `CELLR_SMART_CELLAR` = `read` (look only) or `write` (also save). Opening it opens no writes.                                                                                                                                                                                                                                                                                                                            |
| `CELLR_SMART_CELLAR_PLACEMENT`           | `1`: placing, moving and swapping bottles in the new 3D cellar, and its zone legend (sprint 4). **Internal previews, or the authorized production release**: `next dev` and Vercel Preview; closed on Production unless it is the authorized release (`CELLR_SMART_CELLAR_PRODUCTION_DATABASE`). Needs `CELLR_SMART_CELLAR` = `read` (look only) or `write` (also move). Its writes need the same verified non-production database as every Smart Cellar write (`CELLR_SMART_CELLAR_WRITE_DATABASE` or loopback); a preview on the production database stays read-only. Depth (index > 1) stays refused whatever is set.                                                   |
| `CELLR_SMART_CELLAR_ADVICE`              | `1`: placement advice ("where it fits best") in the placement panel (sprint 5). **Internal previews, or the authorized production release**: `next dev` and Vercel Preview; closed on Production unless it is the authorized release (`CELLR_SMART_CELLAR_PRODUCTION_DATABASE`). Needs `CELLR_SMART_CELLAR_PLACEMENT` open. Read-only: it grants no write; acting on advice is the placement move, with its own gate and write target. Calls no model.                                                                                                                                                                                                                     |
| `CELLR_SMART_CELLAR_WRITE_DATABASE`      | The **exact host** of an isolated test database (e.g. `abcdefghijklmnopqrst.supabase.co`) that a preview may save layouts to. Without it, `write` saves only to the local stack (localhost). The production database can never be named here: it is listed in code (`lib/smart-cellar-write-target.ts`). Previews run on the staging project (`docs/review-environment/PREVIEW-ISOLATION.md`): for Preview, name staging's host here.                                                                                                                                                                                                                                      |
| `CELLR_SMART_CELLAR_PRODUCTION_DATABASE` | **Authorizes the production release of Smart Cellar 3D** (owner decision 2026-11-21). Read on a Vercel **Production** deployment only, and only when it names _exactly_ the database host the server connects to (the bare host of Production's `NEXT_PUBLIC_SUPABASE_URL`, also listed in code in `PRODUCTION_DATABASE_HOSTS`): then the five Smart Cellar settings above may open their features for every signed-in user, and `CELLR_SMART_CELLAR=write` may write. Ignored on Preview: a preview never gets production writes. **Kill switch:** `CELLR_SMART_CELLAR=off` closes all of Smart Cellar at once. See `docs/sprints/smart-cellar-3d/PRODUCTION-RELEASE.md`. | unset (production stays closed) | Production only: the exact host of the production database (Supabase → Project Settings → API; the host in `NEXT_PUBLIC_SUPABASE_URL`, no scheme or slash) |

To record what every AI call costs (tokens, time, outcome) the server also needs `SUPABASE_SERVICE_ROLE_KEY`;
without it scanning works and nothing is recorded.

What is sent: only the label photo, to OpenAI, to be read; the scan screen says so. Every person may read about
40 labels per hour (the budget protects the bill); beyond that the photo is still kept and the form is shown.
Photos live in the private `bottle-images` bucket under your household's own folder; the database step that
creates it is migration 0005, which you have already run.

### What a bottle is worth (value with sources)

With `OPENAI_API_KEY` set and the database step `20261019000014_valuations.sql` run, the app looks up what one
bottle sells for today: the AI searches the web (shops, merchants, auctions) and only pages the search provider itself reports count as sources (the exact
page, not just the site; a page the AI only says it opened does not); the price, vintage and bottle size are what the AI
read on those pages, not independently checked. The question does not ask whether a price includes tax, is for a case, comes
from an auction or was converted, so a price without VAT can slip in (about 7 of 86 pages in the test of December 2026); the check
is ready to leave such prices out, or to mark them, once a question asks for it. A page that does not state the bottle size is marked, and counts only within 25% of the
middle price for a stated 75 cl. When no page states one, all prices must be close together (the lowest at least 80% of
the highest), the amount itself says that the size is unsure, and it is shown on the wine's page only: no total, value
over time or history counts it, and a new lookup need not wait for it. Another size or vintage never counts. An answer
without a completed search, or whose searches reported no page, is a failure, and counted as one on `/admin`. Without such a page nothing is kept. Each lookup is kept, so the cellar's value can be shown over time. A new
lookup is possible at most once a month per wine (and about 30 per hour per person). With the step
`20270109000090_price_lookup_outcomes.sql` a lookup that found no price is kept too: the page says when it was, shows what
other vintages cost if a page said so (an indication with its pages, never a value or part of a total), and the next try is
possible after two weeks, or by a person's own tap at once when the wine is corrected. The lookup that happens by itself waits two
weeks after any lookup without a price, also when the wine changed meanwhile. A lookup that failed has no wait, except in a
round of many wines: that leaves the wine alone for a day. Without this step many wines cannot be looked up at once.
One lookup cost 2.3 to
4.8 cents in the test, 3 on average, and about 6 are held for it in the AI budget beforehand. That is an estimate, not a
cap: the number of web calls (four, searches and opened pages together), the length of the answer and the time
(60 seconds, one attempt) are limited, but how long the pages are is not. A lookup that times out is paid for and
finds nothing; asking again is then a new lookup. How often it finds a price, and what it really costs, can be measured
with `scripts/price-eval` (paid, only with the owner's approval). The first lookup happens by itself after a wine is added; the wine page has a button for the
next one. Values from older wine profiles become the first entry of each history when the step is run.

The wine profile itself (description, taste, aromas, dishes) is written once and then stays as it is; asking again
only fills in parts an older profile did not have yet.

### Turning on reminders on your phone (optional)

Once a day the app checks every cellar and sends a notification when a wine has reached its best years, or the
last stretch of them ("drink it soon"). Each wine is told once, and only wines with a window of their own (from
the wine's AI profile, or set by you) are told about: a rough estimate never sends a reminder. It needs the database step
`20261018000013_push_reminders.sql`, `SUPABASE_SERVICE_ROLE_KEY` (already set above) and four settings in Vercel
(_Settings → Environment Variables_, Production, then redeploy). **Put them in Vercel only; never in a chat or a
file in the repository.**

1. Make a key pair on your own computer, in the project folder: `pnpm --filter @cellr/web exec web-push generate-vapid-keys`.
   It prints a _Public Key_ and a _Private Key_.
2. Add them to Vercel:

   | Variable            | Value                                                                          |
   | ------------------- | ------------------------------------------------------------------------------ |
   | `VAPID_PUBLIC_KEY`  | the Public Key                                                                 |
   | `VAPID_PRIVATE_KEY` | the Private Key (**mark as Sensitive**)                                        |
   | `VAPID_SUBJECT`     | `mailto:` + your own email address, e.g. `mailto:you@example.com`              |
   | `CRON_SECRET`       | any long random text (**mark as Sensitive**); Vercel sends it to the daily job |

3. Redeploy. The daily job is in `apps/web/vercel.json` (`/api/cron/drink-reminders`, 08:00 UTC); you can see it
   under _Settings → Cron Jobs_ in Vercel.
4. On your phone: Profile → Reminders → _Turn on for this phone_. On an iPhone this only works when CELLR is on
   the home screen (Share → Add to Home Screen) and opened from there. Each phone is switched on by itself.

Without these settings the Reminders card simply does not appear; Home still shows which wines are at their best.

### Privacy policy, terms and support pages

`/privacy`, `/terms` and `/support` are public (no sign-in) and linked from the sign-in page and Profile, in Dutch
and English (`?lang=nl` or `?lang=en` picks one). Who runs CELLR is read from three server-only variables, set in
Vercel and never written in the repository:

| Name                       | Value                                                                          |
| -------------------------- | ------------------------------------------------------------------------------ |
| `CELLR_LEGAL_NAME`         | the person or business responsible for CELLR and its data                      |
| `CELLR_CONTACT_EMAIL`      | the address for support, privacy questions and account deletion requests       |
| `CELLR_LEGAL_REGISTRATION` | optional: a business registration number, such as a Chamber of Commerce number |

While the name or the e-mail address is missing, the pages carry a "Draft" notice and ask search engines not to index
them. The registration number is left out while it is not set. Only the name and the contact e-mail are shown
publicly: no postal address and no phone number on the website (the owner's decision, 2026-12-23).
The texts are in `apps/web/messages/{en,nl}.json` (`legal`); they have not been reviewed by a lawyer.

### The public website and search engines

A visitor who is not signed in sees a welcome page at `/`. The whole site asks search engines not to index it until you
open the public pages. The three variables, how to switch it on, how to check and how to go back:
[PUBLIC-WEBSITE.md](PUBLIC-WEBSITE.md).

### Bringing your old Wijnkelder cellar over

_Profile → Bring your cellar over_. In the old Wijnkelder app make a backup (a small `.json` file), choose it
there, read the report of what would come over, then confirm. Nothing is written before you confirm.
You get: one bottle per physical bottle (the old app kept a count), racks with the spots they were in, wines
you already drank (with the day), your tasting notes and scores (turned into stars, to a tenth) and your favourites.
Whatever cannot be understood (an unknown country, an impossible year, a note about a bottle that is not in the
file) is listed, never guessed in silence; a text that is too long is shortened, and that is said too. When the file, or
bottles of it, are in your cellar already, you are asked first: adding it again adds everything a second time.
Apply the ratings step (migration 0008, see "Updating the database") **before** you import if you want your old
scores and notes: without it the cellar still comes over, but the ratings are left out and the screen says so.

## 7. Working on it locally

```bash
pnpm install
pnpm check                      # format, lint, types, unit tests, database permission suite
pnpm db:types                   # regenerate database types after changing a migration

# Run the whole backend on your machine — no Docker, no Supabase account:
bash scripts/local-stack/up.sh  # Postgres + PostgREST + a small fake Auth, on http://localhost:54321
# in another terminal, apps/web/.env.local:
#   NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
#   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_localstack_0000000000
#   SUPABASE_SERVICE_ROLE_KEY=sb_secret_localstack_00000000000000
pnpm dev

pnpm e2e                        # the full browser test suite against that stack (builds first: pnpm build)
```

The sign-in code in local mode is not emailed: `curl "http://localhost:54321/__test/otp?email=you@example.com"`.

**The Smart Cellar 3D demonstration** (an isolated, disposable database with a demo cellar; production build, preview
gates, interactive on :3200 and read-only on :3201):

```bash
bash scripts/demo/up.sh       # sign in at http://localhost:3200 as owner@demo.cellr.test, code 246810
bash scripts/demo/down.sh     # stop; the database is gone
```

`DEMO_FIXED_OTP` (set by `up.sh`, default `246810`) makes the local fake Auth accept that code for
`@demo.cellr.test` addresses only; it is never used outside the local stack. Details, phone access and the device
checklist: `docs/sprints/smart-cellar-3d/SPRINT-6-ACCEPTANCE.md`.

## 8. If something goes wrong

| Symptom                                                 | Likely cause                                                                     |
| ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| No email arrives                                        | SMTP not set up (step 3.2), or the sender domain isn't verified                  |
| Email templates can't be edited ("Set up custom SMTP")  | Switch on custom SMTP first (step 3.2), then edit the templates                  |
| The email still contains a link instead of a code       | A template still has the old text: replace its whole body (step 3.3)             |
| "invite-only" message for someone you want in           | Add them to `private.allowed_signups` (step 4), in lower-case                    |
| `permission denied for table …` in logs                 | A migration didn't run, or ran out of order — re-check step 2                    |
| Root Directory picker on Vercel shows no folders        | The app isn't on `main` yet: set `apps/web` in _Settings → Build and Deployment_ |
| Build fails: "Missing or invalid environment variables" | Step 5.3 — set them for the right environment, then redeploy                     |
| Preview shows a Vercel login page                       | As intended (step 5.5): sign in to Vercel on that device                         |
| Sign-in works, then you bounce back to the sign-in page | `NEXT_PUBLIC_SUPABASE_URL` doesn't match the project the keys belong to          |
| Codes say "invalid or expired" immediately              | The email template doesn't contain `{{ .Token }}` (step 3.3)                     |

## Security reminders

- The **publishable** key and project URL are public by design. The **secret** key (`sb_secret_…`) is not:
  it lives only in Vercel (Sensitive) and your password manager. If it ever leaks, rotate it in Supabase immediately.
- CI scans every build for server secrets in the browser bundle and every commit for leaked keys.
- Each person's data is isolated by the database itself (row-level security), proven by an automated suite
  that attacks it the way an outsider would.

### gpt-6-luna for every AI feature

From this release the code defaults are `gpt-6-luna` for everything. **A variable that is already set in Vercel
still wins**: if `AI_MODEL_VISION=gpt-4.1` or `AI_MODEL_CHAT=gpt-4.1-mini` is set there, those features keep
the old model until you change it.

| Feature                          | Variable that decides it                 | Luna                                         | Roll back to                   |
| -------------------------------- | ---------------------------------------- | -------------------------------------------- | ------------------------------ |
| Label scanning                   | `AI_MODEL_VISION`                        | remove it, or set `gpt-6-luna`               | `AI_MODEL_VISION=gpt-4.1`      |
| Valuations (web search)          | `AI_MODEL_CHAT`                          | remove it, or set `gpt-6-luna`               | `AI_MODEL_CHAT=gpt-4.1-mini`   |
| Sommelier, Tonight, wine profile | `AI_MODEL_ADVICE` (else `AI_MODEL_CHAT`) | remove both, or `AI_MODEL_ADVICE=gpt-6-luna` | `AI_MODEL_ADVICE=gpt-4.1-mini` |

Every change needs a redeploy. Rolling one feature back leaves the others on Luna.

**Preview first.** In Vercel, check _Settings → Environment Variables_ for the three model variables. For the
**Preview** environment only, remove them (or set them to `gpt-6-luna`), leave `AI_REASONING_EFFORT` unset, and
redeploy the preview. Then check, on the preview:

1. **Labels:** scan 2–3 different bottles (a classic French label, a New World label, one with a hard-to-read
   vintage). Producer, wine, vintage and region are filled in; a non-label photo still falls back to typing.
2. **Sommelier:** ask "Hoeveel flessen heb ik?" and get the counted answer.
3. **Tonight:** pick a dish; the suggestions are your own bottles.
4. **Wine profile:** generate one for a wine without a profile (one short web search, at most two searches);
   it names the grapes and how it is made when sources say so, shows the source links and what it rests on
   ("Based on pages found about this wine." or a discreet estimate note), and never opens with "unknown". An
   older profile that was not sure of itself shows "Write it again": once rewritten from research it does not
   offer that again. If the search fails, an existing profile stays as it was; a new one is written without
   search and may offer "Look it up again" a day later.
5. **Valuation:** look up a value; it shows a price with source links. Open the links and check by eye that
   each is this wine, this vintage, 75 cl (the app trusts the provider's list of pages and the AI's reading of
   them; it does not crawl the pages itself). One site reads as "One shop's asking price", several as a range
   "in shops and auctions" (or there is honestly no price).
6. **Costs:** in Supabase, `select task, model, status, tokens_in, tokens_out, web_search_calls, cost_usd_micro
from ai_usage order by at desc limit 10;` shows `gpt-6-luna…` rows, status `ok`, a cost filled in, and
   `web_search_calls` ≥ 1 on the valuation.

All good: make the same change for **Production** and redeploy. Anything wrong: roll back that one feature with
the table above.

### Internal admin dashboard (`/admin`)

Read-only overview of users, product analytics and AI costs. To open it:

1. Apply the migrations (`docs/MIGRATIONS.md` §2); `20261026000018_admin_dashboard.sql` adds read-only, service-role-only
   functions and changes nothing for app users. Until then the pages say the database step is missing.
2. Find your user id in Supabase → _Authentication → Users_ (the UUID, not your email).
3. In Vercel set `CELLR_ADMIN_USER_IDS` to that id (several: comma-separated, no spaces needed) and redeploy.
   `SUPABASE_SERVICE_ROLE_KEY` must be set too.

Anyone else (signed out, signed in without being listed, or with a malformed list) gets the normal sign-in or
"not found" page. The dashboard is not linked from the app and is marked `noindex`, `no-store`.

**Beta feedback inbox (`/admin/feedback`).** Needs `supabase/migrations/20261028000020_beta_feedback.sql`, applied
like any migration (`docs/MIGRATIONS.md` §2; one table and one read-only, service-role-only function). Until
then sending from the in-app "Share feedback" form fails with a plain error (the text stays in the form) and the
inbox page says the step is missing.
The inbox shows what testers sent from Profile → Share feedback: date, category, their text and the optional
place and device line they chose to include, newest first, filterable by category. It shows no names or ids.
Why this is kept apart from product analytics, and how it is protected: `docs/BETA-OPERATIONS.md` §6.
