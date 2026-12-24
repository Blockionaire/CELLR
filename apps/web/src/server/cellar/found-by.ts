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
  /** By vintage: its grapes, each by one name, and the notes to search in. */
  wines: ReadonlyMap<string, { grapes: string[]; notes: string[] }>;
  /** The other names of every grape in `wines`, once for the whole answer ("Syrah": "Shiraz"). */
  grapeNames: Record<string, string[]>;
}

/** A grape of the reference list: its name and the other names it goes by ("Syrah", "Shiraz"). */
export interface GrapeRow {
  id: number;
  name: string;
  aliases: readonly string[];
}

/** One wine in the cellar, with the grapes the household's own profile of it names. */
export interface SearchedWine {
  vintageId: string;
  wineId: string;
  profileGrapes: readonly string[];
}

export interface FoundByRows {
  wines: readonly SearchedWine[];
  /** The grapes the catalogue has for a wine. */
  wineGrapes: ReadonlyArray<{ wineId: string; grapeId: number }>;
  /** What was noted on the bottles, and what the household's members wrote when they opened one. */
  notes: ReadonlyArray<{ vintageId: string; note: string | null }>;
  grapes: readonly GrapeRow[];
}

/** Of one note, this much is searched at most: a note is a line or two, not a letter. */
export const NOTE_LENGTH = 400;
/** And of all notes in one answer together: the list stays a list, however much a household writes. */
export const NOTES_BUDGET = 60_000;
/** However many there are, the start of a note is worth sending from this length on. */
const SHORTEST = 40;

/** How much of each note is sent, so that together they stay within the budget: the longest give way first. */
export function noteLength(lengths: readonly number[], budget = NOTES_BUDGET): number {
  let most = NOTE_LENGTH;
  const total = () => lengths.reduce((sum, n) => sum + Math.min(n, most), 0);
  while (most > SHORTEST && total() > budget) most = Math.max(SHORTEST, Math.floor(most / 2));
  return most;
}

/** Per vintage in the cellar: every grape by its one name, and every note once, within the budget. */
export function foundByOf(rows: FoundByRows, budget = NOTES_BUDGET): FoundBy {
  const byId = new Map(rows.grapes.map((g) => [g.id, g]));
  const byName = new Map(
    rows.grapes.flatMap((g) =>
      [g.name, ...g.aliases].map((name) => [normalizeText(name), g] as const),
    ),
  );
  const ofWine = new Map<string, GrapeRow[]>();
  for (const { wineId, grapeId } of rows.wineGrapes) {
    const grape = byId.get(grapeId);
    if (grape) ofWine.set(wineId, [...(ofWine.get(wineId) ?? []), grape]);
  }
  const grapeNames: Record<string, string[]> = {};
  const nameOf = (g: GrapeRow) => {
    if (g.aliases.length > 0) grapeNames[g.name] = [...g.aliases];
    return g.name;
  };

  // A wine that is not in the cellar any more is not in `wines`: a note on it does not come along.
  const notes = new Map(rows.wines.map((w) => [w.vintageId, new Set<string>()]));
  for (const { vintageId, note } of rows.notes) {
    const text = note?.trim();
    if (text) notes.get(vintageId)?.add(text);
  }
  const most = noteLength(
    [...notes.values()].flatMap((set) => [...set].map((n) => n.length)),
    budget,
  );
  let left = budget;
  const sent = (all: ReadonlySet<string>) =>
    [...all].flatMap((note) => {
      const text = note.slice(0, most);
      if (text.length > left) return [];
      left -= text.length;
      return [text];
    });

  return {
    wines: new Map(
      rows.wines.map((w) => [
        w.vintageId,
        {
          grapes: [
            ...new Set([
              ...(ofWine.get(w.wineId) ?? []).map(nameOf),
              ...w.profileGrapes.map((name) => {
                const grape = byName.get(normalizeText(name));
                return grape ? nameOf(grape) : name;
              }),
            ]),
          ],
          notes: sent(notes.get(w.vintageId)!),
        },
      ]),
    ),
    grapeNames,
  };
}

/** The grapes are a reference list, the same for everyone and hardly ever changed: read once an hour per server. */
const GRAPES_FOR = 60 * 60_000;
let kept: { at: number; grapes: readonly GrapeRow[] } | null = null;
/** Only for tests: the next read asks the database again. */
export const forgetGrapes = () => {
  kept = null;
};

/** How many ids one request asks for at once. */
const IDS = 100;

export function createFoundBy(db: Db, now: () => number = Date.now) {
  /** Rows of some ids, a request per hundred. A step of the database that was not taken yet has nothing to find. */
  const perIds = async <T>(
    ids: readonly string[],
    read: (
      batch: string[],
      from: number,
      to: number,
    ) => PromiseLike<{ data: T[] | null; error: unknown }>,
  ): Promise<T[]> => {
    const batches = Array.from({ length: Math.ceil(ids.length / IDS) }, (_, i) =>
      ids.slice(i * IDS, (i + 1) * IDS),
    );
    const found = await Promise.all(
      batches.map((batch) => allRows((from, to) => read(batch, from, to))),
    );
    return found.flatMap(({ data, error }) => checked(data, error));
  };
  const checked = <T>(data: T[], error: unknown): T[] => {
    if (!error) return data;
    if (isMissingTable(error as Parameters<typeof isMissingTable>[0])) return [];
    throw mapDbError(error as Parameters<typeof mapDbError>[0]);
  };
  const grapes = async (): Promise<readonly GrapeRow[]> => {
    if (kept && now() - kept.at < GRAPES_FOR) return kept.grapes;
    const { data, error } = await allRows((from, to) =>
      db.from("grapes").select("id, name, aliases").order("id").range(from, to),
    );
    const read = checked(data, error);
    // An empty list is a step not taken yet: asked again next time.
    if (read.length > 0) kept = { at: now(), grapes: read };
    return read;
  };

  return async (householdId: string, wines: readonly SearchedWine[]): Promise<FoundBy> => {
    const vintageIds = wines.map((w) => w.vintageId);
    const wineIds = [...new Set(wines.map((w) => w.wineId))];
    const [reference, wineGrapes, bottles, tastings] = await Promise.all([
      grapes(),
      perIds(wineIds, (batch, from, to) =>
        db
          .from("wine_grapes")
          .select("wine_id, grape_id")
          .in("wine_id", batch)
          .order("wine_id")
          .order("grape_id")
          .range(from, to),
      ),
      // only the bottles that have one: most do not
      allRows((from, to) =>
        db
          .from("bottles")
          .select("id, vintage_id, notes")
          .eq("household_id", householdId)
          .eq("status", "in_cellar")
          .not("notes", "is", null)
          .order("id")
          .range(from, to),
      ).then(({ data, error }) => checked(data, error)),
      perIds(vintageIds, (batch, from, to) =>
        db
          .from("tastings")
          .select("id, vintage_id, note")
          .eq("household_id", householdId)
          .in("vintage_id", batch)
          .not("note", "is", null)
          .order("id")
          .range(from, to),
      ),
    ]);
    return foundByOf({
      wines,
      wineGrapes: wineGrapes.map((g) => ({ wineId: g.wine_id, grapeId: g.grape_id })),
      notes: [
        ...bottles.map((b) => ({ vintageId: b.vintage_id, note: b.notes })),
        ...tastings.map((t) => ({ vintageId: t.vintage_id, note: t.note })),
      ],
      grapes: reference,
    });
  };
}
