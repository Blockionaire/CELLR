import { estimateDrinkWindow, type DrinkPhase, drinkStatus } from "./drink-window";
import type { CellarItem, WineType } from "./cellar";
import type { CellarFigures } from "./cellar-figures";
import { countsIn, hasPrice, splitByCurrency, type Uncounted } from "./money";
import { valueFits, worthEach, type LeftOut } from "./worth";

/**
 * THE CELLAR IN NUMBERS. Everything here is worked out from what the household already keeps — bottles,
 * what they cost, what was opened and when, what people thought of it, and (when someone asked for it) what
 * a bottle is worth now — so there is nothing to fill in. Drink windows are the same estimates as everywhere.
 */

export interface StatsBottle {
  vintageId: string;
  wineId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
  region: string | null;
  appellation: string | null;
  countryCode: string | null;
  priceCents: number | null;
  /** The currency the price was entered in; null or absent: the household's (money.ts). */
  currency?: string | null;
  /** The bottle's size in ml; absent: 75 cl. A value is not every size's (worth.ts). */
  formatMl?: number | null;
  /** The AI's drinking window for this vintage, when it gave one it was sure about. */
  aiWindow?: { from: number; until: number } | null;
}

export interface StatsOpened {
  vintageId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
  /** ISO timestamp */
  openedAt: string;
}

export interface StatsInput {
  /** Bottles in the cellar now. */
  bottles: readonly StatsBottle[];
  /** Bottles that were opened (any time). */
  opened: readonly StatsOpened[];
  /** Every rating given (1..10 = half stars), per vintage. */
  scores: ReadonlyArray<{ vintageId: string; score: number }>;
  /** What one bottle of a vintage is worth now, where known (the household's own number, else the AI's middle). */
  values: ReadonlyArray<{ vintageId: string; valueCents: number; currency?: string | null }>;
  /** The household's currency: the only one totals are counted in (money.ts). */
  currency: string;
  now: Date;
}

export interface Count<K extends string = string> {
  key: K;
  count: number;
}

export interface StatsView {
  generatedAt: string;
  currency: string;
  bottleCount: number;
  wineCount: number;
  openedCount: number;
  money: {
    /** What the bottles in the cellar cost, from the prices that are known (`hasPrice`: zero is none). */
    spentCents: number | null;
    pricedCount: number;
    averagePriceCents: number | null;
    /** What they are worth now, from the values that are known and fit the bottle (worth.ts). */
    worthCents: number | null;
    valuedCount: number;
    /** The bottles that total leaves out, and why. Absent from older servers. */
    leftOut?: LeftOut;
    /** Worth minus cost, over the bottles that have both a price and a value. */
    gainCents: number | null;
    comparedCount: number;
    /**
     * Bottles priced in another currency than the household's, per currency: left out of every figure above, never
     * added in (money.ts). Absent from older servers.
     */
    uncounted?: Uncounted[];
  };
  byType: Count<WineType>[];
  byCountry: Count[];
  byRegion: Count[];
  byDecade: Count[];
  byProducer: Count[];
  /** Bottles per stage of their drinking window, today. */
  byPhase: Count<DrinkPhase>[];
  /** For each of the next years: bottles whose window covers it, and of those how many are at their very best. */
  readyByYear: Array<{ year: number; ready: number; peak: number }>;
  /** The last twelve months, oldest first: bottles opened in each. */
  openedByMonth: Array<{ month: string; count: number }>;
  topRated: Array<{
    vintageId: string;
    producer: string;
    wineName: string;
    year: number | null;
    /** Average stars, 0.5 – 5. */
    stars: number;
    ratings: number;
  }>;
  ratingByType: Array<{ type: WineType; stars: number; ratings: number }>;
  /** What the cellar was worth at the end of each month, oldest first (empty until values are known). */
  valueByMonth: ValueMonth[];
  /** Litres, prices, spending, pace and vintages (cellar-figures.ts). Absent from older servers. */
  figures?: CellarFigures;
}

/** A bottle's stay in the cellar: from when it came in until it was opened, given away or removed. */
export interface BottleSpan {
  vintageId: string;
  from: string;
  until: string | null;
  /** In ml; absent: 75 cl. */
  formatMl?: number | null;
}

export interface ValueMonth {
  /** "2026-10" */
  month: string;
  cents: number;
  /** Bottles in the cellar then, and how many of them had a value. */
  bottles: number;
  valued: number;
}

/**
 * Whether a month's amount says something: its bottles, or some of them, had a value then. None had: nothing is known,
 * which is not the same as worth nothing. A cellar without bottles was worth nothing.
 */
export const valueKnown = (month: Pick<ValueMonth, "bottles" | "valued">): boolean =>
  month.valued > 0 || month.bottles === 0;

/**
 * The cellar's value at the end of each month (the last `months` months, and never before the first bottle):
 * the bottles that were in it then, each at the value known then — your own value if you set one, else the
 * latest looked-up value at that moment, else the first one ever looked up (prices before the first lookup
 * are not known, so the first one stands in), else today's value. Which bottles a value counts for is the same
 * rule as for the total of today (worth.ts).
 */
export function valueOverTime(input: {
  spans: readonly BottleSpan[];
  /** Looked-up values, any order. */
  points: ReadonlyArray<{ vintageId: string; cents: number; valuedAt: string }>;
  own: ReadonlyMap<string, number>;
  /** What the AI says each vintage is worth today, for those with no looked-up history (older estimates). */
  today: ReadonlyMap<string, number>;
  now: Date;
  months?: number;
}): ValueMonth[] {
  const { spans, now } = input;
  if (spans.length === 0) return [];
  const history = new Map<string, Array<{ cents: number; at: number }>>();
  for (const p of input.points)
    history.set(p.vintageId, [
      ...(history.get(p.vintageId) ?? []),
      { cents: p.cents, at: Date.parse(p.valuedAt) },
    ]);
  for (const list of history.values()) list.sort((a, b) => a.at - b.at);

  const valueAt = (vintageId: string, at: number): number | null => {
    const own = input.own.get(vintageId);
    if (own !== undefined) return own;
    const list = history.get(vintageId);
    if (list && list.length > 0) {
      let found = list[0]!.cents;
      for (const p of list) if (p.at <= at) found = p.cents;
      return found;
    }
    return input.today.get(vintageId) ?? null;
  };

  const first = Math.min(...spans.map((s) => Date.parse(s.from)));
  const months = input.months ?? 24;
  const out: ValueMonth[] = [];
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  for (let i = months - 1; i >= 0; i--) {
    const start = Date.UTC(y, m - i, 1);
    const end = Math.min(Date.UTC(y, m - i + 1, 1) - 1, now.getTime());
    if (end < first) continue;
    let cents = 0;
    let bottles = 0;
    let valued = 0;
    const there = groupBy(
      spans.filter(
        (s) => Date.parse(s.from) <= end && (s.until === null || Date.parse(s.until) > end),
      ),
      (s) => s.vintageId,
    );
    for (const [vintageId, same] of there) {
      bottles += same.length;
      const v = valueAt(vintageId, end);
      if (v === null) continue;
      const counted = valueFits(same, input.own.has(vintageId)).filter(Boolean).length;
      cents += v * counted;
      valued += counted;
    }
    out.push({ month: new Date(start).toISOString().slice(0, 7), cents, bottles, valued });
  }
  return out.some((m) => m.valued > 0) ? out : [];
}

const sortedCounts = <K extends string>(map: Map<K, number>, limit = Infinity): Count<K>[] =>
  [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, limit);

const groupBy = <T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> => {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const same = groups.get(key(item));
    if (same) same.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
};

const bump = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);

/** "2010s", or "older" before 1960, or "nv". */
export function decadeOf(year: number | null): string {
  if (year === null) return "nv";
  if (year < 1960) return "older";
  return `${Math.floor(year / 10) * 10}s`;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function buildStats(input: StatsInput): StatsView {
  const { bottles, opened, now } = input;
  const nowYear = now.getUTCFullYear();

  // ---- What they are -------------------------------------------------------------------------------------------
  const type = new Map<WineType, number>();
  const country = new Map<string, number>();
  const region = new Map<string, number>();
  const decade = new Map<string, number>();
  const producer = new Map<string, number>();
  const phase = new Map<DrinkPhase, number>();
  const years = Array.from({ length: 15 }, (_, i) => ({ year: nowYear + i, ready: 0, peak: 0 }));

  // What each bottle is worth, by the one rule for it (worth.ts): of its own size, in the household's currency.
  const valueOf = new Map(input.values.map((v) => [v.vintageId, v]));
  const worthOfBottle = new Map<StatsBottle, number>();
  const leftOut: LeftOut = { unknown: 0, otherCurrency: 0 };
  for (const [vintageId, same] of groupBy(bottles, (b) => b.vintageId))
    worthEach(same, valueOf.get(vintageId), input.currency).forEach((each, i) => {
      if (typeof each === "number") worthOfBottle.set(same[i]!, each);
      else leftOut[each] += 1;
    });
  const pricedIn = (b: StatsBottle): b is StatsBottle & { priceCents: number } =>
    hasPrice(b) && countsIn(input.currency, b.currency);
  let spent = 0;
  let priced = 0;
  let worth = 0;
  let valued = 0;
  let comparedPaid = 0;
  let comparedWorth = 0;
  let compared = 0;

  for (const b of bottles) {
    bump(type, b.type);
    bump(country, b.countryCode ?? "unknown");
    if (b.region) bump(region, b.countryCode ? `${b.region}|${b.countryCode}` : b.region);
    bump(decade, decadeOf(b.year));
    bump(producer, b.producer);

    const window = estimateDrinkWindow({
      type: b.type,
      year: b.year,
      region: b.region,
      appellation: b.appellation,
      countryCode: b.countryCode,
      name: b.wineName,
      pricePerBottleCents: b.priceCents,
      aiWindow: b.aiWindow ?? null,
    });
    bump(phase, drinkStatus(window, now).phase);
    if (window) {
      const span = Math.max(1, window.until - window.from);
      const peakFrom = window.from + 0.25 * span;
      const peakUntil = window.from + 0.7 * span;
      for (const y of years) {
        if (y.year >= window.from && y.year <= window.until) y.ready += 1;
        if (y.year >= peakFrom && y.year <= peakUntil) y.peak += 1;
      }
    }

    if (pricedIn(b)) {
      spent += b.priceCents;
      priced += 1;
    }
    const value = worthOfBottle.get(b);
    if (value !== undefined) {
      worth += value;
      valued += 1;
      if (pricedIn(b)) {
        comparedPaid += b.priceCents;
        comparedWorth += value;
        compared += 1;
      }
    }
  }

  const { uncounted } = splitByCurrency(
    bottles.filter(hasPrice),
    input.currency,
    (x) => x.currency,
  );

  // ---- What was drunk, and what people thought -----------------------------------------------------------------
  const months: Array<{ month: string; count: number }> = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({ month: d.toISOString().slice(0, 7), count: 0 });
  }
  const byMonth = new Map(months.map((m) => [m.month, m]));
  for (const o of opened) {
    const m = byMonth.get(o.openedAt.slice(0, 7));
    if (m) m.count += 1;
  }

  const names = new Map<
    string,
    { producer: string; wineName: string; year: number | null; type: WineType }
  >();
  for (const b of bottles)
    names.set(b.vintageId, {
      producer: b.producer,
      wineName: b.wineName,
      year: b.year,
      type: b.type,
    });
  for (const o of opened)
    if (!names.has(o.vintageId))
      names.set(o.vintageId, {
        producer: o.producer,
        wineName: o.wineName,
        year: o.year,
        type: o.type,
      });

  const perVintage = new Map<string, number[]>();
  for (const s of input.scores) {
    const list = perVintage.get(s.vintageId) ?? [];
    list.push(s.score / 2);
    perVintage.set(s.vintageId, list);
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const rated = [...perVintage.entries()].flatMap(([vintageId, stars]) => {
    const name = names.get(vintageId);
    return name ? [{ vintageId, ...name, stars: round1(mean(stars)), ratings: stars.length }] : [];
  });
  const topRated = [...rated]
    .sort(
      (a, b) => b.stars - a.stars || b.ratings - a.ratings || a.wineName.localeCompare(b.wineName),
    )
    .slice(0, 5)
    .map(({ vintageId, producer: p, wineName, year, stars, ratings }) => ({
      vintageId,
      producer: p,
      wineName,
      year,
      stars,
      ratings,
    }));
  const byTypeRatings = new Map<WineType, number[]>();
  for (const r of rated) {
    const list = byTypeRatings.get(r.type) ?? [];
    list.push(r.stars);
    byTypeRatings.set(r.type, list);
  }
  const ratingByType = [...byTypeRatings.entries()]
    .map(([t, xs]) => ({ type: t, stars: round1(mean(xs)), ratings: xs.length }))
    .sort((a, b) => b.stars - a.stars || a.type.localeCompare(b.type));

  return {
    generatedAt: now.toISOString(),
    currency: input.currency,
    bottleCount: bottles.length,
    wineCount: new Set(bottles.map((b) => b.wineId)).size,
    openedCount: opened.length,
    money: {
      spentCents: priced > 0 ? spent : null,
      pricedCount: priced,
      averagePriceCents: priced > 0 ? Math.round(spent / priced) : null,
      worthCents: valued > 0 ? worth : null,
      valuedCount: valued,
      leftOut,
      gainCents: compared > 0 ? comparedWorth - comparedPaid : null,
      comparedCount: compared,
      // Only when something was left out: a household with one currency gets exactly what it always got.
      ...(uncounted.length > 0 ? { uncounted } : {}),
    },
    byType: sortedCounts(type),
    byCountry: sortedCounts(country, 8),
    byRegion: sortedCounts(region, 8),
    byDecade: [...sortedCounts(decade)].sort((a, b) => decadeOrder(a.key) - decadeOrder(b.key)),
    byProducer: sortedCounts(producer, 5),
    byPhase: sortedCounts(phase),
    readyByYear: years,
    openedByMonth: months,
    topRated,
    ratingByType,
    valueByMonth: [],
  };
}

/** Old to new, with "older" first and "nv" last, for a chart read left to right. */
function decadeOrder(key: string): number {
  if (key === "older") return 0;
  if (key === "nv") return 9999;
  return Number.parseInt(key, 10);
}

/*
 * HOW THE NUMBERS ARE SHOWN: what the charts of the web (features/stats) and of the iPhone app (features/insights)
 * share, so that both always draw the same thing. Only numbers and order; colours and words are each client's own.
 */

/** The stages of a drinking window in the order of a wine's life, which is the order every chart shows them in. */
export const STAGE_ORDER = [
  "young",
  "developing",
  "peak",
  "ready",
  "past",
  "unknown",
] as const satisfies readonly DrinkPhase[];

/** The stages that have bottles today, in the order of a wine's life. */
export const stageCounts = (byPhase: StatsView["byPhase"]): Count<DrinkPhase>[] =>
  STAGE_ORDER.flatMap((key) => {
    const count = byPhase.find((x) => x.key === key)?.count ?? 0;
    return count > 0 ? [{ key, count }] : [];
  });

/**
 * Whether what was paid and what it is worth may stand side by side: only when both totals cover the very same
 * bottles. The gain as a share of what was paid goes with it (0.12 = 12 %), else null.
 */
export function moneyComparison(money: StatsView["money"]): {
  comparable: boolean;
  gainShare: number | null;
} {
  const { spentCents, worthCents, gainCents, pricedCount, valuedCount, comparedCount } = money;
  const comparable =
    spentCents !== null &&
    spentCents > 0 &&
    worthCents !== null &&
    pricedCount === valuedCount &&
    valuedCount === comparedCount;
  return {
    comparable,
    gainShare: comparable && gainCents !== null ? gainCents / spentCents : null,
  };
}

/** How many wines the "when to drink" timeline shows: the ones that need you first. */
export const PRESSING_WINDOWS = 6;

/**
 * The wines whose windows are most pressing, for the timeline. A rough window the table is unsure about is left out:
 * a bar ending before "today" would say "past it".
 */
export const pressingWindows = <
  T extends Pick<CellarItem, "wineName"> & {
    drink: Pick<CellarItem["drink"], "from" | "until" | "uncertain" | "urgency">;
  },
>(
  items: readonly T[],
  count = PRESSING_WINDOWS,
): Array<{ item: T; from: number; until: number }> =>
  items
    .flatMap((item) =>
      item.drink.from !== null && item.drink.until !== null && !item.drink.uncertain
        ? [{ item, from: item.drink.from, until: item.drink.until }]
        : [],
    )
    .sort(
      (a, b) =>
        a.item.drink.urgency - b.item.drink.urgency ||
        a.item.wineName.localeCompare(b.item.wineName),
    )
    .slice(0, count);

/** One shared year axis for a list of windows: where a year sits (0 to 100), and the years to write under it. */
export function windowAxis(
  rows: ReadonlyArray<{ from: number; until: number }>,
  /** Today as a fractional year (2026.78). */
  now: number,
): { at: (year: number) => number; ticks: number[] } {
  const nowYear = Math.floor(now);
  const lo = Math.min(nowYear, ...rows.map((r) => r.from));
  const hi = Math.max(nowYear + 1, ...rows.map((r) => r.until + 1));
  const span = Math.max(hi - lo, 4);
  const step = [1, 2, 5, 10, 20].find((s) => span / s <= 5) ?? 25;
  const ticks: number[] = [];
  for (let y = lo; y <= lo + span; y += step) ticks.push(y);
  return { at: (year) => Math.min(100, Math.max(0, ((year - lo) / span) * 100)), ticks };
}

interface LineBox {
  width?: number;
  height?: number;
  pad?: number;
}
export interface LineShape<Y> {
  /** One for each value; `y` is null where the amount is not known. */
  points: Array<{ x: number; y: Y }>;
  line: string;
  area: string;
  /** Known amounts with an unknown one, or nothing, on both sides: no line reaches them, so each is a dot. */
  alone: Array<{ x: number; y: number }>;
  min: number;
  max: number;
}

/**
 * A line of amounts in a box of `width` by `height`: its points, the line and the area under it as SVG paths. An amount
 * that is not known (null) keeps its place along the line and breaks it: never a zero, and never a line across it.
 */
export function valueLineShape(values: readonly number[], box?: LineBox): LineShape<number>;
export function valueLineShape(
  values: readonly (number | null)[],
  box?: LineBox,
): LineShape<number | null>;
export function valueLineShape(
  values: readonly (number | null)[],
  { width = 320, height = 120, pad = 6 }: LineBox = {},
): LineShape<number | null> {
  const known = values.filter((v) => v !== null);
  const min = known.length > 0 ? Math.min(...known) : 0;
  const max = known.length > 0 ? Math.max(...known) : 0;
  // a flat line sits in the middle rather than at the floor
  const span = max - min || Math.max(1, max * 0.2);
  const lo = max === min ? min - span / 2 : min;
  const points = values.map((v, i) => ({
    x: values.length === 1 ? width / 2 : pad + (i / (values.length - 1)) * (width - 2 * pad),
    y: v === null ? null : height - pad - ((v - lo) / span) * (height - 2 * pad),
  }));
  // each stretch of known amounts is a line of its own
  const stretches: Array<Array<{ x: number; y: number }>> = [[]];
  for (const { x, y } of points)
    if (y === null) stretches.push([]);
    else stretches.at(-1)!.push({ x, y });
  const drawn = stretches.filter((s) => s.length > 0);
  const lines = drawn.map((s) =>
    s.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "),
  );
  const areas = drawn.map(
    (s, i) => `${lines[i]} L${s.at(-1)!.x.toFixed(1)},${height} L${s[0]!.x.toFixed(1)},${height} Z`,
  );
  return {
    points,
    line: lines.join(" "),
    area: areas.join(" "),
    alone: drawn.filter((s) => s.length === 1).map((s) => s[0]!),
    min,
    max,
  };
}

/** Each count's part of a ring of circumference `around`, with a small gap between two parts (SVG dashes). */
export function ringSegments(
  counts: readonly number[],
  around: number,
): Array<{ dash: number; rest: number; offset: number }> {
  const total = counts.reduce((a, n) => a + n, 0);
  const gap = counts.length > 1 ? 3 : 0;
  let before = 0;
  return counts.map((n) => {
    const length = total > 0 ? (n / total) * around : 0;
    const dash = Math.max(length - gap, 0.5);
    const offset = -((total > 0 ? (before / total) * around : 0) + gap / 2);
    before += n;
    return { dash, rest: around - dash, offset };
  });
}
