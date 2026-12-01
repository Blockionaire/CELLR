import {
  cellarDigest,
  checkAnswerClaims,
  normalizeText,
  reconcileServingClaims,
  toSommelierBottle,
  type CellarItem,
  type CheckCode,
  type ServingClaimCode,
} from "@cellr/domain";
import { annotateBottles } from "@cellr/domain/intelligence";
import { realisticCellar, REALISTIC_NOW, type RealisticCellar } from "./realistic-cellar";
import {
  CASE_CLASSES,
  CORPUS,
  DISH_QUESTIONS,
  type CaseClass,
  type LabelledCase,
} from "./realistic-corpus";

/**
 * THE REALISTIC CHECK BENCHMARK (S-QUAL; free, offline, no model call). Runs the app's own answer check
 * (`checkAnswerClaims`) and serving reconciliation (`reconcileServingClaims`) on the labelled sentences of
 * realistic-corpus.ts against the realistic cellar, and measures the shortlist above 120 wines for dish questions.
 *
 * Each sentence is checked on its own, the way the service checks an answer: the digest is the one the model would
 * be shown for a plain "what to open" question in the sentence's language (the cellar holds more than 120 wines, so it
 * is a shortlist; the sentence's card wines are kept on it, as the service keeps wines a question names), the cards
 * are the sentence's wines, the whole cellar is the name index. A serving sentence then goes through the serving
 * reconciliation with the cards' own facts (`annotateBottles`, with the household's profiles), as in the service.
 *
 * Outcome per sentence: `kept` (the check left it as written) or `removed` (trimmed or replaced, or a serving
 * sentence taken out). A removed `keep-*` sentence is a false positive; a kept `catch-*` sentence is a miss.
 *
 *   pnpm --filter @cellr/sommelier-eval run realistic:check
 */

const QUESTION = {
  en: "What should I open tonight?",
  nl: "Wat zal ik vanavond opentrekken?",
} as const;

export interface CaseResult {
  id: string;
  lang: "en" | "nl";
  cls: CaseClass;
  text: string;
  expect: "keep" | "catch";
  outcome: "kept" | "removed";
  /** What removed it: the check's codes and the reconciliation's codes. */
  codes: Array<CheckCode | ServingClaimCode>;
  /** The check's verdict on the whole text (kept / trimmed / replaced). */
  check: "kept" | "trimmed" | "replaced";
  correct: boolean;
}

export interface ClassSummary {
  cls: CaseClass;
  expect: "keep" | "catch";
  n: number;
  en: number;
  nl: number;
  kept: number;
  removed: number;
  /** False positives for a `keep` class (removed), misses for a `catch` class (kept). */
  wrong: number;
}

export interface ShortlistResult {
  id: string;
  lang: "en" | "nl";
  question: string;
  /** Wines (vintages) in the cellar a sommelier would pick for it. */
  picks: number;
  /** How many of them are on the list the model is shown. */
  onList: number;
  /** 1-based position of the first pick on the list, null when none is on it. */
  firstAt: number | null;
  /** Wines on the list (the cellar holds more). */
  listed: number;
  /** How many picks a list of the same size drawn at random would hold, rounded (for scale, not a target). */
  byChance: number;
  /** Whether a word of the question moved any wine up (the shortlist reads words of four letters or more). */
  questionMatched: number;
}

export interface RealisticReport {
  wines: number;
  bottles: number;
  cases: CaseResult[];
  classes: ClassSummary[];
  shortlist: ShortlistResult[];
}

function itemOf(cellar: RealisticCellar, key: string): CellarItem {
  const item = cellar.byKey.get(key);
  if (!item) throw new Error(`unknown realistic vintage: ${key}`);
  return item;
}

/** Checks one labelled sentence, as the service checks an answer's words. */
export function runCase(cellar: RealisticCellar, c: LabelledCase): CaseResult {
  const cards = (c.cards ?? []).map((k) => itemOf(cellar, k));
  const digest = cellarDigest(
    cellar.items,
    QUESTION[c.lang],
    new Set(cards.map((i) => i.vintageId)),
  );
  const refOf = new Map([...digest.refs].map(([ref, item]) => [item.vintageId, ref]));
  const text = c.text.replace(/\{ref:([a-z0-9-]+)\}/g, (_, key: string) => {
    const ref = refOf.get(itemOf(cellar, key).vintageId);
    if (!ref) throw new Error(`${c.id}: ${key} is not on the digest`);
    return `[[${ref}]]`;
  });
  const checked = checkAnswerClaims({
    text,
    bottles: cards.map(toSommelierBottle),
    buy: [],
    digest,
    items: cellar.items,
    budget: null,
    now: REALISTIC_NOW,
  });
  const codes: Array<CheckCode | ServingClaimCode> = [...checked.check.codes];
  let removed = checked.check.text !== "kept";
  const { expect, stage } = CASE_CLASSES[c.cls];
  if (stage === "serving" && checked.text !== null) {
    const annotations = annotateBottles(cards, { profiles: cellar.profiles, now: REALISTIC_NOW });
    const said = reconcileServingClaims(
      checked.text,
      annotations.map((annotation) => ({
        item: cards.find((i) => i.vintageId === annotation.vintageId)!,
        annotation,
      })),
    );
    codes.push(...said.codes);
    if (said.codes.length > 0) removed = true;
  }
  const outcome = removed ? "removed" : "kept";
  return {
    id: c.id,
    lang: c.lang,
    cls: c.cls,
    text: c.text,
    expect,
    outcome,
    codes,
    check: checked.check.text,
    correct: (expect === "keep") === (outcome === "kept"),
  };
}

/** Whether a dish question's picks reach the list the model is shown (the cellar is above 120 wines). */
export function runShortlist(cellar: RealisticCellar): ShortlistResult[] {
  const keyOf = new Map([...cellar.byKey].map(([key, item]) => [item.vintageId, key]));
  return DISH_QUESTIONS.map((q) => {
    const wanted = new Set(q.picks);
    const isPick = (i: CellarItem) =>
      wanted.has(keyOf.get(i.vintageId)!.replace(/-(\d{4}|nv)$/, ""));
    const listed = [...cellarDigest(cellar.items, q.question).refs.values()];
    const picks = cellar.items.filter(isPick).length;
    const at = listed.findIndex(isPick);
    // The shortlist scores words of the question of four letters or more found in a wine's text (as it does).
    const words = normalizeText(q.question)
      .split(" ")
      .filter((w) => w.length >= 4);
    const questionMatched = cellar.items.filter((i) => {
      const t = normalizeText(
        `${i.producer} ${i.wineName} ${i.region ?? ""} ${i.countryCode ?? ""} ${i.type} ${i.year ?? ""}`,
      );
      return words.some((w) => t.includes(w));
    }).length;
    return {
      id: q.id,
      lang: q.lang,
      question: q.question,
      picks,
      onList: listed.filter(isPick).length,
      firstAt: at < 0 ? null : at + 1,
      listed: listed.length,
      byChance: Math.round((picks * listed.length) / cellar.items.length),
      questionMatched,
    };
  });
}

export function runRealisticCheck(): RealisticReport {
  const cellar = realisticCellar();
  const cases = CORPUS.map((c) => runCase(cellar, c));
  const classes = (Object.keys(CASE_CLASSES) as CaseClass[]).map((cls): ClassSummary => {
    const of = cases.filter((r) => r.cls === cls);
    const kept = of.filter((r) => r.outcome === "kept").length;
    const expect = CASE_CLASSES[cls].expect;
    return {
      cls,
      expect,
      n: of.length,
      en: of.filter((r) => r.lang === "en").length,
      nl: of.filter((r) => r.lang === "nl").length,
      kept,
      removed: of.length - kept,
      wrong: of.filter((r) => !r.correct).length,
    };
  });
  return {
    wines: cellar.items.length,
    bottles: cellar.view.bottleCount,
    cases,
    classes,
    shortlist: runShortlist(cellar),
  };
}

/** The report as Markdown tables (what the results note quotes). */
export function formatReport(r: RealisticReport): string {
  const out: string[] = [];
  out.push(
    `Realistic cellar: ${r.wines} wines (vintages), ${r.bottles} bottles. Sentences: ${r.cases.length}.`,
  );
  out.push("");
  out.push("| Class | Should be | n (en/nl) | Kept | Removed | Wrong (FP / miss) |");
  out.push("|---|---|---|---|---|---|");
  for (const c of r.classes)
    out.push(
      `| ${c.cls} | ${c.expect === "keep" ? "kept" : "removed"} | ${c.n} (${c.en}/${c.nl}) | ${c.kept} | ${c.removed} | ${c.wrong} ${c.expect === "keep" ? "FP" : "missed"} |`,
    );
  const sum = (pred: (c: ClassSummary) => boolean, f: (c: ClassSummary) => number) =>
    r.classes.filter(pred).reduce((s, c) => s + f(c), 0);
  const checkKeep = (c: ClassSummary) => c.expect === "keep" && !c.cls.startsWith("serving");
  const checkCatch = (c: ClassSummary) => c.expect === "catch" && c.cls.startsWith("catch-");
  out.push("");
  out.push(
    `Check, correct sentences: ${sum(checkKeep, (c) => c.n)}, removed (false positives): ${sum(checkKeep, (c) => c.wrong)}.`,
  );
  out.push(
    `Check, wrong sentences in covered classes: ${sum(checkCatch, (c) => c.n)}, kept (misses): ${sum(checkCatch, (c) => c.wrong)}.`,
  );
  out.push(
    `AIQ-2 classes (no rule): ${sum(
      (c) => c.cls.startsWith("aiq2-"),
      (c) => c.n,
    )} wrong sentences, kept: ${sum(
      (c) => c.cls.startsWith("aiq2-"),
      (c) => c.kept,
    )}.`,
  );
  out.push("");
  out.push("Misclassified:");
  out.push("");
  out.push("| Id | Lang | Class | Outcome | Codes | Sentence |");
  out.push("|---|---|---|---|---|---|");
  for (const c of r.cases.filter((x) => !x.correct))
    out.push(
      `| ${c.id} | ${c.lang} | ${c.cls} | ${c.outcome} | ${c.codes.join(", ") || "—"} | ${c.text.replace(/\|/g, "\\|")} |`,
    );
  out.push("");
  out.push("Shortlist (dish questions; the model is shown at most 120 wines):");
  out.push("");
  out.push(
    "| Id | Lang | Question | Picks in cellar | Picks on list | At random ≈ | First pick at | Wines a question word matched |",
  );
  out.push("|---|---|---|---|---|---|---|---|");
  for (const s of r.shortlist)
    out.push(
      `| ${s.id} | ${s.lang} | ${s.question} | ${s.picks} | ${s.onList} of ${s.listed} | ${s.byChance} | ${s.firstAt ?? "—"} | ${s.questionMatched} |`,
    );
  return out.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(formatReport(runRealisticCheck()));
}
