import { samePageKey } from "@cellr/domain";
import type { Saved } from "./ask";
import type { Reference } from "./reference";
import { type Judged, judgeNew, judgeOld, NOTHING } from "./versions";
import { WINES } from "./wines";

const wineOf = (id: string) => WINES.find((w) => w.id === id);
/** A call that timed out or was cut off gave the person nothing. */
const judged = (s: Saved, year: number | null, judge: typeof judgeNew): Judged =>
  s.failed === null ? judge(s.answer, s.consulted, year) : NOTHING;

const euro = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));
const share = (part: number, whole: number) =>
  whole === 0 ? "none asked" : `${part} of ${whole} (${Math.round((100 * part) / whole)}%)`;

type Prices = Readonly<Record<string, Reference>>;
/** Of the wines with a price of their own and a reference price: how many are within 25% of it. */
function accuracy(rows: ReadonlyArray<{ id: string; j: Judged }>, prices: Prices) {
  const compared = rows.filter((r) => r.j.kind === "value" && prices[r.id]);
  const near = compared.filter((r) => {
    const right = prices[r.id]!.eur * 100;
    return Math.abs((r.j.lowCents! + r.j.highCents!) / 2 - right) <= 0.25 * right;
  });
  return { compared: compared.length, near: near.length };
}

/** What has to be true before the change may go live: set before the test, and changed only by a commit. */
export const PASS_MARK = { seen: 0.75, near: 0.8, references: 10 } as const;

/**
 * PASS or FAIL for the new prompt, over ALL wines: one whose call failed or that was never asked counts as nothing found.
 * Whether a page is about another wine or vintage shows only on the page itself (`wrongPages`; null: nobody looked yet), and
 * with too few reference prices how right they are is not judged.
 */
export function verdict(
  fresh: readonly Saved[],
  prices: Prices,
  wrongPages: readonly string[] | null,
  /** The SHA-256 of the reference file, to see that it is the one the README names. */
  referenceHash = "no file",
): string {
  const rows = WINES.map((w) => {
    const s = fresh.find((f) => f.id === w.id);
    return { id: w.id, j: s ? judged(s, w.year, judgeNew) : NOTHING };
  });
  const own = rows.filter((r) => r.j.kind === "value");
  const any = rows.filter((r) => r.j.kind !== "none");
  const { compared, near } = accuracy(rows, prices);
  const mark = (good: boolean) => (good ? "PASS" : "FAIL");
  const seen = (count: number) => mark(count >= PASS_MARK.seen * rows.length);
  const right =
    compared < PASS_MARK.references
      ? "not enough to judge"
      : mark(near >= PASS_MARK.near * compared);
  const wrong = (of: typeof rows) => {
    if (wrongPages === null) return "not looked at yet";
    const keys = new Set(wrongPages.map(samePageKey));
    return mark(!of.some((r) => r.j.pages.some((page) => keys.has(samePageKey(page)))));
  };
  const all = (marks: string[]) => {
    if (marks.includes("FAIL")) return "FAIL";
    const open = marks.filter((m) => m !== "PASS");
    return open.length === 0 ? "PASS" : `PASS on what could be judged (${open.join(", ")})`;
  };
  const unsure = own.filter((r) => r.j.sizeUnsure).length;
  return [
    `## PASS MARK: the new prompt, over all ${rows.length} wines (${rows.length - fresh.length} not asked)`,
    "",
    `- #352 alone, a price for the vintage itself: ${share(own.length, rows.length)}, needs ${100 * PASS_MARK.seen}%: ${seen(own.length)}`,
    `- with #353 too, that or labelled other vintages: ${share(any.length, rows.length)}, needs ${100 * PASS_MARK.seen}%: ${seen(any.length)}`,
    `- within 25% of the reference price: ${near} of ${compared}, needs ${100 * PASS_MARK.near}% of at least ${PASS_MARK.references}: ${right}`,
    `- no page is about another wine or vintage: #352 alone ${wrong(own)}, with #353 ${wrong(any)}`,
    `- the ${Object.keys(prices).length} reference prices were read on shops' own pages before the test, by an AI agent with web search and page fetches: not by a person in a browser, and not by the service under test (SHA-256 ${referenceHash})`,
    `- of the prices, ${unsure} without a stated bottle size: shown with a warning, in no total`,
    "",
    `**#352 alone: ${all([seen(own.length), right, wrong(own)])}**`,
    "",
    `**With #353 too: ${all([seen(any.length), right, wrong(any)])}**`,
    "",
  ].join("\n");
}

/**
 * Saved answers through a check: for how many wines the person sees a price, per version of the app, and how far off. A
 * price for the vintage itself is shown by #352; other vintages, labelled, only with #353 as well, so with #352 alone
 * they are "no price found", as is a call that failed. Whether a page is really about that wine is for a person to see: the
 * pages are listed.
 */
export function report(
  title: string,
  saved: readonly Saved[],
  check: "old" | "new",
  prices: Prices = {},
): string {
  const rows = saved.flatMap((s) => {
    const w = wineOf(s.id);
    return w ? [{ s, w, j: judged(s, w.year, check === "old" ? judgeOld : judgeNew) }] : [];
  });
  const own = rows.filter((r) => r.j.kind === "value");
  const any = rows.filter((r) => r.j.kind !== "none");
  const { compared, near } = accuracy(
    rows.map((r) => ({ id: r.w.id, j: r.j })),
    prices,
  );
  return [
    `## ${title}`,
    "",
    ...(check === "old"
      ? [`- the person sees a price: ${share(own.length, rows.length)}`]
      : [
          `- with #352 alone the person sees a price: ${share(own.length, rows.length)}`,
          `- with #353 too, a price or labelled other vintages: ${share(any.length, rows.length)}`,
        ]),
    `- within 25% of the reference price: ${near} of ${compared}`,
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
