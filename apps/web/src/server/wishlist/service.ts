import "server-only";
import {
  DomainError,
  languageOfProfile,
  nearestVintage,
  newestVintageFirst,
  profileLanguage,
  reusableInsight,
  type AddWish,
  type BottleArtRef,
  type Locale,
  type ProfileLanguage,
  type UpdateWish,
  type WishCardView,
  type WishlistItem,
  type WishlistView,
} from "@cellr/domain";
import type { createVintagePages } from "@/server/cellar/pages";
import { toTastingView } from "@/server/cellar/service";
import type { ActiveHousehold } from "@/server/cellar/types";
import type { InsightPages } from "@/server/insights/pages";
import { textIn } from "@/server/insights/texts";
import type { WishlistRepository, WishRow } from "./types";

/**
 * What a wish's full card is put together from: reads only, as the person. There is no AI here, no budget and nothing
 * that writes, so opening a card can never look anything up or cost anything.
 */
export interface WishCardReads {
  vintages: ReturnType<typeof createVintagePages>;
  insights: Pick<InsightPages, "insights" | "texts">;
  /** The profiles CELLR shares of this wine, in one language, as they are stored: checked again before use. */
  sharedProfiles: (
    wineId: string,
    language: ProfileLanguage,
  ) => Promise<ReadonlyArray<{ year: number | null; output: unknown; generatedAt: string }>>;
  /** The library's published bottle pictures by wine. Failing = none, as on a wine's own page. */
  bottleArt: (wineIds: string[]) => Promise<ReadonlyMap<string, BottleArtRef>>;
  locale: () => Promise<string>;
}

export interface WishlistDeps {
  userId: string;
  repo: WishlistRepository;
  household: () => Promise<ActiveHousehold>;
  /** Whether a wine can be seen by this household (its own, or the shared catalogue). */
  wineExists: (wineId: string) => Promise<boolean>;
  /** How many bottles of each wine are in the cellar now. */
  bottlesByWine: (householdId: string) => Promise<ReadonlyMap<string, number>>;
  /** The names of people, as far as the person may see them. */
  names: (userIds: string[]) => Promise<ReadonlyMap<string, string | null>>;
  card: WishCardReads;
}

/** A card shows this many tastings, the newest. */
export const WISH_CARD_TASTINGS = 20;

export function createWishlistService({
  userId,
  repo,
  household,
  wineExists,
  bottlesByWine,
  names,
  card,
}: WishlistDeps) {
  /** The wishes as the person sees them: how many are in the cellar already, and who added each. */
  const toItems = async (
    rows: readonly WishRow[],
    counts: ReadonlyMap<string, number>,
  ): Promise<WishlistItem[]> => {
    const others = [...new Set(rows.flatMap((r) => (r.addedById ? [r.addedById] : [])))].filter(
      (id) => id !== userId,
    );
    const known = others.length > 0 ? await names(others) : new Map<string, string | null>();
    return rows.map(({ addedById, ...row }) => ({
      ...row,
      inCellar: counts.get(row.wineId) ?? 0,
      addedBy:
        addedById === null
          ? null
          : { mine: addedById === userId, name: known.get(addedById) ?? null },
    }));
  };
  const toItem = async (householdId: string, row: WishRow): Promise<WishlistItem> =>
    (await toItems([row], await bottlesByWine(householdId)))[0]!;

  return {
    async list(): Promise<WishlistView> {
      const { id, currency } = await household();
      const rows = await repo.list(id);
      if (rows === null) return { items: [], currency, ready: false };
      return { items: await toItems(rows, await bottlesByWine(id)), currency, ready: true };
    },

    /**
     * One wish with everything known about its wine (`WishCardView`). A wish of another household is not found, exactly
     * as one that does not exist: which of the two it is, is never said.
     */
    async card(wishId: string): Promise<WishCardView> {
      const { id: householdId, currency } = await household();
      const row = await repo.get(householdId, wishId);
      if (!row) throw new DomainError("NOT_FOUND");
      const wine = await repo.wine(row.wineId);
      const years = new Map((wine?.vintages ?? []).map((v) => [v.id, v.year]));
      const ids = [...years.keys()];
      const mine = profileLanguage(await card.locale());
      const [pages, tastings, own, texts, shared, art] = await Promise.all([
        ids.length > 0 ? card.vintages.vintages(householdId, ids) : null,
        ids.length > 0 ? card.vintages.tastings(householdId, ids) : null,
        ids.length > 0 ? card.insights.insights(householdId, ids) : null,
        // not there yet (0101), or not to be read just now: the card opens with what the household keeps, as a wine's page
        ids.length > 0 ? card.insights.texts(householdId, ids).catch(() => null) : null,
        card.sharedProfiles(row.wineId, mine),
        card.bottleArt([row.wineId]).catch(() => new Map<string, BottleArtRef>()),
      ]);

      const vintages = [...(pages?.values() ?? [])]
        .map(({ vintageId, year, bottles }) => ({
          vintageId,
          year,
          count: bottles.filter((b) => b.status === "in_cellar").length,
        }))
        .filter((v) => v.count > 0)
        .sort(newestVintageFirst);
      const inCellar = vintages.reduce((sum, v) => sum + v.count, 0);
      const pictured = [...(pages?.values() ?? [])].filter((v) => v.image !== null);
      // As on a wine's own page (docs/LANGUAGE.md): the household's own profile in the person's language, or in one that is
      // not clear; then the shared one in theirs; then the household's own in another. `nearestVintage` keeps this order
      // within a year.
      const owned = [...(own ?? [])].flatMap(([vintageId, { output, generatedAt }]) => {
        if (!output || !generatedAt) return [];
        const year = years.get(vintageId) ?? null;
        const language = languageOfProfile(output);
        const text = language === mine ? null : textIn(texts?.get(vintageId) ?? [], mine);
        return text
          ? [
              {
                year,
                output: { ...text.output, value: output.value },
                generatedAt: text.generatedAt,
                language: mine,
              },
            ]
          : [{ year, output, generatedAt, language }];
      });
      const foreign = (p: { language: Locale | null }) =>
        p.language !== null && p.language !== mine;
      const profiles = [
        ...owned.filter((p) => !foreign(p)),
        ...shared.flatMap(({ year, output: stored, generatedAt }) => {
          const output = reusableInsight(stored, { year, countryCode: wine?.countryCode ?? null });
          return output ? [{ year, output, generatedAt, language: mine }] : [];
        }),
        ...owned.filter(foreign),
      ];
      const [wish] = await toItems([row], new Map([[row.wineId, inCellar]]));
      return {
        wish: wish!,
        wine: { appellation: wine?.appellation ?? null, grapes: wine?.grapes ?? [] },
        image: nearestVintage(row.year, pictured)?.image ?? null,
        art: art.get(row.wineId) ?? null,
        currency,
        vintages,
        tastings: [...(tastings?.values() ?? [])]
          .flat()
          .sort((a, b) => b.tastedAt.localeCompare(a.tastedAt))
          .slice(0, WISH_CARD_TASTINGS)
          .map((t) => ({ ...toTastingView(t, userId), year: years.get(t.vintageId) ?? null })),
        profile: nearestVintage(row.year, profiles) ?? null,
      };
    },

    async add(input: AddWish): Promise<WishlistItem> {
      const { id } = await household();
      if (!(await wineExists(input.wineId)))
        throw new DomainError("NOT_FOUND", "We couldn't find that wine.");
      return toItem(id, await repo.insert(id, input));
    },

    async update(wishId: string, patch: UpdateWish): Promise<WishlistItem> {
      const { id } = await household();
      const row = await repo.update(id, wishId, patch);
      if (!row) throw new DomainError("NOT_FOUND");
      return toItem(id, row);
    },

    async remove(wishId: string): Promise<void> {
      const { id } = await household();
      if (!(await repo.remove(id, wishId))) throw new DomainError("NOT_FOUND");
    },
  };
}

export type WishlistService = ReturnType<typeof createWishlistService>;
