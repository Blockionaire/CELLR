import { readFileSync } from "node:fs";
import type { WineSummary } from "@cellr/domain";
import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError, type ApiClient } from "../../api/client";
import { fetchMergeLosses } from "../../api/wines";
import { createMerger, mergeHeld, mergeRefusal, type MergeOutcome } from "./merge";
import { createWriteRunner } from "./write";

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

  it("is refused for good when the wine to merge into is the one that is gone; another can be chosen", async () => {
    const { api, calls } = fakeApi([lost, gone, gone], [wine(EXTRA)]);
    const merger = createMerger(api, EXTRA, null);
    const write = createWriteRunner<MergeOutcome>();
    expect(await write.run(() => merger.merge(REAL))).toMatchObject({ uncertain: true });
    expect(mergeRefusal(write.state())).toBeNull(); // it may have gone through: the choice is held
    expect(mergeHeld(write.state())).toBe(true);
    await write.run(() => merger.merge(REAL));
    expect(mergeRefusal(write.state())).toBe(gone);
    expect(mergeHeld(write.state())).toBe(false);
    // Nothing is open any more: the next wine's own refusal is a plain one, without looking again.
    write.reset();
    expect(await write.run(() => merger.merge("another"))).toMatchObject({
      status: "failed",
      uncertain: false,
    });
    expect(calls.filter((c) => c.path === "/wines")).toHaveLength(1);
  });

  it("stays open when both are gone, or when it cannot look", async () => {
    const both = createMerger(fakeApi([lost, gone], []).api, EXTRA, null);
    await expect(both.merge(REAL)).rejects.toBe(lost);
    await expect(both.merge(REAL)).rejects.toBe(gone);

    const { api } = fakeApi([lost, gone], [wine(EXTRA)]);
    const merger = createMerger(api, EXTRA, null);
    const write = createWriteRunner<MergeOutcome>();
    await write.run(() => merger.merge(REAL));
    api.get = async () => Promise.reject(lost);
    expect(await write.run(() => merger.merge(REAL))).toMatchObject({ uncertain: true });
    expect(mergeHeld(write.state())).toBe(true);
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

describe("what is said before a merge", () => {
  it("says whose own value stays, on the page with the button that merges, in the app and on the website", () => {
    const app = readFileSync(new URL("./merge-sheet.tsx", import.meta.url), "utf8");
    const web = readFileSync(
      new URL("../../../../web/src/features/cellar/merge-wine-sheet.tsx", import.meta.url),
      "utf8",
    );
    for (const sheet of [app, web]) {
      const said = sheet.indexOf('t("ownValue"');
      expect(said).toBeGreaterThan(sheet.indexOf('t("confirm"'));
      expect(said).toBeLessThan(sheet.indexOf('t("permanent")'));
      // and what this choice takes away for good, which is known before the button works
      expect(sheet.indexOf("<LossLines")).toBeGreaterThan(said);
      expect(sheet.indexOf("<LossLines")).toBeLessThan(sheet.indexOf('t("permanent")'));
      expect(sheet).toMatch(/disabled=\{losses\.isPending/);
    }
  });

  it("asks what a merge into that wine would take away", async () => {
    const { api, calls } = fakeApi([], []);
    await fetchMergeLosses(api, EXTRA, REAL);
    expect(calls).toEqual([{ path: `/wines/${EXTRA}/merge?into=${REAL}` }]);
  });

  it("names what is lost in whole sentences, in both languages", () => {
    const say = (locale: "en" | "nl", key: string, values: Record<string, string | number>) => {
      const messages = JSON.parse(
        readFileSync(new URL(`../../i18n/messages/web.${locale}.json`, import.meta.url), "utf8"),
      ) as { merge: Record<string, string> };
      const t = createTranslator({ locale, messages, namespace: "merge" });
      return (t as (k: string, v: object) => string)(key, { wine: "A", target: "B", ...values });
    };
    expect(say("en", "losesShared", { what: "alcohol" })).toContain("the alcohol you have for A");
    expect(say("en", "losesOwn", { what: "both" })).toMatch(
      /^The grapes and alcohol of the two wines are different\./,
    );
    expect(say("en", "losesReviews", { count: 1 })).toBe(
      "A published review of A will disappear, also when written by someone else in your household.",
    );
    expect(say("nl", "losesShared", { what: "alcohol" })).toContain(
      "Van A gaat het alcoholpercentage verloren.",
    );
    expect(say("nl", "losesOwn", { what: "grapes" })).toMatch(
      /^De druiven van de twee wijnen verschillen\./,
    );
    expect(say("nl", "losesReviews", { count: 2 })).toBe(
      "Van A verdwijnen 2 gepubliceerde reviews, ook als iemand anders in je huishouden die schreef.",
    );
  });
});
