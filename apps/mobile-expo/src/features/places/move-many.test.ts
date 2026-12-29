import type { RackUnit, RackView, WineSummary } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { fetchRacks, NO_PLACE } from "../../api/places";
import { knownOf } from "../cellar/errors";
import { fakeCellr } from "../../test/fake-cellr";
import {
  arrived,
  moveEach,
  planBack,
  planInto,
  planOut,
  sendStep,
  withLate,
  type Step,
} from "./move-many";
import {
  countByPlace,
  LOOK_AGAIN_MS,
  lookAgain,
  MovedNotes,
  settleOpen,
  type MovedNote,
} from "./moved";
import { whyNotAll } from "./how-far";

/**
 * Several bottles moved together and back again, with the app's own client against the stand-in server: what is sent,
 * how far it came when something goes wrong, and what lies where afterwards.
 */
const WINE: WineSummary = {
  id: "wine-fictif",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};
const FRIDGE = { id: "fridge", label: "Fridge", kind: "fridge" as const, rows: 2, cols: 3 };
const RACK = { id: "rack", label: "Rack", kind: "rack" as const, rows: 1, cols: 4 };
const IDS = ["a", "b", "c"];

/** Bottles a, b and c on the rack's first three spots; "x", another one, in the fridge at shelf 1, spot 2. */
async function cellar() {
  const server = fakeCellr();
  const house = server.household("Home", [WINE]);
  house.units.push(FRIDGE, RACK);
  const lay = (id: string, locationId: string | null, row: number | null, col: number | null) =>
    house.bottles.push({
      id,
      wineId: WINE.id,
      year: 2019,
      imageId: null,
      locationId,
      row,
      col,
    });
  IDS.forEach((id, i) => lay(id, RACK.id, 1, i + 1));
  lay("x", FRIDGE.id, 1, 2);
  server.member("user-1", house, "access-1");
  const phone = { reachable: true, writes: 0, dies: Infinity };
  const { fetch, faults } = withWriteFaults(server.fetch);
  const sending: Fetch = (input, init) => {
    if (init.method === "PATCH" && ++phone.writes >= phone.dies) phone.reachable = false;
    return phone.reachable
      ? fetch(input, init)
      : Promise.reject(new TypeError("Network request failed"));
  };
  const api = createApiClient({
    baseUrl: "https://api.example.test",
    fetch: sending,
    session: { accessToken: async () => "access-1", renew: vi.fn(), epoch: () => 0 },
    mayWrite: () => true,
  });
  const view = (): Promise<RackView> => fetchRacks(api);
  return {
    house,
    phone,
    faults,
    view,
    lay,
    /** Opened or taken out: the places no longer have it. */
    leave: (id: string) => {
      house.bottles = house.bottles.filter((b) => b.id !== id);
    },
    bottle: (id: string) => house.bottles.find((b) => b.id === id)!,
    where: (id: string) => {
      const { locationId, row, col } = house.bottles.find((b) => b.id === id)!;
      return locationId === null ? null : [locationId, row, col];
    },
    sent: () => server.requests.filter((r) => r.method === "PATCH").map((r) => r.path),
    bodies: () => server.requests.filter((r) => r.method === "PATCH").map((r) => r.body),
    run: (steps: readonly Step[], onStep?: (done: number) => void) =>
      moveEach(steps, {
        send: (step) => sendStep(api, step),
        reread: () => view().catch(() => undefined),
        ...(onStep ? { onStep } : {}),
      }),
  };
}
const unitOf = (view: RackView, id: string): RackUnit => view.units.find((u) => u.id === id)!;
const spots = (steps: readonly Step[]) => steps.map((s) => [s.bottleId, s.to.row, s.to.col]);

describe("the plan", () => {
  it("puts the first on the tapped spot and the others on the next free ones after it, then from the top", async () => {
    const view = await (await cellar()).view();
    const fridge = unitOf(view, FRIDGE.id);
    expect(spots(planInto(view, IDS, fridge, { row: 1, col: 1 })!.steps)).toEqual([
      ["a", 1, 1],
      ["b", 1, 3], // 1, 2 is taken
      ["c", 2, 1],
    ]);
    expect(spots(planInto(view, IDS, fridge, { row: 2, col: 3 })!.steps)).toEqual([
      ["a", 2, 3],
      ["b", 1, 1],
      ["c", 1, 3],
    ]);
  });

  it("never plans a spot that is taken, also not one of theirs, and says how many do not fit", async () => {
    const view = await (await cellar()).view();
    expect(planInto(view, IDS, unitOf(view, FRIDGE.id), { row: 1, col: 2 })).toBeNull();
    const plan = planInto(view, IDS, unitOf(view, RACK.id), { row: 1, col: 4 })!;
    expect(spots(plan.steps)).toEqual([["a", 1, 4]]);
    expect(plan.left).toBe(2);
  });

  it("leaves out a bottle that is no longer in the cellar, and for taking off one without a spot", async () => {
    const s = await cellar();
    s.leave("b");
    Object.assign(s.bottle("c"), { locationId: null, row: null, col: null });
    const view = await s.view();
    const plan = planInto(view, IDS, unitOf(view, FRIDGE.id), { row: 1, col: 1 })!;
    expect(plan.steps.map((x) => x.bottleId)).toEqual(["a", "c"]);
    expect(plan.left).toBe(0);
    expect(planOut(view, IDS).map((x) => x.bottleId)).toEqual(["a"]);
  });
});

describe("moving several", () => {
  const into = async (s: Awaited<ReturnType<typeof cellar>>) => {
    const view = await s.view();
    return planInto(view, IDS, unitOf(view, FRIDGE.id), { row: 1, col: 1 })!.steps;
  };

  it("sends one request for each, in order, and counts along", async () => {
    const s = await cellar();
    const counted: number[] = [];
    const run = await s.run(await into(s), (n) => counted.push(n));
    expect(run).toMatchObject({ stayed: [], stopped: null });
    expect(run.moved).toHaveLength(3);
    expect(s.sent()).toEqual(["/bottles/a", "/bottles/b", "/bottles/c"]);
    expect(IDS.map(s.where)).toEqual([
      ["fridge", 1, 1],
      ["fridge", 1, 3],
      ["fridge", 2, 1],
    ]);
    expect(counted).toEqual([1, 2, 3]);
  });

  it("goes on past a spot that was just taken, and keeps why that one stayed", async () => {
    const s = await cellar();
    const steps = await into(s);
    s.lay("y", FRIDGE.id, 1, 3); // someone else, meanwhile
    const run = await s.run(steps);
    expect(run.moved.map((x) => x.bottleId)).toEqual(["a", "c"]);
    expect(run.stayed.map((x) => [x.bottleId, knownOf(x.error)])).toEqual([["b", "spotTaken"]]);
    expect(run.stopped).toBeNull();
    expect(s.where("b")).toEqual(["rack", 1, 2]);
  });

  it("counts a bottle whose answer was lost as moved once the places say so, and sends nothing twice", async () => {
    const s = await cellar();
    const steps = await into(s);
    s.faults.dropNextWriteResponse();
    const run = await s.run(steps);
    expect(run.moved).toHaveLength(3);
    expect(s.sent()).toEqual(["/bottles/a", "/bottles/b", "/bottles/c"]);
  });

  it("stops where the connection goes: the rest is not tried, and what moved is known", async () => {
    const s = await cellar();
    const steps = await into(s);
    s.phone.dies = 2;
    const run = await s.run(steps);
    expect(run.moved.map((x) => x.bottleId)).toEqual(["a"]);
    // it cannot be looked up either: whether "b" moved is open, and said so
    expect(run.stopped).toMatchObject({ step: { bottleId: "b" }, open: true });
    expect(s.phone.writes).toBe(2);
    expect(s.where("c")).toEqual(["rack", 1, 3]);
  });

  it("keeps it open when the places answer but do not have it there yet: the request may still get there", async () => {
    const s = await cellar();
    const steps = await into(s);
    // the answer is lost before the server has done it, and the places are read in between
    const run = await moveEach(steps, {
      send: (step) =>
        step.bottleId === "b"
          ? Promise.reject(new ApiError("NETWORK", "", true))
          : Promise.resolve(),
      reread: s.view,
    });
    expect(run.moved.map((x) => x.bottleId)).toEqual(["a"]);
    expect(run.stopped).toMatchObject({ step: { bottleId: "b" }, open: true });
    // a refusal is certain: nothing is open then
    const refused = await moveEach(steps, {
      send: () => Promise.reject(new ApiError("RATE_LIMITED", "", true)),
      reread: s.view,
    });
    expect(refused.stopped).toMatchObject({ step: { bottleId: "a" }, open: false });
  });

  it("counts the one it could not hear of once the places say it moved: with the others, nothing left open", async () => {
    const s = await cellar();
    const steps = await into(s);
    s.phone.dies = 2;
    const run = await s.run(steps);
    s.phone.reachable = true;
    const { step } = run.stopped!;
    expect(arrived(await s.view(), step)).toBe(false); // it never got there: still to move, and nothing changes
    Object.assign(s.bottle("b"), { locationId: "fridge", row: 1, col: 3 }); // it did, only later
    expect(arrived(await s.view(), step)).toBe(true);
    const late = withLate(run, step);
    expect(late.moved.map((x) => x.bottleId)).toEqual(["a", "b"]);
    expect(late.stopped).toMatchObject({ open: false });
    expect(run.moved).toHaveLength(1);
    // Undo then takes back both, each to its own spot
    expect(planBack(await s.view(), late.moved)).toMatchObject({
      since: [],
      steps: [{ bottleId: "a" }, { bottleId: "b", to: { locationId: "rack", row: 1, col: 2 } }],
    });
  });

  it("does not move a bottle that got a place from someone else while it was seen without one", async () => {
    const s = await cellar();
    Object.assign(s.bottle("a"), { locationId: null, row: null, col: null });
    const steps = await into(s);
    Object.assign(s.bottle("a"), { locationId: "fridge", row: 2, col: 3 });
    const run = await s.run(steps);
    expect(run.stayed.map((x) => x.bottleId)).toEqual(["a"]);
    expect(s.where("a")).toEqual(["fridge", 2, 3]);
    expect(s.bodies()[0]).toMatchObject({ from: "unplaced" });
  });

  it("takes them off their spots", async () => {
    const s = await cellar();
    const run = await s.run(planOut(await s.view(), IDS));
    expect(run.moved).toHaveLength(3);
    expect(IDS.map(s.where)).toEqual([null, null, null]);
  });
});

describe("Undo", () => {
  it("puts every bottle back on the very spot it had, also off a spot again", async () => {
    const s = await cellar();
    Object.assign(s.bottle("c"), { locationId: null, row: null, col: null });
    const view = await s.view();
    const steps = planInto(view, IDS, unitOf(view, FRIDGE.id), { row: 1, col: 1 })!.steps;
    const { moved } = await s.run(steps);
    const back = planBack(await s.view(), moved);
    expect(back.since).toEqual([]);
    expect(back.steps[2]!.to).toEqual(NO_PLACE);
    await s.run(back.steps);
    expect(IDS.map(s.where)).toEqual([["rack", 1, 1], ["rack", 1, 2], null]);
  });

  it("leaves alone what someone moved again or took out since", async () => {
    const s = await cellar();
    const view = await s.view();
    const { moved } = await s.run(
      planInto(view, IDS, unitOf(view, FRIDGE.id), { row: 1, col: 1 })!.steps,
    );
    Object.assign(s.bottle("a"), { row: 2, col: 3 });
    s.leave("b");
    const now = await s.view();
    const { steps, since } = planBack(now, moved);
    expect(since).toEqual(["a", "b"]);
    expect(steps.map((x) => x.bottleId)).toEqual(["c"]);
    expect(arrived(now, moved[2]!)).toBe(true);
  });
});

describe("what a wine's page is told", () => {
  it("is kept for that page until it is on the screen, said once, also when it comes in late", () => {
    const notes = new MovedNotes();
    const heard = vi.fn();
    const step: Step = { bottleId: "a", from: NO_PLACE, to: NO_PLACE };
    notes.add("home", "v1", { steps: [], place: "Fridge" }); // nothing moved: nothing to say
    const early = { steps: [step], place: "Fridge" };
    notes.add("home", "v1", early);
    notes.add("home", "v2", { steps: [step], place: "Rack" }); // another wine's
    const leave = notes.hear("home", "v1", heard);
    expect(heard.mock.calls).toEqual([[[early]]]);
    const late = { steps: [step], place: null };
    notes.add("home", "v1", late); // the last ones, after the person went back
    expect(heard.mock.calls).toEqual([[[early]], [[late]]]);
    leave();
    notes.add("home", "v1", early); // not on the screen: it waits
    expect(heard).toHaveBeenCalledTimes(2);
    notes.clear();
    notes.hear("home", "v1", heard);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("is never told in another household, also not on the page of the same wine there", () => {
    const notes = new MovedNotes();
    const [home, cabin] = [vi.fn(), vi.fn()];
    const step: Step = { bottleId: "a", from: NO_PLACE, to: NO_PLACE };
    notes.hear("me:cabin", "v1", cabin);
    // still on its way when the household was switched
    notes.add("me:home", "v1", { steps: [step], place: "Fridge" });
    expect(cabin).not.toHaveBeenCalled();
    expect(notes.of("me:cabin", "v1")).toEqual([]);
    notes.hear("me:home", "v1", home);
    expect(home).toHaveBeenCalledTimes(1);
    expect(cabin).not.toHaveBeenCalled();
  });

  it("counts what went to one place in several taps together", () => {
    const step: Step = { bottleId: "a", from: NO_PLACE, to: NO_PLACE };
    expect(
      countByPlace([
        { steps: [step], place: "Fridge" },
        { steps: [step, step], place: null },
        { steps: [step, step], place: "Fridge" },
      ]),
    ).toEqual([
      { place: "Fridge", count: 3 },
      { place: null, count: 2 },
    ]);
  });
});

describe("a move whose answer was lost, once the move screen is gone", () => {
  const FRIDGE_SPOT = { locationId: "fridge", row: 1, col: 1 };
  /** "a" moved, "b" was not heard of and is not there yet; the wine's page listens. */
  async function lost() {
    const s = await cellar();
    const steps = planInto(await s.view(), ["a", "b"], unitOf(await s.view(), FRIDGE.id), {
      row: 1,
      col: 1,
    })!.steps;
    s.phone.dies = 2;
    const run = await s.run(steps);
    s.phone.reachable = true;
    s.phone.dies = Infinity;
    expect(run.moved.map((x) => x.bottleId)).toEqual(["a"]);
    expect(run.stopped?.open).toBe(true);
    const notes = new MovedNotes();
    notes.add("home", "v1", { steps: run.moved, place: "Fridge" });
    notes.opened("home", "v1", { step: run.stopped!.step, place: "Fridge" });
    const heard: MovedNote[] = [];
    const open = vi.fn();
    notes.hear("home", "v1", (n) => heard.push(...n), open);
    const { to } = run.stopped!.step;
    return { s, notes, heard, open, arrive: () => Object.assign(s.bottle("b"), to) };
  }

  it("is counted when it arrives later, told once, and goes back with the others", async () => {
    const { s, notes, heard, open, arrive } = await lost();
    expect(open.mock.lastCall![0]).toHaveLength(1);
    expect(settleOpen(notes, "home", "v1", await s.view())).toBe(1); // not there yet
    const waits: number[] = [];
    await lookAgain(
      async () => settleOpen(notes, "home", "v1", await s.view()) === 0,
      new AbortController().signal,
      async (ms) => {
        waits.push(ms);
        if (waits.length === 2) arrive();
      },
    );
    expect(waits).toEqual(LOOK_AGAIN_MS.slice(0, 2)); // found: no further looks
    expect(open.mock.lastCall![0]).toEqual([]);
    expect(heard.map((n) => [n.steps[0]!.bottleId, n.late ?? false])).toEqual([
      ["a", false],
      ["b", true],
    ]);
    expect(countByPlace(heard)).toEqual([{ place: "Fridge", count: 2 }]);
    settleOpen(notes, "home", "v1", await s.view());
    expect(heard).toHaveLength(2);
    const { steps } = planBack(
      await s.view(),
      heard.flatMap((n) => n.steps),
    );
    await s.run(steps);
    expect(["a", "b"].map(s.where)).toEqual([
      ["rack", 1, 1],
      ["rack", 1, 2],
    ]);
  });

  it("is looked for a few times and no more, and not at all once the page is gone", async () => {
    const look = vi.fn(async () => false);
    const wait = vi.fn(async () => undefined);
    await lookAgain(look, new AbortController().signal, wait);
    expect(look).toHaveBeenCalledTimes(LOOK_AGAIN_MS.length);
    const stop = new AbortController();
    stop.abort();
    look.mockClear();
    await lookAgain(look, stop.signal, wait);
    expect(look).not.toHaveBeenCalled();
  });

  it("is followed no longer once the bottle left the cellar, or is moved again", async () => {
    const first = await lost();
    first.s.leave("b");
    expect(settleOpen(first.notes, "home", "v1", await first.s.view())).toBe(0);
    expect(first.heard).toHaveLength(1);
    const again = await lost();
    again.notes.movedAgain("home", "v1", ["b"]);
    again.arrive();
    expect(settleOpen(again.notes, "home", "v1", await again.s.view())).toBe(0);
    expect(again.heard).toHaveLength(1);
  });

  it("is kept for its own page, one for each bottle, and goes at sign-out", () => {
    const notes = new MovedNotes();
    const step: Step = { bottleId: "a", from: NO_PLACE, to: FRIDGE_SPOT };
    notes.opened("home", "v1", { step, place: "Fridge" });
    notes.opened("home", "v1", { step: { ...step, to: NO_PLACE }, place: null });
    expect(notes.openOf("home", "v1")).toHaveLength(1);
    expect(notes.openOf("cabin", "v1")).toEqual([]);
    notes.clear();
    expect(notes.openOf("home", "v1")).toEqual([]);
  });
});

describe("what is said when not all of them moved", () => {
  /** The keys and numbers, as a stand-in for the words. */
  const t = (key: string, values?: Record<string, string | number>) =>
    values ? `${key} ${Object.values(values).join(",")}` : key;
  const network = new ApiError("NETWORK", "", true);
  const taken = new ApiError("CONFLICT", "", false);
  const step: Step = {
    bottleId: "c",
    from: { locationId: "rack", row: 1, col: 3 },
    to: { locationId: "fridge", row: 2, col: 1 },
  };

  it("says what stopped it while some are left, and no longer once the last one turns out to have moved", async () => {
    const view = await (await cellar()).view();
    const run = { moved: [step, step], stayed: [], stopped: { step, error: network, open: true } };
    const stuck = whyNotAll(t, view, { ...run, asked: IDS, left: 0 }, 1);
    expect(stuck.wrong).toBe(true);
    expect(stuck.lines).toEqual([
      "errors.network",
      "mobile.places.moveMany.open",
      "mobile.places.moveMany.goOn 1",
    ]);
    // "3 of 3 moved", in red, with "check your connection": nothing of that is true any more
    expect(whyNotAll(t, view, { ...withLate(run, step), asked: IDS, left: 0 }, 0)).toEqual({
      lines: [],
      wrong: false,
    });
  });

  it("names the spot of one that stayed, and never says of one that left the cellar that it has no place", async () => {
    const s = await cellar();
    s.leave("b");
    Object.assign(s.bottle("c"), { locationId: null, row: null, col: null });
    const stayed = ["a", "b", "c"].map((bottleId) => ({ bottleId, error: taken }));
    const run = { moved: [], stayed, stopped: null, asked: IDS, left: 0 };
    const said = whyNotAll(t, await s.view(), run, 2);
    expect(said.wrong).toBe(true);
    expect(said.lines).toHaveLength(4);
    expect(said.lines[0]).toMatch(/Rack.*: errors\.CONFLICT$/);
    expect(said.lines[1]).toBe("vintage.notPlaced: errors.CONFLICT");
    expect(said.lines[2]).toBe("mobile.places.moveMany.gone 1");
  });

  it("says why only one of three moved when somebody took the other two out", async () => {
    const s = await cellar();
    s.leave("a");
    s.leave("b");
    const run = {
      moved: [step],
      stayed: [],
      stopped: { step: { ...step, bottleId: "a" }, error: network, open: false },
      asked: IDS,
      left: 0,
    };
    // what stopped the run is over: none is left to go on with
    expect(whyNotAll(t, await s.view(), run, 0)).toEqual({
      lines: ["mobile.places.moveMany.gone 2"],
      wrong: false,
    });
    // one that moved and was drunk since has moved all the same
    s.leave("c");
    expect(whyNotAll(t, await s.view(), run, 0).lines).toEqual(["mobile.places.moveMany.gone 2"]);
  });

  it("says the same reason for several without a place once", async () => {
    const s = await cellar();
    for (const id of IDS) Object.assign(s.bottle(id), { locationId: null, row: null, col: null });
    const stayed = IDS.map((bottleId) => ({ bottleId, error: taken }));
    const run = { moved: [], stayed, stopped: null, asked: IDS, left: 0 };
    const said = whyNotAll(t, await s.view(), run, 3);
    expect(said.lines).toEqual([
      "vintage.notPlaced: errors.CONFLICT",
      "mobile.places.moveMany.goOn 3",
    ]);
  });
});
