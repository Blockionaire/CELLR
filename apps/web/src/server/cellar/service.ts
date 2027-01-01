import "server-only";
import {
  averagePrice,
  splitByCurrency,
  JOURNAL_LIMIT,
  myRatingSummary,
  summarizeJournal,
  type JournalView,
  DomainError,
  STALE_LAYOUT_MESSAGE,
  assessDrink,
  drinkStatusOf,
  drinkUrgency,
  isDomainError,
  slotsFor,
  heroArtWines,
  tonightWines,
  normalizeText,
  pickExistingWine,
  countryConflict,
  orderBottles,
  rankWithTaste,
  summarizeScores,
  formatVintage,
  worthOf,
  STANDARD_BOTTLE_ML,
  type KnownValue,
  type AddBottles,
  type BottleArtRef,
  type AddBottlesResult,
  type BottleAction,
  type BottleActionResult,
  type CellarItem,
  type CellarView,
  type CreateStorage,
  type CreateWine,
  type DrinkSummary,
  type NoticeWine,
  type HomeView,
  type ImportOutcome,
  type HistoryView,
  type ImageRef,
  type ImageSide,
  type ImportRequest,
  type ImportStatus,
  type MergeLosses,
  type MergeWine,
  type MergeWineResult,
  type PlacedBottle,
  type OpenedEntry,
  type RackView,
  type Reservation,
  type SaveTasting,
  type StorageUnitView,
  type TastingView,
  type TonightCandidate,
  type TonightPick,
  type TonightPickView,
  type TasteContext,
  type TonightRequest,
  type TonightView,
  type UpdatePurchase,
  type UpdateStorage,
  type UpdateWine,
  type VintageDetail,
  type WineSummary,
  knownByItsFile,
  withoutExtras,
} from "@cellr/domain";
import type {
  ActiveHousehold,
  BottleRow,
  CellarRepository,
  InventoryRow,
  NewBottle,
  PurchasePatch,
  StorageRow,
  TastingRow,
  VintageRows,
} from "./types";
import { createHash, randomUUID } from "node:crypto";
import { logError } from "@/server/log";
import type { FoundBy, SearchedWine } from "./found-by";
import { backupHash, hashOfKey, type ImportOnce } from "./import-once";
import { planWithinLimits, runImport, runImportOnce, writesAnything } from "./import-run";
import {
  nameFirst,
  onlyProducerSaved,
  producerChanged,
  wineOfThatProducer,
  type ProducerCorrection,
} from "./producer-correction";
import type { BottleAddAnswer, BottleAddOnce } from "./repository";
import { noteOpenChecks } from "./wine-checks";

/** How many times a add retries when two people grab the same free spot at the same moment. */
const PLACEMENT_ATTEMPTS = 3;

export const toStorageView = (r: StorageRow): StorageUnitView => {
  const capacity = r.rows * r.cols;
  return {
    id: r.id,
    label: r.label,
    kind: r.kind,
    rows: r.rows,
    cols: r.cols,
    capacity,
    used: r.used,
    free: Math.max(0, capacity - r.used),
  };
};

/**
 * One card per vintage: the individual bottles of a wine collapse into "×3". Newest additions first,
 * so what you just added is the first thing you see.
 */
/** Where a wine stands in its (estimated) drinking window, as the screens need it. */
export function toDrinkSummary(
  wine: {
    type: InventoryRow["type"];
    year: number | null;
    region: string | null;
    appellation: string | null;
    countryCode: string | null;
    name: string;
    pricePerBottleCents: number | null;
    aiWindow?: { from: number; until: number } | null;
  },
  now: Date,
): DrinkSummary {
  const status = assessDrink(
    drinkStatusOf(
      {
        type: wine.type,
        year: wine.year,
        region: wine.region,
        appellation: wine.appellation,
        countryCode: wine.countryCode,
        name: wine.name,
        pricePerBottleCents: wine.pricePerBottleCents,
        aiWindow: wine.aiWindow ?? null,
      },
      now,
    ),
  );
  return {
    source: status.window?.source ?? "estimate",
    reliable: status.reliable,
    uncertain: status.uncertain,
    phase: status.phase,
    from: status.window?.from ?? null,
    until: status.window?.until ?? null,
    urgency: drinkUrgency(status),
    yearsUntilOpen: status.yearsUntilOpen,
    yearsLeft: status.yearsLeft,
    position: status.position,
  };
}

export function aggregateInventory(
  rows: InventoryRow[],
  favoriteWineIds: ReadonlySet<string> = new Set(),
  scores: ReadonlyArray<{ vintageId: string; score: number }> = [],
  now: Date = new Date(),
): CellarView {
  const scoresByVintage = new Map<string, number[]>();
  for (const s of scores)
    scoresByVintage.set(s.vintageId, [...(scoresByVintage.get(s.vintageId) ?? []), s.score]);
  const byVintage = new Map<string, Omit<CellarItem, "drink"> & { latest: string }>();
  const facts = new Map<
    string,
    {
      prices: number[];
      appellation: string | null;
      aiWindow: { from: number; until: number } | null;
      /** How many bottles of each size (ml). */
      sizes: Map<number, number>;
    }
  >();
  for (const r of rows) {
    let item = byVintage.get(r.vintageId);
    if (!item) {
      item = {
        vintageId: r.vintageId,
        wineId: r.wineId,
        producer: r.producer,
        wineName: r.wineName,
        type: r.type,
        year: r.year,
        region: r.region,
        countryCode: r.countryCode,
        count: 0,
        places: [],
        unplaced: 0,
        image: r.image,
        art: r.art ?? null,
        favorite: favoriteWineIds.has(r.wineId),
        rating: summarizeScores(scoresByVintage.get(r.vintageId) ?? []),
        latest: r.addedAt,
      };
      byVintage.set(r.vintageId, item);
      facts.set(r.vintageId, {
        prices: [],
        appellation: r.appellation,
        aiWindow: r.aiWindow ?? null,
        sizes: new Map(),
      });
    }
    if (r.priceCents !== null) facts.get(r.vintageId)?.prices.push(r.priceCents);
    const sizes = facts.get(r.vintageId)?.sizes;
    const ml = r.formatMl ?? STANDARD_BOTTLE_ML;
    sizes?.set(ml, (sizes.get(ml) ?? 0) + 1);
    item.count += 1;
    if (r.addedAt > item.latest) item.latest = r.addedAt;
    item.image ??= r.image;
    if (r.locationLabel === null) item.unplaced += 1;
    else if (!item.places.includes(r.locationLabel)) item.places.push(r.locationLabel);
  }
  const items = [...byVintage.values()]
    .sort(
      (a, b) =>
        b.latest.localeCompare(a.latest) ||
        a.producer.localeCompare(b.producer) ||
        a.wineName.localeCompare(b.wineName),
    )
    .map((entry): CellarItem => {
      const { latest, ...item } = entry;
      void latest; // only used for ordering above
      const known = facts.get(item.vintageId);
      const prices = known?.prices ?? [];
      // The sizes are said only when some bottle is not 75 cl (a half bottle, a magnum), largest first.
      const sizes = [...(known?.sizes ?? new Map<number, number>())];
      const formats = sizes.some(([ml]) => ml !== STANDARD_BOTTLE_ML)
        ? sizes.sort(([a], [b]) => b - a).map(([ml, count]) => ({ ml, count }))
        : null;
      return {
        ...item,
        ...(formats ? { formats } : {}),
        appellation: known?.appellation ?? null,
        drink: toDrinkSummary(
          {
            type: item.type,
            year: item.year,
            region: item.region,
            appellation: known?.appellation ?? null,
            aiWindow: known?.aiWindow ?? null,
            countryCode: item.countryCode,
            name: item.wineName,
            pricePerBottleCents: prices.length
              ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)
              : null,
          },
          now,
        ),
      };
    });
  return { items, bottleCount: rows.length };
}

export const toTastingView = (row: TastingRow, viewerId: string): TastingView => ({
  ...row,
  mine: row.userId === viewerId,
});

/** Tonight's picks, each with the one bottle to open (the easiest to reach) and where it is. */
export function buildTonight(
  rows: InventoryRow[],
  favoriteWineIds: ReadonlySet<string>,
  scores: ReadonlyArray<{ vintageId: string; score: number }>,
  request: TonightRequest,
  now: Date,
  taste: TasteContext | null = null,
): TonightView {
  const cellar = aggregateInventory(rows, favoriteWineIds, scores, now);
  const prices = new Map<string, number[]>();
  for (const r of rows)
    if (r.priceCents !== null)
      prices.set(r.vintageId, [...(prices.get(r.vintageId) ?? []), r.priceCents]);
  const candidates: TonightCandidate[] = cellar.items.map((i) => {
    const paid = prices.get(i.vintageId) ?? [];
    return {
      vintageId: i.vintageId,
      wineId: i.wineId,
      producer: i.producer,
      wineName: i.wineName,
      type: i.type,
      year: i.year,
      region: i.region,
      countryCode: i.countryCode,
      favorite: i.favorite,
      rating: i.rating,
      drink: i.drink,
      pricePerBottleCents: paid.length
        ? Math.round(paid.reduce((a, b) => a + b, 0) / paid.length)
        : null,
    };
  });
  const view = (pick: TonightPick): TonightPickView | null => {
    const c = pick.candidate;
    const bottle = orderBottles(rows.filter((r) => r.vintageId === c.vintageId))[0];
    if (!bottle) return null;
    return {
      slot: pick.slot,
      match: pick.match,
      reasons: pick.reasons,
      vintageId: c.vintageId,
      bottleId: bottle.bottleId,
      producer: c.producer,
      wineName: c.wineName,
      type: c.type,
      year: c.year,
      region: c.region,
      countryCode: c.countryCode,
      count: rows.filter((r) => r.vintageId === c.vintageId).length,
      place:
        bottle.locationLabel !== null && bottle.row !== null && bottle.col !== null
          ? { label: bottle.locationLabel, row: bottle.row, col: bottle.col }
          : null,
      drinkPhase: c.drink.phase,
    };
  };
  // Ranked once with the person's taste, and once without it to know whether the taste made a difference.
  const ranked = rankWithTaste(candidates, request, now, taste);
  return {
    dish: request.dish,
    occasion: request.occasion,
    considered: candidates.length,
    picks: ranked.picks.flatMap((p) => view(p) ?? []),
    // Only said when it is so: without taste the answer is exactly what it always was.
    ...(ranked.personal ? { personal: true } : {}),
  };
}

/**
 * A wine's mean price in the household's `currency`, and the bottles priced in another one, left out of it (named
 * only when there are any: a household with one currency gets exactly what it always got).
 */
export function pricesOf(
  inCellar: ReadonlyArray<{ priceCents: number | null; currency: string | null }>,
  currency: string,
): Pick<VintageDetail, "averagePriceCents" | "currency" | "uncounted"> {
  const known = inCellar.filter((b) => b.priceCents !== null);
  const { counted, uncounted } = splitByCurrency(known, currency, (b) => b.currency);
  return {
    averagePriceCents: averagePrice(counted),
    // As before for one currency (the household's once a price is known); amounts on the page are in it.
    currency: known.length > 0 ? currency : null,
    ...(uncounted.length > 0 ? { uncounted } : {}),
  };
}

/**
 * One vintage as its page shows it, from what was read. The one way to put it together: for its own route and for many
 * at once (./pages.ts), so the two can never say something else. `asked`: an opened bottle to show whatever its age.
 */
export function toVintageDetail({
  rows,
  tastings,
  backImage,
  art,
  favorite,
  aiWindow,
  currency,
  userId,
  now,
  asked,
  producersCorrectable,
}: {
  rows: VintageRows;
  tastings: readonly TastingRow[];
  backImage: ImageRef | null;
  art: BottleArtRef | null;
  favorite: boolean;
  aiWindow: { from: number; until: number } | null;
  /** The household's. */
  currency: string;
  userId: string;
  now: Date;
  asked?: BottleRow | undefined;
  /** Whether this database can correct a producer (producer-correction.ts): then a wine of the household's own says so. */
  producersCorrectable: boolean;
}): VintageDetail {
  const inCellar = orderBottles(rows.bottles.filter((b) => b.status === "in_cellar"));
  const allOpened = rows.bottles.filter((b) => b.status === "opened");
  const opened = [...allOpened]
    .sort((a, b) => (b.openedAt ?? "").localeCompare(a.openedAt ?? ""))
    .slice(0, 12);
  if (asked && !opened.some((b) => b.id === asked.id)) opened.push(asked);
  const prices = [...inCellar, ...allOpened].flatMap((b) =>
    b.priceCents === null ? [] : [b.priceCents],
  );
  return {
    vintageId: rows.vintageId,
    drink: toDrinkSummary(
      {
        type: rows.wine.type,
        year: rows.year,
        region: rows.wine.region,
        appellation: rows.wine.appellation,
        countryCode: rows.wine.countryCode,
        name: rows.wine.name,
        pricePerBottleCents: prices.length
          ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)
          : null,
        aiWindow,
      },
      now,
    ),
    wine: {
      ...rows.wine,
      favorite,
      ...(producersCorrectable && !rows.shared ? { producerEditable: true } : {}),
    },
    year: rows.year,
    image: rows.image,
    art,
    backImage,
    bottles: inCellar,
    opened,
    tastings: tastings.map((t) => toTastingView(t, userId)),
    // The mean counts only prices in the household's currency; each bottle still shows its own (money.ts).
    ...pricesOf(inCellar, currency),
  };
}

/**
 * The numbers and short lists on Home. Value counts only bottles with a recorded price, and says how many,
 * so it never pretends to know more than it does. With the household's `currency`, only prices in it are added
 * (money.ts) and the others are named in `uncounted`; without it, as before.
 */
export function buildHome(
  rows: InventoryRow[],
  units: StorageUnitView[],
  opened: OpenedEntry[],
  favoriteWineIds: ReadonlySet<string> = new Set(),
  now: Date = new Date(),
  scores: ReadonlyArray<{ vintageId: string; score: number }> = [],
  currency?: string,
): HomeView {
  const cellar = aggregateInventory(rows, favoriteWineIds, scores, now);
  const known = rows.filter((r) => r.priceCents !== null);
  const { counted: priced, uncounted } =
    currency === undefined
      ? { counted: known, uncounted: [] }
      : splitByCurrency(known, currency, (r) => r.currency);
  return {
    generatedAt: now.toISOString(),
    bottleCount: cellar.bottleCount,
    wineCount: new Set(rows.map((r) => r.wineId)).size,
    valueCents: priced.length > 0 ? priced.reduce((sum, r) => sum + (r.priceCents ?? 0), 0) : null,
    pricedCount: priced.length,
    currency:
      currency !== undefined && priced.length > 0
        ? currency
        : (priced.find((r) => r.currency)?.currency ?? null),
    // Only when something was left out: a household with one currency gets exactly what it always got.
    ...(uncounted.length > 0 ? { uncounted } : {}),
    capacity: units.reduce((sum, u) => sum + u.capacity, 0),
    used: units.reduce((sum, u) => sum + u.used, 0),
    unplaced: rows.filter((r) => r.locationId === null).length,
    recentlyAdded: cellar.items.slice(0, 8),
    // Only advice about this very wine (its AI profile, or the household's own window) may say "drink soon".
    drinkSoon: cellar.items
      .filter((i) => i.drink.reliable && (i.drink.phase === "ready" || i.drink.phase === "past"))
      .sort((a, b) => a.drink.urgency - b.drink.urgency)
      .slice(0, 3),
    atPeak: cellar.items
      .filter((i) => i.drink.reliable && i.drink.phase === "peak")
      .sort((a, b) => (b.drink.position ?? 0) - (a.drink.position ?? 0))
      .slice(0, 3),
    recentlyOpened: opened.map((o) => ({ ...o })),
    heroArt: heroArtWines(cellar.items),
    tonight: tonightWines(cellar.items),
  };
}

/** Each vintage in the cellar with its drinking window and when its first bottle that is still here came in. */
export function toNoticeWines(rows: InventoryRow[], now: Date): NoticeWine[] {
  const byVintage = new Map<string, InventoryRow[]>();
  for (const r of rows) byVintage.set(r.vintageId, [...(byVintage.get(r.vintageId) ?? []), r]);
  return [...byVintage.values()].map((group) => {
    const r = group[0]!;
    const prices = group.flatMap((g) => (g.priceCents === null ? [] : [g.priceCents]));
    const drink = toDrinkSummary(
      {
        type: r.type,
        year: r.year,
        region: r.region,
        appellation: r.appellation,
        countryCode: r.countryCode,
        name: r.wineName,
        pricePerBottleCents: prices.length
          ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)
          : null,
        aiWindow: r.aiWindow ?? null,
      },
      now,
    );
    return {
      vintageId: r.vintageId,
      title: `${r.producer} ${r.wineName} ${formatVintage(r.year)}`,
      // A reminder tells someone to act: only for a window about this very wine, never the rough table.
      window:
        drink.reliable && drink.from !== null && drink.until !== null
          ? { from: drink.from, until: drink.until }
          : null,
      firstAddedAt: group.map((g) => g.addedAt).sort()[0]!,
    };
  });
}

/** Every storage unit with what sits in each spot, plus the bottles that have no place yet. */
export function buildRacks(units: StorageUnitView[], rows: InventoryRow[]): RackView {
  const racks = units.map((u) => ({ ...u, bottles: [] as PlacedBottle[] }));
  const byId = new Map(racks.map((r) => [r.id, r]));
  const unplaced: PlacedBottle[] = [];
  for (const r of rows) {
    const bottle: PlacedBottle = {
      bottleId: r.bottleId,
      vintageId: r.vintageId,
      producer: r.producer,
      wineName: r.wineName,
      type: r.type,
      year: r.year,
      region: r.region,
      countryCode: r.countryCode,
      row: r.row,
      col: r.col,
      ...(r.formatMl === undefined ? {} : { formatMl: r.formatMl }),
      image: r.image,
      art: r.art ?? null,
    };
    const unit =
      r.locationId && r.row !== null && r.col !== null ? byId.get(r.locationId) : undefined;
    if (unit) unit.bottles.push(bottle);
    else unplaced.push({ ...bottle, row: null, col: null });
  }
  for (const unit of racks)
    unit.bottles.sort((a, b) => (a.row ?? 0) - (b.row ?? 0) || (a.col ?? 0) - (b.col ?? 0));
  unplaced.sort(
    (a, b) => a.producer.localeCompare(b.producer) || a.wineName.localeCompare(b.wineName),
  );
  return { units: racks, unplaced };
}

export function createCellarService(
  repo: CellarRepository,
  {
    userId,
    now = () => new Date(),
    reservations,
    drinkWindows,
    bottleArt,
    addOnce,
    importOnce,
    foundBy,
    profiles,
    producers,
  }: {
    userId: string;
    /** Corrects who made a wine (migration 0100). Missing, or its database step not taken = nobody is offered it. */
    producers?: ProducerCorrection;
    /** Brings a backup over once (migration 0091). Missing, or its database step not taken = as before it. */
    importOnce?: ImportOnce;
    /**
     * Adds bottles once per `idempotencyKey` (Scanner 2.0). Missing, or its database step not taken = a key is
     * ignored and bottles are added the plain way, as before.
     */
    addOnce?: BottleAddOnce;
    now?: () => Date;
    /** Bottles kept for an occasion, so a suggestion can say so. Missing or failing = nothing is reserved. */
    reservations?: () => Promise<{
      vintages: ReadonlyMap<string, Reservation>;
      bottles: ReadonlySet<string>;
    }>;
    /** What the AI said about when each vintage drinks well. Missing or failing = the style table is used. */
    drinkWindows?: () => Promise<ReadonlyMap<string, { from: number; until: number }>>;
    /** The library's published 2D bottle pictures by wine. Missing or failing = none (the drawn bottle). */
    bottleArt?: (wineIds: string[]) => Promise<ReadonlyMap<string, BottleArtRef>>;
    /** Grapes and notes per vintage, for searching the cellar's list. Missing or failing = not searched by. */
    foundBy?: (householdId: string, wines: readonly SearchedWine[]) => Promise<FoundBy>;
    /**
     * For the cellar's own list, in one read: when each vintage drinks well, what one bottle of it is worth now and
     * the grapes its profile names. Null = not switched on: nothing has a value then. Missing or failing = the style
     * table is used, and the list says no worth.
     */
    profiles?: (householdId: string) => Promise<{
      windows: ReadonlyArray<{ vintageId: string; from: number; until: number }>;
      values: ReadonlyArray<KnownValue & { vintageId: string }>;
      grapes: ReadonlyArray<{ vintageId: string; grapes: readonly string[] }>;
    } | null>;
  },
) {
  const artFor = (wineIds: string[]) =>
    bottleArt && wineIds.length
      ? bottleArt(wineIds).catch(() => new Map<string, BottleArtRef>())
      : Promise.resolve(new Map<string, BottleArtRef>());
  const windows = () =>
    drinkWindows
      ? drinkWindows().catch(() => new Map<string, { from: number; until: number }>())
      : Promise.resolve(new Map<string, { from: number; until: number }>());
  /**
   * The vintage of a wine the person chose. A catalogue wine's year is added through the narrow catalogue step
   * when the catalogue does not list it yet (people cannot write the catalogue otherwise); before that step exists,
   * an already listed year still works as before.
   */
  const vintageOf = async (wine: WineSummary, year: number | null): Promise<string> =>
    (wine.catalog ? await repo.catalogVintage(wine.id, year) : null) ??
    (await repo.findOrCreateVintage(wine.id, year));
  /**
   * Hangs a wine of the household's own under the producer who really made it (producer-correction.ts). The producer is
   * found or made as when a wine is added. False when that is its producer already: an edit sent once more after a
   * lost answer. `edit`: the country the same edit gives it, for the question whether that wine is there already, and the
   * name, which may only be spelled another way (`nameFirst`). All of it in the household the wine is of, which is not
   * the active one in a tab that was open before a switch.
   */
  const correctProducer = async (
    wine: WineSummary,
    edit: Pick<UpdateWine, "name" | "countryCode">,
    producer: string,
    seen: string,
  ): Promise<boolean> => {
    const same = (a: string, b: string) => normalizeText(a) === normalizeText(b);
    if (same(producer, seen))
      throw new DomainError(
        "VALIDATION",
        "That is the same producer, spelled another way. Only another producer can be filled in here.",
      );
    if (same(producer, wine.producer)) return false;
    if (!same(seen, wine.producer)) throw producerChanged();
    if (edit.name !== undefined && !same(edit.name, wine.name)) throw nameFirst();
    if (!producers || !(await producers.available()))
      throw new DomainError("CONFLICT", "The producer can't be corrected here yet.");
    const from = await producers.current(wine.id);
    if (!from?.householdId) throw new DomainError("NOT_FOUND");
    if (!same(from.name, seen)) throw producerChanged();
    const { householdId } = from;
    const wanted = {
      producer,
      name: wine.name,
      type: wine.type,
      countryCode: edit.countryCode === undefined ? wine.countryCode : edit.countryCode,
    };
    const there = (
      await repo.findWinesByIdentity(householdId, producer, wanted.name, wanted.type)
    ).filter((w) => w.id !== wine.id);
    const own = there.filter((w) => !w.catalog);
    if (
      pickExistingWine(
        wanted,
        own,
        there.filter((w) => w.catalog),
      )
    )
      throw wineOfThatProducer();
    const to = await repo.findOrCreateProducer(
      householdId,
      producer,
      wanted.countryCode ?? null,
      own.some((w) => countryConflict(wanted.countryCode, w.countryCode)),
    );
    await producers.correct(wine.id, from.id, to);
    return true;
  };
  /** A repeated add whose bottles can no longer be read back: what was added cannot be told, and nothing is added. */
  const addedAndGone = () =>
    new DomainError(
      "CONFLICT",
      "These bottles were already added, and they are no longer in the cellar.",
    );
  /**
   * What an earlier "add" put in the cellar, read back from its bottles: the wine, the year and the place they
   * really got, not what a later request with the same key asks for. Null when the bottles can no longer be read
   * (removed since). Always marked as a repeat of another request.
   */
  const asAdded = async (
    householdId: string,
    answer: BottleAddAnswer,
  ): Promise<AddBottlesResult | null> => {
    const firstId = answer.bottleIds[0];
    const vintageId = firstId ? await repo.getBottleVintage(householdId, firstId) : null;
    const found = vintageId ? await repo.getVintage(householdId, vintageId) : null;
    if (!found) return null;
    const { id, producer, name, type, countryCode, region, catalog, aliases } = found.wine;
    const ids = new Set(answer.bottleIds);
    const placeLabel =
      found.bottles.find((b) => ids.has(b.id) && b.locationLabel !== null)?.locationLabel ?? null;
    return {
      wine: {
        id,
        producer,
        name,
        type,
        countryCode,
        region,
        ...(catalog ? { catalog } : {}),
        ...(aliases ? { aliases } : {}),
      },
      vintageId: found.vintageId,
      year: found.year,
      bottleIds: answer.bottleIds,
      placed: answer.placed,
      unplaced: answer.unplaced,
      placeLabel,
      ...(answer.firstSlot ? { firstSlot: answer.firstSlot } : {}),
      replayed: true,
      replayedDifferent: true,
    };
  };
  /** The household's bottles, each with the AI's drinking window for its vintage when there is one. */
  const inventoryRows = async (
    householdId: string,
    known$: Promise<ReadonlyMap<string, { from: number; until: number }>> = windows(),
  ): Promise<InventoryRow[]> => {
    const [rows, known] = await Promise.all([repo.listInventory(householdId), known$]);
    const art = await artFor(rows.map((r) => r.wineId));
    return known.size === 0 && art.size === 0
      ? rows
      : rows.map((r) => ({
          ...r,
          aiWindow: known.get(r.vintageId) ?? null,
          art: art.get(r.wineId) ?? null,
        }));
  };
  const reserved = () =>
    reservations
      ? reservations().catch(() => ({
          vintages: new Map<string, Reservation>(),
          bottles: new Set<string>(),
        }))
      : Promise.resolve({ vintages: new Map<string, Reservation>(), bottles: new Set<string>() });
  /** The household's bottles and the cards they make; both are needed to say what a card is worth. */
  async function readInventory(
    id: string,
    known$?: Promise<ReadonlyMap<string, { from: number; until: number }>>,
  ): Promise<{ rows: InventoryRow[]; view: CellarView }> {
    const [rows, favorites, scores] = await Promise.all([
      inventoryRows(id, known$),
      repo.listFavoriteWineIds(userId),
      repo.listScores(id),
    ]);
    const view = aggregateInventory(rows, new Set(favorites), scores, now());
    const kept = await reserved();
    // Which sizes the reserved bottles are: each reservation is of one bottle, and each bottle has its size, so
    // a count of what is free to open never has to guess whether the magnum is the one kept.
    const keptSizes = new Map<string, Map<number, number>>();
    for (const r of rows)
      if (kept.bottles.has(r.bottleId)) {
        const sizes = keptSizes.get(r.vintageId) ?? new Map<number, number>();
        const ml = r.formatMl ?? STANDARD_BOTTLE_ML;
        sizes.set(ml, (sizes.get(ml) ?? 0) + 1);
        keptSizes.set(r.vintageId, sizes);
      }
    return {
      rows,
      view: {
        ...view,
        items: view.items.map((i) => {
          const reservation = kept.vintages.get(i.vintageId) ?? null;
          const sizes = keptSizes.get(i.vintageId);
          const counted = sizes ? [...sizes.values()].reduce((a, b) => a + b, 0) : 0;
          return {
            ...i,
            reserved:
              reservation && sizes && counted === reservation.count
                ? {
                    ...reservation,
                    formats: [...sizes]
                      .sort(([a], [b]) => b - a)
                      .map(([ml, count]) => ({ ml, count })),
                  }
                : reservation,
          };
        }),
      },
    };
  }
  async function household(): Promise<ActiveHousehold> {
    const h = await repo.getActiveHousehold(userId);
    if (!h) throw new DomainError("NOT_FOUND", "Create or join a household first.");
    return h;
  }

  return {
    /** Wines the household can choose from when adding a bottle. */
    async wines(): Promise<WineSummary[]> {
      return repo.listWines((await household()).id);
    },

    /** Adds a wine, or returns the one that is already there under the same (accent-insensitive) name. */
    /**
     * A wine typed by hand. An existing wine with exactly this identity is used rather than a duplicate: the
     * household's own first (never silently swapped for another), else the one catalogue wine it names. Anything
     * less certain (a similar name, two candidates, a different colour or country) makes a private wine as before.
     */
    async createWine(input: CreateWine): Promise<WineSummary> {
      noteOpenChecks("create", input);
      // R-27: a wine started from an external record keeps where its data came from (the household's own wine
      // only; the database refuses a catalogue wine and a source that may not be shown). Best effort: the wine is the
      // person's either way, and a failing or missing step never stops them adding it.
      // Only a wine this very call created was filled in from the record: one that was already there keeps its own
      // story (review of 004C). `created` never leaves the service.
      const remember = async (
        householdId: string,
        made: WineSummary & { created?: boolean },
        recordId?: string,
      ): Promise<WineSummary> => {
        const { created, ...wine } = made;
        if (recordId && created && !wine.catalog)
          await repo.recordWineOrigin(householdId, wine.id, recordId).catch(() => null);
        return wine;
      };
      // The grapes go with the wine, never before it: a wine that has some keeps them, a shared one is not ours to
      // fill in, and when it fails the wine is there all the same (its grapes can be added on its page).
      const withGrapes = async (wine: WineSummary): Promise<WineSummary> => {
        if (input.grapes?.length && !wine.catalog)
          try {
            const { ids, missing } = await repo.findGrapes(input.grapes);
            // known to this version and not in the database (a list that is behind): how many, never which
            if (missing.length > 0)
              logError("wine_grapes_unknown", null, {
                asked: input.grapes.length,
                missing: missing.length,
              });
            await repo.fillWineGrapes(wine.id, ids);
          } catch (error) {
            logError("wine_grapes_not_kept", error);
          }
        return wine;
      };
      const { id } = await household();
      const same = await repo.findWinesByIdentity(id, input.producer, input.name, input.type);
      const existing = pickExistingWine(
        input,
        same.filter((w) => !w.catalog),
        same.filter((w) => w.catalog),
      );
      // a wine the household (or the catalogue) already had was not filled in from the record: no origin, so its
      // page never claims its details were taken from that source (review of 004C)
      if (existing) return withGrapes(existing);
      // The household already has this name from another country: the new wine must not land under that wine's
      // producer (it would be found again), so only a producer of the given country is reused, else a new one.
      const elsewhere = same.some(
        (w) => !w.catalog && countryConflict(input.countryCode, w.countryCode),
      );
      const producerId = await repo.findOrCreateProducer(
        id,
        input.producer,
        input.countryCode ?? null,
        elsewhere,
      );
      return withGrapes(
        await remember(
          id,
          await repo.findOrCreateWine(id, producerId, input),
          input.sourceRecordId,
        ),
      );
    },

    async storage(): Promise<StorageUnitView[]> {
      return (await repo.listStorage((await household()).id)).map(toStorageView);
    },

    async createStorage(input: CreateStorage): Promise<StorageUnitView> {
      return toStorageView(await repo.createStorage((await household()).id, input));
    },

    /** For the racks view and the 3D cellar: where every bottle sits. */
    /** Renames, re-kinds or resizes a place; the database refuses to shrink it past bottles still in it. */
    async updateStorage(id: string, patch: UpdateStorage): Promise<StorageUnitView> {
      const { id: householdId } = await household();
      const updated = await repo.updateStorage(householdId, id, patch);
      if (!updated) throw new DomainError("NOT_FOUND", "We couldn't find that place.");
      return toStorageView(updated);
    },

    /**
     * Renames a place only while it is the version the caller saw (sprint 3: the Rack Builder sends the revision
     * its draft started from). Atomic: one UPDATE conditioned on the revision. Refused with 409 when the place has
     * changed since; nothing is overwritten. Answers the place and its new revision.
     */
    async renameStorageIfCurrent(
      id: string,
      label: string,
      expectedRevision: string,
    ): Promise<StorageUnitView & { revision: string }> {
      const { id: householdId } = await household();
      const done = await repo.renameIfCurrent(householdId, id, label, expectedRevision);
      if (done === null) throw new DomainError("NOT_FOUND", "We couldn't find that place.");
      if (done === "stale") throw new DomainError("CONFLICT", STALE_LAYOUT_MESSAGE);
      return { ...toStorageView(done.row), revision: done.revision };
    },

    /** Deletes an empty place. Only the household's owner may; a place with bottles in it stays. */
    async deleteStorage(id: string): Promise<void> {
      const { id: householdId } = await household();
      const unit = await repo.getStorage(householdId, id);
      if (!unit) throw new DomainError("NOT_FOUND", "We couldn't find that place.");
      if (unit.used > 0)
        throw new DomainError("CONFLICT", "There are still bottles in it. Move them out first.");
      if (!(await repo.deleteStorage(householdId, id)))
        throw new DomainError("FORBIDDEN", "Only the household's owner can delete a place.");
    },

    /** The wines in the cellar as the drinking reminders see them. */
    async noticeWines(): Promise<NoticeWine[]> {
      const { id } = await household();
      return toNoticeWines(await inventoryRows(id), now());
    },

    async racks(): Promise<RackView> {
      const { id } = await household();
      const [units, rows] = await Promise.all([repo.listStorage(id), inventoryRows(id)]);
      return buildRacks(units.map(toStorageView), rows);
    },

    /** "What shall we drink tonight?": up to three bottles from this cellar, each with why. */
    async tonight(
      request: TonightRequest,
      taste: TasteContext | null = null,
    ): Promise<TonightView> {
      const { id } = await household();
      const [rows, favorites, scores] = await Promise.all([
        inventoryRows(id),
        repo.listFavoriteWineIds(userId),
        repo.listScores(id),
      ]);
      const view = buildTonight(rows, new Set(favorites), scores, request, now(), taste);
      const kept = await reserved();
      return {
        ...view,
        picks: view.picks.map((pick) => {
          const reservation = kept.vintages.get(pick.vintageId) ?? null;
          if (!reservation || !kept.bottles.has(pick.bottleId))
            return { ...pick, reserved: reservation };
          // The easiest bottle is the one being kept: offer another bottle of the same wine, if there is one.
          const free = rows.find(
            (r) => r.vintageId === pick.vintageId && !kept.bottles.has(r.bottleId),
          );
          if (!free) return { ...pick, reserved: reservation };
          return {
            ...pick,
            bottleId: free.bottleId,
            place:
              free.locationLabel && free.row !== null && free.col !== null
                ? { label: free.locationLabel, row: free.row, col: free.col }
                : null,
            reserved: reservation,
          };
        }),
      };
    },

    /** Home: the cellar at a glance. */
    async home(): Promise<HomeView> {
      const { id, currency } = await household();
      const [rows, units, opened, favorites, scores, myScores] = await Promise.all([
        inventoryRows(id),
        repo.listStorage(id),
        repo.listRecentlyOpened(id, 5),
        repo.listFavoriteWineIds(userId),
        repo.listScores(id),
        repo.listMyJournalScores(id, userId),
      ]);
      const mine = new Map(
        (
          await repo.listMyTastingScores(
            userId,
            opened.map((o) => o.bottleId),
          )
        ).map((t) => [t.bottleId, t.score]),
      );
      const entries: OpenedEntry[] = opened.map((o) => ({
        ...o,
        myScore: mine.get(o.bottleId) ?? null,
        rated: mine.has(o.bottleId),
      }));
      return {
        ...buildHome(
          rows,
          units.map(toStorageView),
          entries,
          new Set(favorites),
          new Date(),
          scores,
          currency,
        ),
        myRatings: myRatingSummary(myScores),
      };
    },

    /** Folds a duplicate wine into the right one. The duplicate has to be one the household entered itself. */
    async mergeWine(sourceWineId: string, input: MergeWine): Promise<MergeWineResult> {
      await household();
      if (sourceWineId === input.intoWineId)
        throw new DomainError("VALIDATION", "Pick a different wine to merge with.");
      const [source, target] = await Promise.all([
        repo.getWine(sourceWineId),
        repo.getWine(input.intoWineId),
      ]);
      if (!source || !target) throw new DomainError("NOT_FOUND", "We couldn't find that wine.");
      const moved = await repo.mergeWines(sourceWineId, input.intoWineId);
      const vintageId = await vintageOf(target, input.year);
      return { moved, wineId: input.intoWineId, vintageId };
    },

    /** What merging these two would take away for good, so that the screen can say it first. Changes nothing. */
    async mergeLosses(sourceWineId: string, intoWineId: string): Promise<MergeLosses> {
      await household();
      const losses = await repo.mergeLosses(sourceWineId, intoWineId);
      if (!losses) throw new DomainError("NOT_FOUND", "We couldn't find that wine.");
      return losses;
    },

    /** Bottles that have left the cellar, with a way back. */
    async history(): Promise<HistoryView> {
      const { id } = await household();
      const gone = await repo.listGone(id, 500);
      const mine = new Map(
        (
          await repo.listMyTastingScores(
            userId,
            gone.map((g) => g.bottleId),
          )
        ).map((t) => [t.bottleId, t.score]),
      );
      return {
        items: gone
          .map((g) => ({
            bottleId: g.bottleId,
            vintageId: g.vintageId,
            producer: g.producer,
            wineName: g.wineName,
            type: g.type,
            year: g.year,
            status: g.status,
            at: g.at,
            myScore: mine.get(g.bottleId) ?? null,
          }))
          .sort((a, b) => b.at.localeCompare(a.at)),
      };
    },

    /** What is in the cellar, one item per vintage: what Insights and the Sommelier read. */
    async inventory(): Promise<CellarView> {
      return (await readInventory((await household()).id)).view;
    },

    /**
     * The cellar's own list (the web's cellar and the app's): the inventory, with what a search also looks in (grapes
     * and the household's notes) and what each item is worth. Kept apart from `inventory`, which the Sommelier reads:
     * a note never travels to the AI this way.
     */
    async browse(): Promise<CellarView> {
      const { id, currency } = await household();
      // Neither may cost the list: without them it is searched by less, or says no worth. A failure is written down
      // as an event and a code, never with a note or a wine in it (log.ts).
      const failed = (event: string) => (e: unknown) => {
        logError(event, e);
        return undefined;
      };
      const known$ = profiles
        ? profiles(id).catch(failed("cellar_list_profiles_failed"))
        : undefined;
      const [{ view, rows }, known] = await Promise.all([
        readInventory(
          id,
          Promise.resolve(known$).then(
            (k) => new Map(k?.windows.map((w) => [w.vintageId, { from: w.from, until: w.until }])),
          ),
        ),
        known$,
      ]);
      const named = new Map(known?.grapes.map((g) => [g.vintageId, g.grapes]));
      const found = await foundBy?.(
        id,
        view.items.map((i) => ({
          vintageId: i.vintageId,
          wineId: i.wineId,
          profileGrapes: named.get(i.vintageId) ?? [],
        })),
      ).catch(failed("cellar_list_search_words_failed"));
      const bottles = new Map<string, InventoryRow[]>();
      for (const r of rows) {
        const same = bottles.get(r.vintageId);
        if (same) same.push(r);
        else bottles.set(r.vintageId, [r]);
      }
      const valueOf = new Map(known?.values.map((v) => [v.vintageId, v]));
      return {
        ...view,
        currency,
        ...(found && Object.keys(found.grapeNames).length > 0
          ? { grapeNames: found.grapeNames }
          : {}),
        ...(found?.notesCut ? { notesCut: true } : {}),
        items: view.items.map((i) => {
          const words = found?.wines.get(i.vintageId);
          return {
            ...i,
            ...(words?.grapes.length ? { grapes: words.grapes } : {}),
            ...(words?.notes.length ? { notes: words.notes } : {}),
            // Read, and perhaps nothing is known; not read, and nothing is said.
            ...(known !== undefined
              ? {
                  worth: worthOf(
                    bottles.get(i.vintageId) ?? [],
                    valueOf.get(i.vintageId),
                    currency,
                  ),
                }
              : {}),
          };
        }),
      };
    },

    /**
     * My tasting journal: the signed-in person's own tastings in the active household, newest first (at most
     * JOURNAL_LIMIT), and a summary over all of them. Never another member's, never another household's.
     */
    async journal(): Promise<JournalView> {
      const { id: householdId } = await household();
      const [rows, scores] = await Promise.all([
        repo.listMyJournal(householdId, userId, JOURNAL_LIMIT),
        repo.listMyJournalScores(householdId, userId),
      ]);
      if (rows === null)
        return { ready: false, entries: [], truncated: false, summary: summarizeJournal([]) };
      return {
        ready: true,
        entries: rows.slice(0, JOURNAL_LIMIT),
        truncated: rows.length > JOURNAL_LIMIT,
        summary: summarizeJournal(scores),
      };
    },

    /**
     * "How was it?": the signed-in person's stars, words and note for a bottle that has been opened.
     * Saving again replaces what they said before.
     */
    async saveTasting(bottleId: string, input: SaveTasting): Promise<TastingView> {
      const { id: householdId } = await household();
      const bottle = await repo.getBottle(householdId, bottleId);
      if (!bottle) throw new DomainError("NOT_FOUND", "We couldn't find that bottle.");
      if (bottle.status !== "opened")
        throw new DomainError("CONFLICT", "Open the bottle first, then tell us how it was.");
      const vintageId = await repo.getBottleVintage(householdId, bottleId);
      if (!vintageId) throw new DomainError("NOT_FOUND", "We couldn't find that bottle.");
      const patch = { score: input.score, descriptors: input.descriptors, note: input.note };
      const existing = await repo.getMyTasting(userId, bottleId);
      let saved: TastingRow | null;
      if (existing) saved = await repo.updateTasting(existing.id, patch);
      else {
        try {
          saved = await repo.insertTasting({ householdId, vintageId, bottleId, ...patch });
        } catch (e) {
          // Two taps at once: the other one won, so this one becomes the edit.
          if (!isDomainError(e) || e.code !== "CONFLICT") throw e;
          const again = await repo.getMyTasting(userId, bottleId);
          saved = again ? await repo.updateTasting(again.id, patch) : null;
        }
      }
      if (!saved) throw new DomainError("NOT_FOUND", "We couldn't save that.");
      return toTastingView(saved, userId);
    },

    /**
     * Take back what you said about a bottle. With `only`, just that answer as it was then (an Undo of the rating an
     * open saved): one changed since, or given again, stays, and `deleted` is false.
     */
    async deleteTasting(
      bottleId: string,
      only?: { id: string; updatedAt: string },
    ): Promise<{ deleted: boolean }> {
      await household();
      return { deleted: await repo.deleteMyTasting(userId, bottleId, only) };
    },

    /** Star or un-star a wine for the signed-in person only. */
    async setFavorite(
      wineId: string,
      favorite: boolean,
    ): Promise<{ wineId: string; favorite: boolean }> {
      await household();
      if (!(await repo.getWine(wineId)))
        throw new DomainError("NOT_FOUND", "We couldn't find that wine.");
      await repo.setFavorite(userId, wineId, favorite);
      return { wineId, favorite };
    },

    /**
     * One vintage with every bottle: where each is, what they cost, what has been opened (the latest 12). `rate`
     * names an opened bottle to talk about (a link from the journal): it is included even when it is older than
     * those 12, with the person's own tasting of it, so the rating sheet edits it rather than adding another.
     */
    async vintage(
      vintageId: string,
      options: { rate?: string | undefined } = {},
    ): Promise<VintageDetail> {
      const { id: householdId, currency } = await household();
      const [rows, favorites, tastings, backImage] = await Promise.all([
        repo.getVintage(householdId, vintageId),
        repo.listFavoriteWineIds(userId),
        repo.listTastings(householdId, vintageId),
        repo.latestImageRef(householdId, vintageId, "back"),
      ]);
      // A vintage you never owned a bottle of is not yours to look at, even if it is in the shared catalogue.
      if (!rows || rows.bottles.length === 0) throw new DomainError("NOT_FOUND");
      const art = (await artFor([rows.wine.id])).get(rows.wine.id) ?? null;
      const asked = options.rate
        ? rows.bottles.find((b) => b.id === options.rate && b.status === "opened")
        : undefined;
      if (asked && !tastings.some((t) => t.bottleId === asked.id && t.userId === userId)) {
        const own = await repo.getMyTasting(userId, asked.id);
        if (own && own.vintageId === rows.vintageId) tastings.push(own);
      }
      return toVintageDetail({
        rows,
        tastings,
        backImage,
        art,
        favorite: favorites.includes(rows.wine.id),
        aiWindow: (await windows()).get(rows.vintageId) ?? null,
        currency,
        userId,
        now: now(),
        asked,
        producersCorrectable:
          !rows.shared && producers !== undefined && (await producers.available()),
      });
    },

    /**
     * Open, move, restore or remove ONE physical bottle. Each action says what it expects the bottle's
     * state to be, so two people tapping at once cannot open the same bottle twice.
     */
    async bottleAction(bottleId: string, action: BottleAction): Promise<BottleActionResult> {
      const { id: householdId } = await household();
      const before = await repo.getBottle(householdId, bottleId);
      if (!before) throw new DomainError("NOT_FOUND", "We couldn't find that bottle.");
      const previous = { locationId: before.locationId, row: before.row, col: before.col };
      const result = (bottle: typeof before | null, conflict: string): BottleActionResult => {
        if (!bottle) throw new DomainError("CONFLICT", conflict);
        return { bottle, previous };
      };

      switch (action.action) {
        case "open":
          return result(
            await repo.updateBottle(householdId, bottleId, { status: "opened" }, ["in_cellar"]),
            "That bottle has already been opened.",
          );

        case "remove":
          return result(
            await repo.updateBottle(
              householdId,
              bottleId,
              { status: action.reason === "gifted" ? "gifted" : "removed" },
              ["in_cellar"],
            ),
            "That bottle is no longer in the cellar.",
          );

        case "move": {
          if (before.status !== "in_cellar")
            throw new DomainError("CONFLICT", "That bottle is no longer in the cellar.");
          const { locationId, row, col } = action.to;
          if (locationId === before.locationId && row === before.row && col === before.col)
            return { bottle: before, previous };
          // Seen without a place, but someone gave it one meanwhile: it is not taken out of there unasked.
          const fromUnplaced = action.from === "unplaced";
          const moved = "That bottle was moved by someone else. Nothing was changed.";
          if (fromUnplaced && before.locationId !== null) throw new DomainError("CONFLICT", moved);
          if (locationId) {
            const unit = await repo.getStorage(householdId, locationId);
            if (!unit) throw new DomainError("NOT_FOUND", "We couldn't find that place.");
            if ((row ?? 0) > unit.rows || (col ?? 0) > unit.cols)
              throw new DomainError("VALIDATION", "That spot doesn't exist in this place.");
          }
          try {
            const bottle = await repo.updateBottle(
              householdId,
              bottleId,
              { locationId, row, col },
              ["in_cellar"],
              { unplaced: fromUnplaced },
            );
            if (bottle || !fromUnplaced)
              return result(bottle, "That bottle is no longer in the cellar.");
          } catch (error) {
            if (isDomainError(error) && error.code === "CONFLICT")
              throw new DomainError("CONFLICT", "That spot was just taken. Pick another.");
            throw error;
          }
          // Between the read above and the write it was moved, or it left the cellar. The same move sent twice at once
          // finds it on its spot already, which is what was asked.
          const now = await repo.getBottle(householdId, bottleId);
          if (now?.status !== "in_cellar")
            throw new DomainError("CONFLICT", "That bottle is no longer in the cellar.");
          if (now.locationId === locationId && now.row === row && now.col === col)
            return { bottle: now, previous };
          throw new DomainError("CONFLICT", moved);
        }

        case "swap": {
          // Both at once, in the database: see repository.swapBottles. Undo is the same call the other way round.
          if (action.with === bottleId)
            throw new DomainError("VALIDATION", "A bottle can't trade places with itself.");
          const outcome = await repo.swapBottles(
            householdId,
            { bottleId, ...action.expected.self },
            { bottleId: action.with, ...action.expected.other },
          );
          if (outcome === "not_found")
            throw new DomainError("NOT_FOUND", "We couldn't find that bottle.");
          if (outcome === "gone")
            throw new DomainError(
              "CONFLICT",
              "One of these bottles is no longer in the cellar or has no place. Nothing was changed.",
            );
          if (outcome === "stale")
            throw new DomainError(
              "CONFLICT",
              "One of these bottles was just moved by someone else. Nothing was changed.",
            );
          const swapped = await repo.getBottle(householdId, bottleId);
          if (!swapped) throw new DomainError("NOT_FOUND", "We couldn't find that bottle.");
          return { bottle: swapped, previous };
        }

        case "restore": {
          if (before.status === "in_cellar") return { bottle: before, previous }; // a second Undo is harmless
          const attempt = (to: {
            locationId: string | null;
            row: number | null;
            col: number | null;
          }) =>
            repo.updateBottle(
              householdId,
              bottleId,
              { status: "in_cellar", ...to, openedAt: null },
              ["opened", "removed", "gifted"],
            );
          const wanted = action.to;
          let restored;
          try {
            restored = await attempt(wanted);
          } catch (error) {
            // Its old spot was taken meanwhile: put it back anyway, just without a place.
            if (!(isDomainError(error) && error.code === "CONFLICT" && wanted.locationId))
              throw error;
            restored = await attempt({ locationId: null, row: null, col: null });
          }
          return result(restored, "That bottle can't be put back.");
        }

        case "setYear": {
          // Only this bottle moves, to that year of the same wine (found, or added the same safe way as when
          // adding bottles). Its siblings, tastings and the old vintage's profile stay where they are.
          if (before.status !== "in_cellar")
            throw new DomainError("CONFLICT", "That bottle is no longer in the cellar.");
          const fromVintage = await repo.getBottleVintage(householdId, bottleId);
          const current = fromVintage ? await repo.getVintage(householdId, fromVintage) : null;
          const wine = current ? await repo.getWine(current.wine.id) : null;
          if (!current || !wine)
            throw new DomainError("NOT_FOUND", "We couldn't find that bottle.");
          if (current.year === action.year)
            return { bottle: before, previous, vintageId: current.vintageId };
          const vintageId = await vintageOf(wine, action.year);
          const moved = await repo.updateBottle(householdId, bottleId, { vintageId }, [
            "in_cellar",
          ]);
          return { ...result(moved, "That bottle is no longer in the cellar."), vintageId };
        }
      }
    },

    /** Corrects a wine the household added itself (the shared catalogue is read-only). */
    async updateWine(wineId: string, patch: UpdateWine): Promise<WineSummary> {
      await household();
      const shared = () =>
        new DomainError(
          "FORBIDDEN",
          "That wine comes from the shared catalogue, so it can't be edited.",
        );
      const wine = await repo.getWine(wineId);
      if (!wine) throw new DomainError("NOT_FOUND");
      if (wine.catalog) throw shared();
      const { grapes = [], grapesRemoved = [], producer, producerWas, ...fields } = patch;
      // Every grape is looked up before anything is written: one that is not there refuses the whole edit, so a wine
      // never loses the grapes it has to a name that could not be saved.
      const [add, remove] = await Promise.all([
        repo.findGrapes(grapes),
        repo.findGrapes(grapesRemoved),
      ]);
      if (add.missing.length || remove.missing.length)
        throw new DomainError(
          "VALIDATION",
          "One of those grapes is not known here yet, so nothing was changed.",
        );
      // the producer first: it is what can be refused, and then nothing else is changed either
      const corrected =
        producer !== undefined &&
        (await correctProducer(wine, fields, producer, producerWas ?? ""));
      const changesFields = Object.values(fields).some((v) => v !== undefined);
      const saveTheRest = async (): Promise<WineSummary> => {
        const updated = changesFields ? await repo.updateWine(wineId, fields) : wine;
        if (!updated) throw shared();
        if (add.ids.length || remove.ids.length)
          await repo.changeWineGrapes(wineId, add.ids, remove.ids);
        return updated;
      };
      let updated: WineSummary;
      try {
        updated = await saveTheRest();
      } catch (error) {
        if (!corrected) throw error;
        // the correction stands, so the person is never told that nothing was saved
        logError("producer_corrected_rest_not_saved", error);
        throw onlyProducerSaved(error);
      }
      // read again for the producer; that this fails is not the correction failing
      if (corrected && producer !== undefined)
        updated = (await repo.getWine(wineId).catch(() => null)) ?? { ...updated, producer };
      if (changesFields || corrected)
        noteOpenChecks("edit", { ...updated, appellation: fields.appellation, grapes });
      return updated;
    },

    /** Price, date and shop for every bottle of a vintage that is still in the cellar. */
    async updatePurchase(vintageId: string, patch: UpdatePurchase): Promise<{ updated: number }> {
      const { id: householdId, currency } = await household();
      const rows = await repo.getVintage(householdId, vintageId);
      if (!rows || rows.bottles.length === 0) throw new DomainError("NOT_FOUND");
      const update: PurchasePatch = {};
      if (patch.priceCents !== undefined) {
        update.priceCents = patch.priceCents;
        update.currency = patch.priceCents === null ? null : currency;
      }
      if (patch.purchasedAt !== undefined) update.purchasedAt = patch.purchasedAt;
      if (patch.purchasedFrom !== undefined) update.purchasedFrom = patch.purchasedFrom;
      return { updated: await repo.updatePurchase(householdId, vintageId, update) };
    },

    /**
     * "3 bottles of this vintage, in the wine fridge" → three physical bottle records, placed in the
     * next free spots. If the place is too full for all of them, the rest are added unplaced (never lost).
     */
    /**
     * Moving house from the old Wijnkelder app. A dry run only reads the backup and says what would
     * happen; otherwise it is written, as this person, into their household.
     */
    async importWijnkelder(input: ImportRequest): Promise<ImportOutcome> {
      // Without a household (only possible for a dry run) there is no currency, and nothing it was brought into before.
      const active = input.dryRun ? await repo.getActiveHousehold(userId) : await household();
      const plan = planWithinLimits(input.backup, {
        scoreScale: input.scoreScale,
        currency: active?.currency,
        language: input.language,
      });
      const { report } = plan;
      const hash = importOnce && knownByItsFile(input.backup) ? backupHash(input.backup) : null;
      if (input.dryRun || !active) {
        const known = importOnce && active ? await importOnce.lookup(active.id, { hash }) : null;
        if (known)
          return {
            committed: false,
            report,
            written: null,
            once: { earlier: known.byFile, replayed: false },
          };
        const shown = importOnce && !active ? plan : withoutExtras(plan);
        return { committed: false, report: shown.report, written: null };
      }
      // Whatever writes anything goes through the claim; a backup with nothing in it has nothing to add twice.
      if (importOnce && writesAnything(plan)) {
        const key = input.idempotencyKey ?? randomUUID();
        const done = await runImportOnce(repo, importOnce, active, plan, {
          key,
          hash: hash ?? hashOfKey(key),
          seen: input.again ?? null,
        });
        if (done)
          return {
            committed: true,
            report,
            written: { ...done.import.counts, tastingsSkipped: false },
            once: { earlier: done.before, replayed: done.replayed },
            ...(done.ownCopies === null ? {} : { ownCopies: done.ownCopies }),
          };
      }
      const plain = withoutExtras(plan);
      const { written, ownCopies } = await runImport(repo, active, userId, plain);
      return { committed: true, report: plain.report, written, ownCopies };
    },

    /** What became of an import whose answer was lost, by the key it was sent with. Reads only. */
    async importStatus(key: string): Promise<ImportStatus> {
      const known = importOnce ? await importOnce.lookup((await household()).id, { key }) : null;
      if (!known) return { state: "unavailable", import: null };
      if (known.byKey) return { state: "done", import: known.byKey.import };
      return { state: known.running ? "running" : "unknown", import: null };
    },

    /** Gives every bottle of a vintage this label photo (replacing the one it had). */
    async attachPhoto(
      vintageId: string,
      imageId: string,
      side: ImageSide = "front",
      { onlyIfEmpty = false }: { onlyIfEmpty?: boolean } = {},
    ): Promise<{ vintageId: string; imageId: string; attached: boolean }> {
      const { id: householdId } = await household();
      if (!(await repo.getImageRef(householdId, imageId)))
        throw new DomainError("NOT_FOUND", "We couldn't find that photo.");
      // A back label taken while scanning never replaces one that is there: decided in one transaction, so two
      // members saving at once cannot both "find it empty". Replacing on purpose is the plain path below.
      if (side === "back" && onlyIfEmpty) {
        const outcome = await repo.attachBackIfEmpty(householdId, vintageId, imageId);
        if (outcome === "not_found") throw new DomainError("NOT_FOUND");
        return { vintageId, imageId, attached: outcome === "attached" };
      }
      if ((await repo.attachImage(householdId, vintageId, imageId, side)) === 0)
        throw new DomainError("NOT_FOUND");
      return { vintageId, imageId, attached: true };
    },

    /** Takes the label photo off a vintage (the photo itself is kept until its household is deleted). */
    async removePhoto(vintageId: string, side: ImageSide = "front"): Promise<void> {
      const { id: householdId } = await household();
      if ((await repo.attachImage(householdId, vintageId, null, side)) === 0)
        throw new DomainError("NOT_FOUND");
    },

    async addBottles(input: AddBottles): Promise<AddBottlesResult> {
      const { id: householdId, currency } = await household();

      // A request with a key is done once. A key is only kept once its bottles are in, so a key that is known means
      // "already added", whatever this request asks. It is looked up BEFORE anything else: before spots are worked
      // out (the spot the first try took is no longer free, and must not turn the retry into "that spot was just
      // taken") and before this request's own wine, place and photo are checked (they may have changed since).
      const once = addOnce && input.idempotencyKey ? { key: input.idempotencyKey } : null;
      const requestHash = once ? addRequestHash(input) : "";
      const prior = once && addOnce ? await addOnce.lookup(householdId, once.key) : null;
      // The retry asks for something else (another quantity, place, price…) after the first add went through and
      // its answer was lost: nothing is added, and the person is told what WAS added, from the bottles themselves.
      // Bottles that can no longer be read (deleted since) cannot say what they were: that is a conflict, never a
      // guess from this request, and nothing is written to answer it.
      if (prior && prior.hash !== requestHash) {
        const stored = await asAdded(householdId, prior.answer);
        if (stored) return stored;
        throw addedAndGone();
      }

      const wine = await repo.getWine(input.wineId);
      if (!wine) throw new DomainError("NOT_FOUND", "We couldn't find that wine.");

      const unit = input.locationId ? await repo.getStorage(householdId, input.locationId) : null;
      if (input.locationId && !unit)
        throw new DomainError("NOT_FOUND", "We couldn't find that place.");
      // An exact spot for the first bottle: it must be in this place (and, below, still free).
      const first = unit && input.slot ? input.slot : null;
      if (first && unit && (first.row > unit.rows || first.col > unit.cols))
        throw new DomainError("VALIDATION", "That spot doesn't exist in this place.");

      // The same request again: its first answer, with the vintage its first try found or wrote, READ ONLY (a repeat
      // never writes a vintage; one that is not there any more is a conflict, as above).
      // A REPEAT ANSWERS WHAT WAS ADDED THEN, NOT WHAT IS IN THE CELLAR NOW: bottles removed since are not added
      // again (the person took them out), and their ids are still the answer.
      const replayOf = async (answer: BottleAddAnswer): Promise<AddBottlesResult> => {
        const vintageId = await repo.findVintage(wine.id, input.year);
        if (!vintageId) throw addedAndGone();
        return {
          wine,
          vintageId,
          year: input.year,
          bottleIds: answer.bottleIds,
          placed: answer.placed,
          unplaced: answer.unplaced,
          placeLabel: unit?.label ?? null,
          ...(first ? { firstSlot: answer.firstSlot } : {}),
          replayed: true,
        };
      };
      if (prior) return replayOf(prior.answer);
      /** The key turned out to be used after all (the other request with it finished while this one was busy). */
      const repeatOf = async (earlier: {
        hash: string;
        answer: BottleAddAnswer;
      }): Promise<AddBottlesResult> => {
        if (earlier.hash === requestHash) return replayOf(earlier.answer);
        const stored = await asAdded(householdId, earlier.answer);
        if (stored) return stored;
        throw addedAndGone();
      };

      // The vintage is found, or written (a catalogue wine's year the catalogue does not list yet), only by a new add,
      // and only after all that it is checked for: a request refused for its photo or for a taken spot leaves no year
      // behind. (A spot taken in the instant between that check and the insert is the exception: the year of a valid
      // request stays.)
      let resolved: string | null = null;
      const vintage = async () => (resolved ??= await vintageOf(wine, input.year));

      // A photo given now is used; otherwise a new bottle shares the photo of its siblings.
      if (input.imageId && !(await repo.getImageRef(householdId, input.imageId)))
        throw new DomainError("NOT_FOUND", "We couldn't find that photo.");

      for (let attempt = 1; ; attempt++) {
        const slots = unit
          ? slotsFor(
              { rows: unit.rows, cols: unit.cols },
              await repo.occupiedSlots(unit.id),
              input.quantity,
              first,
            )
          : [];
        // The spot asked for is taken (perhaps a moment ago): say so, never put the bottle somewhere else.
        if (slots === null) {
          // Unless it was taken BY THIS VERY ADD: the same key sent twice at once (a double tap, a retry that
          // crossed its first try), and the other request put its bottle there after this one looked the key up.
          // That is "already added", with the first answer, exactly as when the key is found at the start.
          const mine = once && addOnce ? await addOnce.lookup(householdId, once.key) : null;
          if (mine) return repeatOf(mine);
          throw new DomainError("CONFLICT", "That spot was just taken. Pick another.");
        }
        const vintageId = await vintage();
        const frontImageId = input.imageId ?? (await repo.latestImageId(householdId, vintageId));
        const rows: NewBottle[] = Array.from({ length: input.quantity }, (_, i) => {
          const slot = slots[i];
          return {
            vintageId,
            formatMl: input.formatMl,
            locationId: unit && slot ? unit.id : null,
            row: slot?.row ?? null,
            col: slot?.col ?? null,
            priceCents: input.priceCents,
            currency: input.priceCents === null ? null : currency,
            purchasedAt: input.purchasedAt,
            purchasedFrom: input.purchasedFrom ?? null,
            frontImageId,
          };
        });
        try {
          let bottleIds: string[] | null = null;
          if (once && addOnce) {
            const outcome = await addOnce.insert(householdId, once.key, requestHash, rows, {
              placed: slots.length,
              unplaced: input.quantity - slots.length,
              firstSlot: first ? (slots[0] ?? null) : null,
            });
            // The same key arrived twice at once and the other request won: its answer, and none of what follows
            // (the learning steps below ran with the request that added the bottles).
            if (outcome?.status === "replayed" || outcome?.status === "mismatch")
              return repeatOf({
                hash: outcome.status === "replayed" ? requestHash : "",
                answer: outcome.answer,
              });
            // null: the database step is not taken yet, so the key cannot be kept; add the plain way.
            bottleIds = outcome?.answer.bottleIds ?? null;
          }
          bottleIds ??= await repo.insertBottles(householdId, rows);
          // The person confirmed this wine by adding it: catalogue learning may count it (the database decides
          // whether it is switched on and allowed). It never costs an AI call, and never stops the bottles.
          // First what they did with a scan's proposal (kept, corrected, another wine), then the confirmation itself.
          if (input.imageId)
            await repo.recordScanOutcome(wine.id, input.year, input.imageId).catch(() => null);
          if (!wine.catalog)
            await repo
              .recordCatalogConfirmation(wine.id, input.year, input.imageId ?? null)
              .catch(() => null);
          return {
            wine,
            vintageId,
            year: input.year,
            bottleIds,
            placed: slots.length,
            unplaced: input.quantity - slots.length,
            placeLabel: unit?.label ?? null,
            ...(first ? { firstSlot: slots[0] ?? null } : {}),
          };
        } catch (error) {
          // Someone filled the same spot a moment ago: look again and take the next free ones.
          if (
            isDomainError(error) &&
            error.code === "CONFLICT" &&
            unit &&
            attempt < PLACEMENT_ATTEMPTS
          )
            continue;
          throw error;
        }
      }
    },
  };
}

/**
 * What an "add" asks for, as one fixed string hashed (SHA-256): kept with its idempotency key so the same key can
 * only ever answer the same request. Only the hash is stored, never the fields.
 */
export function addRequestHash(input: AddBottles): string {
  const asked = [
    input.wineId,
    input.year,
    input.quantity,
    input.locationId,
    input.slot ? [input.slot.row, input.slot.col] : null,
    input.priceCents,
    input.purchasedAt,
    input.purchasedFrom ?? null,
    input.formatMl,
    input.imageId ?? null,
  ];
  return createHash("sha256").update(JSON.stringify(asked)).digest("hex");
}

export type CellarService = ReturnType<typeof createCellarService>;
