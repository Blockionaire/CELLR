import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiConsentWrites } from "./server-calls";

/** A service-role client that records every call on ai_consents; each query answers `answer.error`. */
const { calls, answer, service } = vi.hoisted(() => {
  const calls: Array<{ table: string; op: string; args: unknown[] }> = [];
  const answer = { error: null as { code: string; message?: string } | null };
  const from = (table: string) => {
    const chain: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown) => resolve({ error: answer.error }),
    };
    for (const op of ["update", "upsert", "eq", "is"])
      chain[op] = (...args: unknown[]) => {
        calls.push({ table, op, args });
        return chain;
      };
    return chain;
  };
  return { calls, answer, service: vi.fn(() => ({ from })) };
});
vi.mock("./client", () => ({ createServiceClient: service }));

const me = "aaaaaaaa-0000-4000-8000-000000000001";
const at = new Date("2026-12-22T10:00:00.000Z");

beforeEach(() => {
  calls.length = 0;
  answer.error = null;
  service.mockClear();
});

describe("AI consent, written by the server for the verified person", () => {
  it("records the version the person agreed to, now, on their own row", async () => {
    expect(await aiConsentWrites(me).record("2026-12-22", at)).toBe(true);
    expect(calls).toEqual([
      {
        table: "ai_consents",
        op: "upsert",
        args: [
          {
            user_id: me,
            text_version: "2026-12-22",
            given_at: at.toISOString(),
            withdrawn_at: null,
          },
          { onConflict: "user_id" },
        ],
      },
    ]);
  });

  it("a withdrawal marks only the person's own open consent", async () => {
    expect(await aiConsentWrites(me).record(null, at)).toBe(true);
    expect(calls).toEqual([
      { table: "ai_consents", op: "update", args: [{ withdrawn_at: at.toISOString() }] },
      { table: "ai_consents", op: "eq", args: ["user_id", me] },
      { table: "ai_consents", op: "is", args: ["withdrawn_at", null] },
    ]);
  });

  it("before the database step: false, nothing kept", async () => {
    answer.error = { code: "PGRST205" };
    expect(await aiConsentWrites(me).record("2026-12-22", at)).toBe(false);
  });

  it("any other database error is an error", async () => {
    answer.error = { code: "42501", message: "permission denied" };
    await expect(aiConsentWrites(me).record(null, at)).rejects.toBeTruthy();
  });

  it("without the service role, refuses", async () => {
    service.mockReturnValueOnce(null as never);
    await expect(aiConsentWrites(me).record(null, at)).rejects.toMatchObject({
      code: "INTERNAL",
    });
  });
});
