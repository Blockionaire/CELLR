# Sign-in e-mail: Resend as Supabase Auth's SMTP sender

CELLR signs people in with a 6-digit code that Supabase Auth e-mails. Supabase's built-in sender is for development
only: it delivers only to members of the Supabase organisation and about **2 e-mails an hour per project**. On
2026-12-10 that blocked the staging acceptance (P4): account A received its two codes, account B got
`429 over_email_send_rate_limit`. This page moves the sender to **Resend**, staging first, production only after the
owner's GO. Names only here: no domain, address, key or id of the real setup.

**What does not change:** Supabase Auth, the 6-digit OTP flow (`signInWithOtp`/`verifyOtp`, the app's 30-second
resend countdown, `RATE_LIMITED` on a 429), the sign-up allow-list trigger, Confirm email, row-level security. No
application change: SMTP is an Auth setting of each Supabase project.

## Facts (read 2026-12-10)

| Item                       | Value                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Staging sender now         | Supabase built-in (`mail_from` of `mail.send` in staging's Auth logs)                                                                     |
| Production sender now      | Not readable here (no sign-in e-mail in the logs' retention window): the owner reads _Authentication → Emails → SMTP Settings_            |
| OTP length                 | App: exactly 6 digits (`packages/domain/src/auth.ts`). Staging: 6, proven by account A's sign-in. Production: the owner checks it reads 6 |
| OTP expiry                 | 900 s (`supabase/config.toml`, `docs/SETUP.md` §3)                                                                                        |
| Resend Free                | 3,000 e-mails a month, **100 a day**, 3 domains, 30 days of logs, $0                                                                      |
| Resend Pro                 | $20 a month, 50,000 e-mails, then $0.90 per 1,000; no daily limit; 10 domains                                                             |
| Supabase after custom SMTP | e-mail rate limit becomes 30 an hour when set in the dashboard (it stays 2 when SMTP is set through the Management API until changed)     |
| Resend SMTP                | host `smtp.resend.com`, port `465` (TLS), user `resend`, password = a Resend API key                                                      |

One Resend account serves both environments, so the **100 a day is shared** by staging and production. Separate
credentials come from two sending domains and two API keys, each key limited to its own domain.

## Names used below

- `<domain>`: a domain whose DNS the owner controls (CELLR's own domain).
- Staging sends from `login@auth-staging.<domain>`, name `CELLR staging`.
- Production sends from `login@auth.<domain>`, name `CELLR`.

Subdomains keep the sending reputation apart from the root domain and from each other.

## A. Resend (once)

1. Create the account on the **Free** plan. Turn on two-factor sign-in for it.
2. _Domains → Add domain_: `auth-staging.<domain>`, region **EU (Ireland)**. Resend shows its DNS records: an **MX**
   and an **SPF** `TXT` on a `send.` name under the subdomain, and a **DKIM** `TXT` on `resend._domainkey.` under it.
3. Add exactly those records at the DNS host (copy the name and value Resend shows; some DNS hosts add the domain to
   the name themselves). _Verify_. Wait until all records say _Verified_ (minutes, sometimes hours).
4. **DMARC**, once per organisational domain: a `TXT` on `_dmarc.<domain>` with
   `v=DMARC1; p=none; rua=mailto:<a mailbox you read>; adkim=r; aspf=r`. If `<domain>` already has a DMARC record,
   keep that one. After two weeks of clean reports, raise `p=none` to `p=quarantine`.
5. _API keys → Create_: name `cellr-staging-smtp`, permission **Sending access**, domain `auth-staging.<domain>`. Copy
   it straight into step B1; never into a chat, a file or the repository.

Production, **only after the owner's GO**: steps 2–3 for `auth.<domain>`, and a key `cellr-production-smtp` limited to
`auth.<domain>`.

## B. Supabase, per project (staging first)

1. _Authentication → Emails → SMTP Settings_: **Enable custom SMTP**. Sender email and name as above; host
   `smtp.resend.com`; port `465`; username `resend`; password the environment's own key; **minimum interval per user
   30 seconds** (the app's resend countdown).
2. _Authentication → Rate Limits → e-mails sent per hour_: staging **30**; production **30** to start (both projects
   together stay under Resend's 100 a day at normal use). Raise production only with a paid plan.
3. _Authentication → Sign In / Providers → Email_: on; Confirm email on; **Email OTP length 6**; expiry **900**;
   _Allow new users to sign up_ on (the allow-list in the database is the gate). Nothing else changes.
4. _Authentication → Emails → Templates_: _Confirm sign up_ and _Magic link or OTP_ show a large code in _Preview_
   and no link (`supabase/templates/otp.html`, `docs/SETUP.md` §3 step 3). On staging this is already so.
5. Test: request a code for an allow-listed address that is not a Supabase organisation member. It arrives from the
   new sender within a minute; Resend's _Emails_ page shows it _Delivered_. Claude confirms read-only that
   `mail.send` in the project's Auth logs names the new sender.

**Rollback:** switch _Enable custom SMTP_ off; the project falls back to the built-in sender (2 an hour). No data or
code changes.

## C. Monitoring, limits and costs

No new infrastructure; these join the existing reviews (`docs/BETA-OPERATIONS.md`, `/admin/system` risk R-AUTH-1):

| Watch                    | Where                                                                             | Act when                                                             |
| ------------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Delivery                 | Resend _Emails_: delivered, bounced, complained (30 days)                         | any bounce of a tester's address; any complaint                      |
| Auth failures            | Supabase Auth logs: `over_email_send_rate_limit`, SMTP errors, `mail.send` sender | a 429 or an SMTP error; a `mail.send` from the built-in sender       |
| Volume against the quota | Resend _Usage_: per day and month, both domains together                          | above 60 a day or 2,000 a month: decide on Pro ($20 a month) in time |
| Domain health            | Resend _Domains_: all records verified; DMARC reports to the `rua` mailbox        | a record no longer verified; DMARC failures for the auth subdomains  |

The app already tells a person "too many tries" on a 429 (`RATE_LIMITED`) instead of failing silently. Alerting that
does not depend on a session is register risk R-MON-3 (App Store readiness), not built now.

## D. App Store readiness

Before a public launch: production sends from its own verified subdomain with SPF, DKIM and DMARC; the rate limit
matches the expected sign-ups; a decision on Resend Pro is recorded; a delivery test from a non-member address on
iPhone Mail and Gmail passes (`sprints/scanner-2/CLOSURE.md` §4, item 8).
