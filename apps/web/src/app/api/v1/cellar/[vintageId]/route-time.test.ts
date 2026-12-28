import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CLAIM_WAIT, PAID_CALL_MS } from "@/server/insights/service";

vi.mock("server-only", () => ({}));

/**
 * The two routes that pay for an AI answer must be allowed to run until that answer is kept: a function stopped before
 * has paid for nothing. Next.js reads `maxDuration` statically, so it stays a literal in each route and is read from the
 * file here.
 */
const limitMs = (route: string) =>
  Number(
    /^export const maxDuration = (\d+);$/m.exec(
      fs.readFileSync(path.join(import.meta.dirname, route, "route.ts"), "utf8"),
    )?.[1],
  ) * 1_000;

/** Everything around the AI calls: reading the wine, the allowance, checking and keeping the answer. */
const AROUND_MS = 60_000;

describe("the time of the routes that pay for an AI answer", () => {
  it("each names its limit as a literal, and never more than the plan's 300 s", () => {
    expect(limitMs("insight")).toBe(300_000);
    expect(limitMs("value")).toBe(300_000);
  });

  it("a profile: the wait for another household, the research, and one without search with its repair", () => {
    const longest = CLAIM_WAIT.forMs + PAID_CALL_MS.research + 2 * PAID_CALL_MS.plain;
    expect(longest + AROUND_MS).toBeLessThanOrEqual(limitMs("insight"));
  });

  it("a value: one call", () => {
    expect(PAID_CALL_MS.valuation + AROUND_MS).toBeLessThanOrEqual(limitMs("value"));
  });

  it("one wine of a round of prices: as long as a value", () => {
    expect(limitMs("../prices")).toBe(limitMs("value"));
  });
});
