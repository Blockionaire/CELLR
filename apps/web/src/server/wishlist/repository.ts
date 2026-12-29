import "server-only";
import { DomainError, type WineType } from "@cellr/domain";
import { grapesOf } from "@/server/cellar/repository";
import type { Db } from "@/server/db/clients";
import type { Database } from "@/server/db/database.types";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import { allRows } from "@/server/db/paging";
import type { WishlistRepository, WishRow } from "./types";

const COLUMNS =
  "id, wine_id, year, note, max_price_cents, created_at, added_by, wines!inner(name, wine_type, region, country_code, producers!inner(name), wine_grapes(pct, grapes(name)))";

const notReady = () =>
  new DomainError(
    "INTERNAL",
    "The wishlist needs one more database step before it works. Everything else is fine. See docs/SETUP.md, “Updating the database”.",
  );

export const toWish = (r: {
  id: string;
  wine_id: string;
  year: number | null;
  note: string | null;
  max_price_cents: number | null;
  created_at: string;
  added_by: string | null;
  wines: {
    name: string;
    wine_type: string;
    region: string | null;
    country_code: string | null;
    producers: { name: string };
    wine_grapes: Parameters<typeof grapesOf>[0];
  };
}): WishRow => ({
  id: r.id,
  wineId: r.wine_id,
  producer: r.wines.producers.name,
  wineName: r.wines.name,
  type: r.wines.wine_type as WineType,
  region: r.wines.region,
  countryCode: r.wines.country_code,
  grapes: grapesOf(r.wines.wine_grapes),
  year: r.year,
  note: r.note,
  maxPriceCents: r.max_price_cents,
  addedAt: r.created_at,
  addedById: r.added_by,
});

export function createWishlistRepository(db: Db): WishlistRepository {
  return {
    async list(householdId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("wishlist_items")
          .select(COLUMNS)
          .eq("household_id", householdId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data.map(toWish);
    },

    async get(householdId, id) {
      const { data, error } = await db
        .from("wishlist_items")
        .select(COLUMNS)
        // row-level security lets a person see the wishes of every household they are in: only the active one's open
        .eq("household_id", householdId)
        .eq("id", id)
        .maybeSingle();
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data ? toWish(data) : null;
    },

    async wine(wineId) {
      const { data, error } = await db
        .from("wines")
        .select(
          "country_code, appellation, wine_grapes(pct, grapes(name)), wine_vintages(id, year)",
        )
        .eq("id", wineId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return (
        data && {
          countryCode: data.country_code,
          appellation: data.appellation,
          grapes: grapesOf(data.wine_grapes),
          vintages: data.wine_vintages,
        }
      );
    },

    async insert(householdId, input) {
      const { data, error } = await db
        .from("wishlist_items")
        .insert({
          household_id: householdId,
          wine_id: input.wineId,
          year: input.year,
          note: input.note,
          max_price_cents: input.maxPriceCents,
        })
        .select(COLUMNS)
        .single();
      if (error) {
        if (isMissingTable(error)) throw notReady();
        if (error.code === "23505")
          throw new DomainError("CONFLICT", "That wine is already on your wishlist.");
        throw mapDbError(error);
      }
      return toWish(data);
    },

    async update(householdId, id, patch) {
      const update: Database["public"]["Tables"]["wishlist_items"]["Update"] = {};
      if (patch.year !== undefined) update.year = patch.year;
      if (patch.note !== undefined) update.note = patch.note;
      if (patch.maxPriceCents !== undefined) update.max_price_cents = patch.maxPriceCents;
      const { data, error } = await db
        .from("wishlist_items")
        .update(update)
        .eq("household_id", householdId)
        .eq("id", id)
        .select(COLUMNS)
        .maybeSingle();
      if (error) {
        if (isMissingTable(error)) throw notReady();
        if (error.code === "23505")
          throw new DomainError("CONFLICT", "That wine is already on your wishlist.");
        throw mapDbError(error);
      }
      return data ? toWish(data) : null;
    },

    async remove(householdId, id) {
      const { data, error } = await db
        .from("wishlist_items")
        .delete()
        .eq("household_id", householdId)
        .eq("id", id)
        .select("id");
      if (error) {
        if (isMissingTable(error)) throw notReady();
        throw mapDbError(error);
      }
      return (data?.length ?? 0) > 0;
    },
  };
}
