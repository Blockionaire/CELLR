# Mega Sprint A — Scanner 2.0: report

> **Continued in [`REPORT-A1.md`](REPORT-A1.md)** (Mega Sprint A.1, final hardening). Several limitations listed in
> sections 9, 10 and 13 below were closed there; where the two reports disagree, A.1 is the later word.

Written at the end of the sprint, against `main` at `dde78ef` (the merge of PR #176). What is stated as verified was
run in this sprint's environment (a cloud container: desktop Chromium emulating phone sizes, the local no-Docker
stack, a programmed model). Nothing here was run on a physical phone, against production, or with a real model call.

## 1. What changed, in one paragraph

The scanner has two modes, Single and Bulk; "Same wine" is gone because the quantity is on every review. Bulk Scan is
a collection import: the camera stays open while photos drop into a tray, a workspace shows every photo with what it
is and where it stands, confident readings are approved on their row and added together, everything else is checked
on the review with "Confirm & next", and a last screen says what went in and where. A batch survives a refresh or the
app being closed. Behind it the server knows a batch as a session, bounds it, adds bottles once per key, and can
restrict Bulk Scan to Premium households; that restriction ships switched off.

## 2. Implemented

| Area               | What                                                                                                                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modes              | Single \| Bulk switch beside the title; Smart is a domain mode with an entitlement and no screen (`features/scan/modes.tsx`, `packages/domain/src/scan-plan.ts`)                                                                                                 |
| Single             | Quantity on the review as before, now the only way to add several of one wine (one reading); "Add" in a bar fixed above the tab bar on phones; add carries an idempotency key                                                                                    |
| Bulk capture       | Tray over the viewfinder with per-photo state, counter, "Review", remove / retake (`capture.tsx`)                                                                                                                                                                |
| Workspace          | Four numbers, five groups, inline approval with quantity, merge after an explicit yes (undoable), "Add N reviewed bottles" with one destination, per-photo menu, discard (`bulk-workspace.tsx`)                                                                  |
| Batch review       | Position in the batch, "Confirm & next" / "Confirm & finish", skip, the batch's destination offered, compact photo invitation (`scan-review.tsx`)                                                                                                                |
| Completion         | Wines, bottles, destinations, unplaced, left out, not read, bottle photos sent, new batch keeping the destination (`bulk-complete.tsx`)                                                                                                                          |
| Durable batch      | IndexedDB per user and household, photos kept only until read, 7-day retention, restore never reads by itself, cleared on sign-out (app and admin) and account deletion (`session-store.ts`, `use-series.ts`)                                                    |
| Server             | Scan sessions (30 distinct photos: 20 on screen plus 10 retakes; 3 readings per photo), plan-aware scan allowance, Bulk policy `open` / `premium` with an intro allowance, once-only adds (`server/scan-sessions`, migration `20261210000060_scan_sessions.sql`) |
| Bottle photography | Three named places (front, back, extra), drawn framing guide, on-device advice (blur, exposure, cut-off), duplicate-file refusal, hard refusal of photos the server would reject as too small, account purge sweeps the person's whole folder                    |
| Cost control       | Wines added from a batch do not get their AI profile written automatically; offline readings fail at once instead of being sent later by themselves                                                                                                              |

## 3. Agent workstreams

The lead fixed the contracts (queue item shape, session API, error codes, file ownership) and built the screens and
the integration. In parallel, each with its own files in one working tree:

| Agent                | Delivered                                                                                           | Verified by the agent                                              |
| -------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Backend and security | Domain rules, migration, session service and routes, once-only adds, gate, cost and security doc    | Domain 2155, web unit 376 (its files), DB 1947 tests; ad hoc races |
| Queue and durability | Queue extensions, snapshot/restore, IndexedDB store, `useBulkSession`                               | 78 unit tests                                                      |
| Bottle photography   | Picker with places, quality checks, compact invitation, purge sweep, lifecycle doc                  | 117 unit tests; the storage sweep only against a stand-in bucket   |
| Architecture         | Register 1.16.0: component `svc-scan-sessions`, 13 edges with code evidence                         | Register tests green                                               |
| Independent review   | 13 findings, none critical or high                                                                  | By reading; ran nothing                                            |
| QA                   | Ported specs and `e2e/scanner2.spec.ts`; **the agent stopped on a usage limit before running them** | Nothing: the lead ran, fixed and completed the suite (section 10)  |

Integration found three contract mismatches (the start response's shape, the completion body, a 422 that became a
replay) and resolved them in the client.

## 4. Before and after

Pictures: `docs/sprints/scanner-2/shots/before` (22) and `shots/after` (46), five screen sizes, light and dark for the
iPhone 13 size. Made by `e2e/scanner2-visual.spec.ts` (run by hand with `SCANNER2_SHOTS=1`).

| Screen        | Before                                                             | After                                                                                |
| ------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Scanner entry | Title, a three-way mode bar and a hint line above the viewfinder   | Title and a compact switch on one line; the viewfinder is taller                     |
| Bulk capture  | A counter link; the batch list below the fold, under the tab bar   | Tray, counter and "Review" inside the viewfinder                                     |
| Batch list    | A row of badges and a list under the camera, three buttons per row | A workspace of its own: four numbers, groups, one action per row, the rest in a menu |
| Review        | "Add" at the end of a screen about 2.5 phone heights long          | "Add" fixed above the tab bar from the moment the review opens                       |
| Batch review  | Same screen as single, two ghost buttons at the end                | Position in the batch, "Confirm & next", straight on to the next photo               |
| Batch end     | One line: "2 photos added · 0 skipped · 0 not read"                | A screen with wines, bottles, destinations and what was left out                     |

Defects found by looking and fixed: workspace rows overlapping mid-animation (layout animation removed), three stacked
"skipped" toasts over the last screen (toast removed), the page title above a batch review (removed), the add bar
under the raised Scan button (moved up).

## 5. Interaction cost

Counted on the screens, not measured with people:

- A confident single scan: photo, then one tap on "Add 1 bottle" without scrolling (before: scroll to the end first).
- N confident wines in Bulk: N photos, "Review", N taps to approve, "Add", a destination, confirm: N + 4 taps after
  the photos. Before: per wine "Add", scroll, "Add 1 bottle": 2N taps and N scrolls.

## 6. Architecture

- New server component `svc-scan-sessions` with three routes, four private tables, nine functions, one pg_cron job
  and four settings; `svc-scans` asks it before a batch photo is kept or read; `svc-cellar` adds once per key.
- The client batch is device-side state (IndexedDB), modelled inside `app-pwa`.
- `pnpm architecture:impact`: 24 structural changes; register version 1.16.0.
- The purge job is in the health catalogue, so System › Health will show `cron.scan-sessions-purge` as not healthy on
  a database where migration 0060 is not applied.

## 7. AI cost and usage controls

Details and formulas: `ENTITLEMENTS-AND-COSTS.md`. Estimates from the code's own price table, not production figures.

| Case                                            | Paid readings | Estimate      |
| ----------------------------------------------- | ------------- | ------------- |
| One single scan (any quantity)                  | 0 or 1        | about $0.0006 |
| A 20-photo batch, every photo read by the model | 20            | about $0.011  |
| The same with 10 retakes                        | 30            | about $0.017  |
| Hard ceiling of one session (30 photos × 3)     | 90            | about $0.05   |

Controls: one reading per photo whatever the quantity; cache and label-text hits cost nothing; retries explicit;
restore never reads; the session refuses before anything is spent; the per-person allowance and the platform budget
are unchanged; batch adds skip the automatic wine profile. **Not enforced:** a free household can still send single
scans one after another within its allowance. Premium protects the session endpoints, the allowance per plan and the
intro allowance, not the model itself.

No paid call was made in this sprint: every reading went to the local stack's programmed model.

## 8. Security and privacy

Checked by the independent review by reading, and by tests where named:

- Household isolation of sessions and plans (DB tests, e2e: another household's session is refused).
- Migration hygiene: `search_path` set, RLS on, grants revoked, session functions service-role only, the keyed insert
  runs under the caller's own RLS (DB tests).
- Premium bypass: the Bulk switch is locked, `POST /scan-sessions` is refused for a free household and allowed once
  the plan is Premium, single scanning still works (e2e on a server with the `premium` policy).
- Idempotency: key scoped per household, a repeat never inserts (unit, DB, e2e).
- Storage sweep cannot leave the person's own folder (unit tests with a stand-in bucket; **not run against real
  Supabase Storage**).
- Sessions hold counts and ids only. The device record holds label photos not yet read and what was read, for at
  most 7 days, and goes on sign-out and account deletion.

Open, by decision or for lack of time (also in section 13): no server-side duplicate detection of bottle photos by
content; photo roles are stored as order only; sent bottle photos have no retention limit or withdrawal.

## 9. Performance

Same machine, same local stack, desktop Chromium at phone sizes, one run each. These are not production timings and
single runs are noisy.

| Step (iPhone 13 size, light)  | Before       | After        |
| ----------------------------- | ------------ | ------------ |
| Navigation to shutter visible | 271 ms       | 424 ms       |
| Photo to review               | 904 ms       | 930 ms       |
| "Add" to the added screen     | 912 ms       | 932 ms       |
| Batch photos until all read   | 3 in 1988 ms | 5 in 3595 ms |

Reading: no step got faster in machine time, and none is claimed to. Across the five sizes the shutter appeared after
271–442 ms before and 424–500 ms after; one run each cannot tell a regression from noise, and this was not
investigated further. The batch reads about 0.7 s per photo both times (two at once, unchanged). What improved is the
number of taps and scrolls (section 5). Memory, battery and upload size were not measured.

## 10. Automated tests

Run by the lead at the end of the sprint:

| Check                                                                                                                             | Result                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                                                                | pass                                                                                                                                                                                                                                                  |
| `pnpm --filter @cellr/web test`                                                                                                   | 2103 passed, 13 skipped                                                                                                                                                                                                                               |
| `pnpm db:test`                                                                                                                    | 1947 passed, 0 failed                                                                                                                                                                                                                                 |
| `pnpm db:types:check`, inventory check, migration immutability, e2e suites check, bundle secrets                                  | pass                                                                                                                                                                                                                                                  |
| e2e, phone: scanner specs (scanner2, scan, camera, live, sessions API, photo invite, back label)                                  | final run after the last build: 73 tests, 72 passed; the one failure expected a toast removed on purpose, was updated and rerun passing. An earlier run that also took scan API/records/resolver/provenance: 94 tests, 92 passed, both failures fixed |
| e2e, desktop: scanner specs                                                                                                       | 65 passed, 7 skipped, 1 failed on a test-helper collision; fixed, rerun alone 3/3                                                                                                                                                                     |
| e2e, phone: wider regression (photos, cellar, flows, account, home, add-to-spot, milestone1, language, cleanup, sprint p/r/s/t/u) | 134 passed, 3 skipped                                                                                                                                                                                                                                 |

Not run: the whole e2e suite in one go, the 3D suite, the WebKit configuration, and the complete scanner set once
more on desktop after the very last fixes. CI on the pull request is the full run.

Defects the tests found in the product, all fixed: offline readings hung for ever and would have been sent by
themselves on reconnect; the fixed add bar covered the review's last control; workspace buttons under 44 px; a
scrollable row without keyboard access; tab-bar labels under 4.5:1 over dark content (tab bar opacity 90% → 95%, a
change outside the scanner).

## 11. Physical-device acceptance still to do

Browser emulation proves none of this:

1. Live camera on iOS Safari and as a Home Screen app: permission prompt, grant kept between photos, release in the
   background, and that the tray does not cover the framing area on a notch device.
2. Android Chrome: the same, plus the system photo picker for several photos at once.
3. Shutter latency and the capture flash; haptics (Android only: iOS Safari has no vibration API).
4. The fixed "Add" bar with the on-screen keyboard open (price, vintage) on iOS and Android.
5. A 20-photo batch on an older phone: memory, heat, scrolling the workspace.
6. Recovery: lock the phone, switch apps, kill the app mid-batch, lose signal mid-batch; a private window (no
   IndexedDB).
7. Bottle photo advice on real photos: the thresholds were set on synthetic pictures only.
8. Dark mode outdoors and one-handed reach on a large phone.

## 12. Migrations and deployment prerequisites

- **One additive migration**, `20261210000060_scan_sessions.sql`. Not applied anywhere but the local stack. Apply only
  by `docs/MIGRATIONS.md` §2, on the owner's decision.
- Order: merge and deploy first (without the migration the app behaves as before: local batches, unkeyed adds), then
  the migration, then, only if wanted, the settings.
- Never set `CELLR_BULK_SCAN` to `premium` before the migration is applied: Bulk Scan would be refused for everyone.
- Unverified on hosted Supabase: the pg_cron job, and the Storage `list`/`remove` calls of the purge sweep.
- No setting is needed for today's behaviour. Nothing commercial is switched on.

## 13. Known limitations and risks

1. A free household can scan one by one within its allowance (section 7).
2. Two tabs on one batch overwrite each other's record; there is no cross-tab lock.
3. A reading whose answer arrives after the screen was left is not kept; resuming pays for it again.
4. A photo removed from the tray still counts toward the session's 30.
5. Wines added from a batch have no AI profile until it is asked for on the wine's page. This is a product decision
   made here for cost; it is one option of `useAddBottles` to reverse.
6. `unmerge` after the target's quantity was lowered by hand can leave one bottle too many on the target.
7. Review findings not addressed: many polite live regions on the workspace; unused exports (`sameWineAs`,
   `nextReady`).
8. The device record is cleared on sign-out only on that device and only when sign-out is tapped; an expired session
   leaves it until the 7-day purge runs on the next visit to the scanner.
9. Bottle photos: roles stored as order, no server-side duplicate detection by content, no retention limit.
10. Everything is in one pull request. The work was integrated in one tree and splitting it afterwards was judged
    riskier than a single reviewed change.

## 14. Preparation for Mega Sprint B (Smart Scan)

- `SCAN_MODES` in the domain already contains `smart`, and `ScanAccess.smart` is the entitlement answer the screen
  reads (always "not available" now).
- Adding the mode to the screen is one entry in `features/scan/modes.tsx` plus its stage in `scan-screen.tsx`; the
  lock and gate sheet used for Bulk apply as they are.
- Sessions, the once-only add, the durable batch and the workspace are mode-agnostic: a Smart Scan that proposes
  several wines from one photo can feed the same queue items and reuse review, merge, bulk add and completion.
- To decide first: the cost model (one photo, several wines), a `budget.ts` task entry (new paid paths are closed by
  default there), and whether Smart shares the session cap.
