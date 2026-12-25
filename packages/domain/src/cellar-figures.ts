import { STANDARD_BOTTLE_ML } from "./buying/offers";
import { countsIn } from "./money";
import { worthEach, type KnownValue, type LeftOut } from "./worth";

/**
 * THE CELLAR'S OTHER FIGURES: how much wine it is, what a bottle cost, what was spent per year, and how long it lasts.
 * Every figure carries how many bottles it leaves out and why, so a screen can always say it: a price that was never
 * entered is not a price of zero, a magnum is not two bottles, and kronor are not euros (money.ts).
 */

/** A bottle in the cellar now. */
export interface FigureBottle {
  vintageId: string;
  producer: string;
  wineName: string;
  year: number | null;
  priceCents: number | null;
  currency?: string | null;
  /** In ml; absent: a standard 75 cl bottle. */
  formatMl?: number | null;
}

/** A bottle that is or was the household's: in the cellar, opened or given away. Never one taken out as a mistake. */
export interface BottleLife {
  /** The day it was bought ("2025-03-14"), when it was entered. */
  purchasedAt: string | null;
  priceCents: number | null;
  currency?: string | null;
  formatMl?: number | null;
  /** When it came into the cellar (ISO), for how long the cellar has been kept. */
  addedAt: string;
  /** When it was opened (ISO); null when it was not. */
  openedAt: string | null;
}

/** One bottle to name, with the amount it is named for. */
export interface NamedBottle {
  vintageId: string;
  producer: string;
  wineName: string;
  year: number | null;
  ml: number;
  cents: number;
}

export interface PriceBand {
  /** From this price per bottle… */
  fromCents: number;
  /** …up to but not including this one; null: no upper end. */
  belowCents: number | null;
  count: number;
}

export interface CellarFigures {
  volume: {
    ml: number;
    /** Bottles that are not 75 cl; they are counted at their own size. */
    otherSizes: number;
  };
  /** What a 75 cl bottle cost, on average and in bands, from the prices that are known. */
  prices: {
    averageCents: number | null;
    /** From cheap to dear, without the empty ends. */
    bands: PriceBand[];
    counted: number;
    /** Left out: of another size than 75 cl, whose price says nothing about a bottle's. */
    otherSizes: number;
    /** Left out: 75 cl without a price (or with a price of zero: a present is not a cheap bottle). */
    noPrice: number;
    /** Left out: 75 cl with a price in another currency. */
    otherCurrency: number;
  };
  /** The bottle with the highest value today (worth.ts), of any size; null while no value is known. */
  worthMost: (NamedBottle & LeftOut) | null;
  /** The bottle that cost most, of any size: what was paid, which says nothing about what it is worth now. */
  costMost: (NamedBottle & { noPrice: number; otherCurrency: number }) | null;
  /** What was paid per year of purchase, also for bottles that were opened or given away since. */
  spending: {
    /** Every year from the first to this one, at most `SPENDING_YEARS`, oldest first; a year without is zero. */
    years: Array<{ year: number; cents: number; bottles: number }>;
    /** What came before the first of those years. */
    earlier: { cents: number; bottles: number };
    counted: number;
    noDate: number;
    noPrice: number;
    otherCurrency: number;
  };
  pace: {
    /** Bottles opened in the window: this month and the eleven before it, or since the cellar began. */
    opened: number;
    /** How long that window is, in months. */
    months: number;
    perMonth: number;
    /** How many years the cellar lasts at this pace, by volume; null when it is too early or too little to say. */
    lastsYears: number | null;
  };
  vintages: {
    /** Bottles per vintage year, oldest first. */
    years: Array<{ year: number; count: number }>;
    /** Without a year. */
    none: number;
  };
}

export interface FiguresInput {
  bottles: readonly FigureBottle[];
  lives: readonly BottleLife[];
  values: ReadonlyArray<KnownValue & { vintageId: string }>;
  currency: string;
  now: Date;
}

/** How many years of spending are shown one by one. */
export const SPENDING_YEARS = 10;
/** Under this many opened bottles, or months, a pace says more about chance than about a habit. */
const PACE_BOTTLES = 3;
const PACE_MONTHS = 3;
const MONTH_MS = 30.436875 * 86_400_000;

/** Where one band ends and the next begins, in euros. */
const EURO_STEPS = [10, 20, 35, 60, 120] as const;
/** The same bands in round amounts of currencies whose unit is worth a good deal less than a euro. Not a rate. */
const UNITS: Record<string, number> = {
  SEK: 10,
  NOK: 10,
  DKK: 10,
  ISK: 150,
  PLN: 5,
  CZK: 25,
  HUF: 400,
  RON: 5,
  ZAR: 20,
  JPY: 150,
};
export const priceSteps = (currency: string): number[] =>
  EURO_STEPS.map((step) => step * (UNITS[currency] ?? 1) * 100);

const sizeOf = (b: { formatMl?: number | null }) => b.formatMl ?? STANDARD_BOTTLE_ML;
const priced = (b: { priceCents: number | null }): b is { priceCents: number } =>
  b.priceCents !== null && b.priceCents > 0;

function pricesOf(bottles: readonly FigureBottle[], currency: string): CellarFigures["prices"] {
  const steps = priceSteps(currency);
  const bands: PriceBand[] = [0, ...steps].map((fromCents, i) => ({
    fromCents,
    belowCents: steps[i] ?? null,
    count: 0,
  }));
  const out = { otherSizes: 0, noPrice: 0, otherCurrency: 0 };
  let sum = 0;
  let counted = 0;
  for (const b of bottles) {
    if (sizeOf(b) !== STANDARD_BOTTLE_ML) out.otherSizes += 1;
    else if (!priced(b)) out.noPrice += 1;
    else if (!countsIn(currency, b.currency)) out.otherCurrency += 1;
    else {
      const { priceCents } = b;
      sum += priceCents;
      counted += 1;
      bands.find((band) => band.belowCents === null || priceCents < band.belowCents)!.count += 1;
    }
  }
  const first = bands.findIndex((b) => b.count > 0);
  const last = bands.findLastIndex((b) => b.count > 0);
  return {
    averageCents: counted > 0 ? Math.round(sum / counted) : null,
    bands: first < 0 ? [] : bands.slice(first, last + 1),
    counted,
    ...out,
  };
}

const named = (b: FigureBottle, cents: number): NamedBottle => ({
  vintageId: b.vintageId,
  producer: b.producer,
  wineName: b.wineName,
  year: b.year,
  ml: sizeOf(b),
  cents,
});

function worthMostOf({ bottles, values, currency }: FiguresInput): CellarFigures["worthMost"] {
  const valueOf = new Map(values.map((v) => [v.vintageId, v]));
  const byVintage = new Map<string, FigureBottle[]>();
  for (const b of bottles) {
    const same = byVintage.get(b.vintageId);
    if (same) same.push(b);
    else byVintage.set(b.vintageId, [b]);
  }
  let most: NamedBottle | null = null;
  const out: LeftOut = { unknown: 0, otherCurrency: 0 };
  for (const [vintageId, same] of byVintage)
    worthEach(same, valueOf.get(vintageId), currency).forEach((each, i) => {
      if (typeof each !== "number") out[each] += 1;
      else if (most === null || each > most.cents) most = named(same[i]!, each);
    });
  return most === null ? null : { ...(most as NamedBottle), ...out };
}

function costMostOf(bottles: readonly FigureBottle[], currency: string): CellarFigures["costMost"] {
  let most: NamedBottle | null = null;
  const out = { noPrice: 0, otherCurrency: 0 };
  for (const b of bottles) {
    if (!priced(b)) out.noPrice += 1;
    else if (!countsIn(currency, b.currency)) out.otherCurrency += 1;
    else if (most === null || b.priceCents > most.cents) most = named(b, b.priceCents);
  }
  return most === null ? null : { ...most, ...out };
}

function spendingOf(
  lives: readonly BottleLife[],
  currency: string,
  thisYear: number,
): CellarFigures["spending"] {
  const byYear = new Map<number, { cents: number; bottles: number }>();
  const out = { counted: 0, noDate: 0, noPrice: 0, otherCurrency: 0 };
  for (const b of lives) {
    const year = b.purchasedAt === null ? NaN : Number(b.purchasedAt.slice(0, 4));
    if (!priced(b)) out.noPrice += 1;
    else if (!countsIn(currency, b.currency)) out.otherCurrency += 1;
    // a day that has yet to come is a slip of the keyboard, not a year of spending
    else if (!(year <= thisYear)) out.noDate += 1;
    else {
      const at = byYear.get(year) ?? { cents: 0, bottles: 0 };
      byYear.set(year, { cents: at.cents + b.priceCents, bottles: at.bottles + 1 });
      out.counted += 1;
    }
  }
  const from = Math.max(Math.min(thisYear, ...byYear.keys()), thisYear - SPENDING_YEARS + 1);
  const earlier = { cents: 0, bottles: 0 };
  for (const [year, at] of byYear)
    if (year < from) {
      earlier.cents += at.cents;
      earlier.bottles += at.bottles;
    }
  return {
    years:
      out.counted === 0
        ? []
        : Array.from({ length: thisYear - from + 1 }, (_, i) => ({
            year: from + i,
            ...(byYear.get(from + i) ?? { cents: 0, bottles: 0 }),
          })),
    earlier,
    ...out,
  };
}

function paceOf(lives: readonly BottleLife[], stockMl: number, now: Date): CellarFigures["pace"] {
  // The very months of the "opened per month" chart, so that its columns add up to this number.
  const chart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1);
  const opened = lives.filter((b) => {
    const at = b.openedAt === null ? NaN : Date.parse(b.openedAt);
    return at >= chart && at <= now.getTime();
  });
  // A cellar kept for four months is not one that drank nothing for eight. Openings from before it was entered here
  // (an earlier app's history) count from their own day.
  const began = lives.reduce(
    (first, b) => Math.min(first, Date.parse(b.addedAt), Date.parse(b.openedAt ?? b.addedAt)),
    now.getTime(),
  );
  const months = Math.max(0, now.getTime() - Math.max(chart, began)) / MONTH_MS;
  const enough = opened.length >= PACE_BOTTLES && months >= PACE_MONTHS;
  const openedMl = opened.reduce((sum, b) => sum + sizeOf(b), 0);
  return {
    opened: opened.length,
    months: Math.round(months * 10) / 10,
    perMonth: opened.length / Math.max(1, months),
    lastsYears: enough && stockMl > 0 ? stockMl / ((openedMl / months) * 12) : null,
  };
}

export function cellarFigures(input: FiguresInput): CellarFigures {
  const { bottles, lives, currency, now } = input;
  const ml = bottles.reduce((sum, b) => sum + sizeOf(b), 0);
  const vintages = new Map<number, number>();
  for (const b of bottles)
    if (b.year !== null) vintages.set(b.year, (vintages.get(b.year) ?? 0) + 1);
  return {
    volume: { ml, otherSizes: bottles.filter((b) => sizeOf(b) !== STANDARD_BOTTLE_ML).length },
    prices: pricesOf(bottles, currency),
    worthMost: worthMostOf(input),
    costMost: costMostOf(bottles, currency),
    spending: spendingOf(lives, currency, now.getUTCFullYear()),
    pace: paceOf(lives, ml, now),
    vintages: {
      years: [...vintages]
        .map(([year, count]) => ({ year, count }))
        .sort((a, b) => a.year - b.year),
      none: bottles.filter((b) => b.year === null).length,
    },
  };
}

/** Above this many different years a bar per year is unreadable. */
export const VINTAGE_BARS = 12;

/**
 * The vintages as bars: one per year while there are few, else per five years ("2015–2019"), oldest first. Only years
 * that have bottles, as a cellar of 1982 and 2020 is two bars and not forty.
 */
export function vintageBars(
  years: CellarFigures["vintages"]["years"],
): Array<{ from: number; until: number; count: number }> {
  if (years.length <= VINTAGE_BARS)
    return years.map(({ year, count }) => ({ from: year, until: year, count }));
  const bars = new Map<number, number>();
  for (const { year, count } of years) {
    const from = Math.floor(year / 5) * 5;
    bars.set(from, (bars.get(from) ?? 0) + count);
  }
  return [...bars].map(([from, count]) => ({ from, until: from + 4, count }));
}
