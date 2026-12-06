import { describe, expect, it } from "vitest";
import { parseSommelierParts, type SommelierAnswer } from "@cellr/domain";
import { sommelierAnswerLog } from "./answer-log";

const plain: SommelierAnswer = {
  source: "basic",
  text: null,
  basic: "pairing",
  bottles: [],
  reason: "ai-down",
};
const withPlan = { ...plain, plan: {} as NonNullable<SommelierAnswer["plan"]> };

describe("sommelierAnswerLog", () => {
  it("counts the fallback only when the part is on and the plan is not the engines' own", () => {
    const on = parseSommelierParts("fallback");
    expect(sommelierAnswerLog(on, "chat", withPlan, false, 12.4).fallback).toBe(true);
    expect(sommelierAnswerLog(on, "chat", withPlan, true, 1).fallback).toBe(false);
    expect(sommelierAnswerLog(on, "chat", plain, false, 1).fallback).toBe(false);
    expect(
      sommelierAnswerLog(parseSommelierParts("check"), "chat", withPlan, false, 1).fallback,
    ).toBe(false);
  });

  it("names the parts in their fixed order and rounds the time", () => {
    const log = sommelierAnswerLog(
      parseSommelierParts("fallback,check"),
      "tonight",
      plain,
      false,
      12.6,
    );
    expect(log).toMatchObject({
      parts: "check,fallback",
      mode: "tonight",
      ms: 13,
      reason: "ai-down",
    });
  });

  it("reports the check's codes and the menu's courses as counts and codes", () => {
    const answer: SommelierAnswer = {
      ...plain,
      source: "ai",
      reason: null,
      check: { v: 1, text: "trimmed", codes: ["unknown-ref"] },
      menu: { courses: [{}, {}, {}] } as never,
    };
    expect(
      sommelierAnswerLog(parseSommelierParts("check,menu"), "chat", answer, false, 0),
    ).toMatchObject({
      check: "trimmed",
      checkCodes: "unknown-ref",
      menuCourses: 3,
    });
  });
});
