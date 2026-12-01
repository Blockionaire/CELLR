import "server-only";

import { SOMMELIER_PARTS, type SommelierAnswer, type SommelierParts } from "@cellr/domain";

/**
 * One structured line per Sommelier answer, written only while at least one V1+ part is on (`CELLR_SOMMELIER`), so
 * the owner can watch each part after switching it on: how often the check trims or replaces words, how often the
 * fallback answers, how many courses a menu has, how long an answer takes. With no part on nothing is written and V1
 * is unchanged.
 *
 * Codes, counts and timings only. Never the question, a wine, an answer, a household, a user or any other id: every
 * value below is an enum, a boolean or a number, and the field set is fixed here (a test holds it to that).
 */
export interface SommelierAnswerLog {
  /** The parts switched on, in their fixed order, comma-separated. */
  parts: string;
  mode: "chat" | "tonight";
  source: SommelierAnswer["source"];
  /** Why there was no model answer: ai-off, limit, ai-down; null when the model answered. */
  reason: NonNullable<SommelierAnswer["reason"]> | null;
  /** The plain answer's kind, when it was plain. */
  basic: NonNullable<SommelierAnswer["basic"]> | null;
  /** `check`: what happened to the model's words, and the codes it found (fixed vocabulary). */
  check: "kept" | "trimmed" | "replaced" | null;
  checkCodes: string | null;
  /** `annotate`: what happened to serving claims the cards contradict. */
  serving: "kept" | "trimmed" | "replaced" | null;
  annotations: number;
  /** `quantities`: whether bottles were counted for a number of people. */
  quantity: boolean;
  /** `menu`: the courses planned (0 when it was no menu). */
  menuCourses: number;
  /** `fallback`: the engines' plan was the answer because the model gave none. */
  fallback: boolean;
  /**
   * One wine's bottles (sommelier-stock.ts): "wine" when counted for the wine meant, "which" when the person was asked
   * which wine; and what happened to the model's numbers. Null for every other answer.
   */
  stock: "wine" | "which" | null;
  stockWords: "kept" | "trimmed" | "replaced" | null;
  cards: number;
  ms: number;
}

export function sommelierAnswerLog(
  parts: SommelierParts,
  mode: "chat" | "tonight",
  answer: SommelierAnswer,
  engines: boolean,
  ms: number,
): SommelierAnswerLog {
  return {
    parts: SOMMELIER_PARTS.filter((p) => parts.on.has(p)).join(","),
    mode,
    source: answer.source,
    reason: answer.reason ?? null,
    basic: answer.basic ?? null,
    check: answer.check?.text ?? null,
    checkCodes: answer.check && answer.check.codes.length > 0 ? answer.check.codes.join(",") : null,
    serving: answer.servingCheck?.text ?? null,
    annotations: answer.annotations?.length ?? 0,
    quantity: answer.quantity != null,
    menuCourses: answer.menu?.courses.length ?? 0,
    // A plan from `sommelier_engine` (asked before the model) is not the fallback.
    fallback: parts.on.has("fallback") && !engines && answer.plan != null,
    stock: answer.stock ? (answer.stock.wine ? "wine" : "which") : null,
    stockWords: answer.stock?.words ?? null,
    cards: answer.bottles.length,
    ms: Math.max(0, Math.round(ms)),
  };
}
