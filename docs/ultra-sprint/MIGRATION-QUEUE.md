# Migration queue — proposed order, not permission to apply

GitHub branch-tree snapshot on 2026-12-16. Hosted migration histories were NOT checked in this inventory. The queue is a candidate sequence only; read `../MIGRATIONS.md`, actual branch files and all relevant runbooks. Never modify previously applied migrations or use `--include-all` to bypass ordering.

## Update 2026-12-19 — hosted state and the direct-client release

Hosted production and staging both hold 0001–0063 (checked read-only with `migration list`; observations stay with the owner). 0064–0069 are applied nowhere hosted. The next release is the direct-client hardening of `../MIGRATIONS.md` §2a:

1. Merge PR (a), "SEC (a): expand": only 0070, no app code.
2. Apply 0065 and 0070, staging first, then production.
3. Merge #250 (the app and 0071–0075), only once 0070 is applied on production.
4. Apply 0071–0075, staging first, then production.

Each step needs the owner's go. Once 0070 is applied, `db push` refuses any version older than the newest applied one without `--include-all`, which is forbidden. So 0064 (#198) and 0066–0069 must be renumbered above `20261225000075` before they can ship. This supersedes the 0064/0065 pairing in Phase 0 step 2 below: 0065 ships with 0070, and 0064 follows later under a new version.

| Version   | Actual filename observed                                                          | Source            | Repository state                                                                            |
| --------- | --------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------- |
| 0064      | `20261214000064_rate_limit_visibility.sql`                                        | #198              | Renumbered to 0080 (below); #198 is replaced                                                |
| 0065      | `20261215000065_smart_cellar_layout_cas.sql`                                      | #130              | On main; ships with 0070 (§2a step 2)                                                       |
| 0066      | `20261216000066_shared_racks.sql`                                                 | #131 / #143 stack | Draft branch; renumber above 0075 before it ships                                           |
| 0067      | `20261217000067_privacy_recovery_ledger.sql`                                      | #208              | Draft branch; renumber above 0075 before it ships                                           |
| 0068      | `20261218000068_smart_cellar_depth_additive.sql`                                  | #132              | Draft branch; renumber above 0075 before it ships                                           |
| 0069      | `20261219000069_sommelier_multi_conversations.sql`                                | #225              | Open branch; renumber above 0075 before it ships                                            |
| 0070      | `20261220000070_direct_client_expand.sql`                                         | PR (a)            | Draft PR; §2a step 2                                                                        |
| 0071–0075 | `20261221000071_…` to `20261225000075_…`                                          | #250              | Draft PR; §2a step 4                                                                        |
| 0076–0077 | `20261226000076_rls_in_place_fixes.sql`, `20261227000077_server_calls_expand.sql` | SEC-2 (a)         | Draft PR; §2b step 2                                                                        |
| 0078      | `20261228000078_server_calls_close.sql`                                           | SEC-2 (b)         | Draft PR; §2b step 4                                                                        |
| 0080      | `20261230000080_rate_limit_visibility.sql`                                        | replaces #198     | Applied 2026-12-23; `../MIGRATIONS.md` §2d                                                  |
| 0082      | `20270101000082_ai_consent.sql`                                                   | #276              | Applied 2026-12-23; `../MIGRATIONS.md` §2d                                                  |
| 0083      | `20270102000083_pin_attempts.sql`                                                 | #281              | Applied 2026-12-23; `../MIGRATIONS.md` §2e                                                  |
| 0085      | `20270104000085_account_content_deletion.sql`                                     | #319              | Applied 2026-12-24; #343 live; `../MIGRATIONS.md` §2f                                       |
| 0086      | `20270105000086_social_safety.sql`                                                | #318              | Applied 2026-12-24; #343 live; `../MIGRATIONS.md` §2g                                       |
| 0087      | `20270106000087_ai_spend_claim.sql`                                               | #321              | Applied 2026-12-24; #343 live; `../MIGRATIONS.md` §2h                                       |
| 0088      | `20270107000088_deleted_people_in_feedback_reports.sql`                           | #390              | Applied on staging and production; #390 merged; `../MIGRATIONS.md` §2i                      |
| 0089      | `20270108000089_account_avatar_and_wish_merge.sql`                                | #347              | Applied on staging and production; #347 merged; `../MIGRATIONS.md` §2j                      |
| 0090      | `20270109000090_price_lookup_outcomes.sql`                                        | #353              | Applied on staging and production, and in `main`; `../MIGRATIONS.md` §2k                    |
| 0091      | `20270110000091_wijnkelder_import_once.sql`                                       | #404              | Applied on staging and production; #404 merged; `../MIGRATIONS.md` §2l                      |
| 0092      | `20270111000092_open_signup_guards.sql`                                           | #361              | Applied on staging and production; `../MIGRATIONS.md` §2m                                   |
| 0093      | `20270112000093_unfinished_accounts_purge.sql`                                    | #409              | On `main`, installed switched off; `../MIGRATIONS.md` §2n                                   |
| 0094      | `20270113000094_more_grapes.sql`                                                  | #439              | Applied on staging and production; `../MIGRATIONS.md` §2o                                   |
| 0095      | `20270114000095_photo_storage_use_and_rls_helper.sql`                             | #456              | Applied on staging and production; `../MIGRATIONS.md` §2p                                   |
| 0096      | `20270115000096_merge_keeps_data.sql`                                             | #458              | Applied on staging and production; `../MIGRATIONS.md` §2q                                   |
| 0097      | `20270116000097_scan_reservations.sql`                                            | #460              | Applied on staging and production; `../MIGRATIONS.md` §2s                                   |
| 0098      | `20270117000098_checked_wine_profiles.sql`                                        | #464              | Applied on staging and production; `../MIGRATIONS.md` §2r; nothing calls it yet             |
| 0099      | `20270118000099_bottle_art_small.sql`                                             | #482              | Applied on staging and production; `../MIGRATIONS.md` §2t                                   |
| 0102      | `20270121000102_wish_folders.sql`                                                 | draft PR          | Draft, applied nowhere; two reviews and the owner first; `../MIGRATIONS.md`, "Release 0102" |

SEC-2 (`../MIGRATIONS.md` §2b, 2026-12-20) takes 0076–0078 next. Once any of them is applied, 0064 and 0066–0069 must
take versions above the newest one applied.

0085, 0086 and 0087 go to the databases together, in that order, before the one merge of `release/social-and-deletion`
(`../MIGRATIONS.md` §2f–2h). They were applied on staging and production on 2026-12-24, and the release (#343) is merged
and live. 0088 follows as a release of its own (§2i); it replaces a function of 0086, so it never goes before it. 0089 (#347) follows as a release of
its own after 0088 (§2j). 0084 (the postponed Sommelier) is the number of open work that is in no release: it must take a
version above `20270108000089` before it ships.

Sharing wine profiles between households (scanner plan, PR 8) had 0094 in mind and takes 0095 or later.

## Known discrepancies

- #132 description still says 0067 for depth; its actual branch has 0068. #208 uses 0067.
- 0065 is already on main; 0064 is still on an open branch. 0065 ships with 0070 by `../MIGRATIONS.md` §2a (update of 2026-12-19 above).
- #148 carries an older community-hardening migration on its branch; main contains 0062. Compare semantics and provenance before deciding whether #148 is superseded. Do not introduce an old migration simply to merge a PR.
- Older Sommelier 3.0 branches may contain conflicting legacy migration proposals. Reconcile against current main and current architecture decisions; no blanket merge.

## Before each release step

- [ ] Pin exact base and proposed tree; inspect migration filenames, ancestry, SQL dependencies and existing versions.
- [ ] Obtain read-only evidence of staging and production histories separately; keep observations with owner, not in this public file.
- [ ] Validate compatible upgrades, RLS/grants, generated types, backup/restore and rollback strategy with runbook commands.
- [ ] Confirm ordered dry run and owner approval for the specific step; no blanket approval.
- [ ] Apply only through existing authorised procedure, staging first when required; verify and document allowed abstract status.
- [ ] Separate merge, migration, feature activation and acceptance approvals.

Queue owner: to be assigned by orchestrator. Status: UNVERIFIED for actual hosted application of every row.

## Phase 0 sequencing — reviewed 2026-12-18

The sequence below was cross-checked from the branch trees, relative to their common base with main. The files are evidence of proposed schema changes. The queue is frozen for execution pending OD-005.

| Candidate | Source head                             | Decision                                                                                                 |
| --------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 0064      | #198 `67ea6155`                         | Compare independently with each environment before choosing an integration path.                         |
| 0065      | #130 on main                            | Layout CAS. A file in Git is not proof of application.                                                   |
| 0066      | #131 `1124277a`, #143 `3db10190`        | One Shared Racks change inherited by both branches, #208 and #132. Count it once.                        |
| 0067      | #208 `ea042433`                         | Recovery ledger above #143. Require ordered replay evidence before dependent rollout.                    |
| 0068      | #132 `6114f948`                         | Depth above #143, separate from #208. Reconcile on the combined base. Keep exposure disabled.            |
| 0069      | #225 `475a52f9` through #229 `f6d1d4d2` | One conversation migration inherited by all five layers. Order once. Check expiry and access separately. |

1. Capture read-only histories privately for each target when authorised. Compare versions and content against Git. Treat drift and partial application as stop conditions.
2. If neither 0064 nor 0065 has run, verify the ordered pair in isolation. If 0065 already exists without 0064, stop. Determine whether 0064 was applied anywhere before proposing a forward-only reconciliation. Do not silently backfill, rename applied files or use a blanket repair.
3. Exclude old 0051–0053 from #94/#95/#97/#100/#104/#106 and 0056 from #148. Compare the latter with 0062 semantically. Never choose by filename alone.
4. Test fresh installation and upgrade from the verified baseline, old-client compatibility, RLS, rollback and type generation. Re-run the architecture checks. Request staging and production approval separately for each operation. Sequence only selected changes. Reassess any skipped version before a later integration.
