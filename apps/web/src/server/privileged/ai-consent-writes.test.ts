import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiConsentWrites } from "./server-calls";

/** A service-role client that records every rpc; each answers `answer`. */
const { calls, answer, service } = vi.hoisted(() => {
  const calls: Array<{ fn: string; args: unknown }> = [];
  const answer = {
    data: [{ applied: true, revision: 1 }] as unknown,
    error: null as { code: string; message?: string } | null,
  };
  const rpc = async (fn: string, args: unknown) => {
    calls.push({ fn, args });
    return { data: answer.data, error: answer.error };
  };
  return { calls, answer, service: vi.fn(() => ({ rpc })) };
});
vi.mock("./client", () => ({ createServiceClient: service }));

const me = "aaaaaaaa-0000-4000-8000-000000000001";

beforeEach(() => {
  calls.length = 0;
  answer.data = [{ applied: true, revision: 1 }];
  answer.error = null;
  service.mockClear();
});

const GEN = "6f1c2a0e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("AI consent, written by the server for the verified person", () => {
  it("a consent names the person, the purpose, the text, and the revision and generation they saw (no moment: the database dates it)", async () => {
    expect(await aiConsentWrites(me).give("wine", "wine-2026-12-23", 0, GEN)).toEqual({
      applied: true,
      revision: 1,
    });
    expect(calls).toEqual([
      {
        fn: "set_ai_consent",
        args: {
          p_user_id: me,
          p_purpose: "wine",
          p_version: "wine-2026-12-23",
          p_expected_revision: 0,
          p_generation: GEN,
        },
      },
    ]);
  });

  it("a withdrawal names no text, revision or generation", async () => {
    answer.data = [{ applied: true, revision: 4 }];
    expect(await aiConsentWrites(me).withdraw("sommelier")).toEqual({ applied: true, revision: 4 });
    expect(calls).toEqual([
      {
        fn: "set_ai_consent",
        args: {
          p_user_id: me,
          p_purpose: "sommelier",
          p_version: null,
          p_expected_revision: null,
          p_generation: null,
        },
      },
    ]);
  });

  it("passes on a consent the database did not keep (the record moved on)", async () => {
    answer.data = [{ applied: false, revision: "2" }];
    expect(await aiConsentWrites(me).give("wine", "wine-2026-12-23", 1, GEN)).toEqual({
      applied: false,
      revision: 2,
    });
  });

  it("before the database step: null, nothing kept", async () => {
    for (const code of ["PGRST202", "42883", "PGRST205", "42P01"]) {
      answer.error = { code };
      expect(await aiConsentWrites(me).withdraw("wine")).toBeNull();
    }
  });

  it("any other database error is an error", async () => {
    answer.error = { code: "42501", message: "permission denied" };
    await expect(aiConsentWrites(me).withdraw("wine")).rejects.toBeTruthy();
  });

  it("an empty answer is an error, never taken as kept", async () => {
    answer.data = [];
    await expect(aiConsentWrites(me).give("wine", "wine-2026-12-23", 0, GEN)).rejects.toMatchObject(
      {
        code: "INTERNAL",
      },
    );
  });

  it("without the service role, refuses", async () => {
    service.mockReturnValueOnce(null as never);
    await expect(aiConsentWrites(me).withdraw("wine")).rejects.toMatchObject({
      code: "INTERNAL",
    });
  });
});
