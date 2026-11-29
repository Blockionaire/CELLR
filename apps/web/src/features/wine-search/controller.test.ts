import { describe, expect, it } from "vitest";
import type { CatalogSearchHit, CatalogSearchResponse } from "@cellr/domain";
import {
  createSearchController,
  SEARCH_DEFAULTS,
  searchSessionEvent,
  type SearchFailure,
} from "./controller";

/** The pause in typing after which the text is asked: the controller's default, pinned below to 350 ms. */
const PAUSE = SEARCH_DEFAULTS.debounceMs;

const hit = (name: string): CatalogSearchHit => ({
  kind: "wine",
  wineId: `id-${name}`,
  recordId: null,
  producer: "Domaine Test",
  name,
  matchedAlias: null,
  type: "red",
  countryCode: "FR",
  region: null,
  source: "catalog",
  verified: true,
  match: "prefix",
  bottles: 0,
  provider: null,
  vintages: null,
});

/** A server whose answers the test releases by hand, and a clock the test moves. The default debounce unless set. */
function harness(
  over: { cooldownMs?: number; cacheSize?: number; cacheTtlMs?: number; debounceMs?: number } = {},
) {
  let time = 0;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let nextId = 1;
  const calls: Array<{
    query: string;
    signal: AbortSignal;
    resolve: (r: CatalogSearchResponse) => void;
    reject: (e: unknown) => void;
  }> = [];
  const controller = createSearchController({
    search: (query, signal) =>
      new Promise<CatalogSearchResponse>((resolve, reject) => {
        calls.push({ query, signal, resolve, reject });
      }),
    classify: (e) => (e as { why?: SearchFailure }).why ?? "other",
    now: () => time,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.push({ at: time + ms, fn, id });
      return id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    ...over,
  });
  const advance = (ms: number) => {
    time += ms;
    for (const t of timers.filter((x) => x.at <= time)) {
      timers.splice(timers.indexOf(t), 1);
      t.fn();
    }
  };
  const settle = () => new Promise((r) => setImmediate(r));
  const ok = (names: string[], query: string): CatalogSearchResponse => ({
    query,
    results: names.map(hit),
    available: true,
  });
  return { controller, calls, advance, settle, ok };
}

describe("wine search as you type", () => {
  it("sends nothing for a query too short to be a search", () => {
    const { controller, calls, advance } = harness();
    for (const text of ["", " ", "a", " é ", "-"]) {
      controller.setInput(text);
      advance(1000);
    }
    expect(calls).toHaveLength(0);
    expect(controller.getState()).toMatchObject({ status: "idle", results: [], input: "-" });
  });

  it("waits for a pause in typing: one request for a word typed letter by letter", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    for (const text of ["ma", "mar", "marg", "marga", "margau", "margaux"]) {
      controller.setInput(text);
      advance(100);
    }
    expect(calls).toHaveLength(0);
    expect(controller.getState().status).toBe("loading");
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["margaux"]);
    calls[0]!.resolve(ok(["Margaux"], "margaux"));
    await settle();
    expect(controller.getState()).toMatchObject({ status: "ready", query: "margaux" });
    expect(controller.getState().results.map((r) => r.name)).toEqual(["Margaux"]);
  });

  it("an older answer that arrives after a newer query never replaces the newer results", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("marg");
    advance(PAUSE);
    controller.setInput("margaux");
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["marg", "margaux"]);
    expect(calls[0]!.signal.aborted).toBe(true); // the older request was cancelled
    calls[1]!.resolve(ok(["Château Margaux"], "margaux"));
    await settle();
    calls[0]!.resolve(ok(["Marguerite", "Margot"], "marg")); // the slow, older answer
    await settle();
    expect(controller.getState().query).toBe("margaux");
    expect(controller.getState().results.map((r) => r.name)).toEqual(["Château Margaux"]);
  });

  it("an older answer arriving before the newer one is not shown either", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("marg");
    advance(PAUSE);
    controller.setInput("margaux");
    calls[0]!.resolve(ok(["Marguerite"], "marg")); // arrives while the person is typing on
    await settle();
    expect(controller.getState()).toMatchObject({ status: "loading", input: "margaux" });
    expect(controller.getState().results).toEqual([]);
  });

  it("what was typed is never changed by an answer, an error or a limit", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("  Château  MARGAUX ");
    advance(PAUSE);
    calls[0]!.reject({ why: "other" });
    await settle();
    expect(controller.getState()).toMatchObject({ input: "  Château  MARGAUX ", status: "error" });
  });

  it("a query answered before is answered from memory, also after backspacing", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("marg");
    advance(PAUSE);
    calls[0]!.resolve(ok(["Margot"], "marg"));
    await settle();
    controller.setInput("marga");
    advance(PAUSE);
    calls[1]!.resolve(ok(["Margaux"], "marga"));
    await settle();
    controller.setInput("marg"); // backspace
    expect(controller.getState()).toMatchObject({ status: "ready", query: "marg" });
    expect(controller.getState().results.map((r) => r.name)).toEqual(["Margot"]);
    advance(1000);
    expect(calls).toHaveLength(2);
    // the same search in other capitals and spacing asks nothing either
    controller.setInput(" MARG ");
    advance(1000);
    expect(calls).toHaveLength(2);
  });

  it("an answer is not reused for ever: after a minute the same search asks the server again", async () => {
    const { controller, calls, advance, settle, ok } = harness({ cacheTtlMs: 60_000 });
    controller.setInput("fixture");
    advance(PAUSE);
    calls[0]!.resolve(ok(["Record of a source"], "fixture"));
    await settle();
    controller.setInput("fixtur");
    advance(PAUSE);
    calls[1]!.resolve(ok([], "fixtur"));
    await settle();
    advance(61_000); // meanwhile the source was switched off
    controller.setInput("fixture");
    expect(controller.getState().status).toBe("loading");
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["fixture", "fixtur", "fixture"]);
    calls[2]!.resolve(ok([], "fixture"));
    await settle();
    expect(controller.getState().results).toEqual([]);
  });

  it("memory is bounded", async () => {
    const { controller, calls, advance, settle, ok } = harness({ cacheSize: 2 });
    for (const q of ["aa", "bb", "cc"]) {
      controller.setInput(q);
      advance(PAUSE);
      calls.at(-1)!.resolve(ok([q], q));
      await settle();
    }
    controller.setInput("aa"); // the oldest was forgotten: asked again
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["aa", "bb", "cc", "aa"]);
  });

  it("'too many searches' stops asking until the cool-down has passed, without retrying", async () => {
    const { controller, calls, advance, settle, ok } = harness({ cooldownMs: 30_000 });
    controller.setInput("margaux");
    advance(PAUSE);
    calls[0]!.reject({ why: "rate_limited" });
    await settle();
    expect(controller.getState()).toMatchObject({ status: "limited", results: [] });
    for (const text of ["margaux 2", "margaux 20", "latour"]) {
      controller.setInput(text);
      advance(1000);
    }
    controller.retry();
    expect(calls).toHaveLength(1);
    expect(controller.getState()).toMatchObject({ status: "limited", input: "latour" });
    advance(26_000); // still inside the cool-down: nothing is asked
    expect(calls).toHaveLength(1);
    // the cool-down ends: the search asks ONCE, by itself, for what is typed by then
    advance(2_000);
    expect(calls.map((c) => c.query)).toEqual(["margaux", "latour"]);
    expect(controller.getState().status).toBe("loading");
    calls[1]!.resolve(ok(["Latour"], "latour"));
    await settle();
    expect(controller.getState()).toMatchObject({ status: "ready", query: "latour" });
  });

  it("limited again right after the cool-down: one request per cool-down, never a storm", async () => {
    const { controller, calls, advance, settle } = harness({ cooldownMs: 30_000 });
    controller.setInput("margaux");
    advance(PAUSE);
    calls[0]!.reject({ why: "rate_limited" });
    await settle();
    for (let round = 1; round <= 3; round++) {
      advance(30_000);
      expect(calls).toHaveLength(round + 1);
      calls[round]!.reject({ why: "rate_limited" });
      await settle();
      expect(controller.getState().status).toBe("limited");
    }
    expect(calls).toHaveLength(4); // 1 + one per cool-down, over a minute and a half
  });

  it("the field was emptied during the cool-down: nothing is asked when it ends, and leaving cancels it", async () => {
    const { controller, calls, advance, settle } = harness({ cooldownMs: 30_000 });
    controller.setInput("margaux");
    advance(PAUSE);
    calls[0]!.reject({ why: "rate_limited" });
    await settle();
    controller.setInput("");
    expect(controller.getState().status).toBe("idle");
    advance(60_000);
    expect(calls).toHaveLength(1);

    controller.setInput("latour"); // typed inside a fresh cool-down?  no: the cool-down has passed, so it asks
    advance(PAUSE);
    expect(calls).toHaveLength(2);
    calls[1]!.reject({ why: "rate_limited" });
    await settle();
    controller.cancel(); // the screen is left
    advance(60_000);
    expect(calls).toHaveLength(2);
  });

  it("a deployment without the search endpoint is asked once, then never again", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("margaux");
    advance(PAUSE);
    calls[0]!.resolve({ query: "margaux", results: [], available: false });
    await settle();
    expect(controller.getState().status).toBe("unavailable");
    controller.setInput("latour");
    advance(1000);
    controller.retry();
    expect(calls).toHaveLength(1);
    expect(controller.getState()).toMatchObject({ status: "unavailable", input: "latour" });
  });

  it("offline: the typed text stays, and trying again asks once", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("margaux");
    advance(PAUSE);
    calls[0]!.reject({ why: "network" });
    await settle();
    expect(controller.getState()).toMatchObject({ status: "offline", input: "margaux" });
    advance(60_000);
    expect(calls).toHaveLength(1); // no retry on its own
    controller.retry();
    expect(calls).toHaveLength(2);
    calls[1]!.resolve(ok(["Margaux"], "margaux"));
    await settle();
    expect(controller.getState().status).toBe("ready");
  });

  it("clearing the field cancels what was pending and shows nothing", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("margaux");
    advance(PAUSE);
    controller.setInput("");
    expect(calls[0]!.signal.aborted).toBe(true);
    calls[0]!.resolve(ok(["Margaux"], "margaux"));
    await settle();
    expect(controller.getState()).toMatchObject({ status: "idle", results: [], query: null });
  });

  it("after the screen is left, nothing is sent and no late answer is applied", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    let notified = 0;
    controller.subscribe(() => notified++);
    controller.setInput("margaux");
    advance(PAUSE);
    controller.dispose();
    const before = notified;
    expect(calls[0]!.signal.aborted).toBe(true);
    calls[0]!.resolve(ok(["Margaux"], "margaux"));
    await settle();
    controller.setInput("latour");
    advance(1000);
    controller.retry();
    expect(calls).toHaveLength(1);
    expect(notified).toBe(before);
    expect(controller.getState().results).toEqual([]);
  });

  it("leaving and coming back (a remount) cancels what was pending and keeps working", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("margaux");
    advance(PAUSE);
    controller.cancel(); // the screen unmounts
    expect(calls[0]!.signal.aborted).toBe(true);
    calls[0]!.resolve(ok(["Stale"], "margaux"));
    await settle();
    expect(controller.getState().results).toEqual([]);
    controller.setInput("margaux"); // mounted again with the same text
    advance(PAUSE);
    calls[1]!.resolve(ok(["Château Margaux"], "margaux"));
    await settle();
    expect(controller.getState().results.map((r) => r.name)).toEqual(["Château Margaux"]);
  });

  it("an aborted request is not an error", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("margaux");
    advance(PAUSE);
    controller.setInput("margaux grand");
    calls[0]!.reject({ why: "aborted" });
    await settle();
    expect(controller.getState().status).toBe("loading");
  });

  it("never shows more rows than the server's own bound, whatever arrives", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("chateau");
    advance(PAUSE);
    calls[0]!.resolve(
      ok(
        Array.from({ length: 60 }, (_, i) => `W${i}`),
        "chateau",
      ),
    );
    await settle();
    expect(controller.getState().results).toHaveLength(20);
  });

  it("a space typed after a word while that word's search is on its way: not cancelled, not sent twice", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("chateau");
    advance(PAUSE);
    expect(calls).toHaveLength(1);
    controller.setInput("chateau "); // the same search: a request cancelled here would still be carried out there
    advance(1000);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.signal.aborted).toBe(false);
    expect(controller.getState()).toMatchObject({ input: "chateau ", status: "loading" });
    calls[0]!.resolve(ok(["Château Margaux"], "chateau"));
    await settle();
    expect(controller.getState()).toMatchObject({
      input: "chateau ",
      status: "ready",
      query: "chateau",
    });
    // typing on is a new search as before: the one on its way is cancelled
    controller.setInput("chateau m");
    advance(PAUSE);
    controller.setInput("chateau ma");
    expect(calls[1]!.signal.aborted).toBe(true);
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["chateau", "chateau m", "chateau ma"]);
  });

  it("a request that has been on its way for long may have stalled: the same search typed again asks again", () => {
    const { controller, calls, advance } = harness();
    controller.setInput("chateau");
    advance(PAUSE);
    advance(6_000); // no answer (the browser sets no time limit on a request)
    controller.setInput("chateau ");
    expect(calls[0]!.signal.aborted).toBe(true);
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["chateau", "chateau"]);
  });

  it("an answer from memory keeps its own age: a space on it after the memory's limit asks again", async () => {
    const { controller, calls, advance, settle, ok } = harness({ cacheTtlMs: 60_000 });
    controller.setInput("marg");
    advance(PAUSE);
    calls[0]!.resolve(ok(["Margot"], "marg")); // answered at 350 ms
    await settle();
    controller.setInput("marga");
    advance(PAUSE);
    calls[1]!.resolve(ok(["Margaux"], "marga"));
    await settle();
    advance(49_000);
    controller.setInput("marg"); // from memory: an answer given 49 s ago
    expect(controller.getState()).toMatchObject({ status: "ready", query: "marg" });
    expect(calls).toHaveLength(2);
    advance(11_000); // that answer is now over a minute old, though it came back on screen only 11 s ago
    controller.setInput("marg ");
    expect(controller.getState().status).toBe("loading");
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["marg", "marga", "marg"]);
  });

  it("a space typed while the pause is still awaited waits for the pause again (no request in between)", () => {
    const { controller, calls, advance } = harness();
    controller.setInput("chateau");
    advance(200);
    controller.setInput("chateau ");
    advance(200);
    controller.setInput("chateau m");
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["chateau m"]);
  });

  it("fast typing, remounting and backspacing stay within a handful of requests", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    const typed = "chateau leoville poyferre";
    for (let i = 1; i <= typed.length; i++) {
      controller.setInput(typed.slice(0, i));
      advance(60); // faster than the debounce
    }
    advance(PAUSE);
    calls.at(-1)!.resolve(ok(["Léoville Poyferré"], typed));
    await settle();
    for (let i = typed.length - 1; i > typed.length - 6; i--) {
      controller.setInput(typed.slice(0, i));
      advance(60);
    }
    advance(PAUSE);
    expect(controller.requestCount()).toBeLessThanOrEqual(2);
  });
});

describe("the pause before asking: 350 ms", () => {
  it("nothing is sent before the person has paused for 350 ms; a key before then starts the wait again", () => {
    expect(SEARCH_DEFAULTS.debounceMs).toBe(350);
    const { controller, calls, advance } = harness();
    controller.setInput("marg");
    advance(349);
    expect(calls).toHaveLength(0);
    controller.setInput("marga"); // a key 349 ms after the last: the wait starts again
    advance(349);
    expect(calls).toHaveLength(0);
    expect(controller.getState()).toMatchObject({ status: "loading", input: "marga" });
    advance(1);
    expect(calls.map((c) => c.query)).toEqual(["marga"]);
  });

  /**
   * One name typed on a phone: each text with the pause after it, in ms. About 330 ms a key with a long tail, as
   * measured for the audit (median 320, mean 339): 4 pauses under 250 ms, 4 between 250 and 350, 6 over 350.
   */
  const PHONE: Array<[string, number]> = [
    ["c", 280],
    ["ch", 420],
    ["cha", 230],
    ["chat", 310],
    ["chate", 390],
    ["chatea", 200],
    ["chateau", 650],
    ["chateau ", 240],
    ["chateau m", 360],
    ["chateau ma", 290],
    ["chateau mar", 210],
    ["chateau marg", 450],
    ["chateau marga", 330],
    ["chateau margau", 380],
    ["chateau margaux", 2_000],
  ];
  /** Types the keys; a fast server answers every request before the next key. */
  async function typeAnswered(keys: Array<[string, number]>, debounceMs?: number) {
    const h = harness(debounceMs === undefined ? {} : { debounceMs });
    let answered = 0;
    for (const [text, gap] of keys) {
      h.controller.setInput(text);
      h.advance(gap);
      for (; answered < h.calls.length; answered++) {
        const call = h.calls[answered]!;
        if (!call.signal.aborted) call.resolve(h.ok([`Wine ${call.query}`], call.query));
      }
      await h.settle();
    }
    return { queries: h.calls.map((c) => c.query), state: h.controller.getState() };
  }

  it("typing at phone speed sends 7 requests where a 250 ms pause sent 10, and ends on the same answer", async () => {
    const before = await typeAnswered(PHONE, 250);
    const after = await typeAnswered(PHONE);
    expect(before.queries).toEqual([
      "ch",
      "chat",
      "chate",
      "chateau",
      "chateau m",
      "chateau ma",
      "chateau marg",
      "chateau marga",
      "chateau margau",
      "chateau margaux",
    ]);
    expect(after.queries).toEqual([
      "ch",
      "chate",
      "chateau",
      "chateau m",
      "chateau marg",
      "chateau margau",
      "chateau margaux",
    ]);
    // nothing new is asked: only pauses between 250 and 350 ms no longer send, and the last query is the same
    expect(after.queries.every((q) => before.queries.includes(q))).toBe(true);
    for (const run of [before, after]) {
      expect(run.state).toMatchObject({ status: "ready", query: "chateau margaux" });
      expect(run.state.results.map((r) => r.name)).toEqual(["Wine chateau margaux"]);
    }
  });

  it("slow typing (every pause longer than 350 ms): one request per pause, none cancelled, as before", async () => {
    const slow: Array<[string, number]> = [
      ["ma", 400],
      ["mar", 600],
      ["marg", 360],
      ["marga", 900],
    ];
    const run = await typeAnswered(slow);
    expect(run.queries).toEqual(["ma", "mar", "marg", "marga"]);
    expect(run.state).toMatchObject({ status: "ready", query: "marga" });
  });

  it("a whole name pasted at once: one request, 350 ms later, for exactly that name", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("Château Margaux 2015");
    expect(controller.getState()).toMatchObject({
      status: "loading",
      input: "Château Margaux 2015",
    });
    advance(349);
    expect(calls).toHaveLength(0);
    advance(1);
    expect(calls.map((c) => c.query)).toEqual(["chateau margaux 2015"]);
    calls[0]!.resolve(ok(["Château Margaux"], "chateau margaux 2015"));
    await settle();
    advance(5_000);
    expect(calls).toHaveLength(1);
    expect(controller.getState()).toMatchObject({ status: "ready", query: "chateau margaux 2015" });
  });

  it("a quick correction within the pause: the mistyped text is never asked", async () => {
    // a typo and its backspace, all faster than the pause
    const fixed: Array<[string, number]> = [
      ["ma", 200],
      ["mar", 220],
      ["marh", 180],
      ["mar", 150],
      ["marg", 240],
      ["marga", 210],
      ["margau", 260],
      ["margaux", 1_000],
    ];
    const run = await typeAnswered(fixed);
    expect(run.queries).toEqual(["margaux"]);
    // a stray key after the answer, taken back at once: nothing is asked, and the answer is back on screen
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("margaux");
    advance(PAUSE);
    calls[0]!.resolve(ok(["Margaux"], "margaux"));
    await settle();
    controller.setInput("margauxx");
    advance(150);
    controller.setInput("margaux");
    advance(1_000);
    expect(calls).toHaveLength(1);
    expect(controller.getState()).toMatchObject({ status: "ready", query: "margaux" });
    expect(controller.getState().results.map((r) => r.name)).toEqual(["Margaux"]);
  });

  it("while a newer search awaits its pause or its answer, earlier results stay and an older answer never replaces them", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    const shown = () => controller.getState().results.map((r) => r.name);
    controller.setInput("marg");
    advance(PAUSE);
    calls[0]!.resolve(ok(["Margot"], "marg"));
    await settle();
    controller.setInput("marga");
    // waiting for the pause: the list stays as it was (no empty list, no skeleton), marked as loading
    expect(controller.getState()).toMatchObject({ status: "loading", query: "marg" });
    expect(shown()).toEqual(["Margot"]);
    advance(PAUSE); // "marga" is sent at 700 ms
    advance(150);
    controller.setInput("margau"); // typed before its answer came: that request is cancelled
    expect(calls[1]!.signal.aborted).toBe(true);
    calls[1]!.resolve(ok(["Stale Marga"], "marga")); // ...and its answer arrives all the same
    await settle();
    expect(controller.getState()).toMatchObject({
      status: "loading",
      input: "margau",
      query: "marg",
    });
    expect(shown()).toEqual(["Margot"]);
    advance(PAUSE - 1);
    expect(calls).toHaveLength(2);
    expect(shown()).toEqual(["Margot"]);
    advance(1);
    expect(calls.map((c) => c.query)).toEqual(["marg", "marga", "margau"]);
    calls[2]!.resolve(ok(["Margaux"], "margau"));
    await settle();
    expect(controller.getState()).toMatchObject({ status: "ready", query: "margau" });
    expect(shown()).toEqual(["Margaux"]);
  });
});

describe("the one anonymous event of a used search field", () => {
  it("counts what happened, in buckets, and holds nothing that was typed or found", async () => {
    const { controller, calls, advance, settle, ok } = harness();
    controller.setInput("Château Très Secret 1982");
    advance(PAUSE);
    advance(400); // the answer took 400 ms
    calls[0]!.resolve(ok([], "chateau tres secret 1982"));
    await settle();
    controller.setInput("margaux");
    advance(PAUSE);
    calls[1]!.resolve(ok(["Margaux"], "margaux"));
    await settle();
    const stats = controller.stats();
    expect(stats).toEqual({
      requests: 2,
      zeroResults: true,
      limited: false,
      failed: false,
      slowestMs: 400,
    });
    const event = searchSessionEvent(stats, {
      surface: "koopcheck",
      outcome: "selected",
      source: "catalog",
      rank: 2,
    });
    expect(event).toEqual({
      surface: "koopcheck",
      outcome: "selected",
      requests: 2,
      zero_results: true,
      limited: false,
      failed: false,
      slowest: "under_700ms",
      source: "catalog",
      rank: "2_3",
    });
    // nothing typed, no name, no id: only fixed words, numbers and flags
    expect(JSON.stringify(event)).not.toMatch(/secret|margaux|chateau|1982|id-/i);
    expect(Object.keys(event).length).toBeLessThanOrEqual(10);
  });

  it("a field left without a choice says so, without a source or a rank; limits and failures are flags", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("margaux");
    advance(PAUSE);
    calls[0]!.reject({ why: "rate_limited" });
    await settle();
    const event = searchSessionEvent(controller.stats(), { surface: "add", outcome: "left" });
    expect(event).toMatchObject({ outcome: "left", limited: true, failed: false, requests: 1 });
    expect(event).not.toHaveProperty("source");
    expect(event).not.toHaveProperty("rank");
  });

  it("buckets: the rank and the slowest answer are never exact numbers", () => {
    const base = { requests: 999, zeroResults: false, limited: false, failed: true };
    const at = (rank: number, slowestMs: number) =>
      searchSessionEvent(
        { ...base, slowestMs },
        { surface: "scan", outcome: "selected", source: "owned", rank },
      );
    expect(at(1, 10)).toMatchObject({ rank: "1", slowest: "under_250ms", requests: 50 });
    expect(at(3, 699)).toMatchObject({ rank: "2_3", slowest: "under_700ms" });
    expect(at(8, 1499)).toMatchObject({ rank: "4_8", slowest: "under_1500ms" });
    expect(at(20, 9000)).toMatchObject({ rank: "9_plus", slowest: "over_1500ms" });
    expect(at(0, 0)).toMatchObject({ rank: "none" });
  });
});

describe("records of external sources are never used from memory", () => {
  const record = (id: string): CatalogSearchHit => ({
    ...hit(`Record ${id}`),
    kind: "record",
    wineId: null,
    recordId: id,
    source: "provider",
    verified: false,
    provider: {
      id: "fixture",
      name: "Fixture",
      attribution: null,
      license: "CC0-1.0",
      licenseUrl: null,
      scope: "public",
      modified: false,
    },
  });
  const answer = (hits: CatalogSearchHit[], query: string): CatalogSearchResponse => ({
    query,
    results: hits,
    available: true,
  });

  it("an answer that holds an external record is not remembered: the same search asks the server again", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("tinto");
    advance(PAUSE);
    calls[0]!.resolve(answer([hit("Tinto"), record("r1")], "tinto"));
    await settle();
    expect(controller.getState().results).toHaveLength(2);
    controller.setInput("tint");
    advance(PAUSE);
    calls[1]!.resolve(answer([hit("Tinto")], "tint")); // CELLR wines only: this one may be remembered
    await settle();
    controller.setInput("tinto"); // back to the first query, well inside the minute
    expect(controller.getState().status).toBe("loading"); // not served from memory
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["tinto", "tint", "tinto"]);
    // the source was switched off meanwhile: the fresh answer no longer holds the record
    calls[2]!.resolve(answer([hit("Tinto")], "tinto"));
    await settle();
    expect(controller.getState().results.map((r) => r.kind)).toEqual(["wine"]);
    controller.setInput("tint"); // while an answer with CELLR wines only still comes from memory
    expect(controller.getState().status).toBe("ready");
    expect(calls).toHaveLength(3);
  });

  it("a space after a word whose answer holds a record: the screen stays exactly as without that key", async () => {
    const { controller, calls, advance, settle } = harness({ cacheTtlMs: 60_000 });
    controller.setInput("tinto");
    advance(PAUSE);
    calls[0]!.resolve(answer([hit("Tinto"), record("r1")], "tinto"));
    await settle();
    controller.setInput("Tinto "); // other capitals and a space: the same search
    advance(1000);
    expect(calls).toHaveLength(1);
    expect(controller.getState()).toMatchObject({
      input: "Tinto ",
      status: "ready",
      query: "tinto",
    });
    expect(controller.getState().results.map((r) => r.kind)).toEqual(["wine", "record"]);
    // ...but not for an answer older than the memory's limit: then it is asked again
    advance(61_000);
    controller.setInput("tinto");
    expect(controller.getState().status).toBe("loading");
    advance(PAUSE);
    expect(calls.map((c) => c.query)).toEqual(["tinto", "tinto"]);
  });

  it("choosing a record asks the server first: still offered means yes", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("tinto");
    advance(PAUSE);
    calls[0]!.resolve(answer([record("r1")], "tinto"));
    await settle();
    const confirmed = controller.confirmRecord("r1");
    expect(calls).toHaveLength(2); // asked at once, no debounce, not from memory
    calls[1]!.resolve(answer([record("r1")], "tinto"));
    expect(await confirmed).toBe(true);
  });

  it("a record whose source was switched off meanwhile is refused, and the list shows the fresh answer", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("tinto");
    advance(PAUSE);
    calls[0]!.resolve(answer([hit("Tinto"), record("r1")], "tinto"));
    await settle();
    const confirmed = controller.confirmRecord("r1");
    calls[1]!.resolve(answer([hit("Tinto")], "tinto"));
    expect(await confirmed).toBe(false);
    expect(controller.getState()).toMatchObject({ status: "ready", query: "tinto" });
    expect(controller.getState().results.some((r) => r.kind === "record")).toBe(false);
  });

  it("a record kept on screen through a trailing space is still confirmed afresh: switched off meanwhile means refused", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("tinto");
    advance(PAUSE);
    calls[0]!.resolve(answer([hit("Tinto"), record("r1")], "tinto"));
    await settle();
    // a space (and capitals) keep the answer on screen: no new request (#154)
    controller.setInput("Tinto ");
    advance(1_000);
    expect(calls).toHaveLength(1);
    expect(controller.getState().results.some((r) => r.kind === "record")).toBe(true);
    // the source is switched off meanwhile; choosing the record must ask the server, never trust the screen
    const confirmed = controller.confirmRecord("r1");
    expect(calls).toHaveLength(2);
    expect(calls[1]!.query).toBe("tinto");
    calls[1]!.resolve(answer([hit("Tinto")], "tinto"));
    expect(await confirmed).toBe(false);
    expect(controller.getState()).toMatchObject({ status: "ready", query: "tinto" });
    expect(controller.getState().results.some((r) => r.kind === "record")).toBe(false);
    // typing the same words again shows only the fresh answer (no record): the stale record answer is gone
    controller.setInput("");
    controller.setInput("tinto");
    advance(PAUSE);
    await settle();
    expect(controller.getState().results.some((r) => r.kind === "record")).toBe(false);
  });

  it("a record that cannot be confirmed is not used: offline, an error, the rate limit, another record", async () => {
    for (const why of ["network", "other", "rate_limited"] as const) {
      const { controller, calls, advance, settle } = harness();
      controller.setInput("tinto");
      advance(PAUSE);
      calls[0]!.resolve(answer([record("r1")], "tinto"));
      await settle();
      const confirmed = controller.confirmRecord("r1");
      calls[1]!.reject({ why });
      expect(await confirmed, why).toBe(false);
    }
    const { controller, calls, advance, settle } = harness();
    controller.setInput("tinto");
    advance(PAUSE);
    calls[0]!.resolve(answer([record("r1")], "tinto"));
    await settle();
    const other = controller.confirmRecord("r2");
    calls[1]!.resolve(answer([record("r1")], "tinto"));
    expect(await other).toBe(false);
    // and during a cool-down nothing is asked at all, so nothing is confirmed
    const limited = harness();
    limited.controller.setInput("tinto");
    limited.advance(PAUSE);
    limited.calls[0]!.reject({ why: "rate_limited" });
    await limited.settle();
    expect(await limited.controller.confirmRecord("r1")).toBe(false);
    expect(limited.calls).toHaveLength(1);
  });

  it("typing something else while a record is being confirmed: the old confirmation never says yes", async () => {
    const { controller, calls, advance, settle } = harness();
    controller.setInput("tinto");
    advance(PAUSE);
    calls[0]!.resolve(answer([record("r1")], "tinto"));
    await settle();
    const confirmed = controller.confirmRecord("r1");
    controller.setInput("blanco");
    calls[1]!.resolve(answer([record("r1")], "tinto"));
    expect(await confirmed).toBe(false);
  });
});
