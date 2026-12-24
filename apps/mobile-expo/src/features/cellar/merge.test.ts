import type { WineSummary } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { ApiError, type ApiClient } from "../../api/client";
import { createMerger } from "./merge";

/** A merge cannot be repeated: what a second try after a lost answer finds out, and what it never assumes. */

const EXTRA = "00000000-0000-4000-8000-000000000001";
const REAL = "00000000-0000-4000-8000-000000000002";
const wine = (id: string): WineSummary => ({
  id,
  producer: "Domaine Fictif",
  name: id,
  type: "red",
  countryCode: null,
  region: null,
});
const RESULT = { moved: 3, wineId: REAL, vintageId: "vintage-1" };
const lost = new ApiError("NETWORK", "", true);
const gone = new ApiError("NOT_FOUND", "We couldn't find that wine.", false);

/** Answers each merge with the next of `answers`; the wines it lists are `wines`. */
function fakeApi(answers: (unknown | Error)[], wines: WineSummary[]) {
  const calls: { path: string; body?: unknown }[] = [];
  const api = {
    post: async (path: string, body: unknown) => {
      calls.push({ path, body });
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return answer;
    },
    get: async (path: string) => {
      calls.push({ path });
      return wines;
    },
  } as unknown as ApiClient;
  return { api, calls };
}

describe("merging a wine", () => {
  it("sends the wine it goes into and the vintage on screen", async () => {
    const { api, calls } = fakeApi([RESULT], []);
    expect(await createMerger(api, EXTRA, 2019).merge(REAL)).toEqual({
      kind: "merged",
      result: RESULT,
    });
    expect(calls).toEqual([
      { path: `/wines/${EXTRA}/merge`, body: { intoWineId: REAL, year: 2019 } },
    ]);
  });

  it("after a lost answer, finds that the first try went through", async () => {
    const { api } = fakeApi([lost, gone], [wine(REAL)]);
    const merger = createMerger(api, EXTRA, null);
    await expect(merger.merge(REAL)).rejects.toBe(lost);
    expect(await merger.merge(REAL)).toEqual({ kind: "already" });
  });

  it("does not call it done when the wine to merge into is the one that is gone", async () => {
    const { api } = fakeApi([lost, gone], [wine(EXTRA)]);
    const merger = createMerger(api, EXTRA, null);
    await expect(merger.merge(REAL)).rejects.toBe(lost);
    await expect(merger.merge(REAL)).rejects.toBe(gone);
  });

  it("takes the same refusal on the first try for what it is, without asking further", async () => {
    const { api, calls } = fakeApi([gone], [wine(REAL)]);
    await expect(createMerger(api, EXTRA, null).merge(REAL)).rejects.toBe(gone);
    expect(calls).toHaveLength(1);
  });

  it("just merges when the first try never arrived", async () => {
    const { api } = fakeApi([lost, RESULT], []);
    const merger = createMerger(api, EXTRA, null);
    await expect(merger.merge(REAL)).rejects.toBe(lost);
    expect(await merger.merge(REAL)).toEqual({ kind: "merged", result: RESULT });
  });
});
