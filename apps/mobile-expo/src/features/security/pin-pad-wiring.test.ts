import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pinRefused } from "./pin-choice";

/** The pad's feel, read from the source as ui/motion-wiring.test.ts does. */
const read = (...path: string[]) =>
  readFileSync(join(__dirname, "..", "..", ...path), "utf8").replace(/\r\n/g, "\n");
const pad = read("features", "security", "pin-pad.tsx");

describe("a PIN that is not taken", () => {
  it("shakes the dots for the PIN itself, not for a lost connection", () => {
    for (const problem of ["errors.PIN_INVALID", "pin.tooEasy", "pin.noMatch"])
      expect(pinRefused(problem), problem).toBe(true);
    for (const problem of [null, "errors.network", "errors.INTERNAL", "errors.RATE_LIMITED"])
      expect(pinRefused(problem), String(problem)).toBe(false);
    expect(read("app", "sign-in.tsx")).toContain("refused={pinRefused(error)}");
    expect(read("features", "security", "security-screen.tsx")).toContain(
      "refused={pinRefused(problem)}",
    );
  });

  it("shakes as the web does, on the native driver, and only turns red under Reduce Motion", () => {
    const css = readFileSync(
      join(__dirname, "..", "..", "..", "..", "web", "src", "app", "globals.css"),
      "utf8",
    ).replace(/\r\n/g, "\n");
    const web = /@keyframes shake \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect([...web.matchAll(/translateX\((-?\d+)px\)/g)].map((m) => Number(m[1]))).toEqual([
      -8, 8, -5, 5,
    ]);
    expect(pad).toContain("const SHAKE = [-8, 8, -5, 5, 0] as const;");
    expect(pad).toContain("if (!refused || reduced) return;");
    expect(pad).toContain("refused ? styles.wrong : null");
    expect(pad).not.toMatch(/useNativeDriver: false|Animated\.loop/);
  });
});

describe("the keys", () => {
  it("never say which digits are in, and give under the finger", () => {
    expect(pad).toContain("accessibilityValue={{ text: progress }}");
    expect(pad).toContain("scale={0.94}");
    expect(pad).not.toMatch(/<TextInput|console\./);
  });
});
