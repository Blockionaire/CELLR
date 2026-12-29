import "server-only";
import {
  CELLAR_PAGES_MAX,
  CELLAR_PAGES_MAX_BYTES,
  profileLanguage,
  utf8Bytes,
  type BottleArtRef,
  type CellarPage,
  type CellarPages,
  type ImageRef,
  type VintageInsightView,
} from "@cellr/domain";
import { z } from "zod";
import type { Db } from "@/server/db/clients";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import { allRows } from "@/server/db/paging";
import type { InsightPages } from "@/server/insights/pages";
import type { toInsightView } from "@/server/insights/service";
import { textIn, withText } from "@/server/insights/texts";
import {
  BOTTLE_COLUMNS,
  IMAGE_REF_COLUMNS,
  TASTING_COLUMNS,
  toBottle,
  toImageRef,
  toTasting,
  toVintage,
  VINTAGE_BOTTLES,
  VINTAGE_COLUMNS,
  VINTAGE_TASTINGS,
} from "./repository";
import { toVintageDetail } from "./service";
import type { ActiveHousehold, BottleRow, TastingRow, VintageRows } from "./types";

/**
 * THE PAGES OF MANY WINES IN ONE ANSWER (`GET /cellar/pages`): what the iPhone app keeps of the cellar for when there
 * is no internet. Per wine it is exactly what the wine's own three routes answer, put together by the same functions
 * (`toVintageDetail`, `toInsightView`); only the reading is done for all of them at once: about a dozen questions to
 * the database, where the single routes ask some 37 for every wine.
 *
 * It reads as the person, in their active household, and has nothing it could write or ask the AI with.
 */

/** The reads of `getVintage`, `latestImageRef` and `listTastings`, for many vintages at once. */
export function createVintagePages(db: Db) {
  const checked = <T>({ data, error }: { data: T[]; error: { code?: string } | null }): T[] => {
    if (error) throw mapDbError(error as Parameters<typeof mapDbError>[0]);
    return data;
  };
  const grouped = <T, R>(
    rows: readonly T[],
    key: (r: T) => string,
    of: (r: T) => R,
    max: number,
  ) => {
    const groups = new Map<string, R[]>();
    for (const r of rows) {
      const group = groups.get(key(r)) ?? [];
      if (group.length < max) group.push(of(r));
      groups.set(key(r), group);
    }
    return groups;
  };

  /** The newest front and back photo among each vintage's bottles, whatever became of those bottles. */
  async function images(householdId: string, vintageIds: readonly string[]) {
    const bottles = checked(
      await allRows((from, to) =>
        db
          .from("bottles")
          .select("vintage_id, front_image_id, back_image_id")
          .eq("household_id", householdId)
          .in("vintage_id", [...vintageIds])
          .or("front_image_id.not.is.null,back_image_id.not.is.null")
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
    );
    const newest = { front: new Map<string, string>(), back: new Map<string, string>() };
    for (const b of bottles) {
      if (b.front_image_id && !newest.front.has(b.vintage_id))
        newest.front.set(b.vintage_id, b.front_image_id);
      if (b.back_image_id && !newest.back.has(b.vintage_id))
        newest.back.set(b.vintage_id, b.back_image_id);
    }
    const ids = [...new Set([...newest.front.values(), ...newest.back.values()])];
    const found = ids.length
      ? checked(
          await allRows((from, to) =>
            db
              .from("bottle_images")
              .select(IMAGE_REF_COLUMNS)
              .eq("household_id", householdId)
              .in("id", ids)
              .order("id")
              .range(from, to),
          ),
        )
      : [];
    const refs = new Map(found.map((r) => [r.id, toImageRef(r)]));
    const of = (side: ReadonlyMap<string, string>) => (vintageId: string) =>
      refs.get(side.get(vintageId) ?? "") ?? null;
    return { front: of(newest.front), back: of(newest.back) };
  }

  return {
    /** Only vintages the person may see, with the household's bottles of them (perhaps none), and the back label. */
    async vintages(
      householdId: string,
      vintageIds: readonly string[],
    ): Promise<ReadonlyMap<string, VintageRows & { backImage: ImageRef | null }>> {
      const [vintages, bottles, photo] = await Promise.all([
        allRows((from, to) =>
          db
            .from("wine_vintages")
            .select(VINTAGE_COLUMNS)
            .in("id", [...vintageIds])
            .order("id")
            .range(from, to),
        ).then(checked),
        allRows((from, to) =>
          db
            .from("bottles")
            .select(`vintage_id, ${BOTTLE_COLUMNS}`)
            .eq("household_id", householdId)
            .in("vintage_id", [...vintageIds])
            .in("status", ["in_cellar", "opened"])
            .order("created_at", { ascending: true })
            .order("id")
            .range(from, to),
        ).then(checked),
        images(householdId, vintageIds),
      ]);
      const of = grouped<(typeof bottles)[number], BottleRow>(
        bottles,
        (b) => b.vintage_id,
        toBottle,
        VINTAGE_BOTTLES,
      );
      return new Map(
        vintages.map((v) => [
          v.id,
          {
            ...toVintage(v),
            bottles: of.get(v.id) ?? [],
            image: photo.front(v.id),
            backImage: photo.back(v.id),
          },
        ]),
      );
    },

    /** Everyone's tastings in the household, newest first, by vintage. */
    async tastings(
      householdId: string,
      vintageIds: readonly string[],
    ): Promise<ReadonlyMap<string, TastingRow[]>> {
      const { data, error } = await allRows((from, to) =>
        db
          .from("tastings")
          .select(TASTING_COLUMNS)
          .eq("household_id", householdId)
          .in("vintage_id", [...vintageIds])
          .order("tasted_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return new Map();
      if (error) throw mapDbError(error);
      return grouped(data, (t) => t.vintage_id, toTasting, VINTAGE_TASTINGS);
    },
  };
}

export interface CellarPagesDeps {
  userId: string;
  household: () => Promise<ActiveHousehold>;
  vintages: ReturnType<typeof createVintagePages>;
  insights: InsightPages;
  favorites: () => Promise<readonly string[]>;
  /** The library's published bottle pictures by wine. Failing = none, as on a wine's own page. */
  bottleArt: (wineIds: string[]) => Promise<ReadonlyMap<string, BottleArtRef>>;
  /** What the wine's own page is put together with (insights/service.ts), and when it says it drinks well. */
  insightView: typeof toInsightView;
  windowOf: (
    output: NonNullable<VintageInsightView["insight"]>["output"] | null,
  ) => { from: number; until: number } | null;
  /** The person's language: a profile the household also has in theirs is kept in theirs (docs/LANGUAGE.md). */
  locale: () => Promise<string>;
  now?: () => Date;
}

const isId = (id: string) => z.uuid().safeParse(id).success;

export function createCellarPages(deps: CellarPagesDeps) {
  const now = deps.now ?? (() => new Date());
  return {
    /**
     * The pages of these wines (`cellarPageIds`: each once, in small letters), in this order. One that is gone, was
     * never this household's or is no id at all is named in `missing`, all three the same way: that another
     * household has it is never said. `householdId` is that of the one read everything here is asked with. What does not fit, by number or by size, is named in `more`.
     */
    async pages(
      asked: readonly string[],
      { maxBytes = CELLAR_PAGES_MAX_BYTES }: { maxBytes?: number } = {},
    ): Promise<CellarPages> {
      const { id: householdId, currency } = await deps.household();
      const ids = asked.slice(0, CELLAR_PAGES_MAX);
      const more = asked.slice(CELLAR_PAGES_MAX);
      const real = ids.filter(isId);
      if (real.length === 0) return { householdId, items: [], missing: ids, more };

      const [vintages, tastings, insights, texts, mine, valuations, misses, extras, favorites] =
        await Promise.all([
          deps.vintages.vintages(householdId, real),
          deps.vintages.tastings(householdId, real),
          deps.insights.insights(householdId, real),
          // without these two a page has the text the household keeps, as before
          deps.insights.texts(householdId, real).catch(() => null),
          deps.locale().then(profileLanguage, () => null),
          deps.insights.valuations(householdId, real),
          deps.insights.priceMisses(householdId, real),
          deps.insights.extras(householdId, real),
          deps.favorites(),
        ]);
      // A vintage without a bottle of this household is not theirs to look at, also when the catalogue has it.
      const theirs = [...vintages.values()].filter((v) => v.bottles.length > 0);
      const art = theirs.length
        ? await deps
            .bottleArt([...new Set(theirs.map((v) => v.wine.id))])
            .catch(() => new Map<string, BottleArtRef>())
        : new Map<string, BottleArtRef>();
      const starred = new Set(favorites);
      const at = now();

      const pageOf = (id: string): CellarPage | null => {
        const rows = vintages.get(id);
        if (!rows || rows.bottles.length === 0) return null;
        const { backImage, ...vintage } = rows;
        const row = insights?.get(id) ?? null;
        const page = toVintageDetail({
          rows: vintage,
          tastings: tastings.get(id) ?? [],
          backImage,
          art: art.get(vintage.wine.id) ?? null,
          favorite: starred.has(vintage.wine.id),
          aiWindow: deps.windowOf(row?.output ?? null),
          currency,
          userId: deps.userId,
          now: at,
        });
        const stored = deps.insightView({
          found: insights && { row },
          valuations: valuations && (valuations.get(id) ?? []),
          kept: misses.get(id) ?? null,
          detail: page,
          currency,
          now: at,
        });
        // also when it is not clear which language the stored one is in, as on the wine's own page
        const other = stored.insight !== null && stored.insight.language !== mine;
        const own = mine && other ? textIn(texts?.get(id) ?? [], mine) : null;
        return {
          page,
          insight: mine && own ? withText(stored, own, mine, page) : stored,
          extras: {
            ready: extras !== null,
            items: page.bottles
              .flatMap((b) => extras?.get(b.id) ?? [])
              .sort((a, b) => (a.bottleId < b.bottleId ? -1 : 1)),
          },
        };
      };

      const items: CellarPage[] = [];
      const missing: string[] = [];
      let bytes = 0;
      for (const [i, id] of ids.entries()) {
        const item = isId(id) ? pageOf(id) : null;
        if (!item) {
          missing.push(id);
          continue;
        }
        bytes += utf8Bytes(JSON.stringify(item));
        // Full: this one and everything after it, so that the order asked for is the order it comes in.
        if (items.length > 0 && bytes > maxBytes)
          return { householdId, items, missing, more: [...ids.slice(i), ...more] };
        items.push(item);
      }
      return { householdId, items, missing, more };
    },
  };
}
