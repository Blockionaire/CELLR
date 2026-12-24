import { describe, expect, it } from "vitest";
import { rollingParts, rollOffset } from "./rolling";

describe("a rolling number's parts", () => {
  it("rolls the digits and keeps everything else still", () => {
    expect(rollingParts("€ 1.234")).toEqual([
      { kind: "text", key: "t7€", text: "€" },
      { kind: "text", key: "t6 ", text: " " },
      { kind: "digit", key: "d5", digit: 1 },
      { kind: "text", key: "t4.", text: "." },
      { kind: "digit", key: "d3", digit: 2 },
      { kind: "digit", key: "d2", digit: 3 },
      { kind: "digit", key: "d1", digit: 4 },
    ]);
  });

  it("keys from the right, so the ones stay the ones when the number grows a digit", () => {
    const keys = (text: string) => rollingParts(text).map((p) => p.key);
    expect(keys("99").slice(-2)).toEqual(keys("100").slice(-2));
    expect(keys("9")).toEqual(["d1"]);
  });

  it("stands still for a dash, and for nothing at all", () => {
    expect(rollingParts("–")).toEqual([{ kind: "text", key: "t1–", text: "–" }]);
    expect(rollingParts("")).toEqual([]);
  });

  it("moves the strip of ten digits up by whole lines", () => {
    expect(rollOffset(0, 40) + 0).toBe(0);
    expect(rollOffset(7, 40)).toBe(-280);
  });
});
