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

**Done (2026-12-04):** migrations 0062 and 0063 on staging and production by route A, checked after (`ACTIVATION.md`,
release record); X-Wines `public` on **staging only**, with production's verified rights mirrored (same dataset).

### Before the session (at least 24 hours before step 3)

The test runs on the shielded staging Preview of `sommelier-3-mega/STAGING_PREVIEW.md`: the branch `staging/sommelier`,
whose branch-scoped variables point at the staging database, its own model key and a small AI budget. Every other
Preview uses production's database, so the session never runs on another Preview.

| #   | Who                   | What                                                                                                                                                                                                                                                                     | Check                                                                               |
| --- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| P1  | Claude, on your GO    | Bring `staging/sommelier` up to `main` (a fast-forward: the branch has nothing of its own) and push it: the first build of the staging Preview. Set the branch's `CELLR_FEATURES` to production's list (pass A) and `CELLR_SCAN_ALLOWANCE_FREE` to 150 (see "Limits")    | One READY Preview for the branch                                                    |
| P2  | You, Supabase staging | `STAGING_PREVIEW.md` B3–B4: e-mail sign-in only; Site URL and the one redirect URL = the branch's stable address                                                                                                                                                         | The redirect list holds only that address                                           |
| P3  | You, Supabase staging | B2: the allow-list holds your two test addresses (one entry exists; add the second)                                                                                                                                                                                      | `select count(*) from private.allowed_signups;` is 2                                |
| P4  | You, iPhone + browser | Sign in on the branch address with both addresses; account 1 creates the test household (the scanner and the review), account 2 its own (the report). **At least 24 hours before step 3**: 0062 lets an account publish and report only from 24 hours after its creation | Both signed in                                                                      |
| P5  | Claude, read-only     | Isolation (D1–D3): staging's accounts went up by two, production's did not; then the branch's `CELLR_ADMIN_USER_IDS` = account 1's staging id, and a redeploy (for `/admin/ai` and `/admin/reviews`)                                                                     | Counts as stated; `/admin` opens for account 1 only                                 |
| P6  | You, laptop           | B1: 30–50 consented photos in `eval/scan/photos/` with `expected.json` (the mix of `C5-OWNER-CHECKLIST.md` §1, git-ignored). The staging snapshot for step 1 with the test household's id (Claude gives it): `C5-OWNER-CHECKLIST.md` §3                                  | `eval/scan/catalog.json` holds wines and records (X-Wines is public on staging now) |

**Limits and costs (no change to any budget).** The branch's AI budget stays as set ($1 a day, $5 a month), bounded
again by the test project's hard limit. Measured on production, one label reading costs about $0.0005: the whole
scanner part (two passes, 30–50 photos plus batches of 5, 10 and 20) is roughly 100–200 readings, about $0.05–0.10.
Opening wine pages can start other AI tasks (insight, valuation: about $0.03 each) on the same daily budget: avoid
that during the scans. When the budget is used up the scanner takes its no-AI path, which would spoil pass A; Claude
watches staging's `ai_usage` during the passes and says so at once. A person may make 40 paid readings an hour by
default; P1's 150 for the staging branch only keeps a pass from being cut off (production keeps 40).

### The session

**1. Laptop, about 15 minutes: the route comparison on your real labels (no paid calls).**
`pnpm scan:bench --catalog eval/scan/catalog.json`. It reports, for the **current** scanner (`baseline`: the label text
against CELLR wines, otherwise the model) and the **new** one (database first, `scan_record_text`): the share of photos
recognised **without AI**, the wrong proposals, the model calls per 1,000 scans, the **estimated** cost of each, and the
local step timings. Measured counts and estimated costs stay apart. The paid run (`pnpm scan:eval`) only with your
explicit approval. Keep `eval/scan/bench-report.json` on your machine; give Claude the summary lines only.

**2. iPhone on the staging Preview, about 2–3 hours: the scanner, current against new (B2–B4).** Tell Claude the start
and end time of each pass (UTC or local, say which), **right at the end of it**: the Preview's request logs are kept
for one hour only, the database figures for longer.

- **Pass A, current:** `CELLR_FEATURES` = production's list (no scanner switch). `sprint-004c/IPHONE_CHECKLIST.md`
  steps 1–13 and 15 (**never 14**); every photo once (Single); one Bulk batch each of 5, 10 and 20.
- Claude switches to **pass B, new:** adds `scan_resolver,scan_record_text`, redeploys (about 2 minutes), checks the
  build. The same photos, the same batches.
- For each scan, privately: the screen shown, the wine and year proposed, right or wrong (B3).
- Claude reads per pass, read-only: photo→proposal p50/p90/p95 and the route of each scan (remembered, label text,
  record, model) from `admin_recognition_paths` for your times; the share without AI; the model calls and their
  **measured** cost from `ai_usage`; the **estimated** saving next to it; the request timings from the logs.
  `/admin/ai` → _Scan routes and speed_ shows the same.

**3. Two accounts on the staging Preview, about 45 minutes: community reviews and moderation (C2, C5–C8 as a
rehearsal).** Claude adds `community_reviews` to the branch's switches, redeploys, then
`admin_community_open(true, …)` on **staging**. You: account 1 publishes a tasting as a review with consent (R7: the
display name only, never the private note); tries a link, a bare domain and an e-mail address (R8: refused, with the
reason); account 2 reports it (R9: it appears in `/admin/reviews`); account 1, as moderator, hides it, then tries to
edit it as its author (R10: the moderation holds). Then the rollback rehearsal: `admin_community_open(false, …)` first,
then the switch out and a redeploy; publishing is refused again. Claude closes the staging community and checks it.

**4. Decisions, each on its own evidence.** C5a (`scan_resolver` in production) only if B3 holds for pass B and B4
holds. C5b (`scan_record_text`) only after C5a ran cleanly on production (B7). C7 (community in production) only after
step 3 passed and C1–C4 of section C are done (0062 is in production since 2026-12-04). Claude asks for each GO
separately, with the figures.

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

Stays **NO-GO** until this passes. The full procedure, photo mix and commands: `C5-OWNER-CHECKLIST.md`. Both switches
stay off until then (`scan_resolver`; `scan_record_text`, never turned on by `all`).

| #   | Do                                                                                                                                                                                                                                 | Passes when                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | 30–50 real, consented label photos in `eval/scan/photos/` with `expected.json` (git-ignored; the mix in `C5-OWNER-CHECKLIST.md` §1)                                                                                                | The set covers every kind listed, near twins included                                                                                                                                 |
| B2  | Staging, test household: `sprint-004c/IPHONE_CHECKLIST.md` steps 1–13 and 15 (**never 14**), once with `scan_resolver`, once more with `scan_resolver,scan_record_text`                                                            | Every photo scanned once (Single); one batch each of 5, 10 and 20 bottles                                                                                                             |
| B3  | Correctness over B2                                                                                                                                                                                                                | Wrong automatic identifications **0**; wrong vintages **0**; a near twin never "We found it" or a single record; an identical wine reused; offline, blurry or unknown creates nothing |
| B4  | Performance: `/admin/ai` → _Scan routes and speed_ after the run                                                                                                                                                                   | Photo→proposal p50 and p95 no worse than the previous period; AI calls avoided shown as measured, savings as estimated                                                                |
| B5  | Optional laptop benchmark (`pnpm scan:bench`, no paid calls; `pnpm scan:eval` is paid and needs your approval)                                                                                                                     | Routes and local timings noted; synthetic results never stand in for B3                                                                                                               |
| B6  | Decide                                                                                                                                                                                                                             | GO only if B3 and B4 hold                                                                                                                                                             |
| B7  | Activation, in this order: migration `20261213000063` by route A and `pnpm db:types:check` (both done 2026-12-04); C5a adds `scan_resolver`, redeploy, iPhone steps 2, 9, 10, 10b on production; later C5b adds `scan_record_text` | Each step checked before the next. **Rollback:** remove the name, redeploy; no data changes (the migration is additive and inert without the flag)                                    |

## C. Community reviews (C6, C7): stays closed

Nothing opens without your explicit GO. Order: A2 merged → migration `20261212000062` applied by route A (both done 2026-12-04) → C6 → C7.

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
