import { describe, expect, it } from "vitest";
import { pourNeedFor, type SommelierAnswer } from "@cellr/domain";
import { plannerAskedFor } from "./interactive-answer";

/**
 * Where a card's planner starts (`plannerAskedFor`): from the people the question named, and never with a claim that
 * no number was named when one was.
 */
const WINE = "0a1b2c3d-0000-4000-8000-000000000001";
const OTHER = "0a1b2c3d-0000-4000-8000-000000000002";
const base = { text: "", cards: [], source: "ai" } as unknown as SommelierAnswer;
const quantity = (
  guests: number,
  needed: number,
  mode: "alternatives" | "sequence" = "alternatives",
  gathering: "dinner" | "reception" | "long-evening" = "dinner",
) => ({
  ...base,
  quantity: {
    guests,
    gathering,
    needed,
    mode,
    wines: [{ vintageId: WINE, needed, available: 6, short: 0 }],
  },
});

describe("plannerAskedFor", () => {
  it("nothing named: no start, and the planner may say no number was named", () => {
    expect(plannerAskedFor(base, WINE)).toEqual({ asked: null, named: false });
  });

  it("a stock answer about this wine: the need it counted with", () => {
    const need = pourNeedFor({ guests: 6, glassesEach: null, gathering: "dinner" });
    const answer = {
      ...base,
      stock: { wine: { vintageId: WINE }, need },
    } as unknown as SommelierAnswer;
    expect(plannerAskedFor(answer, WINE)).toEqual({ asked: need, named: true });
  });

  it("a stock answer with people out of range: no start, but a number was named", () => {
    const answer = {
      ...base,
      stock: { wine: { vintageId: WINE }, need: null, peopleOutOfRange: 1000 },
    } as unknown as SommelierAnswer;
    expect(plannerAskedFor(answer, WINE)).toEqual({ asked: null, named: true });
  });

  it("a bottles count for the people named: the same people, and the very bottles the count shows", () => {
    const got = plannerAskedFor(quantity(8, 4) as SommelierAnswer, WINE);
    expect(got.named).toBe(true);
    expect(got.asked).toMatchObject({ guests: 8, gathering: "dinner", basis: "rule", bottles: 4 });
  });

  it("never starts from a count it would contradict: a menu, another wine, or other bottles", () => {
    // A menu pours its wines one after another: this wine's share is not the whole evening.
    expect(plannerAskedFor(quantity(8, 2, "sequence") as SommelierAnswer, WINE)).toEqual({
      asked: null,
      named: true,
    });
    // A wine the count does not cover.
    expect(plannerAskedFor(quantity(8, 4) as SommelierAnswer, OTHER)).toEqual({
      asked: null,
      named: true,
    });
    // At a reception the rule of thumb's whole glasses (2 a head) can come to fewer bottles than the share (0.35 a
    // head): 30 people are 11 bottles by the count and 10 by glasses. The planner then does not start from it.
    expect(pourNeedFor({ guests: 30, glassesEach: null, gathering: "reception" }).bottles).toBe(10);
    expect(
      plannerAskedFor(quantity(30, 11, "alternatives", "reception") as SommelierAnswer, WINE),
    ).toEqual({ asked: null, named: true });
  });
});
