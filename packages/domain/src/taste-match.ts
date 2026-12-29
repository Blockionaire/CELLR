/**
 * WHAT SUITS MY TASTE: a wine set beside the favourites of my own taste profile (taste.ts), with the reason. Only from
 * stars I gave; no AI, and nothing is guessed: without a favourite that fits there is no answer. Pure.
 */
import { normalizeText, type CellarItem, type WineType } from "./cellar";
import type { Favourite, TasteProfileView } from "./taste";

export type FavouriteKind = "producer" | "region" | "grape" | "style";

/** A wine as far as a favourite can be about it. */
export interface TasteWine {
  type: WineType;
  producer: string;
  region: string | null;
  grapes?: readonly string[] | undefined;
}

export interface TasteReason {
  kind: Exclude<FavouriteKind, "style">;
  /** The producer, region or grape I rate highly, as the profile spells it. */
  key: string;
  /** Different wines of this kind (red, white…) behind it, and their mean in stars. */
  wines: number;
  average: number;
}

/** Whether a favourite is about this wine. */
export function isAbout(kind: FavouriteKind, key: string, wine: TasteWine): boolean {
  const same = (value: string | null) =>
    value !== null && normalizeText(value) === normalizeText(key);
  if (kind === "style") return wine.type === key;
  if (kind === "producer") return same(wine.producer);
  if (kind === "region") return same(wine.region);
  return (wine.grapes ?? []).some(same);
}

/**
 * Why a wine suits my taste, or null. Read from my favourites among wines of the same kind only: three great red
 * Burgundies say nothing about a white one. The kind by itself ("you like red") is no reason: it would hold for half of
 * the shop. Nor does a wine suit me that I rated low myself, or whose producer I did, however much I like its region.
 * The favourite I rate highest is the reason that is given.
 */
export function suitsTaste(
  view: Pick<TasteProfileView, "byType" | "ratedLow">,
  wine: TasteWine & { wineId: string },
): TasteReason | null {
  const section = view.byType[wine.type];
  const low = view.ratedLow;
  if (!section || low?.wines.includes(wine.wineId)) return null;
  if (low?.producers[wine.type]?.some((name) => isAbout("producer", name, wine))) return null;
  const of = (kind: TasteReason["kind"], list: readonly Favourite[] = []) =>
    list
      .filter((f) => isAbout(kind, f.key, wine))
      .map(({ key, wines, average }) => ({ kind, key, wines, average }));
  const reasons = [
    ...of("producer", section.favouriteProducers),
    ...of("region", section.favouriteRegions),
    ...of("grape", section.favouriteGrapes),
  ];
  return reasons.sort((a, b) => b.average - a.average || b.wines - a.wines)[0] ?? null;
}

export interface SuitedItem {
  item: CellarItem;
  reason: TasteReason;
}

/**
 * The bottles in the cellar that suit my taste. What can be opened now comes before what should wait, then the highest
 * favourite, then the most pressing one. At most two for one reason, so that one loved region does not fill the list.
 */
export function cellarForTaste(
  view: Pick<TasteProfileView, "byType" | "ratedLow">,
  items: readonly CellarItem[],
  limit = 5,
): SuitedItem[] {
  const waits = ({ item }: SuitedItem) => (item.drink.phase === "young" ? 1 : 0);
  const suited = items
    .flatMap((item): SuitedItem[] => {
      const reason = item.count > 0 ? suitsTaste(view, item) : null;
      return reason ? [{ item, reason }] : [];
    })
    .sort(
      (a, b) =>
        waits(a) - waits(b) ||
        b.reason.average - a.reason.average ||
        a.item.drink.urgency - b.item.drink.urgency ||
        a.item.vintageId.localeCompare(b.item.vintageId),
    );
  const given = new Map<string, number>();
  return suited
    .filter(({ reason }) => {
      const key = `${reason.kind}:${reason.key}`;
      const n = (given.get(key) ?? 0) + 1;
      given.set(key, n);
      return n <= 2;
    })
    .slice(0, limit);
}
