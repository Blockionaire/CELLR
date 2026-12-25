import "server-only";
import { normalizeText } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import type { Database } from "@/server/db/database.types";
import { mapDbError } from "@/server/db/errors";
import type { FoundWine, NewWine, WantedProducer, WantedVintage, WantedWine } from "./types";

type Tables = Database["public"]["Tables"];

/**
 * Finding or making many producers, wines and vintages at once, for an import. One by one that is up to 20,000 requests,
 * more than fit in the time one import has; in groups it is a few hundred.
 *
 * The outcome is that of one by one, in the order given: the same rows are recognised (`pickProducer`, the database's
 * normalised names), the same rows are made, by the same person under the same row-level security. Whatever a group
 * cannot settle, because someone made one of its rows in the same moment or an answer was cut short, is done by the
 * single find-or-create instead.
 */
const GROUP = 50;
/** What a group may add to the address of a request, in characters: gateways refuse long ones (often from 8 KB). */
const ADDRESS = 4000;
const PARALLEL = 6;

/** Runs `work` over `items`, a few at a time, in order of appearance. */
export async function mapLimit<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await work(items[next++]!);
    }),
  );
}

export const chunks = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

/** Groups that stay short in an address too: a name in another script is nine characters there for every one. */
export function addressGroups<T>(items: readonly T[], length: (item: T) => number): T[][] {
  const groups: T[][] = [];
  let room = 0;
  for (const item of items) {
    const takes = length(item);
    const group = groups.at(-1);
    if (!group || group.length >= GROUP || takes > room) {
      groups.push([item]);
      room = ADDRESS - takes;
    } else {
      group.push(item);
      room -= takes;
    }
  }
  return groups;
}

const COMMA = 3; // as it is written in an address
const ID = 36 + COMMA;
const inAddress = (text: string) => encodeURIComponent(text).length + COMMA;

/** A household sees its own private rows plus the shared catalogue (owner = null). */
export const visibleTo = (householdId: string) =>
  `owner_household_id.eq.${householdId},owner_household_id.is.null`;

/** How many producers of one name are looked at. */
export const SAME_NAME = 20;

/**
 * Which producer of this name, explicitly (not whatever the database returns first): the household's own, in the same
 * country first; then the catalogue's, in the same country (or the only one, when no country is given). A catalogue
 * producer in another country is another producer: a private one is made.
 */
export function pickProducer<
  R extends { country_code: string | null; owner_household_id: string | null },
>(
  rows: readonly R[],
  householdId: string,
  countryCode: string | null,
  exactCountry = false,
): R | undefined {
  const own = rows.filter((r) => r.owner_household_id === householdId);
  const catalog = rows.filter((r) => r.owner_household_id === null);
  const ownPick = countryCode
    ? (own.find((r) => r.country_code === countryCode) ??
      (exactCountry ? undefined : own.find((r) => r.country_code === null)))
    : own[0];
  if (ownPick) return ownPick;
  return countryCode
    ? catalog.find((r) => r.country_code === countryCode)
    : catalog.length === 1
      ? catalog[0]
      : undefined;
}

export const newProducerRow = (householdId: string, name: string, countryCode: string | null) =>
  ({
    name,
    country_code: countryCode,
    status: "provisional",
    owner_household_id: householdId,
    origin: "user_entered",
  }) as Tables["producers"]["Insert"];

export const newWineRow = (householdId: string, producerId: string, input: NewWine) =>
  ({
    producer_id: producerId,
    name: input.name,
    wine_type: input.type,
    country_code: input.countryCode ?? null,
    region: input.region ?? null,
    appellation: input.appellation ?? null,
    status: "provisional",
    owner_household_id: householdId,
    origin: "user_entered",
  }) as Tables["wines"]["Insert"];

/** The single find-or-creates: what a group falls back on, one by one. Each gives an id. */
export interface OneByOne {
  producer(householdId: string, name: string, countryCode: string | null): Promise<string>;
  wine(householdId: string, producerId: string, input: NewWine, own: boolean): Promise<FoundWine>;
  vintage(wineId: string, year: number | null): Promise<string>;
  /** Only looks. */
  listed(wineId: string, year: number | null): Promise<string | null>;
}

interface Failure {
  code?: string;
}
/** Someone made one of these in the same moment, or two groups waited for each other: nothing of the group went in. */
const clashed = (error: Failure) => error.code === "23505" || error.code === "40P01";

/** The rows of a look-up, or null when not all of them came (PostgREST's `max_rows`): then nothing is concluded. */
async function everyRow<R>(
  query: PromiseLike<{ data: R[] | null; error: Failure | null; count: number | null }>,
): Promise<R[] | null> {
  const { data, error, count } = await query;
  if (error) throw mapDbError(error);
  return data && data.length === count ? data : null;
}

/** Adds what is missing in groups, and says which id each got. */
async function add<W, R extends { id: string }, A>(
  missing: readonly W[],
  by: {
    insert(group: W[]): PromiseLike<{ data: R[] | null; error: Failure | null }>;
    /** What tells one from another, the same for what is sent and for the row that comes back. */
    sent(wanted: W): string;
    added(row: R): string;
    alone(wanted: W): Promise<A>;
  },
): Promise<Map<W, string | A>> {
  const ids = new Map<W, string | A>();
  // Always in the same order, so that two people who add the same ones wait for each other at the first, not crosswise.
  const ordered = missing.map((w) => ({ w, key: by.sent(w) }));
  ordered.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  await mapLimit(chunks(ordered, GROUP), PARALLEL, async (group) => {
    const { data, error } = await by.insert(group.map(({ w }) => w));
    if (error && !clashed(error)) throw mapDbError(error);
    // By what they are: the order in which the added rows come back is not promised.
    const added = new Map((data ?? []).map((row) => [by.added(row), row.id]));
    for (const { w, key } of group) ids.set(w, added.get(key) ?? (await by.alone(w)));
  });
  return ids;
}

/** One of each, by what the database tells them apart by. */
const distinct = <W>(wanted: readonly W[], key: (w: W) => string): Map<string, W> => {
  const once = new Map<string, W>();
  for (const w of wanted) if (!once.has(key(w))) once.set(key(w), w);
  return once;
};

const keyOf = (w: WantedVintage) => `${w.wineId}|${w.year ?? ""}`;

export function createCatalogueGroups(db: Db, one: OneByOne) {
  /** Which vintages there are. `alone`: an answer that did not come whole says nothing about these. */
  async function lookUp(wanted: readonly WantedVintage[]) {
    const ids = new Map<string, string>();
    const missing: WantedVintage[] = [];
    const alone: WantedVintage[] = [];
    const all = [...distinct(wanted, keyOf).values()];
    const groups = addressGroups(all, () => ID + 4 + COMMA);
    await mapLimit(groups, PARALLEL, async (group) => {
      const years = [...new Set(group.flatMap((w) => (w.year === null ? [] : [w.year])))];
      const rows = await everyRow(
        db
          .from("wine_vintages")
          .select("id, wine_id, year", { count: "exact" })
          .in("wine_id", [...new Set(group.map((w) => w.wineId))])
          .or(
            ["year.is.null", ...(years.length ? [`year.in.(${years.join(",")})`] : [])].join(","),
          ),
      );
      if (!rows) return void alone.push(...group);
      const known = new Map(rows.map((r) => [keyOf({ wineId: r.wine_id, year: r.year }), r.id]));
      for (const w of group) {
        const id = known.get(keyOf(w));
        if (id) ids.set(keyOf(w), id);
        else missing.push(w);
      }
    });
    return { ids, missing, alone };
  }

  return {
    /** The id of each producer, in the order asked. */
    async producers(householdId: string, wanted: readonly WantedProducer[]): Promise<string[]> {
      type Row = { id: string; country_code: string | null; owner_household_id: string | null };
      const names = [...new Set(wanted.map((w) => normalizeText(w.name)))];
      const known = new Map<string, Row[]>();
      // An empty name (only signs) cannot be asked for in a list, so it stays out of the groups, as does one whose rows
      // did not all come.
      await mapLimit(addressGroups(names.filter(Boolean), inAddress), PARALLEL, async (group) => {
        const rows = await everyRow(
          db
            .from("producers")
            .select("id, normalized_name, country_code, owner_household_id", { count: "exact" })
            .in("normalized_name", group)
            .or(visibleTo(householdId))
            .order("id"),
        );
        if (!rows) return;
        for (const name of group)
          known.set(name, rows.filter((r) => r.normalized_name === name).slice(0, SAME_NAME));
      });

      // Decided in the order of the list, so that a later one finds what an earlier one is about to make.
      type New = Omit<Row, "id"> & { id: null; name: string };
      const missing: New[] = [];
      const picked = wanted.map((w): string | New | null => {
        const rows: Array<Row | New> | undefined = known.get(normalizeText(w.name));
        if (!rows) return null;
        const row = pickProducer(rows, householdId, w.countryCode);
        if (row) return row.id ?? (row as New);
        const made: New = {
          id: null,
          name: w.name,
          country_code: w.countryCode,
          owner_household_id: householdId,
        };
        rows.push(made);
        missing.push(made);
        return made;
      });
      const which = (r: { name: string; country_code: string | null }) =>
        `${normalizeText(r.name)}|${r.country_code ?? ""}`;
      const made = await add(missing, {
        insert: (group) =>
          db
            .from("producers")
            .insert(group.map((g) => newProducerRow(householdId, g.name, g.country_code)))
            .select("id, name, country_code"),
        sent: which,
        added: (r) => which(r),
        alone: (g) => one.producer(householdId, g.name, g.country_code),
      });
      const ids: string[] = [];
      for (const [i, p] of picked.entries())
        ids.push(
          p === null
            ? await one.producer(householdId, wanted[i]!.name, wanted[i]!.countryCode)
            : typeof p === "string"
              ? p
              : made.get(p)!,
        );
      return ids;
    },

    /** Each wine, in the order asked. `own`: the household's own ones only, whatever the catalogue has. */
    async wines(
      householdId: string,
      wanted: readonly WantedWine[],
      own = false,
    ): Promise<FoundWine[]> {
      const key = (w: WantedWine) =>
        `${w.producerId}|${normalizeText(w.input.name)}|${w.input.type}`;
      const all = distinct(wanted, key);
      const ids = new Map<string, FoundWine>();
      const missing: WantedWine[] = [];
      const named = [...all.values()].filter((w) => normalizeText(w.input.name));
      const alone = [...all.values()].filter((w) => !normalizeText(w.input.name));
      const length = (w: WantedWine) => ID + inAddress(normalizeText(w.input.name));
      await mapLimit(addressGroups(named, length), PARALLEL, async (group) => {
        const rows = await everyRow(
          db
            .from("wines")
            .select("id, producer_id, normalized_name, wine_type, owner_household_id", {
              count: "exact",
            })
            .in("producer_id", [...new Set(group.map((w) => w.producerId))])
            .in("normalized_name", [...new Set(group.map((w) => normalizeText(w.input.name)))])
            .or(own ? `owner_household_id.eq.${householdId}` : visibleTo(householdId)),
        );
        if (!rows) return void alone.push(...group);
        for (const w of group) {
          const same = rows.filter(
            (r) => `${r.producer_id}|${r.normalized_name}|${r.wine_type}` === key(w),
          );
          // the household's own before the catalogue's, as for producers
          const found = same.find((r) => r.owner_household_id === householdId) ?? same[0];
          if (found) ids.set(key(w), { id: found.id, catalog: found.owner_household_id === null });
          else missing.push(w);
        }
      });
      const made = await add(missing, {
        insert: (group) =>
          db
            .from("wines")
            .insert(group.map((w) => newWineRow(householdId, w.producerId, w.input)))
            .select("id, producer_id, name, wine_type"),
        sent: key,
        added: (r) => `${r.producer_id}|${normalizeText(r.name)}|${r.wine_type}`,
        alone: (w) => one.wine(householdId, w.producerId, w.input, own),
      });
      for (const [w, m] of made)
        ids.set(key(w), typeof m === "string" ? { id: m, catalog: false } : m);
      await mapLimit(alone, PARALLEL, async (w) => {
        ids.set(key(w), await one.wine(householdId, w.producerId, w.input, own));
      });
      return wanted.map((w) => ids.get(key(w))!);
    },

    /** The id of each vintage, in the order asked. */
    async vintages(wanted: readonly WantedVintage[]): Promise<string[]> {
      const { ids, missing, alone } = await lookUp(wanted);
      const made = await add(missing, {
        insert: (group) =>
          db
            .from("wine_vintages")
            .insert(group.map((w) => ({ wine_id: w.wineId, year: w.year })))
            .select("id, wine_id, year"),
        sent: keyOf,
        added: (r) => keyOf({ wineId: r.wine_id, year: r.year }),
        alone: (w) => one.vintage(w.wineId, w.year),
      });
      for (const [w, id] of made) ids.set(keyOf(w), id);
      await mapLimit(alone, PARALLEL, async (w) => {
        ids.set(keyOf(w), await one.vintage(w.wineId, w.year));
      });
      return wanted.map((w) => ids.get(keyOf(w))!);
    },

    /** The vintages there are, in the order asked, and null where there is none. Makes nothing. */
    async listed(wanted: readonly WantedVintage[]): Promise<Array<string | null>> {
      const { ids, alone } = await lookUp(wanted);
      await mapLimit(alone, PARALLEL, async (w) => {
        const id = await one.listed(w.wineId, w.year);
        if (id) ids.set(keyOf(w), id);
      });
      return wanted.map((w) => ids.get(keyOf(w)) ?? null);
    },
  };
}
