# Owner acceptance: everything that still needs the owner (Wine Intelligence final release)

One list of the functional acceptances only the owner can do: they need a phone, real labels, a hosted setting or an
owner decision. Everything automatable is already in CI and the PRs. The procedures stay where they are
(`ACTIVATION.md`, `C5-OWNER-CHECKLIST.md`); this page says what to do, what passes and where it is recorded.

**Recording, for every item:** notes, screenshots, photos and per-scan results stay on your own machine (they can hold
personal data or label text). Only the verdict and counts go into the release record (`ACTIVATION.md`, release record):
date, environment, device and iOS, counts, GO or NO-GO. No URLs, ids or user data in the repository.

**Device, unless said otherwise:** iPhone, Safari, CELLR on the home screen. Record model, iOS and date once per session.

## The combined owner test session (one sitting, about half a day)

Everything that is left, in one session, in this order. Claude prepares and reads along; you do what needs your
phone, your laptop or a decision. The criteria are those of sections B and C, unchanged. Names only in this
repository: no address, id or e-mail of the test environment.

**The order, for the scanner and for the community alike:** (1) acceptance on staging, (2) a controlled production
beta for named testers, (3) evaluation of the beta's figures, (4) only then general activation in production. Each
production step has its own GO; C5a and C5b keep separate GO moments (section B), and so does C7 (section C).

**Done (2026-12-04):** migrations 0062 and 0063 on staging and production by route A, checked after (`ACTIVATION.md`,
release record); X-Wines `public` on **staging only**, with production's verified rights mirrored (same dataset).

### Before the session (at least 24 hours before step 3)

The test runs on the shielded staging Preview of `sommelier-3-mega/STAGING_PREVIEW.md`: the branch `staging/sommelier`,
whose branch-scoped variables point at the staging database, its own model key and a small AI budget. Every other
Preview uses production's database, so the session never runs on another Preview.

| #   | Who                             | What                                                                                                                                                                                                                                                                                                         | Check                                                                            |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| P1  | Claude, **done 2026-12-04**     | Brought `staging/sommelier` up to `main` (a fast-forward: the branch has nothing of its own) and push it: the first build of the staging Preview. Set the branch's `CELLR_FEATURES` to production's list (pass A) and `CELLR_SCAN_ALLOWANCE_FREE` to 150 (see "Limits")                                      | One READY Preview for the branch                                                 |
| P2  | You, Supabase staging           | `STAGING_PREVIEW.md` B3–B4: e-mail sign-in only; Site URL and the one redirect URL = the branch's stable address                                                                                                                                                                                             | The redirect list holds only that address                                        |
| P3  | You, Supabase staging, **done** | B2: the allow-list holds your two test addresses (read 2026-12-10: 2 entries; an address not on the list is refused)                                                                                                                                                                                         | `select count(*) from private.allowed_signups;` is 2                             |
| P4  | You, iPhone + browser           | Sign in on the branch address with both addresses; account 1 creates the test household (the scanner and the review), account 2 its own (the report). **At least 24 hours before step 3**: 0062 lets an account publish and report only from 24 hours after its creation. Pre-checks read 2026-12-10 (below) | Both signed in; staging's accounts went up by two                                |
| P5  | Claude, read-only               | Isolation (D1–D3): staging's accounts went up by two, production's did not; then the branch's `CELLR_ADMIN_USER_IDS` = account 1's staging id, and a redeploy (for `/admin/ai` and `/admin/reviews`)                                                                                                         | Counts as stated; `/admin` opens for account 1 only                              |
| P6  | You, 10 minutes                 | B1: choose the **5–10 real labels** of S2 (the list in `C5-OWNER-CHECKLIST.md` §0 and §1). Optional, laptop: the same labels as photos in `eval/scan/photos/` with `expected.json` (git-ignored) and the staging snapshot (Claude gives the household id, §3) for the no-cost `scan:bench`                   | The bottles are at hand; each dangerous case of §0 is covered where you have one |

**P4 pre-checks, read-only, 2026-12-10.** What went wrong on 2026-12-04 (staging's Auth and API logs): between 15:08
and 15:28 UTC every sign-in attempt got `401` on `check_signup_allowed` (the branch's service-role key was not
staging's) and `422 signup_disabled` from Auth (sign-ups were off). Sign-ups were switched on at 15:32, the key
corrected at 15:35, and the branch rebuilt at 15:39; nobody has tried since. Now: Auth allows sign-ups, e-mail only;
the allow-list holds 2 addresses and refuses others; the branch's latest Preview is built after the key change; the
staging code is that of `main` for everything the session touches (scanner, community, sign-in; `main` differs only in
the Smart Cellar 3D view) and its migrations are `main`'s (0001–0063).

**P4, in this order (the owner):**

1. Supabase staging, _Authentication → Emails_: either custom SMTP is on, or both test addresses are members of the
   Supabase organisation (the built-in sender delivers only to those, about 2 e-mails an hour). _Templates_: both
   _Confirm sign up_ and _Magic link or OTP_ show a large number in _Preview_ and no link (`{{ .Token }}`,
   `docs/SETUP.md` §3 step 3). Without this no code arrives, or a link that the app cannot use.
2. iPhone, **Safari** (not the home-screen app: it does not share Safari's Vercel sign-in), the branch's stable
   address; sign in to Vercel if it asks (the Preview has Vercel Authentication).
3. The key test: request a code for an address that is **not** on the allow-list. Passes when the app says it is
   invite-only and this e-mail is not on the list. Any other error: stop and tell Claude (the key is wrong).
4. Address 1: code, sign in, create household A. A few minutes later, address 2 (a private tab or the laptop):
   household B.
5. Tell Claude the time. Claude then does P5 and the 24 hours of step 3 start.

**Limits and costs (no change to any budget).** The branch's AI budget stays as set ($1 a day, $5 a month), bounded
again by the test project's hard limit. Measured on production, one label reading costs about $0.0005: the whole
scanner part of S2 (two passes of 5–10 labels plus one batch of 5) is roughly 15–25 readings, about $0.01.
Opening wine pages can start other AI tasks (insight, valuation: about $0.03 each) on the same daily budget: avoid
that during the scans. When the budget is used up the scanner takes its no-AI path, which would spoil pass A; Claude
watches staging's `ai_usage` during the passes and says so at once. A person may make 40 paid readings an hour by
default; P1's 150 for the staging branch only keeps a pass from being cut off (production keeps 40).

### The session

**1 and 2. The scanner, in three stages (owner's decision of 2026-12-04; `C5-OWNER-CHECKLIST.md` §0).** S1 is
automated (Claude). **S2 is yours, 30–45 minutes on the staging Preview:** 5–10 real labels chosen for the dangerous
cases, each scanned once per pass, **pass A in household A, pass B in household B**, fresh photos (no recall cache, no
own-wine effect); Single, and one Bulk batch of 5 in pass B. It needs both accounts signed in, **not** the 24 hours.
Tell Claude the start and end of each pass right at its end (the Preview's request logs are kept for one hour; the
database figures longer). Optional, laptop, no paid calls: `pnpm scan:bench --catalog eval/scan/catalog.json` on the
same photos. S3, the breadth (at least 50 real scans), is the beta of named testers in production (`C5-OWNER-CHECKLIST.md`
§7), only with your GO.

- **Pass A, current:** the branch's `CELLR_FEATURES` = production's list (set). Household A.
- Claude switches to **pass B, new:** adds `scan_resolver,scan_record_text`, redeploys (about 2 minutes), checks the
  build. Household B, the same labels.
- For each scan, privately: the screen shown, the wine and year proposed, right or wrong.
- Claude reads per pass (`C5-OWNER-CHECKLIST.md` §0, "What Claude reads").

**3. Two accounts on the staging Preview, about 45 minutes, at least 24 hours after both signed in (any day; it does not hold up the scanner): community reviews and moderation (C2, C5–C8 as a
rehearsal).** Claude adds `community_reviews` to the branch's switches, redeploys, then
`admin_community_open(true, …)` on **staging**. You: account 1 publishes a tasting as a review with consent (R7: the
display name only, never the private note); tries a link, a bare domain and an e-mail address (R8: refused, with the
reason); account 2 reports it (R9: it appears in `/admin/reviews`); account 1, as moderator, hides it, then tries to
edit it as its author (R10: the moderation holds). Then the rollback rehearsal: `admin_community_open(false, …)` first,
then the switch out and a redeploy; publishing is refused again. Claude closes the staging community and checks it.

**4. Decisions, each on its own evidence, in this order.** Claude asks for each GO separately, with the figures.

| Step | GO for                                                                                          | Only when                                                                                |
| ---- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1    | Scanner beta (S3): `scan_resolver` for named testers in production (`C5-OWNER-CHECKLIST.md` §7) | S1 green; S2 passed B3 (0 wrong identities, 0 wrong years); B4 indicative, no regression |
| 2    | `scan_record_text` inside the beta (optional)                                                   | a few clean beta days with `scan_resolver`                                               |
| 3    | Evaluation (no switch): the beta's readout                                                      | at least 50 real scans, no stop rule triggered, B3 and B4 over the beta                  |
| 4    | **C5a**: `scan_resolver` for everyone                                                           | the evaluation passed                                                                    |
| 5    | **C5b**: `scan_record_text` for everyone                                                        | C5a ran cleanly in production (B7)                                                       |
| 6    | Community: the controlled phase and then C7 for everyone (section C)                            | step 3 passed and C1–C4 of section C are done (0062 is in production since 2026-12-04)   |

**Afterwards (Claude, staging only):** the branch's `CELLR_FEATURES` back to production's list and a redeploy; the
staging community closed; the result lines (counts and verdicts, no photos, ids or text) into the release record.

## A. Milestone 1: search and ratings live (C4, R1–R6)

After C4 (`wine_search` on). Pass: every row as stated. A fail on R1–R4 is a stop rule (`ACTIVATION.md` phase D): the
source goes off first.

**Status 2026-12-04:** C3/C4 live (accepted 10:58 UTC under the owner's HTTP criteria; phase D until 2026-12-07).
**A1–A10 all accepted by the owner** (R1–R6 and A1, A6, A7), no findings.

| #   | Do                                                                                     | Passes when                                                                                                                          |
| --- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A1  | "Add a bottle": type part of an X-Wines name                                           | Under the results the source's credit: its citation, the licence, "not verified by CELLR", a licence link that opens outside the app |
| A2  | R3: choose the record; then open the record page by URL (`/catalog/<id>`)              | The new-wine form shows the notice, the same credit and the ratings; the record page shows name, region, vintages, credit, ratings   |
| A3  | R1: add that wine, open its page                                                       | Real average and count, "How we score" link; _Sources & reliability_ names X-Wines with the citation; never a made-up number         |
| A4  | R2: tap a year, then NV                                                                | The numbers change; NV is never shown as a year                                                                                      |
| A5  | R4: a wine you typed yourself                                                          | No ratings block (a brief grey placeholder is a known P3, not a fail)                                                                |
| A6  | Koopcheck: manual search, choose the X-Wines result                                    | The credit shows under the notice                                                                                                    |
| A7  | Add the same X-Wines record a second time                                              | One wine with two bottles, not two wines                                                                                             |
| A8  | R6: VoiceOver, the largest text size, dark mode, over search, credit, form and ratings | Read in order; nothing cut off; readable                                                                                             |
| A9  | R5: the same flows in English and Dutch                                                | Everything translated; 3.3 in English, 3,3 in Dutch                                                                                  |
| A10 | Screenshots of A1/A2 (R3) and A3 (R1)                                                  | Kept privately                                                                                                                       |

## B. Scanner (C5): real labels and performance

Stays **NO-GO** for everyone until the beta has been evaluated. The full procedure, labels and commands:
`C5-OWNER-CHECKLIST.md` (S1 automated, S2 the owner's 5–10 labels on staging, S3 at least 50 real scans in the beta).
Both switches stay off in `CELLR_FEATURES` until C5a and C5b (`scan_resolver`; `scan_record_text`, never turned on by
`all`).

| #   | Do                                                                                                                                                                                                                                                                                                                                         | Passes when                                                                                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | S2 labels: 5–10 real labels chosen for the dangerous cases (`C5-OWNER-CHECKLIST.md` §0 and §1); photos for the optional bench stay git-ignored                                                                                                                                                                                             | Every dangerous case of §0 that you have is covered (near twins included)                                                                                                             |
| B2  | S2 on the staging Preview, `sprint-004c/IPHONE_CHECKLIST.md` steps as in `C5-OWNER-CHECKLIST.md` §2 (**never 14**): pass A (production's list) in household A, pass B (`scan_resolver,scan_record_text`) in household B                                                                                                                    | Every label scanned once per pass (Single); one Bulk batch of 5 in pass B                                                                                                             |
| B3  | Correctness over S2, and over the beta (S3)                                                                                                                                                                                                                                                                                                | Wrong automatic identifications **0**; wrong vintages **0**; a near twin never "We found it" or a single record; an identical wine reused; offline, blurry or unknown creates nothing |
| B4  | Performance: `/admin/ai` → _Scan routes and speed_; indicative after S2 (pass B against pass A, few scans), decisive over the beta's at least 50 scans against the production baseline of the same weeks                                                                                                                                   | Photo→proposal p50 and p95 no worse; AI calls avoided shown as measured, savings as estimated                                                                                         |
| B5  | Optional laptop benchmark (`pnpm scan:bench`, no paid calls; `pnpm scan:eval` is paid and needs your approval)                                                                                                                                                                                                                             | Routes and local timings noted; synthetic results never stand in for B3                                                                                                               |
| B6  | Decide, in order: the beta GO after S1 and S2; the evaluation after at least 50 beta scans; then C5a; then C5b                                                                                                                                                                                                                             | Each GO only if B3 and B4 hold for the stage before it                                                                                                                                |
| B7  | Activation, in this order: migration `20261213000063` by route A and `pnpm db:types:check` (both done 2026-12-04); the beta (`CELLR_SCAN_BETA`, `CELLR_SCAN_BETA_USER_IDS`, §7); after the evaluation, C5a adds `scan_resolver` to `CELLR_FEATURES`, redeploy, iPhone steps 2, 9, 10, 10b on production; later C5b adds `scan_record_text` | Each step checked before the next. **Rollback:** remove the beta variables or the name, redeploy; no data changes (the migration is additive and inert without the flag)              |

## C. Community reviews (C6, C7): stays closed

Nothing opens without your explicit GO. Order: A2 merged → migration `20261212000062` applied by route A (both done
2026-12-04) → C6 → staging acceptance (session step 3) → a controlled production phase for named testers → evaluation
→ C7 for everyone, each with its own GO.

**The controlled phase is not a technical gate.** Unlike the scanner (`CELLR_SCAN_BETA`), the community has no switch
per person: `community_reviews` and `admin_community_open` are global, so once open, every signed-in account older
than 24 hours can publish and every reader sees the reviews. **Owner's decision of 2026-12-10:** for now only the
staging rehearsal (session step 3); how the production phase is limited is decided after the scanner's evaluation, and
recorded here before C5 below. Building a per-person gate would be new scope.

| #   | Do                                                                                                                                                            | Passes when                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| C1  | **Done 2026-12-04:** `20261212000062_community_hardening.sql` applied by route A; `to_regprocedure('private.review_text_has_link(text)') is not null` is true | true; `verify-api-closed.sql` as expected (22/23), the community still closed |
| C2  | C6: set an admin; open `/admin/reviews` on a phone                                                                                                            | The queue loads; nothing to publish yet                                       |
| C3  | Decide the CELLR weight (`CELLR_COMMUNITY_WEIGHT`, 1–20) and the external cap (`CELLR_EXTERNAL_WEIGHT_CAP`, 10–500), or keep the defaults                     | Recorded decision; the methodology page shows the values used                 |
| C4  | Arrange a moderator for the first 72 hours after C7                                                                                                           | Named privately                                                               |
| C5  | C7 (only after C1–C4): the switch, then `admin_community_open(true, …)`; R7 publish a tasting as a review with consent                                        | Published under the display name only; the private note never appears         |
| C6  | R8: a link, a bare domain or an e-mail address in the text                                                                                                    | Refused, with the message saying why                                          |
| C7  | R9: report it from a second account; R10: hide it as moderator, then try to edit it as its author                                                             | It appears in `/admin/reviews`; hidden; the author cannot undo the moderation |
| C8  | Rollback rehearsed on paper                                                                                                                                   | `admin_community_open(false, …)` first, then remove the name and redeploy     |

## D. Known, not blocking (backlog)

Noted so they are not mistaken for regressions during A–C. None blocks a release.

- P2: the record page's eyebrow reads "From the catalogue"; the place line shows a raw country code; no back control on
  `/about/ratings` and `/catalog` in the home-screen app; the Koopcheck "type manually" button does not wrap at 320 px.
- P3: a skeleton flash before "no ratings"; the about text; the CELLR score wording; the line for NV-only vintages; the
  Koopcheck result's credit; an own wine and its record both listed in search.
- Flaky e2e under load (registered separately, with evidence: issue #193): the Scanner 2.0 Bulk/Premium tests and one
  desktop contrast audit of the scan's record suggestions.
- From the independent review of the release PR (P3): 0062 spends the hourly publish allowance before the daily cap
  refuses (negligible); a review left breaking a NOT VALID check could only be hard deleted (impossible today: no
  reviews exist). The qualifier and country words it asked for before C5b ("roble", "joven", "dulce", "francia") are
  added.
- Cold starts of the search route (about 0.6–1.4 s end to end on a new instance; within the owner's 2,000 ms limit):
  making them cheaper is issue #194.
- Owner decisions: Vercel Observability Plus (cost), the B1.2–B1.5 backup steps, the perf16 growth target.
