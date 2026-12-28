import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cover, covered, onCover } from "./covers";

describe("a page with something over it", () => {
  it("is covered while any sheet is open, and says so when that changes", () => {
    let told = 0;
    const stop = onCover(() => (told += 1));
    const first = cover();
    const second = cover();
    first();
    first(); // an ending counts once
    expect(covered()).toBe(true);
    second();
    expect(covered()).toBe(false);
    expect(told).toBe(4);
    stop();
    cover()();
    expect(told).toBe(4);
  });

  it("is told by the one sheet there is, and the pill listens, also for a page pushed over it", () => {
    const read = (file: string) => readFileSync(join(__dirname, file), "utf8");
    expect(read("sheet.tsx")).toContain("useEffect(() => (open ? cover() : undefined), [open]);");
    const banner = read("banner.tsx");
    expect(banner).toContain("useSyncExternalStore(onCover, covered)");
    expect(banner).toContain("const pageOver = !useIsFocused();");
    expect(banner).toContain("useEffect(() => run.cover(hidden), [hidden, run]);");
    expect(banner).toContain("if (hidden || !said) return;");
  });
});
