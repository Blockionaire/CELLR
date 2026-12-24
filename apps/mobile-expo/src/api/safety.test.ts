import { BlockSchema, ContentReportSchema } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "./client";
import { isHouseholdWrite } from "./household-header";
import {
  blockPerson,
  fetchBlocks,
  SafetyNotReadyError,
  sendContentReport,
  unblockPerson,
} from "./safety";
import { mayHaveHappened } from "./write-runner";

const ANN = "44444444-4444-4444-8444-444444444444";
const NOT_READY = "Blocking and reporting need one more database step before they work.";

function answering(error?: unknown) {
  const call = () =>
    error ? vi.fn().mockRejectedValue(error) : vi.fn().mockResolvedValue({ ok: true });
  const calls = { get: call(), post: call(), delete: call() };
  return { ...calls, api: calls as unknown as ApiClient };
}

describe("blocking and reporting: the web's routes, in bodies the server's schemas accept", () => {
  it("blocks, unblocks and reports", async () => {
    const r = answering();
    await blockPerson(r.api, ANN);
    await unblockPerson(r.api, "a/b");
    await sendContentReport(r.api, { kind: "note", id: ANN, reason: "spam", detail: "" });
    const [block, report] = r.post.mock.calls;
    expect(block!.slice(0, 2)).toEqual(["/blocks", { userId: ANN }]);
    expect(BlockSchema.safeParse(block![1]).success).toBe(true);
    expect(r.delete.mock.calls[0]![0]).toBe("/blocks/a%2Fb");
    expect(report![0]).toBe("/reports");
    expect(ContentReportSchema.safeParse(report![1]).success).toBe(true);
  });

  it("names no household: it is about two people, whichever household is active", () => {
    expect(isHouseholdWrite("POST", "/blocks")).toBe(false);
    expect(isHouseholdWrite("DELETE", `/blocks/${ANN}`)).toBe(false);
    expect(isHouseholdWrite("POST", "/reports")).toBe(false);
  });

  it("a server without the database step is a definite no, not a write that may have happened", async () => {
    const r = answering(new ApiError("INTERNAL", NOT_READY, true));
    for (const call of [
      blockPerson(r.api, ANN),
      unblockPerson(r.api, ANN),
      sendContentReport(r.api, { kind: "person", id: ANN, reason: "spam", detail: "" }),
    ]) {
      const error = await call.catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SafetyNotReadyError);
      expect(mayHaveHappened(error)).toBe(false);
    }
  });

  it("hands on every other failure as it is", async () => {
    const failed = new ApiError("INTERNAL", "", true);
    await expect(blockPerson(answering(failed).api, ANN)).rejects.toBe(failed);
    await expect(fetchBlocks(answering(failed).api)).rejects.toBe(failed);
  });

  it("a server that does not know the route is not ready either", async () => {
    const { api } = answering(new ApiError("NOT_FOUND", "", false));
    expect(await fetchBlocks(api)).toEqual({ ready: false, people: [] });
  });
});
