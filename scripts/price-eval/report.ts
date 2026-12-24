import { samePageKey } from "@cellr/domain";
import type { Saved } from "./ask";
import { type Judged, judgeNew, judgeOld, NOTHING } from "./versions";
import { type EvalWine, WINES } from "./wines";

const wineOf = (id: string) => WINES.find((w) => w.id === id);
/** A call that timed out or was cut off gave the person nothing. */
const judged = (s: Saved, year: number | null, judge: typeof judgeNew): Judged =>
  s.failed === null ? judge(s.answer, s.consulted, year) : NOTHING;

/** The wines the new prompt is asked about: those without a price of their own first, then those with one page. */
export function hardest(old: readonly Saved[], count: number): EvalWine[] {
  const weight = (w: EvalWine): number => {
    const saved = old.find((s) => s.id === w.id);
    if (!saved) return 0;
    const now = judged(saved, w.year, judgeNew);
    return now.kind === "none" ? 0 : now.kind === "other vintages" ? 1 : 1 + now.pages.length;
  };
  return WINES.map((w, place) => ({ w, place, weight: weight(w) }))
    .sort((a, b) => a.weight - b.weight || a.place - b.place)
    .slice(0, count)
    .map(({ w }) => w);
}

const euro = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));
const share = (part: number, whole: number) =>
  whole === 0 ? "none asked" : `${part} of ${whole} (${Math.round((100 * part) / whole)}%)`;

/**
 * Saved answers through a check: for how many wines the person sees a price, per version of the app, and how far off. A
 * price for the vintage itself is shown by #352; other vintages, labelled, only with #353 as well, so with #352 alone
 * they are "no price found", as is a call that failed. `reference`: prices looked up by hand, in euro per bottle, by
 * wine id. Whether a page is really about that wine is for a person to see: the pages are listed.
 */
export function report(
  title: string,
  saved: readonly Saved[],
  check: "old" | "new",
  reference: Readonly<Record<string, number>> = {},
): string {
  const rows = saved.flatMap((s) => {
    const w = wineOf(s.id);
    return w ? [{ s, w, j: judged(s, w.year, check === "old" ? judgeOld : judgeNew) }] : [];
  });
  const own = rows.filter((r) => r.j.kind === "value");
  const any = rows.filter((r) => r.j.kind !== "none");
  const compared = own.filter((r) => (reference[r.w.id] ?? 0) > 0);
  const near = compared.filter((r) => {
    const right = reference[r.w.id]! * 100;
    return Math.abs((r.j.lowCents! + r.j.highCents!) / 2 - right) <= 0.25 * right;
  });
  return [
    `## ${title}`,
    "",
    ...(check === "old"
      ? [`- the person sees a price: ${share(own.length, rows.length)}`]
      : [
          `- with #352 alone the person sees a price: ${share(own.length, rows.length)}`,
          `- with #353 too, a price or labelled other vintages: ${share(any.length, rows.length)}`,
        ]),
    `- within 25% of the price looked up by hand: ${near.length} of ${compared.length}`,
    "",
    "| Wine | Group | Result | Low | High | Why not | Web calls | Pages |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      ({ s, w, j }) =>
        `| ${w.producer} ${w.wine} ${w.year ?? "NV"} | ${w.group} | ${j.kind} | ${euro(j.lowCents)} | ${euro(j.highCents)} | ${s.failed ?? j.reason ?? ""} | ${s.webCalls} | ${j.pages.join(" ")} |`,
    ),
    "",
  ].join("\n");
}

/** Every wine once, as the new version would show it: the new prompt's answer, and the old one's where it was not asked. */
export const asReleased = (old: readonly Saved[], fresh: readonly Saved[]): Saved[] => [
  ...fresh,
  ...old.filter((s) => !fresh.some((f) => f.id === s.id)),
];

/** What the two prompts really took, on the wines both were asked about. */
export function compare(old: readonly Saved[], fresh: readonly Saved[]): string {
  const before = old.filter((s) => fresh.some((f) => f.id === s.id));
  const after = fresh.filter((f) => before.some((s) => s.id === f.id));
  const row = (name: string, of: readonly Saved[]) => {
    const both = (what: (s: Saved) => number | null, as: (n: number) => string) => {
      const known = of.map(what).filter((n) => n !== null);
      if (known.length === 0) return " unknown | unknown ";
      return ` ${as(known.reduce((a, b) => a + b, 0) / known.length)} | ${as(Math.max(...known))} `;
    };
    const calls = of.flatMap((s) => {
      const reported = new Set(s.consulted.map(samePageKey));
      return (s.trace?.calls ?? []).map((c) => ({
        unfinished: c.status !== "completed",
        unproven: c.url !== null && !reported.has(samePageKey(c.url)),
      }));
    });
    const cells = [
      both(
        (s) => (s.trace || !s.failed ? s.webCalls : null),
        (n) => n.toFixed(1),
      ),
      both(
        (s) => s.costMicro,
        (n) => `$${(n / 1e6).toFixed(4)}`,
      ),
      both(
        (s) => s.latencyMs / 1000,
        (n) => `${n.toFixed(0)} s`,
      ),
      ` ${calls.filter((c) => c.unfinished).length} `,
      ` ${calls.filter((c) => c.unproven).length} `,
    ];
    return `| ${name} |${cells.join("|")}|`;
  };
  return [
    `## What it took, on the ${before.length} wines both prompts were asked about`,
    "",
    "| Prompt | Web calls, mean | most | Cost, mean | most | Time, mean | most | Web calls not completed | Pages opened that no search reported |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    row("old", before),
    row("new", after),
    "",
  ].join("\n");
}
