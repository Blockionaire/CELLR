import type { WineType } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { shapeFor } from "../../ui/bottle-shapes";
import { maison, noir } from "../../ui/tokens";
import {
  BOX,
  bodyPath,
  contrast,
  CORK_PEAK_AT,
  CORK_TURN,
  corkFlight,
  corkIn,
  emptyGlass,
  levelContrast,
  levelLine,
  liquidOf,
  LYING,
  MID,
  turnedBounds,
  wavePath,
  type Box,
} from "./bottle-drawing";

const TYPES: readonly WineType[] = [
  "red",
  "white",
  "rose",
  "sparkling",
  "orange",
  "dessert",
  "fortified",
];

const inside = (b: Box) => {
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.w).toBeLessThanOrEqual(BOX.w);
  expect(b.y + b.h).toBeLessThanOrEqual(BOX.h);
};

describe("the cork", () => {
  for (const type of TYPES) {
    const shape = shapeFor(type);
    const cork = corkIn(shape, type === "sparkling");
    const flight = corkFlight(cork);

    it(`sits inside the drawing, in the mouth (${type})`, () => {
      inside(cork);
      expect(cork.y + cork.h / 2).toBe(MID);
    });

    it(`stays inside the drawing at the top of its arc (${type})`, () => {
      inside(turnedBounds(cork, flight.peak, CORK_TURN * CORK_PEAK_AT));
    });

    it(`lands whole above the neck, where a five that is opened again shows it (${type})`, () => {
      const landed = turnedBounds(cork, flight.land, CORK_TURN);
      inside(landed);
      const spec = LYING[shape];
      expect(landed.y + landed.h).toBeLessThanOrEqual(MID - spec.neck);
      const centre = landed.x + landed.w / 2;
      expect(centre).toBeGreaterThan(spec.neckStart);
      expect(centre).toBeLessThan(cork.x + cork.w / 2);
    });
  }

  it("turns about its centre: a quarter turn swaps width and height", () => {
    const turned = turnedBounds({ x: 0, y: 0, w: 20, h: 10 }, { x: 0, y: 0 }, 90);
    expect(turned.w).toBeCloseTo(10);
    expect(turned.h).toBeCloseTo(20);
    expect(turned.x).toBeCloseTo(5);
    expect(turned.y).toBeCloseTo(-5);
  });
});

describe("the outline", () => {
  it("stays inside the drawing for every shape", () => {
    for (const shape of ["bordeaux", "burgundy", "champagne"] as const) {
      const numbers = bodyPath(shape)
        .match(/-?\d+(\.\d+)?/g)!
        .map(Number);
      const xs = numbers.filter((_, i) => i % 2 === 0);
      const ys = numbers.filter((_, i) => i % 2 === 1);
      expect(Math.max(...xs)).toBeLessThanOrEqual(BOX.w);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...ys)).toBeLessThanOrEqual(BOX.h);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    }
  });

  it("the wave is a closed strip from its left side", () => {
    const d = wavePath(10, 120, 100, 2);
    expect(d.startsWith("M0 0L")).toBe(true);
    expect(d.endsWith("L0 120.00Z")).toBe(true);
  });
});

describe("the wine's level", () => {
  it("reads at 3:1 or more for every kind, in light and in dark", () => {
    for (const [scheme, colors] of [
      ["light", maison],
      ["dark", noir],
    ] as const) {
      const glass = emptyGlass(scheme, colors);
      for (const type of TYPES) {
        const level = levelContrast(liquidOf(type), glass, levelLine(colors));
        expect(level, `${type} in ${scheme}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("needed the line for pale sparkling in light and red in dark", () => {
    expect(contrast(liquidOf("sparkling"), emptyGlass("light", maison))).toBeLessThan(3);
    expect(contrast(liquidOf("red"), emptyGlass("dark", noir))).toBeLessThan(3);
  });

  it("measures contrast as WCAG does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("#777777", "#777777")).toBe(1);
  });
});
