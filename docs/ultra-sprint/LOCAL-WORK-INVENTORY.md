# Local-only and privately held work — inventory

**Intake record, not validated, not authorisation.** Compiled on 2026-12-16 against `main`
`96fdd2775de96e7eb3ce82c7e986ead67e4d3132`. This file lists work and evidence that exists **outside** the public
repository (local branches, bundles, owner-held documents, pictures, hosted-provider records), so that a new
orchestrator knows what exists, where it is described and what must still be handed over. It contains **no** secrets,
production observations, personal data or private file contents: only names, sizes, checksums and pointers.

Nothing listed here is published, merged, deployed, migrated or activated by this intake. Pushing any of these branches
is **not** authorised: a pushed branch starts a hosted preview build, and the owner has not yet confirmed that preview
isolation is proven (see the INF and RED handovers).

## 1. Redesign phase 3 Git bundle (RED / INF)

| Item                             | Value                                                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| File name                        | `phase3-branches-2026-12-16.bundle`                                                                                      |
| Expected size                    | 105,639,924 bytes                                                                                                        |
| Expected SHA-256                 | `ea3285708eb05b4ce15ddbc630932569a1be1e562466f044372ff0fbe886c161`                                                       |
| Described in                     | [redesign-2.md](handovers/redesign-2.md) (§ "Local-only work and safe transfer plan", RED-010), PR #239                  |
| Stored in GitHub                 | **No, and it must not be uploaded** (105 MB; contains unpublished feature branches)                                      |
| Present in the intake session    | **Yes** (handed over by the owner as a session upload on 2026-12-16)                                                     |
| Intake verification (2026-12-16) | **Size and SHA-256 match. `git bundle verify` passes. All ten branch heads match the Redesign handover.** See § 1.1.     |
| Status of the code in it         | **BUILT, local-only.** Not pushed, not reviewed on GitHub, not merged, not deployed. Tests were not re-run by the intake |

### 1.1 Verification performed

1. `stat` reported 105,639,924 bytes; `sha256sum` reported
   `ea3285708eb05b4ce15ddbc630932569a1be1e562466f044372ff0fbe886c161` (identical to the value above).
2. `git bundle verify` reported "The bundle records a complete history".
3. `git bundle list-heads` lists exactly ten heads. Each head's first seven characters appear in
   [redesign-2.md](handovers/redesign-2.md); all ten match:

| Branch in the bundle               | Head       | Commits beyond `main` `96fdd27` (intake count) | Part of                               |
| ---------------------------------- | ---------- | ---------------------------------------------- | ------------------------------------- |
| `claude/redesign2-3d-measure`      | `867f712c` | 19                                             | phase 3 (measurement)                 |
| `claude/redesign2-3a-cellar`       | `90b5daa0` | 44                                             | phase 3a (cellar)                     |
| `claude/redesign2-3b-wine`         | `fe4b434c` | 25                                             | phase 3b (wine page)                  |
| `claude/redesign2-3b-fonts`        | `ddf98ffd` | 30                                             | 3b fonts (contains 3b)                |
| `claude/redesign2-3c-racks`        | `8e938c92` | 35                                             | phase 3c (racks prototype)            |
| `claude/redesign2-3e-collection`   | `ac1eb5bb` | 84                                             | phase 3e (collection; contains 3a)    |
| `claude/redesign2-3g-perf`         | `51ba4577` | 117                                            | mega sprint 3g (contains 3e)          |
| `claude/redesign2-3g-server-fixes` | `2a3413b3` | 1                                              | 3g server fixes                       |
| `claude/review-dataset-phase3`     | `d23dfa46` | 4 (2 own commits on top of #215)               | review households 6 to 8 (INF-RUI-12) |
| `claude/project-thread-y1eyak`     | `0c72e861` | 197                                            | integration of all, never to merge    |

The counts are `git rev-list --count main..<head>` in a full clone and agree with the Redesign handover's table
(which counts from the older seed baseline `f776f7a`). Whether the nine prepared feature pull requests merge cleanly
into the current `main` was not re-tested by the intake (the Redesign handover reports trial merges: clean, except
`registry.ts` for the review-dataset branch).

### 1.2 Finding: the bundle is not self-contained

The bundle records history down to a cut: its oldest commits have parents that are not inside the file (for example
the parent of a commit from 2026-12-02 is an ancestor of `main` from 2026-12-01). Consequently:

- `git clone phase3-branches-2026-12-16.bundle` on its own **fails** ("remote did not send all necessary objects").
- `git bundle verify` run inside a **shallow** checkout also prints "records a complete history", which does not prove the
  bundle is restorable on its own.
- Restore **works** inside a full (non-shallow) clone of the repository, because the missing parents exist on `main`.
  This was tested on 2026-12-16 in a scratch bare clone: all ten refs were created and `git fsck --connectivity-only`
  reported no missing objects.

Therefore the transfer must always travel with the repository: do not hand over the bundle without telling the receiver
to fetch it into a full clone, and keep a second copy of the bundle (RED-010).

### 1.3 Reproducible, read-only restore procedure

Creates no local branch in the working tree, pushes nothing, changes no hosted setting. Use a **full** clone (not
`--depth`, not `--shallow-since`):

```bash
sha256sum phase3-branches-2026-12-16.bundle
# expected: ea3285708eb05b4ce15ddbc630932569a1be1e562466f044372ff0fbe886c161
stat -c '%s' phase3-branches-2026-12-16.bundle      # expected: 105639924

git clone https://github.com/Blockionaire/CELLR.git cellr-restore
cd cellr-restore
git rev-parse --is-shallow-repository                # expected: false
git bundle verify ../phase3-branches-2026-12-16.bundle
git fetch ../phase3-branches-2026-12-16.bundle 'refs/heads/*:refs/remotes/phase3/*'
git for-each-ref refs/remotes/phase3 --format='%(objectname:short=8) %(refname:short)'   # expect the ten heads above
git fsck --connectivity-only
git log --oneline main..phase3/claude/redesign2-3a-cellar | head
git worktree add --detach ../wt/cellar phase3/claude/redesign2-3a-cellar                # to build or test one part
```

Building or testing the branches follows the Redesign handover (Node 22.18 or newer, `pnpm install` per worktree, local
Supabase stack, fixed ports, no hosted calls). Do not push any branch before the owner confirms preview isolation
(INF-RUI-01) and gives a separate go (RED-011).

## 2. Other local-only and owner-held material named by the handovers

Titles, branch names and paths are given as the handovers state them. The intake saw only the items marked "seen".
Nothing below is stored in the repository, and no value, picture or private file content is reproduced here.

| Area     | Item (as named by the handover)                                                                                                                                                                                                                                                              | Kind                                                              | Handover                                                      | Needed handover action                                                                                                            |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| RED      | Self-contained HTML report "fase 3 en 3g voor en na" (9,187,647 bytes, SHA-256 `34c7340e2646bcabc9211fc778d49a0dbe09329d37e05928fed080d8a8050b89`; 89 embedded pictures; Dutch; seen: text only)                                                                                             | owner-held evidence file                                          | redesign-2.md, RED-010                                        | **Not imported** (size, embedded images, owner-held). Keep with the bundle; stays outside GitHub                                  |
| RED      | Nine pull-request descriptions (`redesign-3/prs/`), Dutch decisions register (`redesign-3/besluiten-fase-3.md`), raw measurements (`perf-before-main-1dcd283/`, `perf-final/`, `perf-3g-final/`), baseline screenshots (`redesign-2/`), phase 4 preflight pictures (`redesign-4/preflight/`) | files in a private assistant project                              | redesign-2.md                                                 | Owner keeps a second copy; descriptions and pictures exist nowhere else; hand to the orchestrator on request                      |
| RED/INF  | Staging icon proposal picture (`review-dataset/staging-icoon-voorstel.png`); old-preview list (`preview-isolation/oude-previews.tsv`)                                                                                                                                                        | owner-held files                                                  | infrastructure-security-redesign-ui.md                        | Re-make the preview list before use (it dates from 2026-12-13)                                                                    |
| INF      | Owner documents: "Voorstel afgeschermde UI-reviewomgeving CELLR", "Handleiding reviewomgeving en scheiding Preview en Production", "Inventaris en verwijderings- en rotatieplan CELLR"                                                                                                       | owner-held documents (Dutch)                                      | infrastructure-security-redesign-ui.md                        | Contain hosted findings by design; must never enter the repository                                                                |
| SC3      | `claude/sc3d-qa-bqvck4` (`554803f9`) with untracked `qa/` screenshots; `claude/legal-dossier-bqvck4` (`3158b5ed`, `b981e420`) and an owner-held ZIP; GO/NO-GO reports v1–v3; Dutch secrets and cloud-account guides (`SECRETS-GEHOSTE-VALIDATIE.md`)                                         | branches and owner-held files                                     | smart-cellar-3d.md, ChatGPT SC3 continuation                  | Branch contents were not verified by the intake (UNVERIFIED); legal material stays outside the repository by the owner's decision |
| BAK      | Owner-held cloud-account guide (phases A–G), local legal dossier, offline escrow keyring; files existing only on #208 (`infra/privacy-ledger/*`, ADR, hosted-validation notes)                                                                                                               | owner-held / branch-only                                          | backup-recovery-sc3d-mega-sprint.md                           | #208 is a draft; keep unmerged until the owner decides                                                                            |
| BAK      | Author scratchpad: an OCR reproduction script and a schema-hash file from a read-only production check ("must never be committed"); password-manager copy of hosting variables                                                                                                               | ephemeral / owner-held                                            | backup-recovery-sharp-edison.md                               | Never commit; confirm the owner holds what is needed                                                                              |
| SCN      | Clean worktree of candidate `c41bb344`; two old worktrees; one stash with an untracked performance harness (`apps/web/e2e/zz-perf.spec.ts`, `apps/web/playwright.perf.config.ts`, `test-results-perf/`)                                                                                      | ephemeral container state                                         | scanner-2.md                                                  | Container may be reclaimed; harness is optional, not needed for the central intake                                                |
| SOP      | Private gallery (202 pictures, 3 films), privacy statement, two scheduled read-only tasks; the build session's working directory (uncommitted files not ruled out)                                                                                                                           | owner-held / unreachable                                          | sommelier-premium.md, ChatGPT SOP                             | Ask the owner to confirm nothing unpushed exists                                                                                  |
| SOI      | Blind-evaluation salt, raw blind holdout outputs (v6, v7), two local budget ledgers (exported once as a checksummed archive to the owner's own assistant session); local worktrees `ux`, `recheck`, `sim/p7-on-p6`, `local/beta-candidate`, `claude/sommelier-v1plus-bench`                  | owner-held, ephemeral                                             | sommelier-intelligence-v1plus-ux.md (SVX-020)                 | **Storage of the archive is unconfirmed (UNVERIFIED)**: the salt protects the blind evaluation; never publish                     |
| SOI      | Returned reviewer forms, read-only cost-query results                                                                                                                                                                                                                                        | owner-held                                                        | sommelier-intelligence-v1plus-consolidation.md                | None for the intake                                                                                                               |
| RAT/WIN  | Four disposable worktrees with identical uncommitted formatter changes; phase D observations left in a scratchpad; real label photos, moderator name, test accounts                                                                                                                          | ephemeral / owner-held                                            | ratings-community--wi-final-release.md                        | Discard the worktrees; observations stay private                                                                                  |
| WIN      | Sender-service and staging mail settings, test accounts, real label photos, production-profile secret name, a temporary validation project                                                                                                                                                   | hosted / owner-held                                               | wine-intelligence-release-project.md                          | Owner-only; do not record values                                                                                                  |
| CST      | Alert-provider evidence, probe tokens, device acceptance of the admin app                                                                                                                                                                                                                    | hosted / owner-held                                               | system-health-costs-system-intelligence.md                    | Owner-only                                                                                                                        |
| APP      | Store-account state, signing keys, reviewer credentials, privacy and terms URLs                                                                                                                                                                                                              | external accounts                                                 | appstore-readiness-chatgpt.md                                 | Owner-only; none exist as evidence yet                                                                                            |
| PRD      | Founder project-chat summaries by date, trademark and domain clearance work, partner contacts                                                                                                                                                                                                | owner-held                                                        | product-strategy-growth-chatgpt-netherlands-partner-launch.md | Owner decides what stays private (§ HANDOVER-INDEX 11)                                                                            |
| Intake   | Originals of the 287 redacted passages (index § 11) and the unredacted handover versions; the ChatGPT originals are the owner's uploads, the Claude originals still exist in the public branches of #231–#239, #241 and #242                                                                 | session scratchpad (ephemeral), owner uploads, public PR branches | HANDOVER-INDEX.md § 11                                        | Owner decides whether to keep a private copy and whether the public branches are rewritten; the intake changed neither            |
| RAT, SC3 | Screenshots, logs, label truth, sender evidence and the permission documents for the source data                                                                                                                                                                                             | owner-held                                                        | ChatGPT RAT, ChatGPT SC3                                      | Owner-only                                                                                                                        |

Not found: no handover declares any other unpushed feature code. The ChatGPT sessions report no checkout of their own.
The two Redesign inventories disagree on whether phase 3 exists beyond the bundle (the ChatGPT RED handover says "no
recoverable refs"; the bundle shows nine branches), see [HANDOVER-INDEX.md § 8](HANDOVER-INDEX.md#8-contradictory-priorities-and-status-claims-to-be-resolved-in-phase-0).

## 3. Rules for any transfer

1. No secrets, tokens, salts, production URLs, project references or personal data enter the public repository, in any
   file, commit message or pull-request description.
2. Feature branches are not pushed during the intake; a push starts a hosted preview build.
3. Every transfer is the owner's decision: the owner names the recipient and the route (re-publication as drafts after
   isolation is confirmed, or a direct hand-over of the bundle to the orchestrator).
4. Evidence that must be shown to a reviewer is shown as a checksum plus a description, never as a copy.
