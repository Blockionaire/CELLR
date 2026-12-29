import type { WineSummary, WishlistItem } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { addWish, fetchWishlist } from "../../api/wishlist";
import { createWrite } from "../../api/write-runner";
import { fakeCellr } from "../../test/fake-cellr";
import { createWishQuestion, wishesMet, wishFor, type Saved, type WishAnswer } from "./after-add";
import { createPutBack } from "./writes";

const wish = (id: string, wineId: string, year: number | null) =>
  ({ id, wineId, year }) as WishlistItem;
const saved = (id: string, year: number | null) => ({ wine: { id }, year }) as Saved;

describe("the wishes a purchase meets", () => {
  const any = wish("w1", "alpha", null);
  const of2019 = wish("w2", "alpha", 2019);
  const other = wish("w3", "beta", null);
  const list = [any, of2019, other];

  it("are those for the wine, for any vintage or for the one that was bought", () => {
    expect(wishesMet([], list, [saved("alpha", 2019)])).toEqual([any, of2019]);
    expect(wishesMet([], list, [saved("alpha", 2020)])).toEqual([any]);
    expect(wishesMet([], list, [saved("alpha", null)])).toEqual([any]);
    expect(wishesMet([], list, [saved("gamma", 2019)])).toEqual([]);
    expect(wishesMet([], undefined, [saved("alpha", 2019)])).toEqual([]);
  });

  it("are asked about once each, however many photos were of that wine", () => {
    const batch = [saved("alpha", 2019), saved("alpha", 2019), saved("beta", 2001)];
    expect(wishesMet([], list, batch)).toEqual(list);
  });

  it("stay on the screen once answered, and one put back with Undo is not asked about again", () => {
    const known = wishesMet([], list, [saved("alpha", 2020)]);
    // taken off, and the list was read again
    expect(wishesMet(known, [of2019, other], [saved("alpha", 2020)])).toBe(known);
    // put back: a new wish with the same words
    const back = wish("w9", "alpha", null);
    expect(wishesMet(known, [back, of2019, other], [saved("alpha", 2020)])).toBe(known);
  });

  it("keep the wish 'Bought it' was tapped on, also when another vintage was bought", () => {
    expect(wishesMet([of2019], list, [saved("alpha", 2021)])).toEqual([of2019, any]);
  });
});

describe("the wish a wine's page speaks of", () => {
  const list = [wish("any", "alpha", null), wish("y", "alpha", 2019), wish("b", "beta", null)];

  it("is the one for this vintage, else for any, and never another year's", () => {
    expect(wishFor(list, { wineId: "alpha", year: 2019 })?.id).toBe("y");
    expect(wishFor(list, { wineId: "alpha", year: 2020 })?.id).toBe("any");
    expect(wishFor(list.slice(1), { wineId: "alpha", year: 2020 })).toBeNull();
    expect(wishFor(undefined, { wineId: "alpha", year: 2020 })).toBeNull();
  });
});

/** The card's own steps (wishes-after-add.tsx) against the stand-in server, through the real client and runner. */
describe("the answer to the question", () => {
  const WINE: WineSummary = {
    id: "11111111-1111-4111-8111-111111111111",
    producer: "Domaine Fictif",
    name: "Cuvée Alpha",
    type: "red",
    countryCode: "FR",
    region: "Bourgogne",
  };
  const here = () => true;
  const lost = () => new TypeError("Network request failed");
  async function asked() {
    const server = fakeCellr();
    const h = server.household("Household A", [WINE]);
    server.member("user-a", h, "access-a");
    const network = vi.fn<Fetch>((i, init) => server.fetch(i, init));
    const { fetch, faults } = withWriteFaults(network);
    const api = createApiClient({
      baseUrl: "http://192.168.1.20:3000",
      session: {
        accessToken: async () => "access-a",
        renew: async () => "access-a",
        epoch: () => 1,
      },
      fetch,
    });
    await addWish(api, { wineId: WINE.id, year: null, maxPriceCents: 2450, note: "for Easter" });
    const wish = (await fetchWishlist(api)).items[0]!;
    network.mockClear();
    const question = createWishQuestion(api, wish, here);
    return { h, api, faults, network, wish, question, answer: createWrite<WishAnswer>() };
  }

  it("Take it off, then Undo: gone, and back with the same words", async () => {
    const { h, api, wish, question, answer } = await asked();
    expect(await answer.run(question.take)).toMatchObject({ status: "done", result: "removed" });
    expect(h.wishes).toEqual([]);
    const undo = createWrite<"back">();
    expect(await undo.run(createPutBack(api, wish, here).send)).toMatchObject({ status: "done" });
    expect(h.wishes).toMatchObject([{ wineId: WINE.id, note: "for Easter", maxPriceCents: 2450 }]);
  });

  it("Keep it: the wish stays, and nothing is asked of the server", async () => {
    const { h, network, question, answer } = await asked();
    expect(question.unsure()).toBe(false);
    expect(await answer.run(question.keep)).toMatchObject({ result: "kept" });
    expect(network).not.toHaveBeenCalled();
    expect(h.wishes).toHaveLength(1);
  });

  it("taken off, but the answer was lost: Keep it says that the wish is off, and Undo brings it back", async () => {
    const { h, api, faults, wish, question, answer } = await asked();
    faults.dropNextWriteResponse();
    expect(await answer.run(question.take)).toMatchObject({ status: "failed", uncertain: true });
    expect(question.unsure()).toBe(true);
    expect(await answer.run(question.keep)).toMatchObject({ status: "done", result: "removed" });
    expect(h.wishes).toEqual([]);
    await createWrite<"back">().run(createPutBack(api, wish, here).send);
    expect(h.wishes).toMatchObject([{ note: "for Easter" }]);
  });

  it("the request never arrived: Keep it finds the wish on the list, and only then says it stays", async () => {
    const { h, network, question, answer } = await asked();
    network.mockRejectedValueOnce(lost());
    expect(await answer.run(question.take)).toMatchObject({ status: "failed", uncertain: true });
    expect(await answer.run(question.keep)).toMatchObject({ status: "done", result: "kept" });
    expect(question.unsure()).toBe(false);
    expect(h.wishes).toHaveLength(1);
  });

  it("the list cannot be read either: it is a failure, never 'it stays', and the next try looks again", async () => {
    const { h, faults, network, question, answer } = await asked();
    faults.dropNextWriteResponse();
    await answer.run(question.take);
    network.mockRejectedValueOnce(lost());
    expect(await answer.run(question.keep)).toMatchObject({ status: "failed" });
    expect(question.unsure()).toBe(true);
    expect(await answer.run(question.keep)).toMatchObject({ status: "done", result: "removed" });
    expect(h.wishes).toEqual([]);
  });

  it("a removal that failed can be tried again, and ends as removed", async () => {
    const { h, faults, question, answer } = await asked();
    faults.dropNextWriteResponse();
    await answer.run(question.take);
    expect(await answer.run(question.take)).toMatchObject({ status: "done", result: "removed" });
    expect(h.wishes).toEqual([]);
  });
});

describe("where it is asked", () => {
  const source = (...path: string[]) => readFileSync(join(__dirname, "..", ...path), "utf8");

  it("after every way to add: by hand, one scan and many at once", () => {
    for (const file of ["add-screen.tsx", "scanner-screen.tsx", "batch-screen.tsx"]) {
      expect(source("add", file), file).toContain("<WishesAfterAdd");
      expect(source("add", file), file).toContain(
        'import { WishesAfterAdd } from "../wishlist/wishes-after-add";',
      );
    }
  });

  it("under the buttons, so that it moves none of them when it comes", () => {
    const after = (file: string, button: string) => {
      const text = source("add", file);
      expect(text.indexOf("<WishesAfterAdd"), file).toBeGreaterThan(text.indexOf(button));
    };
    after("add-screen.tsx", "<AddedDone");
    after("scanner-screen.tsx", "<AddedDone");
    after("batch-screen.tsx", 'label={t("mobile.batch.end")}');
  });

  it("nothing leaves the list unasked: only a tap takes a wish off", () => {
    const question = source("wishlist", "wishes-after-add.tsx");
    expect(question.match(/question\.take/g)).toHaveLength(1);
    expect(question).toMatch(/onPress=\{\(\) => void take\(\)\}/);
    // the one effect only says that the question is there
    expect(question.match(/useEffect\(/g)).toHaveLength(1);
    expect(question).toMatch(/useEffect\(\(\) => say\(spoken\), \[spoken\]\)/);
  });
});
