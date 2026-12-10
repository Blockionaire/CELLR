# C5 owner checklist: real-label validation and activation of the scan resolver

C5 stays **NO-GO** for everyone until this checklist passes (`REAL_LABEL_VALIDATION_PENDING`, `wine-intelligence-mega/RELEASE_CHECKLIST.md`
C4). What can be automated is (§0, S1); the real labels are yours (S2) and the beta testers' (S3): synthetic labels only time the pipeline and never stand in for them. The
release record and the ACTIVATION.md status lines are kept by their owner; this file says what to run and what passes. All
remaining owner acceptances (search and ratings, scanner, community) are listed together in `OWNER-ACCEPTANCE.md`.

**The order (owner's decision, 2026-12-10):** staging acceptance (S1 and S2) → a controlled production beta for named
testers (S3, §7, its own GO) → evaluation of the beta (at least 50 real scans, §4) → general activation: C5a, and later
C5b, each with its own GO (§6). The 30–50 owner photos of the original plan (decision D9 of `00-architecture-plan.md`)
are replaced by S2's 5–10 labels plus S3's at least 50 real scans; no criterion is relaxed.

Two names, both **off** by default. Note: `all` does turn on `scan_resolver` (so C5 is not "off" in an environment that
uses `all`); `scan_record_text` is named only and never turned on by `all`.

| Step | `CELLR_FEATURES` adds | What changes                                                                                                                                                                                           |
| ---- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C5a  | `scan_resolver`       | After the vision model, the reading is matched against own wines, CELLR wines and records of public sources; a near twin is never "We found it"; a source's record is a suggestion only                |
| C5b  | `scan_record_text`    | Needs C5a and migration `20261213000063`. A label whose printed text names exactly one public record (producer and name, colour known, no contradicting word) is proposed **without** the vision model |

C5b is optional and comes after C5a has run cleanly for a while, with its own GO. Both are suggestions the person confirms: nothing is added,
no record becomes a CELLR wine, and no year is filled in that was not printed.

## 0. The acceptance in three stages (owner's decision of 2026-12-04)

The owner tests a few labels in person; everything that can be automated is automated; the breadth (at least 50 real
scans) comes from a controlled beta of existing testers in production, measured by the telemetry that already exists.
No criterion of §4 is relaxed: they are split by **when** they are proven.

| Stage                         | Who                                                     | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Proves                                                                                                                             |
| ----------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **S1, automated**             | Claude, no owner time                                   | (a) The full end-to-end suite with every Wine Intelligence feature on (CI by hand on `main`: the scanner specs `scan-resolver`, `scan-records`, `scanner2*` against the local stack); the unit and golden tests of the domain rules (near twins, qualifiers, country words, fail closed). (b) `pnpm scan:bench --synthetic`: pipeline timing per route, cold starts. (c) Staging, read-only on the real catalogue: `find_records_by_label_text` as a signed-in member returns the record its printed producer and name name, several candidates where a source has twins, nothing for a non-member; the catalogue's profile (pairs that can be proposed alone, twin groups, records without colour). (d) The staging Preview's isolation and switches | The rules and the plumbing on real data, without a person                                                                          |
| **S2, owner, 30–45 minutes**  | You, iPhone on the staging Preview                      | 5–10 real labels chosen for the dangerous cases (below), each scanned **once per pass**, pass A in household A and pass B in household B (see "Fair comparison"); Single only, one Bulk batch of 5 in pass B                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Correctness on the cases that can go wrong: no wrong identity, no wrong year, near twins never "found", nothing created on its own |
| **S3, beta, about 1–2 weeks** | 3–10 existing testers, in production, their own bottles | The new scanner for the named testers only (§7), everyone else unchanged; at least 50 real scans in total (S2 counts); Claude reads the figures daily from the telemetry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Breadth: speed, routes, AI calls avoided, measured cost, corrections by real people on real labels                                 |

**The 5–10 labels of S2 (one of each where you have it):** a wine a public source holds, clear front label (the record
route); the same wine in another vintage (the year must be the printed one); a Reserva or Crianza of a plain wine
(never the plain one); a white of a red of the same name; a non-vintage wine (never a year); a wine no source holds
(the model, a new wine); a wine already in household A (pass A) or B (pass B) (reused, no duplicate); one blurry or
glare photo (nothing created on its own). Optional: a back label, a Spanish label with Roble or Joven.

**Fair comparison of the old and the new scanner.** The two must see the same labels without one helping the other:

- _Caches._ The identical-photo recall is keyed by the household and the processed photo, and applies to both scanners
  before any switch is read; a wine saved in pass A becomes the household's own wine and would change pass B's route.
  So pass A runs in **household A** and pass B in **household B** (account 2's own household), each photo is taken
  **fresh** per pass (never re-uploaded from the library), and recall hits are reported apart, never counted as a
  route of either scanner.
- _The same labels._ The primary comparison is per label on the identical photo set: `scan:bench` (both pipelines on
  the same OCR text, no cache, no network) and S2's per-label notes. Totals across different labels (S3 against the
  production baseline) are read per route, never as one share.
- _The same conditions._ One device and network for both passes; cold starts reported apart (`--cold-starts`, and the
  first scan after a deploy); measured cost (`ai_usage`) and estimated saving kept apart.
- _What cannot be measured._ For the model route a wrong proposal is visible only through `catalog_scan_signals`
  (catalogue learning on, the person counted) or the S2 notes; for the label-text and record routes
  `admin_recognition_paths` derives it after the fact (accepted, year changed, different wine, unsaved). Said so in
  every readout.

**What Claude reads, automatically, per pass or per beta day** (read-only; counts and timings, no person, wine or
text): `admin_recognition_paths(from, to)` on the exact window (routes: recall, label text, record, model; photo→
proposal p50/p90/p95 per route; vision calls and measured cost; outcomes of text and record proposals), the derived
AI calls avoided and estimated saving (`/admin/ai` shows the same for 7/30/90 days), `ai_usage` for the model calls,
and, for S3, the same queries limited to the beta's households. Scans of people with Do Not Track send no timing; the
readout says how many were timed.

**S1 result, 2026-12-10.** (a) CI by hand with every feature on (`main` at `8e86d6d`, the e2e suite against the
server with `CELLR_FEATURES=all,…`): every scanner spec passed, 0 failed (`scan-resolver`, `scan-records`, `scan`,
`scan-api`, `scan-provenance`, `scan-sessions-api`, `scanner2*`). 17 tests elsewhere failed, all outside the scanner. Checked: the Smart Cellar gate specs assert the default
(404) while this server asks for the Smart Cellar on a production build (403, 200), and one desktop contrast audit is
the known flake of issue #193. Not checked one by one: the Sommelier, Tonight, premium and reserved-bottle specs,
read as the Sommelier parts (`fallback` among them) this server also turns on. Not a scanner
finding; making those specs aware of the all-on server is test work outside this sprint. (b) `pnpm scan:bench --synthetic`, 16 fictitious labels × 3: wrong identities 0 and wrong
vintages 0 for both pipelines; the new pipeline proposes 27 of 48 without the model (baseline 12), local
photo→proposal p50 253 ms and p95 285 ms (baseline 256 and 326); estimated model calls 0.71 against 1.22 USD per 1,000
scans; Bulk 5/10/20 about 200–210 ms a bottle locally. Timing only, never accuracy. (c) Staging, read-only, in a
rolled-back transaction: `find_records_by_label_text` returns 1 record for a member and a producer-and-name pair that
names one record, 2 for a twin pair, nothing for the producer alone, a non-member or no user. Catalogue profile: 100,646
active public records; 100,304 producer-and-name pairs name one record, 165 name several (twin groups); every record
has a colour. (d) Staging `verify-api-closed.sql` 22/23 (only "no provider public" false, by design); staging's
migrations equal `main`'s; production has no `CELLR_SCAN_BETA` (nobody in the beta).

### Criteria: before the beta, and during it

| Criterion (§4, unchanged)                                       | Before the beta (S1 + S2)                                | During the beta (S3)                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Wrong automatic identification = 0                              | S1 green; 0 in S2                                        | 0 reported or derived; any one stops the beta (below)                                             |
| Wrong vintage = 0                                               | 0 in S2                                                  | 0; year corrections of record and text proposals read daily                                       |
| Near twins never "found", never a single record; own wine first | S1 rule tests; the S2 near-twin labels                   | the rule holds in the derived outcomes ("different wine" after a record proposal is investigated) |
| Confirmation by the person; nothing created on its own          | S1 e2e; S2 blurry/offline                                | unchanged by construction; no "unsaved" anomaly                                                   |
| Privacy, security                                               | S1 grants and isolation; staging `verify-api-closed.sql` | production `verify-api-closed.sql` unchanged; only counts read                                    |
| Speed: photo→proposal p50 and p95 no worse                      | S2 pass B against pass A (indicative, few scans)         | at least 50 scans: beta p50/p95 per route against the production baseline of the same weeks       |
| AI calls avoided, measured cost                                 | S1 bench (estimated)                                     | measured, and the estimated saving next to it                                                     |
| Rollback                                                        | rehearsed on staging (switch out, redeploy)              | remove `CELLR_SCAN_BETA`, redeploy: everyone back at once                                         |

**Stop rule of the beta:** a wrong identity or a wrong year proposed without the person choosing it, a record proposed
for a near twin, a security or privacy finding → Claude removes `CELLR_SCAN_BETA` from production and redeploys at
once (no data changes), then reports. **After the beta:** C5a (for everyone) is a separate GO, with the beta's figures.

## 1. Labels (S2: yours, 5–10)

The 5–10 real labels of §0, one of each dangerous case you have: the record route, another vintage, a Reserva or Crianza
of a plain wine, a white of a red, a non-vintage wine, a wine no source holds, a wine already in the household, one
blurry or glare photo. Write down privately the true producer, wine and vintage (NV: none) of each before scanning.

Optional, for the no-cost bench of §3 only: the same labels as photos in `eval/scan/photos/` with
`eval/scan/expected.json` (see `eval/scan/README.md`; both git-ignored, `null` vintage for NV). The breadth (glare,
curved, back labels, many record labels for C5b) comes from the beta's at least 50 real scans (S3), not from a larger
owner set.

## 2. iPhone run (S2, the staging Preview)

Two passes on the staging Preview (`OWNER-ACCEPTANCE.md`, session steps 1 and 2): **pass A** with production's
`CELLR_FEATURES` in household A, **pass B** with `scan_resolver,scan_record_text` added in household B, a fresh photo
of each label per pass (see "Fair comparison"). Scan each label of §1 once per pass (Single) and one Bulk batch of 5 in
pass B. The offline and blurry checks of `sprint-004c/IPHONE_CHECKLIST.md` (steps 7–9) are part of pass B; never step 14
(it switches the source off for everyone). For each scan write down, privately: the screen shown ("We found it" / "Is it
one of these?" / "A new wine" with or without "Could be this wine"), the wine and year proposed, and whether that is
right.

## 3. Laptop benchmark (optional, no paid calls)

```bash
pnpm scan:bench --synthetic                      # pipeline timing only: says nothing about accuracy
psql "$STAGING_DATABASE_URL" -X -At -v household="'<test household id>'" \
  -f scripts/scan-eval/catalog-snapshot.sql > eval/scan/catalog.json
pnpm scan:bench --catalog eval/scan/catalog.json  # your photos: routes, wrong proposals, OCR and local timing
pnpm scan:eval                                   # optional, PAID: the vision model on the same photos
```

`scan:bench` never calls the model. Its cost line is an estimate (the budget's upper bound, or `--per-call-usd` with
the measured average from `/admin/ai`). Upload, network, model latency and render come from the device run and `/admin/ai`.

## 4. Pass criteria (all must hold)

- **Wrong automatic identification = 0**: no "We found it" for a wine that is not the bottle, and no proposal without the
  model (`scan:bench` "WRONG", or a record proposed by C5b) that is the wrong wine.
- **Wrong vintage = 0**: a year shown is always the printed one; a missing year is fine (the person fills it in).
- Near twins (vintage, Reserva, colour) are never "We found it" and never a single record; the household's own wine comes
  before a source's record.
- Adding from a suggestion reuses an identical wine the household already has (no duplicate) and shows the source under
  _Sources & reliability_ only for a newly created wine.
- Offline, blurry or unknown: nothing is created by itself (steps 7–9).
- `/admin/ai` → _Scan routes and speed_: photo→proposal p50 and p95 no worse than before (the "before / after" table),
  correction rate of record proposals noted, AI calls avoided counted as measured, savings marked as estimated.
  Indicative after S2 (few scans); decisive over the beta's at least 50 scans.

Which stage proves which criterion: the table "Criteria: before the beta, and during it" in §0. Any wrong
identification or wrong year in S2 is a NO-GO for the beta; in the beta it is the stop rule of §0. Note the label, leave
the flags as they are and report it.

## 5. Recording

Keep the per-photo notes, `eval/scan/bench-report.json` and screenshots on your own machine (they hold label text and
photos). Only the verdict goes into the release record: date, staging or production, iPhone model and iOS, number of
photos per kind, wrong identifications, wrong vintages, the `/admin/ai` p50/p95 before and after, GO or NO-GO.

## 6. Activation and rollback

1. Migration `20261213000063_scan_record_text` applied (needed for C5b and for the new `/admin/ai` figures; C5a works
   without it). `pnpm db:types:check` clean. **Done 2026-12-04.**
2. S1 and S2 passed (§4) → the beta of §7, with its own GO.
3. Evaluation: at least 50 real scans in the beta, no stop rule triggered, §4 over the beta's figures. Claude writes the
   readout (counts and timings only); no switch changes.
4. C5a, with its own GO after the evaluation: add `scan_resolver` to `CELLR_FEATURES` in the hosting settings and
   redeploy; the beta variables can then go. Repeat the iPhone steps 2, 9, 10 and 10b on production with the test
   household.
5. C5b (later, optional), with its own GO after C5a ran cleanly: add `scan_record_text` and redeploy. Watch `/admin/ai`
   for a week: record proposals, their correction rate and wrong-wine count.
6. **Rollback**: remove the name (`scan_record_text`, then `scan_resolver` if needed), or the beta variables, and
   redeploy. No data changes; the migration stays (it is additive and does nothing without the flag).

## 7. The scanner beta (production, named testers only)

The scanner switches in `CELLR_FEATURES` are global; the beta gives the new scanner to named people only, without a
flag platform: `CELLR_SCAN_BETA` (`scan_resolver`, optionally `scan_record_text`) and `CELLR_SCAN_BETA_USER_IDS` (their
Supabase Auth user ids), both Production, both needed, read on the server per request; everyone else keeps exactly
`CELLR_FEATURES`' scanner. Unset, empty or one malformed id: nobody.

1. **Only after S1 and S2 passed, and only with the owner's GO for the beta.** The testers agree to take part.
2. Claude sets both, redeploys, checks the build and that a non-tester's scan is unchanged.
3. Start with `scan_resolver`; add `scan_record_text` after a few clean days, with its own GO.
4. Daily readout (§0), the stop rule of §0, at least 50 scans before the evaluation (§6 step 3); C5a is a separate GO.
5. **Undo:** remove `CELLR_SCAN_BETA` (or the ids) and redeploy. No data changes.
