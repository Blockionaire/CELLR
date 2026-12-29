import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SOMMELIER_PARTS } from "@cellr/domain";

const logWarn = vi.hoisted(() => vi.fn());
vi.mock("./log", () => ({ logWarn, logError: vi.fn(), logInfo: vi.fn() }));

/** A fresh module each time: which unknown names were already logged is module state. */
const load = async () => {
  vi.resetModules();
  return import("./env");
};

beforeEach(() => {
  logWarn.mockReset();
  vi.stubEnv("CELLR_SOMMELIER", undefined);
  vi.stubEnv("CELLR_FEATURES", undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("getSommelierParts (CELLR_SOMMELIER)", () => {
  it("unset: no part, nothing logged", async () => {
    const { getSommelierParts } = await load();
    const parts = getSommelierParts();
    expect(parts.on.size).toBe(0);
    expect(parts.unknown).toEqual([]);
    expect(logWarn).not.toHaveBeenCalled();
  });

  it.each(["", "   ", " , ,"])("empty (%j): no part, nothing logged", async (raw) => {
    vi.stubEnv("CELLR_SOMMELIER", raw);
    const { getSommelierParts } = await load();
    expect(getSommelierParts().on.size).toBe(0);
    expect(logWarn).not.toHaveBeenCalled();
  });

  it("a valid list: exactly those parts, case and spaces ignored", async () => {
    vi.stubEnv("CELLR_SOMMELIER", " Check, annotate ,MENU,check");
    const { getSommelierParts } = await load();
    const parts = getSommelierParts();
    expect([...parts.on].sort()).toEqual(["annotate", "check", "menu"]);
    expect(parts.unknown).toEqual([]);
    expect(logWarn).not.toHaveBeenCalled();
  });

  it("every part by name", async () => {
    vi.stubEnv("CELLR_SOMMELIER", SOMMELIER_PARTS.join(","));
    const { getSommelierParts } = await load();
    expect([...getSommelierParts().on].sort()).toEqual([...SOMMELIER_PARTS].sort());
  });

  it("unknown names are ignored, and logged once per value, by name only", async () => {
    vi.stubEnv("CELLR_SOMMELIER", "fallback,all,bogus");
    const { getSommelierParts } = await load();
    const parts = getSommelierParts();
    expect([...parts.on]).toEqual(["fallback"]);
    expect(parts.unknown).toEqual(["all", "bogus"]);
    // Asked again (every request asks): not logged again.
    getSommelierParts();
    getSommelierParts();
    expect(logWarn).toHaveBeenCalledTimes(1);
    expect(logWarn).toHaveBeenCalledWith("sommelier_parts_unknown", { names: "all,bogus" });
    // Another wrong value is reported once in its turn.
    vi.stubEnv("CELLR_SOMMELIER", "chek");
    expect(getSommelierParts().on.size).toBe(0);
    getSommelierParts();
    expect(logWarn).toHaveBeenCalledTimes(2);
    expect(logWarn).toHaveBeenLastCalledWith("sommelier_parts_unknown", { names: "chek" });
  });

  it("CELLR_FEATURES=all turns no part on (nor does naming a part there)", async () => {
    vi.stubEnv("CELLR_FEATURES", `all,${SOMMELIER_PARTS.join(",")}`);
    const { getSommelierParts, getFeatures } = await load();
    expect(getSommelierParts().on.size).toBe(0);
    expect(logWarn).not.toHaveBeenCalled();
    // and `all` there does not start Sommelier 3.0's engines either (they must be named)
    expect(getFeatures().sommelier_engine).toBe(false);
  });
});

describe("getAutoProfile (CELLR_AUTO_PROFILE)", () => {
  it("is off unless the switch says exactly on, and `all` never turns it on", async () => {
    for (const value of [
      undefined,
      "",
      "off",
      "true",
      "1",
      "ON",
      "yes",
      " on",
      "on ",
      " on ",
      "on\n",
    ]) {
      vi.stubEnv("CELLR_AUTO_PROFILE", value);
      const { getAutoProfile } = await load();
      expect(getAutoProfile(), String(value)).toBe(false);
    }
    vi.stubEnv("CELLR_AUTO_PROFILE", undefined);
    vi.stubEnv("CELLR_FEATURES", "all");
    expect((await load()).getAutoProfile()).toBe(false);
    vi.stubEnv("CELLR_AUTO_PROFILE", "on");
    expect((await load()).getAutoProfile()).toBe(true);
  });
});

describe("autoProfileCanRun: the switch, the AI key and both budgets", () => {
  const all = {
    CELLR_AUTO_PROFILE: "on",
    OPENAI_API_KEY: "test-key",
    AI_BUDGET_PERSON_DAILY_USD: "1",
    AI_BUDGET_DAILY_USD: "10",
  };
  const set = (over: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries({ ...all, ...over })) vi.stubEnv(name, value);
  };

  it("runs only with all of them; monthly amounts count as well", async () => {
    set({});
    expect((await load()).autoProfileCanRun()).toBe(true);
    set({
      AI_BUDGET_PERSON_DAILY_USD: undefined,
      AI_BUDGET_PERSON_MONTHLY_USD: "20",
      AI_BUDGET_DAILY_USD: undefined,
      AI_BUDGET_MONTHLY_USD: "100",
    });
    expect((await load()).autoProfileCanRun()).toBe(true);
    expect(logWarn).not.toHaveBeenCalled();
  });

  it("any one missing: it does not run, and says once which names (never a value)", async () => {
    for (const over of [
      { CELLR_AUTO_PROFILE: " on " },
      { OPENAI_API_KEY: undefined },
      { AI_BUDGET_PERSON_DAILY_USD: undefined },
      { AI_BUDGET_DAILY_USD: undefined },
    ]) {
      logWarn.mockReset();
      set(over);
      const env = await load();
      expect(env.autoProfileCanRun(), JSON.stringify(over)).toBe(false);
      env.autoProfileCanRun();
      const said = logWarn.mock.calls;
      if (over.CELLR_AUTO_PROFILE !== undefined) expect(said).toEqual([]);
      else {
        expect(said).toHaveLength(1);
        expect(said[0]![0]).toBe("auto_profile_cannot_run");
        expect(JSON.stringify(said[0])).not.toContain("test-key");
      }
    }
  });
});

describe("getPublicSite (the public website)", () => {
  it("nothing set: no address, nothing indexed, no App Store link", async () => {
    for (const name of ["CELLR_SITE_URL", "CELLR_PUBLIC_INDEXING", "CELLR_APP_STORE_URL"])
      vi.stubEnv(name, undefined);
    const { getPublicSite } = await load();
    expect(getPublicSite()).toEqual({ origin: null, indexing: false, appStoreUrl: null });
  });

  it("the switch and an address are not enough outside production (every case: lib/public-site.test.ts)", async () => {
    vi.stubEnv("CELLR_SITE_URL", "https://cellr.example");
    vi.stubEnv("CELLR_PUBLIC_INDEXING", "on");
    vi.stubEnv("VERCEL_ENV", "preview");
    const { getPublicSite } = await load();
    expect(getPublicSite()).toMatchObject({ origin: "https://cellr.example", indexing: false });
  });
});

describe("getSignupTexts (CELLR_SIGNUP_TEXTS)", () => {
  it("unset: the invite-only texts; open: the open ones", async () => {
    vi.stubEnv("CELLR_SIGNUP_TEXTS", undefined);
    const { getSignupTexts } = await load();
    expect(getSignupTexts()).toEqual({ say: "invite" });
    vi.stubEnv("CELLR_SIGNUP_TEXTS", "open 2027-01-31");
    expect(getSignupTexts()).toEqual({ say: "open", since: "2027-01-31" });
  });
});

describe("getLegalIdentity (who runs CELLR, for the legal pages)", () => {
  const set = (name?: string, email?: string, registration?: string) => {
    vi.stubEnv("CELLR_LEGAL_NAME", name);
    vi.stubEnv("CELLR_CONTACT_EMAIL", email);
    vi.stubEnv("CELLR_LEGAL_REGISTRATION", registration);
  };

  it("nothing set: every detail missing, and a draft", async () => {
    set();
    const { getLegalIdentity } = await load();
    expect(getLegalIdentity()).toEqual({
      name: null,
      email: null,
      registration: null,
      draft: true,
    });
  });

  it("the name and the e-mail address: no longer a draft (the registration number is optional)", async () => {
    set(" Example Owner ", "help@example.test", "  ");
    const { getLegalIdentity } = await load();
    expect(getLegalIdentity()).toEqual({
      name: "Example Owner",
      email: "help@example.test",
      registration: null,
      draft: false,
    });
  });

  it("no postal address and no phone number: none is read, whatever the environment holds", async () => {
    set("Example Owner", "help@example.test");
    vi.stubEnv("CELLR_LEGAL_ADDRESS", "Street 1");
    vi.stubEnv("CELLR_LEGAL_PHONE", "+00 000 000");
    const { getLegalIdentity } = await load();
    expect(Object.keys(getLegalIdentity()).sort()).toEqual([
      "draft",
      "email",
      "name",
      "registration",
    ]);
  });

  it.each([
    ["the name", [undefined, "help@example.test"]],
    ["the e-mail address", ["Example Owner", undefined]],
    ["a valid e-mail address", ["Example Owner", "not an address"]],
  ] as const)("without %s: still a draft", async (_, [name, email]) => {
    set(name, email);
    const { getLegalIdentity } = await load();
    expect(getLegalIdentity().draft).toBe(true);
  });
});
