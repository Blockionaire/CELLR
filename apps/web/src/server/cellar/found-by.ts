import "server-only";
import { normalizeText } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { mapDbError } from "@/server/db/errors";
import { allRows } from "@/server/db/paging";
import { isMissingTable } from "./repository";

/**
 * WHAT ELSE A WINE OF THE CELLAR IS FOUND BY: its grapes and what the household wrote about it. Searching itself
 * happens on the device (the domain's `cellarSearchFields`), over the list it already has; this hands it the words the
 * list did not carry. Read as the signed-in person, under row-level security, and only for the cellar's own list:
 * never for Home, the Sommelier or anything else that reads the inventory.
 */
export interface FoundBy {
  grapes: string[];
  notes: string[];
}

/** A grape of the reference list: its name and the other names it goes by ("Syrah", "Shiraz"). */
export interface GrapeRow {
  id: number;
  name: string;
  aliases: readonly string[];
}

export interface FoundByRows {
  /** The bottles in the cellar: what was noted on them, and the grapes the catalogue has for their wine. */
  bottles: ReadonlyArray<{ vintageId: string; note: string | null; grapeIds: readonly number[] }>;
  /** What the household's members wrote about a wine they opened. */
  tastings: ReadonlyArray<{ vintageId: string; note: string | null }>;
  /** The grapes in the household's own wine profiles, by name. */
  profiles: ReadonlyArray<{ vintageId: string; grapes: readonly string[] }>;
  grapes: readonly GrapeRow[];
}

/** Per vintage in the cellar: every grape with its other names, and every note once. */
export function foundByOf(rows: FoundByRows): Map<string, FoundBy> {
  const byId = new Map(rows.grapes.map((g) => [g.id, g]));
  const byName = new Map(
    rows.grapes.flatMap((g) =>
      [g.name, ...g.aliases].map((name) => [normalizeText(name), g] as const),
    ),
  );
  const names = (g: GrapeRow) => [g.name, ...g.aliases];
  const found = new Map<string, { grapes: Set<string>; notes: Set<string> }>();
  const noted = (vintageId: string, note: string | null) => {
    const text = note?.trim();
    if (text) found.get(vintageId)?.notes.add(text);
  };
  for (const b of rows.bottles) {
    if (!found.has(b.vintageId))
      found.set(b.vintageId, { grapes: new Set<string>(), notes: new Set<string>() });
    for (const id of b.grapeIds) {
      const grape = byId.get(id);
      if (grape) for (const name of names(grape)) found.get(b.vintageId)!.grapes.add(name);
    }
    noted(b.vintageId, b.note);
  }
  // A vintage that is not in the cellar any more is in `found` neither for its profile nor for its tastings.
  for (const p of rows.profiles)
    for (const name of p.grapes) {
      const grape = byName.get(normalizeText(name));
      for (const n of grape ? names(grape) : [name]) found.get(p.vintageId)?.grapes.add(n);
    }
  for (const t of rows.tastings) noted(t.vintageId, t.note);
  return new Map([...found].map(([id, f]) => [id, { grapes: [...f.grapes], notes: [...f.notes] }]));
}

/** A profile's list of grapes as stored (JSON), read defensively. */
const textList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

export function createFoundBy(db: Db) {
  return async (householdId: string): Promise<ReadonlyMap<string, FoundBy>> => {
    const [bottles, tastings, profiles, grapes] = await Promise.all([
      allRows((from, to) =>
        db
          .from("bottles")
          .select("id, vintage_id, notes, wine_vintages!inner(wines!inner(wine_grapes(grape_id)))")
          .eq("household_id", householdId)
          .eq("status", "in_cellar")
          .order("id")
          .range(from, to),
      ),
      allRows((from, to) =>
        db
          .from("tastings")
          .select("id, vintage_id, note")
          .eq("household_id", householdId)
          .not("note", "is", null)
          .order("id")
          .range(from, to),
      ),
      allRows((from, to) =>
        db
          .from("vintage_insights")
          .select("vintage_id, grapes:output->grapes")
          .eq("household_id", householdId)
          .order("vintage_id")
          .range(from, to),
      ),
      allRows((from, to) =>
        db.from("grapes").select("id, name, aliases").order("id").range(from, to),
      ),
    ]);
    // A step of the database that was not taken yet means there is nothing of it to find; anything else is an error.
    for (const { error } of [bottles, tastings, profiles, grapes])
      if (error && !isMissingTable(error)) throw mapDbError(error);
    return foundByOf({
      bottles: bottles.data.map((b) => ({
        vintageId: b.vintage_id,
        note: b.notes,
        grapeIds: b.wine_vintages.wines.wine_grapes.map((g) => g.grape_id),
      })),
      tastings: tastings.data.map((t) => ({ vintageId: t.vintage_id, note: t.note })),
      profiles: profiles.data.map((p) => ({
        vintageId: p.vintage_id,
        grapes: textList(p.grapes),
      })),
      grapes: grapes.data,
    });
  };
}
