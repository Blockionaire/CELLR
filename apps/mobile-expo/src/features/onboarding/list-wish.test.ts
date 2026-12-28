import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ListWish } from "./list-wish";

describe("the answer that there is a list to bring over", () => {
  it("opens the import once, for the person who gave it", () => {
    const wish = new ListWish();
    expect(wish.take("ann")).toBe(false);
    wish.want("ann");
    expect(wish.take("ann")).toBe(true);
    expect(wish.take("ann")).toBe(false);
  });

  it("is nothing to anyone else, and gone after a wipe", () => {
    const wish = new ListWish();
    wish.want("ann");
    expect(wish.take("bob")).toBe(false);
    expect(wish.take("ann")).toBe(false);
    wish.want("ann");
    wish.clear();
    expect(wish.take("ann")).toBe(false);
  });

  it("is taken back by a later No, as after a screen that crashed and began again", () => {
    const wish = new ListWish();
    wish.want("ann");
    wish.clear();
    expect(wish.take("ann")).toBe(false);
    const screen = readFileSync(join(__dirname, "onboarding-screen.tsx"), "utf8");
    expect(screen).toMatch(/if \(bring\) listWish\.want\(userId\);\s+else listWish\.clear\(\);/);
  });

  it("is wiped by the runtime, and opened only once there is a household and the launch scene has gone", () => {
    const source = (...path: string[]) =>
      readFileSync(join(__dirname, "..", "..", ...path), "utf8");
    expect(source("runtime.ts")).toMatch(/wipeCleaners\(\{[^}]*\blistWish,/);
    expect(source("app", "_layout.tsx")).toContain(
      "{inHousehold && !covered ? <BringList /> : null}",
    );
  });
});
