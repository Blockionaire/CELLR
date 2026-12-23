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

describe("getLegalIdentity (who runs CELLR, for the legal pages)", () => {
  const set = (name?: string, address?: string, email?: string, registration?: string) => {
    vi.stubEnv("CELLR_LEGAL_NAME", name);
    vi.stubEnv("CELLR_LEGAL_ADDRESS", address);
    vi.stubEnv("CELLR_CONTACT_EMAIL", email);
    vi.stubEnv("CELLR_LEGAL_REGISTRATION", registration);
  };

  it("nothing set: every detail missing, and a draft", async () => {
    set();
    const { getLegalIdentity } = await load();
    expect(getLegalIdentity()).toEqual({
      name: null,
      address: null,
      email: null,
      registration: null,
      draft: true,
    });
  });

  it("the name and the e-mail address: no longer a draft (address and registration are optional)", async () => {
    set(" Example Owner ", "  ", "help@example.test");
    const { getLegalIdentity } = await load();
    expect(getLegalIdentity()).toEqual({
      name: "Example Owner",
      address: null,
      email: "help@example.test",
      registration: null,
      draft: false,
    });
  });

  it("an address, when set, is read with its line breaks", async () => {
    set(" Example Owner ", "Street 1\\n1000 AA Town", "help@example.test");
    const { getLegalIdentity } = await load();
    expect(getLegalIdentity()).toMatchObject({
      name: "Example Owner",
      address: "Street 1\n1000 AA Town", // a written "\n" is a line break
      email: "help@example.test",
      registration: null,
      draft: false,
    });
  });

  it.each([
    ["the name", [undefined, "Street 1", "help@example.test"]],
    ["the e-mail address", ["Example Owner", "Street 1", undefined]],
    ["a valid e-mail address", ["Example Owner", "Street 1", "not an address"]],
  ] as const)("without %s: still a draft", async (_, [name, address, email]) => {
    set(name, address, email);
    const { getLegalIdentity } = await load();
    expect(getLegalIdentity().draft).toBe(true);
  });
});
