import { describe, expect, it } from "vitest";
import { checkRestoreOrder, stepsBefore, type StepRow } from "../src/order";

const RP = "2027-01-05T03:00:00Z";
const OTHER = "2027-01-04T03:00:00Z";
let next = 1;
const row = (
  event: StepRow["event"],
  step: StepRow["step"] = null,
  restorePoint = RP,
): StepRow => ({ id: next++, event, step, restorePoint, objectsDigest: null });
const held = (rp = RP) => row("held", null, rp);
const done = (step: NonNullable<StepRow["step"]>, rp = RP) => row("step_done", step, rp);
const skipped = (step: NonNullable<StepRow["step"]>, rp = RP): StepRow => ({
  ...row("step_skipped", step, rp),
  reason: step === "sr_replay" ? "old_project_unavailable" : "no_storage_backup",
  approvedBy: "k1:00ff",
});

describe("the restore order (certify, BACKUP-RECOVERY §7.6)", () => {
  it("passes with every step done, in order, for this restore point", () => {
    const r = checkRestoreOrder(
      [held(), done("ledger_apply"), done("sr_replay"), done("storage_restore")],
      RP,
      RP,
    );
    expect(r.ok).toBe(true);
  });

  it("passes with the optional steps skipped (with a reason, recorded by the operator command)", () => {
    expect(
      checkRestoreOrder(
        [held(), done("ledger_apply"), skipped("sr_replay"), skipped("storage_restore")],
        RP,
        RP,
      ).ok,
    ).toBe(true);
  });

  it.each([
    ["nothing at all", [], "step_missing:ledger_apply"],
    ["no ledger apply", ["sr", "st"], "step_missing:ledger_apply"],
    ["no Shared Racks replay (neither done nor skipped)", ["la", "st"], "step_missing:sr_replay"],
    ["no Storage step", ["la", "sr"], "step_missing:storage_restore"],
    ["only the ledger apply", ["la"], "step_missing:sr_replay"],
  ])("refuses a missing step: %s", (_label, steps, reason) => {
    const map = {
      la: () => done("ledger_apply"),
      sr: () => done("sr_replay"),
      st: () => done("storage_restore"),
    };
    const rows = [held(), ...(steps as (keyof typeof map)[]).map((s) => map[s]())];
    expect(checkRestoreOrder(rows, RP, RP)).toEqual({ ok: false, reason });
  });

  it("a skipped ledger apply does not count (it can never be skipped)", () => {
    const r = checkRestoreOrder(
      [held(), skipped("ledger_apply"), done("sr_replay"), done("storage_restore")],
      RP,
      RP,
    );
    expect(r).toEqual({ ok: false, reason: "step_missing:ledger_apply" });
  });

  it.each([
    [
      "Shared Racks replay before the ledger apply",
      ["sr", "la", "st"],
      "step_out_of_order:sr_replay",
    ],
    [
      "Storage before the Shared Racks replay",
      ["la", "st", "sr"],
      "step_out_of_order:storage_restore",
    ],
    ["Storage before the ledger apply", ["st", "la", "sr"], "step_out_of_order:storage_restore"],
    ["Storage first, then both replays", ["st", "sr", "la"], "step_out_of_order:sr_replay"],
    [
      "a ledger apply that changed something after Storage (Storage is stale)",
      ["la", "sr", "st", "la"],
      "step_out_of_order:sr_replay",
    ],
    [
      "a Shared Racks replay that changed something after Storage",
      ["la", "sr", "st", "sr"],
      "step_out_of_order:storage_restore",
    ],
  ])("refuses the wrong order: %s", (_label, steps, reason) => {
    const map = {
      la: () => done("ledger_apply"),
      sr: () => done("sr_replay"),
      st: () => done("storage_restore"),
    };
    const rows = [held(), ...(steps as (keyof typeof map)[]).map((s) => map[s]())];
    expect(checkRestoreOrder(rows, RP, RP)).toEqual({ ok: false, reason });
  });

  it("refuses steps recorded for another restore point, or before this restore's hold", () => {
    // every step for another restore point
    expect(
      checkRestoreOrder(
        [
          held(),
          done("ledger_apply", OTHER),
          done("sr_replay", OTHER),
          done("storage_restore", OTHER),
        ],
        RP,
        RP,
      ),
    ).toEqual({ ok: false, reason: "step_missing:ledger_apply" });
    // a complete earlier restore, then a hold for another point: the earlier steps no longer count
    expect(
      checkRestoreOrder(
        [
          held(OTHER),
          done("ledger_apply", OTHER),
          done("sr_replay", OTHER),
          done("storage_restore", OTHER),
          held(),
        ],
        RP,
        RP,
      ),
    ).toEqual({ ok: false, reason: "step_missing:ledger_apply" });
    // one step of the earlier restore mixed in
    expect(
      checkRestoreOrder(
        [held(), done("ledger_apply"), done("sr_replay", OTHER), done("storage_restore")],
        RP,
        RP,
      ),
    ).toEqual({ ok: false, reason: "step_missing:sr_replay" });
    // steps before the hold that recorded this restore point
    expect(
      checkRestoreOrder(
        [done("ledger_apply"), done("sr_replay"), done("storage_restore"), held()],
        RP,
        RP,
      ),
    ).toEqual({ ok: false, reason: "step_missing:ledger_apply" });
  });

  it("refuses when the restore point is not the recorded one, or none is recorded", () => {
    const rows = [held(), done("ledger_apply"), done("sr_replay"), done("storage_restore")];
    expect(checkRestoreOrder(rows, RP, OTHER)).toEqual({
      ok: false,
      reason: "restore_point_mismatch",
    });
    expect(checkRestoreOrder(rows, null, RP)).toEqual({
      ok: false,
      reason: "restore_point_not_recorded",
    });
    expect(checkRestoreOrder(rows.slice(1), RP, RP)).toEqual({
      ok: false,
      reason: "restore_point_not_recorded",
    });
  });

  it("compares restore points as instants", () => {
    expect(
      checkRestoreOrder(
        [
          { ...held(), restorePoint: "2027-01-05T03:00:00.000Z" },
          done("ledger_apply", "2027-01-05T04:00:00+01:00"),
          done("sr_replay"),
          done("storage_restore"),
        ],
        "2027-01-05T03:00:00.000+00:00",
        RP,
      ).ok,
    ).toBe(true);
  });

  it("a step is recorded only after every step before it", () => {
    expect(stepsBefore("ledger_apply", [held()], RP).ok).toBe(true);
    expect(stepsBefore("sr_replay", [held()], RP)).toEqual({
      ok: false,
      reason: "step_missing:ledger_apply",
    });
    expect(stepsBefore("storage_restore", [held(), done("ledger_apply")], RP)).toEqual({
      ok: false,
      reason: "step_missing:sr_replay",
    });
    expect(
      stepsBefore("storage_restore", [held(), done("sr_replay"), done("ledger_apply")], RP),
    ).toEqual({ ok: false, reason: "step_out_of_order:sr_replay" });
    const ok = stepsBefore(
      "storage_restore",
      [held(), done("ledger_apply"), skipped("sr_replay")],
      RP,
    );
    expect(ok.ok && ok.previous?.step).toBe("sr_replay");
  });
});

// review run 19 (m-b): a skip the tool cannot check counts only with the owner's approval on it
describe("an unverifiable skip needs the owner's approval", () => {
  const unapproved = (step: NonNullable<StepRow["step"]>, reason: string): StepRow => ({
    ...row("step_skipped", step),
    reason,
    approvedBy: null,
  });
  it.each([
    ["sr_replay", "old_project_unavailable"],
    ["storage_restore", "no_storage_backup"],
  ] as const)("certify refuses %s skipped (%s) without it", (step, reason) => {
    const rows = [
      held(),
      done("ledger_apply"),
      step === "sr_replay" ? unapproved(step, reason) : done("sr_replay"),
      step === "storage_restore" ? unapproved(step, reason) : done("storage_restore"),
    ];
    expect(checkRestoreOrder(rows, RP, RP)).toEqual({
      ok: false,
      reason: `skip_not_approved:${step}`,
    });
  });
  it("a skip without a reason counts as unverifiable", () => {
    const rows = [
      held(),
      done("ledger_apply"),
      { ...row("step_skipped", "sr_replay"), reason: null },
    ];
    expect(stepsBefore("storage_restore", rows, RP)).toEqual({
      ok: false,
      reason: "skip_not_approved:sr_replay",
    });
  });
  it("storage-done refuses after an unapproved Shared Racks skip; the checked reason needs none", () => {
    expect(
      stepsBefore(
        "storage_restore",
        [held(), done("ledger_apply"), unapproved("sr_replay", "old_project_unavailable")],
        RP,
      ),
    ).toEqual({ ok: false, reason: "skip_not_approved:sr_replay" });
    expect(
      stepsBefore(
        "storage_restore",
        [held(), done("ledger_apply"), unapproved("sr_replay", "shared_racks_not_installed")],
        RP,
      ).ok,
    ).toBe(true);
  });
  it("a newer approved skip replaces an unapproved one", () => {
    const rows = [
      held(),
      done("ledger_apply"),
      unapproved("sr_replay", "old_project_unavailable"),
      skipped("sr_replay"),
      done("storage_restore"),
    ];
    expect(checkRestoreOrder(rows, RP, RP).ok).toBe(true);
  });
});
