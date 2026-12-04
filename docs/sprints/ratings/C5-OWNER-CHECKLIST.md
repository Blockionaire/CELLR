# C5 owner checklist: real-label validation and activation of the scan resolver

C5 stays **NO-GO** until this checklist passes (`REAL_LABEL_VALIDATION_PENDING`, `wine-intelligence-mega/RELEASE_CHECKLIST.md`
C4). Nothing here is automated: the repository holds no real label photos, and synthetic labels only time the pipeline. The
release record and the ACTIVATION.md status lines are kept by their owner; this file says what to run and what passes. All
remaining owner acceptances (search and ratings, scanner, community) are listed together in `OWNER-ACCEPTANCE.md`.

Two names, both **off** by default. Note: `all` does turn on `scan_resolver` (so C5 is not "off" in an environment that
uses `all`); `scan_record_text` is named only and never turned on by `all`.

| Step | `CELLR_FEATURES` adds | What changes                                                                                                                                                                                           |
| ---- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C5a  | `scan_resolver`       | After the vision model, the reading is matched against own wines, CELLR wines and records of public sources; a near twin is never "We found it"; a source's record is a suggestion only                |
| C5b  | `scan_record_text`    | Needs C5a and migration `20261213000063`. A label whose printed text names exactly one public record (producer and name, colour known, no contradicting word) is proposed **without** the vision model |

C5b is optional and comes after C5a has run cleanly for a while. Both are suggestions the person confirms: nothing is added,
no record becomes a CELLR wine, and no year is filled in that was not printed.

## 1. Photos (yours, consented, never committed)

30–50 photos in `eval/scan/photos/` with `eval/scan/expected.json` (see `eval/scan/README.md`; both are git-ignored). At
least: clear front label (10+), glare (3), curved/tilted (3), non-vintage (3), back label (2), a wine no source holds (3), a
wine already in the test household (3), near twins: the same wine in another vintage, a Reserva of a plain wine, a white of
a red (3 each), and labels of wines a public source holds (10+, for C5b). Mark the true producer, wine and vintage (`null`
for NV) of each.

## 2. iPhone run (staging, test household)

`sprint-004c/IPHONE_CHECKLIST.md` steps **1–13 and 15**, never step 14 (it switches the source off for everyone). Do it
once with `scan_resolver`, and once more with `scan_resolver,scan_record_text` for the C5b photos. Then scan every photo of
§1 once (Single), and one batch each of 5, 10 and 20 bottles (Scanner 2.0). For each scan write down, privately: the
screen shown ("We found it" / "Is it one of these?" / "A new wine" with or without "Could be this wine"), the wine and year
proposed, and whether that is right.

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
- `/admin/ai` → _Scan routes and speed_ after the run: photo→proposal p50 and p95 no worse than before (the "before / after" table),
  correction rate of record proposals noted, AI calls avoided counted as measured, savings marked as estimated.

Any wrong identification or wrong year is a NO-GO: note the photo, leave the flags as they are and report it.

## 5. Recording

Keep the per-photo notes, `eval/scan/bench-report.json` and screenshots on your own machine (they hold label text and
photos). Only the verdict goes into the release record: date, staging or production, iPhone model and iOS, number of
photos per kind, wrong identifications, wrong vintages, the `/admin/ai` p50/p95 before and after, GO or NO-GO.

## 6. Activation and rollback

1. Migration `20261213000063_scan_record_text` applied (needed for C5b and for the new `/admin/ai` figures; C5a works
   without it). `pnpm db:types:check` clean.
2. C5a: add `scan_resolver` to `CELLR_FEATURES` in the hosting settings and redeploy. Repeat the iPhone steps 2, 9, 10 and
   10b on production with the test household.
3. C5b (later, optional): add `scan_record_text` and redeploy. Watch `/admin/ai` for a week: record proposals, their
   correction rate and wrong-wine count.
4. **Rollback**: remove the name (`scan_record_text`, then `scan_resolver` if needed) and redeploy. No data changes; the
   migration stays (it is additive and does nothing without the flag).
