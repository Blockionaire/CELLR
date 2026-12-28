import { skippedCode, type ImportOutcome, type ImportReport } from "@cellr/domain";
import { ApiError } from "../../api/client";
import { clockTime } from "../add/copy";
import { errorText, type Translate } from "../places/copy";
import type { Caution, Look, Problem } from "./flow";

/**
 * THE IMPORT'S WORDS that are built from data: plain TypeScript over a translator, so copy.test.ts checks them in English
 * and Dutch against the real catalogue. The web's words (`import`) wherever the web has them, the app's own
 * (`mobile.import`) for the iPhone's steps, the lost answer and "never twice".
 */

const fullDay = (at: number, locale: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(at);

/** A failed call. A limit (429) says when it can be tried again, when the server says so. */
export function importErrorText(
  t: Translate,
  error: unknown,
  context: { locale: string; now?: number },
): string | null {
  // refused for its size before it reached our server, so without a sentence of ours
  if (error instanceof ApiError && error.status === 413) return t("import.tooBig");
  if (error instanceof ApiError && error.code === "RATE_LIMITED") {
    const wait = error.retryAfterSeconds;
    return wait === null
      ? t("mobile.import.limit.later")
      : t("mobile.import.limit.until", {
          time: clockTime((context.now ?? Date.now()) + wait * 1000, context.locale),
        });
  }
  return errorText(t, error);
}

/** What the step on screen has to say; null says nothing (the session ended). */
export function problemText(t: Translate, problem: Problem, locale: string): string | null {
  switch (problem.kind) {
    case "file":
      return problem.problem === "fileTooBig" ||
        problem.problem === "unreadable" ||
        problem.problem === "pickerFailed"
        ? t(`mobile.import.${problem.problem}`)
        : t(`import.${problem.problem}`);
    case "failed":
      return importErrorText(t, problem.error, { locale });
    case "onlyPlaces":
      return t("mobile.import.onlyPlaces", { count: problem.count });
    default:
      return t(`mobile.import.${problem.kind}`);
  }
}

/** Why it may be here already, one sentence each. */
export function cautionLines(t: Translate, caution: Caution, locale: string): string[] {
  const lines: string[] = [];
  if (caution.known) {
    const { at, mine, counts } = caution.known;
    lines.push(
      t(mine ? "import.earlier.mine" : "import.earlier.other", {
        date: fullDay(Date.parse(at), locale),
        count: counts.bottles + counts.opened,
      }),
    );
  }
  if (caution.earlier)
    lines.push(
      t(`mobile.import.caution.${caution.earlier.state}`, {
        date: fullDay(caution.earlier.at, locale),
      }),
    );
  if (caution.already > 0)
    lines.push(t("mobile.import.caution.already", { already: caution.already, count: caution.of }));
  if (caution.places > 0) lines.push(t("mobile.import.caution.places", { count: caution.places }));
  return lines;
}

/** What the look in the cellar found, after a lost answer. */
export function lookText(t: Translate, look: Look, locale: string): string | null {
  if (look.kind === "failed") return importErrorText(t, look.error, { locale });
  if (look.kind === "partly")
    return t("mobile.import.look.partly", { got: look.got, count: look.of });
  if (look.kind === "unfinished") return t("mobile.import.look.unfinished", { count: look.count });
  return t(`mobile.import.look.${look.kind}`);
}

export const warningTexts = (t: Translate, report: ImportReport): string[] =>
  report.warnings.map((w) => t(`import.warning.${w.code}`, { count: w.count, example: w.example }));

export const skippedTexts = (t: Translate, report: ImportReport): string[] =>
  report.skipped.map((s) => t(`import.skipped.${skippedCode(s)}`, { example: s.example }));

/** What never comes over; a server from before wishes and own values came along leaves those behind as well. */
export const notOverTexts = (t: Translate, report: ImportReport): string[] => [
  t("import.notOver"),
  ...(report.counts.wishes === undefined ? [t("mobile.import.notOverOlder")] : []),
];

/** After the import: the wishes and own values that came in, and those that were here already and stayed. */
export function extrasText(t: Translate, { report, written }: ImportOutcome): string | null {
  if (!written) return null;
  const { wishes = 0, values = 0 } = written;
  const kept = (report.counts.wishes ?? 0) + (report.counts.values ?? 0) - wishes - values;
  const lines = [
    wishes > 0 ? t("import.doneWishes", { count: wishes }) : "",
    values > 0 ? t("import.doneValues", { count: values }) : "",
    kept > 0 ? t("import.doneKept", { count: kept }) : "",
  ];
  return lines.filter(Boolean).join(" ") || null;
}

/** After the import: wines of the shared catalogue that came in as a copy of their own. Nothing when not known. */
export const ownCopiesText = (t: Translate, { ownCopies = 0 }: ImportOutcome): string | null =>
  ownCopies > 0 ? t("import.doneOwn", { count: ownCopies }) : null;
