# Tools, services and accounts

Every external service, account and main tool CELLR uses, what it is for, who operates it and what it costs.
Keep it current: **a change that adds, removes or changes the role of a service updates this file in the same pull
request** (CLAUDE.md). The architecture register (`apps/web/src/server/system/registry.ts`, shown on
`/admin/system`) is the source of truth for how the code depends on a service; this file is the owner's overview of
accounts, purpose and cost.

The repository is public. Name services, plans and environment variable **names** only. Never values, account or
team ids, project refs, hostnames of hosted environments, emails or monitor ids.

Status: **in use** (the app or the workflow depends on it today), **configured by owner** (lives outside the
repository; the repository cannot prove its state), **planned** (decided, not set up yet).

## 1. Running the product

| Service                        | What CELLR uses it for                                                                                                                                | Environments                                    | Plan and cost                                                                                                                 | Status              | Operated by                  |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------------------------- |
| **Supabase**                   | Postgres database (all data, RLS, functions, `pg_cron` jobs), Auth (email one-time codes, allow-list), Storage (bottle photos, avatars)               | Production and staging, separate projects       | Organisation on **Pro** (monthly fee plus compute per active project; daily backups, 7 days). Every extra project costs money | in use              | Owner; Claude runs the CLI   |
| **Vercel**                     | Hosts the Next.js web app and `/api/v1` (region `fra1`), Preview deployments per pull request, HTTP cron                                              | Production; Preview (isolated to staging, #214) | **Hobby (free)**. Commercial use requires **Pro** (about $20/month): needed before launch, owner approves first               | in use              | Owner; Claude may operate it |
| **OpenAI API**                 | Label reading (vision), wine profiles, the Sommelier, valuations, web research tool                                                                   | Separate projects for production and staging    | Pay as you go. Staging project has a hard monthly budget of $5; the app adds its own AI budgets (`AI_*` variables)            | in use              | Owner (keys, limits)         |
| **Resend** (via Supabase SMTP) | Sends the sign-in code emails (Supabase custom SMTP, `docs/SETUP.md` §3)                                                                              | Configured in each Supabase project             | Free tier suggested by `docs/SETUP.md`; plan not recorded here                                                                | configured by owner | Owner                        |
| **Web Push services**          | Delivery of reminder notifications to browsers (VAPID-signed); the browser vendor's push service, no account                                          | Production                                      | Free                                                                                                                          | in use              | —                            |
| **Better Stack**               | External uptime checks of `/api/health` and `/api/health/ready`, health round trigger, heartbeat, alerts (`docs/sprints/system-health/OPERATIONS.md`) | Production                                      | Plan not recorded here                                                                                                        | configured by owner | Owner                        |
| **X-Wines dataset**            | Catalogue records and rating aggregates imported by the catalogue workflows (`docs/sprints/wine-intelligence-mega/ADR-002-provider-rights.md`)        | Staging pilot, production catalogue             | Free dataset under its licence                                                                                                | in use              | Claude via workflows         |

## 2. Building and shipping the iPhone app

| Service                            | What CELLR uses it for                                                                                       | Plan and cost                                                                    | Status                    | Operated by                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ------------------------- | --------------------------------------- |
| **Expo** (SDK, Expo Go, EAS Build) | The native client in `apps/mobile-expo`; Expo Go for phone tests; EAS builds the signed iOS app in the cloud | **Free plan**: 15 iOS builds per month. **Every EAS build needs owner approval** | in use (SDK); EAS planned | Owner's account; Claude prepares builds |
| **Apple Developer Program**        | Signing, App Store Connect, TestFlight, App Review                                                           | $99 per year (individual enrolment)                                              | in use                    | Owner                                   |
| **App Store Connect / TestFlight** | Internal and external test builds, store listing, review, privacy labels                                     | Included in the programme                                                        | planned                   | Owner; Claude prepares content          |

## 3. Code, checks and delivery

| Tool                               | What CELLR uses it for                                                                                                                                                             | Plan and cost      | Status | Operated by             |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------ | ----------------------- |
| **GitHub** (repository)            | Public repository, pull requests, branch protection (7 required checks), issues                                                                                                    | Free (public)      | in use | Owner; Claude           |
| **GitHub Actions**                 | CI (`ci.yml`: format, lint, types, unit tests, migrations, permission suites, e2e on `main`/nightly, secret scan, audit, backup round trip), catalogue workflows, health heartbeat | Free (public repo) | in use | Claude                  |
| **GitHub Environments**            | Secrets for the manual staging and production catalogue workflows                                                                                                                  | Free               | in use | Owner                   |
| **Gitleaks**                       | Secret scan in CI (`.gitleaksignore` for reviewed false positives)                                                                                                                 | Free               | in use | CI                      |
| **pnpm, Node.js 22, TypeScript**   | Monorepo package manager and runtime (`apps/web`, `apps/mobile-expo`, `packages/domain`)                                                                                           | Free               | in use | —                       |
| **Next.js, React, TanStack Query** | Web app and API; data fetching in the native client                                                                                                                                | Free               | in use | —                       |
| **Vitest, Playwright**             | Unit tests; end-to-end tests (Chromium and WebKit)                                                                                                                                 | Free               | in use | CI                      |
| **Supabase CLI**                   | Migrations (`db push`, `migration list`), type generation, local stack                                                                                                             | Free               | in use | Claude                  |
| **Vercel CLI**                     | Optional operations from the command line (environment variables, deployments)                                                                                                     | Free               | in use | Claude (when logged in) |

## 4. AI development agents

| Tool                                  | What CELLR uses it for                                                       | Plan and cost                | Status |
| ------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------- | ------ |
| **Claude Code** (Opus 5.5, Fable 5.2) | Coordination and most implementation, migrations and releases, reviews       | Owner's Claude subscription  | in use |
| **Codex** (Astra 6.3, Astra 6.2)      | Independent cross-provider reviews, some implementation                      | Owner's ChatGPT subscription | in use |
| **T3 Code**                           | Runs the agents, parallel tasks in separate worktrees, pull request watching | —                            | in use |

Model policy: only the four models above, always at high effort or above (`docs/ultra-sprint/PHASE-0.md`).

## 5. Planned or under consideration

| Service                        | Why                                                                                       | Decision needed                        |
| ------------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------- |
| **Vercel Pro**                 | Required for commercial use; also team features and longer logs                           | Owner, before commercial launch (cost) |
| **AWS (S3, via Vercel OIDC)**  | Off-site Storage backup and a hosted restore drill (`docs/BACKUP-RECOVERY.md`, BAK-002-D) | Owner (cost, account)                  |
| **StoreKit / in-app purchase** | Paid tier through Apple, if freemium is chosen                                            | Owner (OD-012: pricing and trial)      |

## 6. Cost rule

No service may start costing money, and no free-tier limit may be exceeded, without the owner's approval in advance
(`docs/ultra-sprint/OWNER-DECISIONS.md`). When a change could do either, raise it before merging.
