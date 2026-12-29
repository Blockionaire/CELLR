import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { WineSummary } from "@cellr/domain";
import { createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { createWrite } from "../../api/write-runner";
import type { ScanDraft } from "../../scan/store";
import { fakeCellr } from "../../test/fake-cellr";
import { alreadyThere, createWishAdd, takeOff, type WishAdded } from "../wishlist/writes";
import {
  answered,
  asking,
  canUndo,
  mayWish,
  NO_WISH,
  showsReview,
  stillAsked,
  wishOf,
} from "./wish-of-scan";

describe("a scanned wine as a wish", () => {
  it("names its vintage only when there is one: none, or one half typed, is any vintage", () => {
    const plain = { note: null, maxPriceCents: null };
    expect(wishOf({ year: 2019 }, true)).toEqual({ year: 2019, ...plain });
    expect(wishOf({ year: 2019 }, false)).toEqual({ year: null, ...plain });
    expect(wishOf({ year: null }, true)).toEqual({ year: null, ...plain });
  });

  it("is offered for a label with an answer, and not once its bottles were sent", () => {
    const read = { result: {}, saved: null, attempts: 0 } as unknown as ScanDraft;
    expect(mayWish(read)).toBe(true);
    expect(mayWish({ ...read, result: null })).toBe(false);
    expect(mayWish({ ...read, attempts: 1 })).toBe(false);
    expect(mayWish({ ...read, saved: {} as ScanDraft["saved"] })).toBe(false);
  });
});

/** The scan's wish against the stand-in server, by the same steps as the screen's (scan-wish.tsx, `useScanWish`). */
describe("a scan put on the wishlist", () => {
  const WINE: WineSummary = {
    id: "11111111-1111-4111-8111-111111111111",
    producer: "Domaine Fictif",
    name: "Cuvée Alpha",
    type: "red",
    countryCode: "FR",
    region: "Bourgogne",
  };
  const here = () => true;
  const draft = { choice: { kind: "existing", wine: WINE }, year: 2019 } as Pick<
    ScanDraft,
    "choice" | "year"
  >;

  function scanned() {
    const server = fakeCellr();
    const home = server.household("Household A", [WINE]);
    server.member("user-a", home, "access-a");
    const { fetch, faults } = withWriteFaults(((i, init) => server.fetch(i, init)) as Fetch);
    const api = createApiClient({
      baseUrl: "http://192.168.1.20:3000",
      session: {
        accessToken: async () => "access-a",
        renew: async () => "access-a",
        epoch: () => 1,
      },
      fetch,
    });
    const add = createWishAdd(api, here);
    const send = () => createWrite<WishAdded>().run(add.send(draft.choice!, wishOf(draft, true)));
    return { home, api, faults, send };
  }

  it("Undo takes it off the list and brings the review back", async () => {
    const { home, api, send } = scanned();
    const asked = asking(draft, true);
    expect(showsReview(asked)).toBe(true);
    const outcome = await send();
    if (outcome.status !== "done") throw new Error("not saved");
    const saved = answered(asked, outcome.result);
    expect(showsReview(saved)).toBe(false);
    expect(canUndo(saved)).toBe(true);
    expect(home.wishes).toHaveLength(1);

    await takeOff(api, saved.wished!.wish.id, here);
    expect(home.wishes).toEqual([]);
    expect(showsReview(NO_WISH)).toBe(true);
    // and it can go on the list again
    expect(await send()).toMatchObject({ status: "done", result: { kind: "added", mine: true } });
  });

  it("there is no Undo for a wish that may be another member's", async () => {
    const { home, faults, send } = scanned();
    faults.dropNextWriteResponse();
    expect(await send()).toMatchObject({ status: "failed", uncertain: true });
    const outcome = await send(); // the list has the very same wish: whose, nobody can tell
    if (outcome.status !== "done") throw new Error("not found");
    const saved = answered(asking(draft, true), outcome.result);
    expect(showsReview(saved)).toBe(false);
    expect(canUndo(saved)).toBe(false);
    expect(home.wishes).toHaveLength(1);
  });

  it("already on the list: the review stays, and it is not said of another vintage or wine", async () => {
    const { send } = scanned();
    await send();
    const again = await send();
    expect(again.status === "failed" && alreadyThere(again.error)).toBe(true);
    const asked = asking(draft, true);
    expect(showsReview(asked)).toBe(true);
    expect(canUndo(asked)).toBe(false);
    expect(stillAsked(asked, draft, true)).toBe(true);
    expect(stillAsked(asked, { ...draft, year: 2020 }, true)).toBe(false);
    expect(stillAsked(asked, draft, false)).toBe(false); // half typed: any vintage now
    expect(stillAsked(asked, { ...draft, choice: null }, true)).toBe(false);
    expect(stillAsked(NO_WISH, draft, true)).toBe(false);
  });
});

/** Read from the source: a screen cannot be rendered in these tests. */
describe("every dead end has a way on", () => {
  const read = (...path: string[]) =>
    readFileSync(join(__dirname, "..", ...path), "utf8").replace(/\s+/g, " ");

  it("a photo that was not read is filled in under it, in one tap, alone and in a batch", () => {
    expect(read("add", "scanner-screen.tsx")).toContain("flow.byHand()");
    const batch = read("add", "batch-screen.tsx");
    expect(batch).toContain("{canFillIn(batch, item) ? (");
    expect(batch).toContain('flow.byHand(item.key); onOpen("producer");');
  });

  it("a search without a result takes its words along to the add by hand", () => {
    expect(read("cellar", "cellar-screen.tsx")).toContain(
      'router.push({ pathname: "/add", params: { name: query.trim() } })',
    );
    expect(read("places", "fill-spot-sheet.tsx")).toContain(
      "...(query.trim() && found.length === 0 ? { name: query.trim() } : {}),",
    );
    expect(read("add", "add-screen.tsx")).toContain("search={nameOfAdd(params)}");
  });

  it("a wine that is not at hand, and an empty cellar at dinner, lead to the add by hand", () => {
    expect(read("add", "add-screen.tsx")).toContain("onAnyway={() => setAnyway(true)}");
    expect(read("dinner", "answer-screen.tsx")).toContain('onPress={() => router.push("/add")}');
  });
});
