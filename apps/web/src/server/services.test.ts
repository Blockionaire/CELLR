/**
 * The composition root's sommelier wiring (servicesFor → createSommelierService), without a database: the request
 * context's client is a stub, and the few services the sommelier reads (the cellar, taste, households, the rate
 * limit's counter) are replaced by fakes. Everything else in servicesFor is built for real, as on a request, and
 * never called. What is checked is what CELLR_SOMMELIER and CELLR_FEATURES wire into the sommelier, and which of
 * the engines then answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CellarItem, SommelierAnswer } from "@cellr/domain";
import type { RequestContext } from "@/server/context";
import type { SommelierDeps } from "@/server/sommelier/service";

const world = vi.hoisted(() => ({
  /** The deps servicesFor handed to createSommelierService, last call. */
  deps: null as SommelierDeps | null,
  /** Every engine built (createSommelierIntelligence), with what it was built with and the plans asked of it. */
  engines: [] as Array<{ buying: boolean; offers: unknown; plans: string[] }>,
  /** Rate-limit buckets spent. */
  spent: [] as string[],
  /** The plain pairing engine's questions. */
  tonight: 0,
}));

vi.mock("@/server/sommelier/service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/sommelier/service")>();
  return {
    ...real,
    createSommelierService: (deps: SommelierDeps) => {
      world.deps = deps;
      return real.createSommelierService(deps);
    },
  };
});
vi.mock("@/server/sommelier/intelligence", () => ({
  // A fake engine that declines every question: what is checked is which one is asked.
  createSommelierIntelligence: (deps: { buying: boolean; offers: unknown }) => {
    const engine = { buying: deps.buying, offers: deps.offers, plans: [] as string[] };
    world.engines.push(engine);
    return {
      buying: deps.buying,
      readsDish: () => false,
      plan: async (request: { question: string }) => {
        engine.plans.push(request.question);
        return null;
      },
    };
  },
}));
// No model: V1 answers without one (and nothing here can reach a provider).
vi.mock("@/server/ai", () => ({ getLlmProvider: () => null }));
vi.mock("@/server/ratelimit/repository", () => ({
  createRateLimitRepository: () => ({
    consume: async (bucket: string) => {
      world.spent.push(bucket);
      return true;
    },
  }),
}));
const CELLAR: CellarItem[] = [
  {
    vintageId: "7a0001dd-0000-4000-8000-000000000000",
    wineId: "w1",
    producer: "Château Margaux",
    wineName: "Pavillon Rouge",
    type: "red",
    year: 2015,
    region: "Bordeaux",
    countryCode: "FR",
    count: 3,
    places: [],
    unplaced: 3,
    image: null,
    favorite: false,
    rating: null,
    drink: {
      source: "estimate",
      reliable: false,
      uncertain: false,
      phase: "peak",
      from: 2014,
      until: 2030,
      urgency: 5,
      yearsUntilOpen: null,
      yearsLeft: 4,
      position: 0.5,
    },
  },
];
vi.mock("@/server/cellar/service", () => ({
  createCellarService: () => ({
    inventory: async () => ({ items: CELLAR, bottleCount: 3, wineCount: 1 }),
    storage: async () => [],
    racks: async () => ({ units: [], unplaced: [] }),
    tonight: async (request: { dish: string | null; occasion: string }) => {
      world.tonight += 1;
      return { ...request, picks: [], considered: 1, personal: false };
    },
  }),
}));
vi.mock("@/server/taste/service", () => ({
  createTasteService: () => ({ profile: async () => null, evidence: async () => null }),
}));
vi.mock("@/server/households/service", () => ({
  createHouseholdService: () => ({ me: async () => ({ locale: "en", households: [] }) }),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/server/log", () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));
// The PIN's privileged calls: only what servicesFor answers around them is checked here (they are tested in
// privileged/pin.test.ts and against Postgres).
vi.mock("@/server/privileged/pin", () => ({
  pinStatus: vi.fn(async () => ({ ready: true, enabled: true, confirmed: true })),
  setPin: vi.fn(async () => undefined),
  removePin: vi.fn(async () => undefined),
}));

const { servicesFor } = await import("./services");

/**
 * The request's database client: a stub that only lets repositories be constructed (e.g. `db.storage.from(bucket)`).
 * A query reached through it would throw, so a test that touched the database would fail, not pass by accident.
 */
const stub = (path: string): unknown =>
  new Proxy(() => {}, {
    get: (_, key) => (key === "then" ? undefined : stub(`${path}.${String(key)}`)),
    apply: (_target, _this, args) => {
      if (path.endsWith(".from") && path.startsWith("db.storage")) return stub(`${path}()`);
      throw new Error(`database reached in a test without one: ${path}(${args.join(", ")})`);
    },
  });
const ctx = { userId: "u1", email: null, db: stub("db"), via: "cookie" } as RequestContext;
const ask = (text: string): Promise<SommelierAnswer> =>
  servicesFor(ctx).sommelier.ask({ messages: [{ role: "user", text }] });

beforeEach(() => {
  world.deps = null;
  world.engines.length = 0;
  world.spent.length = 0;
  world.tonight = 0;
  vi.stubEnv("CELLR_SOMMELIER", undefined);
  vi.stubEnv("CELLR_FEATURES", undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("servicesFor: the sommelier as CELLR_SOMMELIER and CELLR_FEATURES wire it", () => {
  it("unset: nothing of V1+ or Sommelier 3.0 is wired, and V1 answers plainly without a model", async () => {
    const answer = await ask("What goes with roast lamb?");
    expect(world.deps!.parts!.on.size).toBe(0);
    expect(world.deps!.fallback).toBeNull();
    expect(world.deps!.intelligence).toBeNull();
    expect(world.engines).toEqual([]);
    expect(answer).toMatchObject({ source: "basic", reason: "ai-off" });
    expect(world.tonight).toBe(1);
    expect(world.spent).toEqual([]);
  });

  it("CELLR_FEATURES=all: still nothing (the parts and the engines must be named)", async () => {
    vi.stubEnv("CELLR_FEATURES", "all");
    await ask("What goes with roast lamb?");
    expect(world.deps!.parts!.on.size).toBe(0);
    expect(world.deps!.fallback).toBeNull();
    expect(world.deps!.intelligence).toBeNull();
    expect(world.engines).toEqual([]);
  });

  it.each(["check", "annotate", "quantities", "menu"])(
    "CELLR_SOMMELIER=%s: that part, and no engine built",
    async (part) => {
      vi.stubEnv("CELLR_SOMMELIER", part);
      await ask("What goes with roast lamb?");
      expect([...world.deps!.parts!.on]).toEqual([part]);
      expect(world.deps!.fallback).toBeNull();
      expect(world.deps!.intelligence).toBeNull();
      expect(world.engines).toEqual([]);
    },
  );

  it("CELLR_SOMMELIER=fallback: the engines are wired for the fallback only, without buying or a retailer", async () => {
    vi.stubEnv("CELLR_SOMMELIER", "fallback");
    const answer = await ask("What goes with roast lamb?");
    expect([...world.deps!.parts!.on]).toEqual(["fallback"]);
    expect(world.deps!.fallback).toEqual(expect.any(Function));
    expect(world.deps!.intelligence).toBeNull();
    expect(world.engines).toEqual([
      { buying: false, offers: null, plans: ["What goes with roast lamb?"] },
    ]);
    // the fallback spends from the engines' own limit; it declined, so the plain answer follows
    expect(world.spent).toEqual(["sommelier_engine"]);
    expect(answer).toMatchObject({ source: "basic", reason: "ai-off" });
    expect(world.tonight).toBe(1);
  });

  it("CELLR_SOMMELIER=fallback with CELLR_FEATURES=all: the fallback still never has buying advice", async () => {
    vi.stubEnv("CELLR_SOMMELIER", "fallback");
    vi.stubEnv("CELLR_FEATURES", "all,sommelier_buying");
    await ask("What goes with roast lamb?");
    expect(world.deps!.intelligence).toBeNull();
    expect(world.engines.map((e) => e.buying)).toEqual([false]);
  });

  it("sommelier_engine and fallback both on: both are built, the engines answer first and the fallback is never asked", async () => {
    vi.stubEnv("CELLR_SOMMELIER", "fallback");
    vi.stubEnv("CELLR_FEATURES", "sommelier_engine,sommelier_buying");
    const answer = await ask("What goes with roast lamb?");
    expect(world.deps!.intelligence).not.toBeNull();
    expect(world.deps!.fallback).toEqual(expect.any(Function));
    // first the engines of `sommelier_engine` (with buying, as the feature says), then the fallback's own
    expect(world.engines).toEqual([
      { buying: true, offers: null, plans: ["What goes with roast lamb?"] },
      { buying: false, offers: null, plans: [] },
    ]);
    // the engines declined and there is no model: the plain answer, not the fallback
    expect(answer).toMatchObject({ source: "basic", reason: "ai-off" });
    expect(world.spent).toEqual(["sommelier_engine"]);
  });

  it("sommelier_engine alone: its engines, no fallback", async () => {
    vi.stubEnv("CELLR_FEATURES", "sommelier_engine");
    await ask("What goes with roast lamb?");
    expect(world.deps!.parts!.on.size).toBe(0);
    expect(world.deps!.fallback).toBeNull();
    expect(world.engines).toEqual([
      { buying: false, offers: null, plans: ["What goes with roast lamb?"] },
    ]);
  });
});

describe("servicesFor: the PIN", () => {
  it("after a change the proof is used up: the answer says another change needs a code first", async () => {
    const { setPin } = await import("@/server/privileged/pin");
    expect(await servicesFor(ctx).pin.set("482916")).toEqual({
      ready: true,
      enabled: true,
      confirmed: false,
    });
    expect(setPin).toHaveBeenCalledWith("u1", "482916", { sessionId: null });
  });

  it("switching it off answers the state read back after the removal, not a guess", async () => {
    const { pinStatus, removePin } = await import("@/server/privileged/pin");
    const order: string[] = [];
    vi.mocked(removePin).mockImplementationOnce(async () => {
      order.push("remove");
    });
    vi.mocked(pinStatus).mockImplementationOnce(async () => {
      order.push("status");
      return { ready: true, enabled: false, confirmed: false };
    });
    expect(await servicesFor(ctx).pin.remove()).toEqual({
      ready: true,
      enabled: false,
      confirmed: false,
    });
    expect(order).toEqual(["remove", "status"]);
    expect(pinStatus).toHaveBeenLastCalledWith("u1", { sessionId: null });
  });
});
