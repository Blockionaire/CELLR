import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { barColour, LIGHT_REACH, over, pageLight, read } from "./page-light-model";
import { maison, noir } from "./tokens";

describe("the page's light", () => {
  it("reaches as far down as the web's", () => {
    const css = readFileSync(
      join(__dirname, "..", "..", "..", "web", "src", "app", "globals.css"),
      "utf8",
    );
    expect(css).toContain(
      `radial-gradient(120% ${LIGHT_REACH}px at 50% 0, var(--page-glow), transparent 100%)`,
    );
  });

  it("reads the two forms a token has", () => {
    expect(read("#0e090b")).toEqual({ rgb: [14, 9, 11], alpha: 1 });
    expect(read(noir.pageGlow)).toEqual({ rgb: [122, 38, 56], alpha: 0.42 });
    expect(read("transparent").alpha).toBe(0);
  });

  it("mixes one colour over another", () => {
    expect(over("rgba(255, 255, 255, 0.5)", "#000000")).toBe("#808080");
    expect(over("rgba(255, 255, 255, 0.5)", "#000000", 0)).toBe("#000000");
  });

  it("is a background, on dark only", () => {
    expect(pageLight(maison, "top")).toBeNull();
    expect(pageLight(maison, "bar")).toBeNull();
    expect(pageLight(noir, "top")?.backgroundImage).toBe(
      "radial-gradient(120% 520px at 50% 0px, rgba(122, 38, 56, 0.42), rgba(122, 38, 56, 0) 100%)",
    );
  });

  it("goes on below a navigation bar from the bar's own colour, into the canvas", () => {
    expect(pageLight(noir, "bar")?.backgroundImage).toBe(
      `linear-gradient(180deg, ${barColour(noir)} 0px, ${noir.canvas} 364px)`,
    );
  });

  it("leaves a navigation bar on paper in the canvas, and warms it on dark", () => {
    expect(barColour(maison)).toBe(maison.canvas);
    const bar = read(barColour(noir)).rgb;
    const page = read(noir.canvas).rgb;
    expect(bar[0]).toBeGreaterThan(page[0] + 20);
    expect(bar[0]).toBeGreaterThan(bar[2]);
  });
});
