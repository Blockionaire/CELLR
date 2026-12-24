import type { Saved } from "./ask";
import { type Judged, judgeNew, judgeOld } from "./versions";
import { type EvalWine, WINES } from "./wines";

const wineOf = (id: string) => WINES.find((w) => w.id === id);

/** The wines the new prompt is asked about: those without a price of their own first, then those with one page. */
export function hardest(old: readonly Saved[], count: number): EvalWine[] {
  const weight = (w: EvalWine): number => {
    const saved = old.find((s) => s.id === w.id);
    if (!saved) return 0;
    const now = judgeNew(saved.answer, saved.consulted, w.year);
    return now.kind === "none" ? 0 : now.kind === "other vintages" ? 1 : 1 + now.pages.length;
  };
  return WINES.map((w, place) => ({ w, place, weight: weight(w) }))
    .sort((a, b) => a.weight - b.weight || a.place - b.place)
    .slice(0, count)
    .map(({ w }) => w);
}

const euro = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));
const percent = (part: number, whole: number) =>
  whole === 0 ? "n/a" : `${Math.round((100 * part) / whole)}%`;

/**
 * Saved answers through a check: how many got a price for their own vintage, how many at least a labelled one, and how
 * far off. \`reference\`: prices looked up by hand, in euro per bottle, by wine id. Whether a page is really about that
 * wine is for a person to see: the pages are listed.
 */
export function report(
  title: string,
  saved: readonly Saved[],
  check: "old" | "new",
  reference: Readonly<Record<string, number>> = {},
): string {
  const judge = check === "old" ? judgeOld : judgeNew;
  const rows = saved.flatMap((s) => {
    const w = wineOf(s.id);
    return w ? [{ s, w, j: judge(s.answer, s.consulted, w.year) as Judged }] : [];
  });
  const own = rows.filter((r) => r.j.kind === "value");
  const any = rows.filter((r) => r.j.kind !== "none");
  const compared = own.filter((r) => (reference[r.w.id] ?? 0) > 0);
  const near = compared.filter((r) => {
    const right = reference[r.w.id]! * 100;
    return Math.abs((r.j.lowCents! + r.j.highCents!) / 2 - right) <= 0.25 * right;
  });
  const cost = saved.reduce((sum, s) => sum + (s.costMicro ?? 0), 0);
  return [
    `## ${title}`,
    "",
    `- answers: ${rows.length}`,
    `- a price for the vintage itself: ${own.length} (${percent(own.length, rows.length)})`,
    `- that or other vintages, labelled: ${any.length} (${percent(any.length, rows.length)})`,
    `- within 25% of the price looked up by hand: ${near.length} of ${compared.length}`,
    `- cost of these answers: $${(cost / 1e6).toFixed(3)}`,
    "",
    "| Wine | Group | Result | Low | High | Why not | Web calls | Pages |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      ({ s, w, j }) =>
        `| ${w.producer} ${w.wine} ${w.year ?? "NV"} | ${w.group} | ${j.kind} | ${euro(j.lowCents)} | ${euro(j.highCents)} | ${j.reason ?? ""} | ${s.webCalls} | ${j.pages.join(" ")} |`,
    ),
    "",
  ].join("\n");
}
