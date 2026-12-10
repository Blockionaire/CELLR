/**
 * THE RESTORE ORDER (docs/BACKUP-RECOVERY.md §7.6, "The order is enforced"): certify releases a restored database only
 * when every mandatory step of THIS restore was recorded, in this order, for its restore point:
 *
 *   ledger_apply  (the ledger's replay; never skipped)
 *   sr_replay     (Shared Racks' replay from the old project; or skipped with a reason code)
 *   storage_restore (the Storage restore with both options, checked by storage-done; or skipped with a reason code)
 *
 * The steps are rows of private.privacy_ledger_audit, written by the steps themselves. A restore starts at its newest
 * 'held' row (the hold that recorded its restore point); rows before it, or for another restore point, do not count.
 * Of each step the newest row counts: a replay that changed something after a later step makes that step stale.
 *
 * A skip the tool cannot check (old_project_unavailable, no_storage_backup) counts only with the owner's approval
 * recorded on it (review run 19, m-b); only shared_racks_not_installed is checked against the database.
 */
export const RESTORE_STEPS = ["ledger_apply", "sr_replay", "storage_restore"] as const;
export type RestoreStep = (typeof RESTORE_STEPS)[number];
/** The one skip reason the tool checks itself; every other skip needs the owner's approval. */
export const CHECKED_SKIP_REASONS: readonly string[] = ["shared_racks_not_installed"];

export interface StepRow {
  id: number;
  event: "held" | "step_done" | "step_skipped";
  step: RestoreStep | null;
  /** ISO time; compared as instants. */
  restorePoint: string;
  objectsDigest: string | null;
  /** When the row was written (the database's clock), ISO; storage-done's report must be newer than its previous step. */
  at?: string;
  /** The row's reason code (a skip's). */
  reason?: string | null;
  /** A skip's recorded owner approval (key id and HMAC), when it has one. */
  approvedBy?: string | null;
}

export type OrderCheck =
  { ok: true; latest: Record<RestoreStep, StepRow> } | { ok: false; reason: string };

const sameInstant = (a: string, b: string) => Date.parse(a) === Date.parse(b);

export function checkRestoreOrder(
  rows: readonly StepRow[],
  recorded: string | null,
  given: string,
): OrderCheck {
  if (!recorded) return { ok: false, reason: "restore_point_not_recorded" };
  if (!sameInstant(recorded, given)) return { ok: false, reason: "restore_point_mismatch" };
  const start = Math.max(
    0,
    ...rows
      .filter((r) => r.event === "held" && sameInstant(r.restorePoint, recorded))
      .map((r) => r.id),
  );
  if (start === 0) return { ok: false, reason: "restore_point_not_recorded" };
  const latest = {} as Record<RestoreStep, StepRow>;
  for (const r of rows) {
    if (r.id <= start || !r.step || !sameInstant(r.restorePoint, recorded)) continue;
    if (r.event !== "step_done" && r.event !== "step_skipped") continue;
    if (r.step === "ledger_apply" && r.event !== "step_done") continue; // never skipped
    const prev = latest[r.step];
    if (!prev || r.id > prev.id) latest[r.step] = r;
  }
  for (const step of RESTORE_STEPS)
    if (!latest[step]) return { ok: false, reason: `step_missing:${step}` };
  for (const step of RESTORE_STEPS) {
    const r = latest[step];
    if (
      r.event === "step_skipped" &&
      !CHECKED_SKIP_REASONS.includes(r.reason ?? "") &&
      !r.approvedBy
    )
      return { ok: false, reason: `skip_not_approved:${step}` };
  }
  for (let i = 1; i < RESTORE_STEPS.length; i++) {
    const before = latest[RESTORE_STEPS[i - 1]!];
    const step = RESTORE_STEPS[i]!;
    if (latest[step].id < before.id) return { ok: false, reason: `step_out_of_order:${step}` };
  }
  return { ok: true, latest };
}

/** May this step be recorded now? Each step needs every step before it, for the same restore. */
export function stepsBefore(
  step: RestoreStep,
  rows: readonly StepRow[],
  recorded: string,
): { ok: true; previous: StepRow | null } | { ok: false; reason: string } {
  const i = RESTORE_STEPS.indexOf(step);
  if (i === 0) return { ok: true, previous: null };
  const partial = checkRestoreOrder(
    [
      ...rows,
      // pretend this step and the ones after it are done now, to check only what must come before
      ...RESTORE_STEPS.slice(i).map((s, k) => ({
        id: Number.MAX_SAFE_INTEGER - (RESTORE_STEPS.length - k),
        event: "step_done" as const,
        step: s,
        restorePoint: recorded,
        objectsDigest: null,
      })),
    ],
    recorded,
    recorded,
  );
  if (!partial.ok) return partial;
  return { ok: true, previous: partial.latest[RESTORE_STEPS[i - 1]!] };
}
