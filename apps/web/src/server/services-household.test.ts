/**
 * One request, one household (security review of #271, finding 1). The composition root looks the person's active
 * household up once per request: a switch on another device while a sommelier question is answered cannot make the
 * answer read one household's cellar and be kept under another. Without a database: the cellar repository's lookup
 * is a fake that answers household A first and household B on every later call, as if the person switched
 * between the two reads; the cellar service and taste are fakes that note which household they were given.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/context";

const A = { id: "aaaaaaaa-0000-4000-8000-000000000000", currency: "EUR" };
const B = { id: "bbbbbbbb-0000-4000-8000-000000000000", currency: "EUR" };

const world = vi.hoisted(() => ({
  /** How often the database was asked for the active household. */
  lookups: 0,
  /** Which household each reader was given, in order. */
  seen: [] as string[],
  /** The household a question and its answer were kept under. */
  kept: [] as string[],
  /** The lookup's answers, in order (the last one repeats): a household, none (null), or a failure ("fail"). */
  answers: [] as ({ id: string; currency: string } | null | "fail")[],
}));

vi.mock("@/server/cellar/repository", () => ({
  createBottleAddOnce: () => null,
  createCellarRepository: () => ({
    getActiveHousehold: async () => {
      const answer = world.answers[Math.min(world.lookups++, world.answers.length - 1)];
      if (answer === "fail") throw new Error("lookup failed");
      return answer ?? null;
    },
  }),
}));
vi.mock("@/server/cellar/service", () => ({
  createCellarService: (repo: { getActiveHousehold: (u: string) => Promise<{ id: string }> }) => {
    const read = async () => {
      world.seen.push(`cellar:${(await repo.getActiveHousehold("u1")).id}`);
    };
    return {
      inventory: async () => {
        await read();
        return { items: [], bottleCount: 0, wineCount: 0 };
      },
      storage: async () => {
        await read();
        return [];
      },
      racks: async () => {
        await read();
        return { units: [], unplaced: [] };
      },
      tonight: async (request: object) => {
        await read();
        return { ...request, picks: [], considered: 0, personal: false };
      },
    };
  },
}));
vi.mock("@/server/taste/service", () => ({
  createTasteService: ({ household }: { household: () => Promise<{ id: string }> }) => ({
    profile: async () => {
      world.seen.push(`taste:${(await household()).id}`);
      return null;
    },
  }),
}));
vi.mock("@/server/households/service", () => ({
  createHouseholdService: () => ({
    me: async () => ({ locale: "en", households: [] }),
    async setActiveHousehold() {
      return this.me();
    },
  }),
}));
vi.mock("@/server/sommelier/repository", () => ({
  createSommelierConversationRepository: () => ({
    current: async () => null,
    findExchange: async () => null,
  }),
}));
vi.mock("@/server/privileged/sommelier-conversations", () => ({
  recordSommelierExchange: async (entry: { householdId: string }) => {
    world.kept.push(entry.householdId);
    return null;
  },
  recordSommelierHistoryExchange: async () => null,
}));
vi.mock("@/server/ai", () => ({ getLlmProvider: () => null }));
vi.mock("@/server/ratelimit/repository", () => ({
  createRateLimitRepository: () => ({ consume: async () => true }),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/server/log", () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));

const { servicesFor } = await import("./services");

const stub = (path: string): unknown =>
  new Proxy(() => {}, {
    get: (_, key) => (key === "then" ? undefined : stub(`${path}.${String(key)}`)),
    apply: (_target, _this, args) => {
      if (path.endsWith(".from") && path.startsWith("db.storage")) return stub(`${path}()`);
      throw new Error(`database reached in a test without one: ${path}(${args.join(", ")})`);
    },
  });
const ctx = { userId: "u1", email: null, db: stub("db"), via: "cookie" } as RequestContext;

beforeEach(() => {
  world.lookups = 0;
  world.seen.length = 0;
  world.kept.length = 0;
  world.answers = [A, B];
  vi.stubEnv("CELLR_SOMMELIER", undefined);
  vi.stubEnv("CELLR_FEATURES", undefined);
});

describe("servicesFor: one household for the whole request", () => {
  it("a question checked in household A reads and is kept in A, even if B became active meanwhile", async () => {
    await servicesFor(ctx).sommelierChat.ask({
      messages: [{ role: "user", text: "What goes with roast lamb?" }],
      questionId: "0a000000-0000-4000-8000-000000000001",
    });
    expect(world.seen.length).toBeGreaterThan(0);
    expect(new Set(world.seen.map((s) => s.split(":")[1]))).toEqual(new Set([A.id]));
    expect(world.kept).toEqual([A.id]);
    expect(world.lookups).toBe(1);
  });

  it("every service of one request is given the same household, looked up once", async () => {
    const services = servicesFor(ctx);
    await Promise.all([
      services.cellar.inventory(),
      services.cellar.storage(),
      services.taste.profile(),
    ]);
    expect(world.seen.sort()).toEqual([`cellar:${A.id}`, `cellar:${A.id}`, `taste:${A.id}`]);
    expect(world.lookups).toBe(1);
  });

  it("a change of household made through the request is followed: the next read looks it up again", async () => {
    const services = servicesFor(ctx);
    await services.cellar.inventory();
    await services.households.setActiveHousehold(B.id);
    await services.cellar.inventory();
    expect(world.seen).toEqual([`cellar:${A.id}`, `cellar:${B.id}`]);
    expect(world.lookups).toBe(2);
  });

  // Finding 7 of the second review: an outcome without a household is the request's too, never tried again in it.
  it("no household at first: every later step of the request has none too, and nothing is kept anywhere", async () => {
    world.answers = [null, A];
    const services = servicesFor(ctx);
    await expect(services.cellar.inventory()).rejects.toThrow();
    // The sommelier may fail without a household; whatever it does, nothing is kept and nothing is looked up again.
    await services.sommelierChat
      .ask({
        messages: [{ role: "user", text: "What goes with roast lamb?" }],
        questionId: "0a000000-0000-4000-8000-000000000002",
      })
      .catch(() => null);
    await expect(services.taste.profile()).rejects.toThrow();
    expect(world.kept).toEqual([]);
    expect(world.seen).toEqual([]);
    expect(world.lookups).toBe(1);
  });

  it("a failed lookup fails the rest of the request, instead of finding a household on a second try", async () => {
    world.answers = ["fail", A];
    const services = servicesFor(ctx);
    await expect(services.cellar.inventory()).rejects.toThrow("lookup failed");
    await expect(services.taste.profile()).rejects.toThrow("lookup failed");
    // The sommelier may fail without a household; whatever it does, nothing is kept and nothing is looked up again.
    await services.sommelierChat
      .ask({
        messages: [{ role: "user", text: "What goes with roast lamb?" }],
        questionId: "0a000000-0000-4000-8000-000000000003",
      })
      .catch(() => null);
    expect(world.kept).toEqual([]);
    expect(world.seen).toEqual([]);
    expect(world.lookups).toBe(1);
  });

  it("each request looks it up afresh", async () => {
    await servicesFor(ctx).cellar.inventory();
    await servicesFor(ctx).cellar.inventory();
    expect(world.seen).toEqual([`cellar:${A.id}`, `cellar:${B.id}`]);
  });
});
