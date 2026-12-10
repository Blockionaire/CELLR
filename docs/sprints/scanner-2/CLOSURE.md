# Scanner 2.0 — formal acceptance and close of Mega Sprint A

**Accepted by the owner on 2026-12-03** as production functionality within the controlled test phase (a limited group
of test users). Mega Sprints A, A.1, A.2 and A.3 are closed. Mega Sprint B starts only on the owner's next explicit
instruction.

Earlier reports stay as they were: [`REPORT.md`](./REPORT.md) (A), [`REPORT-A1.md`](./REPORT-A1.md) (hardening),
[`REPORT-A2.md`](./REPORT-A2.md) (release readiness). Runbook and rollback: [`RELEASE.md`](./RELEASE.md).

Production observations (counts, costs, timings, users) are kept with the owner and are not in this public
repository, by the repository's rules.

## 1. Release record

| Step                    | Result                                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| Pull request            | #182, merged on 2026-12-03 as merge commit `a7baf11633418028e10e18d57f390af0028fa8a5` (tree equal to `768854c`) |
| Production app          | Deployed by Vercel from `main` at `a7baf11`; previous production kept as rollback candidate                     |
| Staging migrations      | 0060 and 0061 applied and verified read-only before the release                                                 |
| Production migrations   | 0060 `scan_sessions` and 0061 `bottle_photo_roles` applied by the owner through `MIGRATIONS.md` §2              |
| Production verification | Read-only: history, tables, RLS, grants, functions, cron job, System Health, runtime errors                     |
| Settings                | None changed: Bulk Scan open, no allowance, no Premium restriction, no automatic paid 2D generation             |

## 2. Acceptance basis

- **Physical staging test: not done.** The staging Preview could not sign in (see #184). The owner chose, knowingly,
  to run the first end-to-end use of Scanner 2.0 against a hosted database and a real model in production, within
  the controlled test phase.
- **Controlled production test by a test user**, then a read-only check:
  - server batch sessions were used: Scanner 2.0 does not run in its fallback;
  - every reading succeeded, with no retries and no corrections to the AI's reading;
  - every add went through the once-only path; no duplicate add, no lost or changed existing stock;
  - no runtime errors, no server or storage errors, System Health healthy;
  - AI cost per reading equal to the old scanner (same model and prompt).
- **User feedback (subjective):** "works very smoothly and well; feels like better scan results than before." The
  recognition model and prompt did not change, so the improvement felt is most likely the workflow (review, merge,
  speed through a batch), not the reading itself.
- **No Critical and no High findings.**

## 3. Open findings and where they are tracked

| Id  | Level   | Finding                                                                                      | Tracked    |
| --- | ------- | -------------------------------------------------------------------------------------------- | ---------- |
| M1  | Medium  | Automatic AI profiles of a batch stop early (likely when the app is backgrounded)            | #183       |
| M2  | Medium  | Physical acceptance: 3D placement, Safari / Home Screen, Android                             | #183       |
| L1  | Low     | Completion summary undercounts a photo that finishes uploading just after completion         | #183       |
| L2  | Low     | First run of `scan-sessions-purge` to be confirmed                                           | #183       |
| L3  | Low     | Ask test users: two bottles of one wine added separately                                     | #183       |
| L4  | Low     | Ask test users: a batch left open with photos read                                           | #183       |
| —   | Infra   | Storage backup, staging credentials, preview isolation, DB function review, WebKit/CI health | #184, #161 |
| —   | Product | Cost column method, free scanning for test users, shared profile reuse                       | #185       |

## 4. Release blockers

**Current controlled test phase: none open.** Scanner 2.0 stays live as it is.

**Public App Store launch** (each must be done or explicitly decided first):

1. M1: the allowed automatic profiles complete reliably (#183).
2. M2: physical acceptance on iPhone (Safari and Home Screen) and Android, including 3D placement (#183).
3. Production Storage backup made and restore proven (#184, #161).
4. Preview deployments no longer reach the production database by default (#184).
5. The database function outside the migrations assessed (#184).
6. WebKit scanner suite green and System Health connected to CI/CD (#184).
7. Owner decisions on Premium, allowances and photo retention (#185); until then scanning stays free.
8. Sign-in e-mail on a professional sender: production on Resend with a verified subdomain (SPF, DKIM, DMARC), its
   rate limit set, delivery watched, a decision on a paid plan (`docs/AUTH-EMAIL.md`; register risk R-AUTH-1).

**Next release that needs a staging test:** staging credentials and sign-in repaired (#184).

Not a blocker for either: L1–L4.
