# Migration queue — proposed order, not permission to apply

GitHub branch-tree snapshot on 2026-12-16. Hosted migration histories were NOT checked in this inventory. The queue is a candidate sequence only; read `../MIGRATIONS.md`, actual branch files and all relevant runbooks. Never modify previously applied migrations or use `--include-all` to bypass ordering.

| Version | Actual filename observed                           | Source            | Repository state |
| ------- | -------------------------------------------------- | ----------------- | ---------------- |
| 0064    | `20261214000064_rate_limit_visibility.sql`         | #198              | Open branch      |
| 0065    | `20261215000065_smart_cellar_layout_cas.sql`       | #130              | On main          |
| 0066    | `20261216000066_shared_racks.sql`                  | #131 / #143 stack | Draft branch     |
| 0067    | `20261217000067_privacy_recovery_ledger.sql`       | #208              | Draft branch     |
| 0068    | `20261218000068_smart_cellar_depth_additive.sql`   | #132              | Draft branch     |
| 0069    | `20261219000069_sommelier_multi_conversations.sql` | #225              | Open branch      |

## Known discrepancies

- #132 description still says 0067 for depth; its actual branch has 0068. #208 uses 0067.
- 0065 is already on main; 0064 is still on an open branch. Do not apply 0065 ahead of a verified coordinated plan.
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
