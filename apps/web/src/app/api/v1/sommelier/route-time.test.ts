import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  NO_MODEL_RESERVE_MS,
  SOMMELIER_MODEL_TIMEOUT_MS,
  SOMMELIER_REQUEST_BUDGET_MS,
} from "@/server/sommelier/service";

/**
 * The sommelier's per-request deadline (server/sommelier/service.ts) must end before the platform stops this route:
 * a function stopped at `maxDuration` gives the person an error, where the deadline gives them an answer. Next.js
 * reads `maxDuration` statically, so it stays a literal here and the test reads it from the file.
 */
const source = fs.readFileSync(path.join(import.meta.dirname, "route.ts"), "utf8");
const maxDurationMs = Number(/^export const maxDuration = (\d+);$/m.exec(source)?.[1]) * 1_000;

describe("the sommelier route's time", () => {
  it("names its limit as a literal", () => {
    expect(maxDurationMs).toBe(60_000);
  });

  it("the request's deadline stays well below it, with room for the kept conversation around it", () => {
    expect(SOMMELIER_REQUEST_BUDGET_MS).toBeLessThan(maxDurationMs);
    expect(maxDurationMs - SOMMELIER_REQUEST_BUDGET_MS).toBeGreaterThanOrEqual(10_000);
  });

  it("the model's own timeout and the no-model reserve fit inside the deadline", () => {
    expect(SOMMELIER_MODEL_TIMEOUT_MS + NO_MODEL_RESERVE_MS).toBeLessThan(
      SOMMELIER_REQUEST_BUDGET_MS,
    );
  });
});
