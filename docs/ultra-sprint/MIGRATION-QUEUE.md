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
