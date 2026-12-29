import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LABEL_ROUTE_MS, LABEL_SETTLE_MS, labelTimeLeft, MIN_LABEL_MS } from "./label-deadline";

const api = path.join(import.meta.dirname, "../../app/api/v1");

describe("the time of one label photo", () => {
  it("the model's time ends 10 s before the route's, from the moment the clock was started", () => {
    let t = 7_000;
    const left = labelTimeLeft(() => t);
    expect(left()).toBe(LABEL_ROUTE_MS - LABEL_SETTLE_MS);
    t += 40_000; // a first attempt that took all of its own time
    expect(left()).toBe(10_000);
    t += 10_000;
    expect(left()).toBe(0);
    expect(LABEL_SETTLE_MS).toBeGreaterThanOrEqual(10_000);
    expect(MIN_LABEL_MS).toBeGreaterThan(0);
  });

  it.each(["scans/route.ts", "sommelier/purchase-check/recognize/route.ts"])(
    "%s is stopped at that limit, and starts the clock before it reads the upload",
    (file) => {
      const source = fs.readFileSync(path.join(api, file), "utf8");
      const seconds = Number(/^export const maxDuration = (\d+);\r?$/m.exec(source)?.[1]);
      expect(seconds * 1_000).toBe(LABEL_ROUTE_MS);
      const start = source.indexOf("const timeLeftMs = labelTimeLeft();");
      expect(start).toBeGreaterThan(0);
      expect(start).toBeLessThan(source.indexOf("await readForm(request)"));
      expect(source).toMatch(/^ +timeLeftMs,\r?$/m);
    },
  );
});
