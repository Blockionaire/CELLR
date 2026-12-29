import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LABEL_ROUTE_MS, LABEL_SETTLE_MS, labelTimeLeft, MIN_LABEL_MS } from "./label-deadline";

const api = path.join(import.meta.dirname, "../../app/api/v1");

describe("the time of one label photo", () => {
  it("the model's time ends 5 s before the route's, from when the request came in", () => {
    let t = 7_000;
    const left = labelTimeLeft(4_000, () => t); // signing in and the checks took 3 s
    expect(left()).toBe(LABEL_ROUTE_MS - LABEL_SETTLE_MS - 3_000);
    t += 40_000; // a first attempt that took all of its own time
    expect(left()).toBe(12_000);
    t += 12_000;
    expect(left()).toBe(0);
    expect(t - 4_000).toBe(55_000);
    expect(LABEL_SETTLE_MS).toBe(5_000);
    expect(MIN_LABEL_MS).toBe(5_000);
  });

  it("without a request (an evaluation) it counts from the call", () => {
    let t = 1_000;
    const left = labelTimeLeft(undefined, () => t);
    t += 1;
    expect(left()).toBe(54_999);
  });

  it.each(["scans/route.ts", "sommelier/purchase-check/recognize/route.ts"])(
    "%s is stopped at that limit, and counts from when the request came in",
    (file) => {
      const source = fs.readFileSync(path.join(api, file), "utf8");
      const seconds = Number(/^export const maxDuration = (\d+);\r?$/m.exec(source)?.[1]);
      expect(seconds * 1_000).toBe(LABEL_ROUTE_MS);
      expect(source).toContain("authed(async ({ request, ctx, receivedAt }) => {");
      expect(source).toContain("const timeLeftMs = labelTimeLeft(receivedAt);");
      expect(source).toMatch(/^ +timeLeftMs,\r?$/m);
    },
  );
});
