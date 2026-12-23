import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContentReportSchema, knownMessage } from "@cellr/domain";
import { mapDbError } from "@/server/db/errors";
import { serverCalls } from "@/server/privileged/server-calls";
import { createSafetyRepository } from "./repository";
import { createSafetyService } from "./service";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/privileged/client", () => ({ createServiceClient: () => ({ rpc }) }));

const me = "aaaaaaaa-0000-4000-8000-000000000001";
const other = "aaaaaaaa-0000-4000-8000-000000000002";
const thing = "bbbbbbbb-0000-4000-8000-000000000003";
const safety = createSafetyService(createSafetyRepository(serverCalls(me)));
const answers = (data: unknown, error: unknown = null) =>
  rpc.mockResolvedValue({ data, error } as never);

beforeEach(() => rpc.mockReset());

describe("blocking", () => {
  it("blocks and unblocks as this request's person", async () => {
    answers("blocked");
    await expect(safety.block(other)).resolves.toEqual({ ok: true });
    answers(false); // nothing to lift is fine too
    await expect(safety.unblock(other)).resolves.toEqual({ ok: true });
    expect(rpc.mock.calls).toEqual([
      ["block_person", { p_user: other, p_actor: me }],
      ["unblock_person", { p_user: other, p_actor: me }],
    ]);
  });

  it("someone who is not there (or blocks me) is not found, without saying which", async () => {
    answers("not_found");
    await expect(safety.block(other)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("lists whom I block, never with a friend code", async () => {
    answers([
      { user_id: other, handle: "bram", display_name: "Bram", blocked_at: "2027-01-05T10:00:00Z" },
    ]);
    await expect(safety.blocks()).resolves.toEqual({
      ready: true,
      people: [
        {
          userId: other,
          handle: "bram",
          displayName: "Bram",
          friendCode: null,
          blockedAt: "2027-01-05T10:00:00Z",
        },
      ],
    });
  });

  it("the budget spent is RATE_LIMITED", async () => {
    answers(null, { code: "54000", message: "rate_limited" });
    await expect(safety.block(other)).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
});

describe("reporting", () => {
  const report = ContentReportSchema.parse({ kind: "note", id: thing, reason: "harassment" });

  it("the reporter is this request's person, whatever the body says", async () => {
    answers("received");
    const forged = ContentReportSchema.parse({ ...report, detail: "  x ", p_actor: other });
    await expect(safety.report(forged)).resolves.toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("submit_content_report", {
      p_kind: "note",
      p_ref: thing,
      p_reason: "harassment",
      p_detail: "x",
      p_actor: me,
    });
  });

  it("nothing there to report is said in words the screens can translate", async () => {
    answers("not_found");
    const error = await safety.report(report).catch((e: unknown) => e as Error & { code: string });
    expect(error).toMatchObject({ code: "NOT_FOUND" });
    expect(knownMessage((error as Error).message)).toBe("reportGone");
  });

  it("takes only a known kind and reason, and at most 500 characters", () => {
    for (const bad of [
      { kind: "photo" },
      { reason: "boring" },
      { id: "1" },
      { detail: "x".repeat(501) },
    ])
      expect(ContentReportSchema.safeParse({ ...report, ...bad }).success).toBe(false);
  });
});

describe("before the database step (0086)", () => {
  it.each(["PGRST202", "42883"])(
    "%s: nothing is offered, and nothing is pretended",
    async (code) => {
      answers(null, { code });
      await expect(safety.blocks()).resolves.toEqual({ ready: false, people: [] });
      for (const call of [
        () => safety.block(other),
        () => safety.unblock(other),
        () =>
          safety.report(ContentReportSchema.parse({ kind: "person", id: other, reason: "spam" })),
      ]) {
        const error = await call().catch((e: unknown) => e as Error);
        expect(knownMessage((error as Error).message)).toBe("notReady");
      }
    },
  );
});

describe("the filter's refusals", () => {
  it.each([
    ["objectionable_name", "nameObjectionable"],
    ["objectionable_text", "textObjectionable"],
  ])("%s is a sentence the screens know", (message, key) => {
    const error = mapDbError({ code: "23514", message });
    expect(error.code).toBe("VALIDATION");
    expect(knownMessage(error.message)).toBe(key);
  });
});
