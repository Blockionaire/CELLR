/**
 * THE FENCE AROUND THE REVIEW NAMESPACE, read from the database's own catalogue (pure: the queries are built here and
 * run by review-seed.ts).
 *
 * Deleting a review household deletes what hangs from it, and what hangs from that, by the schema's own foreign keys.
 * A row OUTSIDE the namespace can hang from a review row too: a reviewer who is also a member of another household
 * can value, taste, wish for or keep a bottle of a review vintage there (nothing in the schema stops that). Deleting
 * the review vintage would then delete or empty that row in someone else's household. So before anything is deleted,
 * every foreign key of the database that points at a table holding review rows is asked whether a row outside the
 * namespace uses it, whatever the key does on delete (cascade, set null, or refuse); any such row stops the run. The
 * keys are read from pg_constraint at run time, not listed here, so a key a later migration adds is checked without
 * anyone remembering to.
 *
 * Which rows are INSIDE the namespace ($1 is its pattern, REVIEW_HOUSEHOLD_LIKE):
 *   - a review household itself;
 *   - a row of any table with a household column (`household_id`, else `owner_household_id`) whose household is a
 *     review household: judged by that column alone, whatever else it points at;
 *   - a row of a table WITHOUT a household column that would be deleted with a review row (an ON DELETE CASCADE key
 *     to a row inside): a wine's vintages, a favourite of a review wine, a link from a review wine to the catalogue.
 *     It belongs to no household and goes with the review record it hangs from, UNLESS it also points at a row of
 *     another household (a link from another household's wine TO a review wine): then it is that household's too,
 *     and outside. Found to any depth (up to MAX_DEPTH; deeper counts as outside, so the run stops rather than
 *     guesses).
 * People (profiles, auth.users) are never inside, and a reference to a person says nothing about a household: a
 * person's row is never deleted, and the one reference a person keeps into the namespace, their active household, is
 * put back by the seed itself (ACTIVE_HOUSEHOLD).
 *
 * A row of another household is one whose household column names a household outside the namespace. A row whose
 * household column is empty (the shared catalogue) is nobody's: a review wine linked to a catalogue wine is still
 * inside.
 */
export interface ForeignKey {
  name: string;
  /** The referencing table, schema-qualified as format('%I.%I') gives it. */
  from: string;
  fromColumns: readonly string[];
  /** The referenced table. */
  to: string;
  toColumns: readonly string[];
  /** pg_constraint.confdeltype: a no action, r restrict, c cascade, n set null, d set default. */
  onDelete: string;
}

export interface Schema {
  foreignKeys: readonly ForeignKey[];
  /** Every table's columns, by schema-qualified name. */
  columns: ReadonlyMap<string, readonly string[]>;
}

export const HOUSEHOLDS = "public.households";
export const PEOPLE: ReadonlySet<string> = new Set(["public.profiles", "auth.users"]);
/** The one reference from outside into the namespace the seed repairs itself (review-seed.ts puts it back). */
export const ACTIVE_HOUSEHOLD = {
  from: "public.profiles",
  columns: ["active_household_id"],
} as const;

/** SQL that is true for a row (under the alias given) that is inside the namespace, and never null. Uses $1. */
export type Inside = (alias: string) => string;

export interface Fence {
  /** Every table that can hold rows inside the namespace, with the test for one. */
  inside: ReadonlyMap<string, Inside>;
  /** The tables among them without a household column (their rows are inside by what they hang from). */
  derived: readonly string[];
  /** Every foreign key by which a row outside the namespace could point at a row inside it. */
  crossings: readonly ForeignKey[];
  /**
   * The tables those keys point at, households first: their rows inside are locked (FOR UPDATE) before the check.
   * A row that would point at one must first take a key-share lock on it, so no new crossing can appear until the
   * commit, and nothing can be added to a review household meanwhile. The order is households, then by name, not
   * parents before children (a vintage's table comes before its wine's), so one round of locks is not enough:
   * review-seed.ts repeats it until a round locks nothing new.
   */
  targets: readonly string[];
}

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
const columnsOf = (alias: string, columns: readonly string[]) =>
  columns.map((c) => `${alias}.${ident(c)}`).join(", ");
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** The column a table names its household by, if it has one. */
export function householdColumn(columns: readonly string[]): string | null {
  if (columns.includes("household_id")) return "household_id";
  if (columns.includes("owner_household_id")) return "owner_household_id";
  return null;
}

const isActiveHousehold = (fk: ForeignKey) =>
  fk.from === ACTIVE_HOUSEHOLD.from &&
  fk.fromColumns.length === 1 &&
  fk.fromColumns[0] === ACTIVE_HOUSEHOLD.columns[0];

/** How deep a chain of keys is followed (a cycle of cascading keys ends here). */
export const MAX_DEPTH = 6;

export function buildFence(schema: Schema): Fence {
  // the household column of every table that has one (a household is its own: "id")
  const household = new Map<string, string>([[HOUSEHOLDS, "id"]]);
  for (const [table, columns] of schema.columns) {
    if (table === HOUSEHOLDS || PEOPLE.has(table)) continue;
    const column = householdColumn(columns);
    if (column) household.set(table, column);
  }
  // the keys that can say a row is someone's: never one to a person
  const keys = schema.foreignKeys.filter((fk) => !PEOPLE.has(fk.to));
  const cascades = keys.filter((fk) => fk.onDelete === "c");

  // tables of no household whose rows can cascade away with a review row: found until nothing new is found
  const derived = new Set<string>();
  const holds = (table: string) => household.has(table) || derived.has(table);
  for (let grew = true; grew;) {
    grew = false;
    for (const fk of cascades)
      if (!holds(fk.from) && !PEOPLE.has(fk.from) && holds(fk.to)) {
        derived.add(fk.from);
        grew = true;
      }
  }

  const refersTo = (fk: ForeignKey, alias: string, depth: number, test: string) => {
    const t = `f${depth}`;
    return `coalesce((${columnsOf(alias, fk.fromColumns)}) in (select ${columnsOf(t, fk.toColumns)} from ${fk.to} ${t} where ${test}), false)`;
  };
  const isInside = (table: string, alias: string, depth: number): string => {
    const column = household.get(table);
    if (column) return `coalesce(${alias}.${ident(column)}::text like $1, false)`;
    if (!derived.has(table) || depth >= MAX_DEPTH) return "false";
    const t = `f${depth}`;
    const parents = cascades
      .filter((fk) => fk.from === table && holds(fk.to))
      .map((fk) => refersTo(fk, alias, depth, isInside(fk.to, t, depth + 1)));
    const others = keys
      .filter((fk) => fk.from === table && holds(fk.to))
      .map((fk) => refersTo(fk, alias, depth, isForeign(fk.to, t, depth + 1)));
    return `((${parents.join(" or ")})${others.length > 0 ? ` and not (${others.join(" or ")})` : ""})`;
  };
  const isForeign = (table: string, alias: string, depth: number): string => {
    const column = household.get(table);
    // an empty household column is the shared catalogue: nobody's
    if (column) return `coalesce(${alias}.${ident(column)}::text not like $1, false)`;
    if (!derived.has(table)) return "false";
    if (depth >= MAX_DEPTH) return "true";
    const t = `f${depth}`;
    const refs = keys
      .filter((fk) => fk.from === table && holds(fk.to))
      .map((fk) => refersTo(fk, alias, depth, isForeign(fk.to, t, depth + 1)));
    return refs.length > 0 ? `(${refs.join(" or ")})` : "false";
  };

  const inside = new Map<string, Inside>();
  for (const table of [...household.keys(), ...derived])
    inside.set(table, (a) => isInside(table, a, 0));

  const crossings = schema.foreignKeys.filter((fk) => holds(fk.to) && !isActiveHousehold(fk));
  const targets = [...new Set(crossings.map((fk) => fk.to))].filter((t) => t !== HOUSEHOLDS).sort();
  return {
    inside,
    derived: [...derived].sort(),
    crossings,
    targets: [HOUSEHOLDS, ...targets],
  };
}

/** Rows outside the namespace that point at a row inside it, counted per key: one statement. Uses $1. */
export function crossingsQuery(fence: Fence): string {
  const parts = fence.crossings.map((fk) => {
    const to = fence.inside.get(fk.to)!;
    const from = fence.inside.get(fk.from);
    return (
      `select ${literal(fk.name)}::text as key, ${literal(`${fk.from} -> ${fk.to}`)}::text as path, ` +
      `(select count(*)::int from ${fk.from} r where (${columnsOf("r", fk.fromColumns)}) in ` +
      `(select ${columnsOf("t", fk.toColumns)} from ${fk.to} t where ${to("t")})` +
      (from ? ` and not ${from("r")}` : "") +
      `) as n`
    );
  });
  if (parts.length === 0)
    return "select null::text as key, null::text as path, 0 as n where $1::text is null and false";
  return `select key, path, n from (${parts.join("\nunion all\n")}) s where n > 0 order by path, key`;
}

/**
 * Locks the rows inside the namespace of one table (until the commit), counts them, and says which rows they are
 * (`held`: one text for one set of rows, by their place in the table, which cannot change while they are locked).
 * Two rounds that hold the same rows locked nothing new in the second (review-seed.ts, lockNamespace). Uses $1.
 */
export function lockQuery(fence: Fence, table: string): string {
  const inside = fence.inside.get(table);
  if (!inside) throw new Error(`${table}: holds no review rows`);
  return (
    `select count(*)::int as n, md5(coalesce(string_agg(s.place, ',' order by s.place), '')) as held from ` +
    `(select x.tableoid::text || x.ctid::text as place from ${table} x where ${inside("x")} for update of x) s`
  );
}

/**
 * Every row of the given tables that is outside the namespace, fingerprinted: one md5 per table over the md5 of each
 * row's full content (a multiset: a row deleted, added or changed changes it, and so does one swapped for another,
 * which a count cannot see). `rowText` says what a table's row is where it is not all of it (columns that change on
 * their own). Uses $1.
 */
export function fingerprintQuery(
  fence: Fence,
  tables: readonly string[],
  rowText: Readonly<Record<string, (alias: string) => string>> = {},
): string {
  if (tables.length === 0) throw new Error("nothing to fingerprint");
  const parts = tables.map((table) => {
    const inside = fence.inside.get(table);
    const text = rowText[table]?.("r") ?? "r::text";
    return (
      `select ${literal(table)}::text as t, (select md5(coalesce(string_agg(h, '' order by h), '')) from ` +
      `(select md5(${text}) as h from ${table} r` +
      (inside ? ` where not ${inside("r")}` : "") +
      `) s) as h`
    );
  });
  // $1 is used by every inside test; a table without one still names it, so the statement always has it
  return `select jsonb_object_agg(t, h) as fingerprint from (${parts.join("\nunion all\n")}) z where $1::text is not null`;
}

/** The tables whose fingerprints differ. */
export function changedTables(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((t) => before[t] !== after[t])
    .sort();
}

/** The catalogue queries that read a Schema (every schema but Postgres' own). */
export const SCHEMA_QUERIES = {
  foreignKeys: `select c.conname::text as name,
         format('%I.%I', sn.nspname, s.relname) as "from",
         array(select a.attname::text from unnest(c.conkey) with ordinality k(attnum, i)
                 join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum order by k.i) as from_columns,
         format('%I.%I', tn.nspname, t.relname) as "to",
         array(select a.attname::text from unnest(c.confkey) with ordinality k(attnum, i)
                 join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.attnum order by k.i) as to_columns,
         c.confdeltype::text as on_delete
    from pg_constraint c
    join pg_class s on s.oid = c.conrelid join pg_namespace sn on sn.oid = s.relnamespace
    join pg_class t on t.oid = c.confrelid join pg_namespace tn on tn.oid = t.relnamespace
   where c.contype = 'f' and c.conparentid = 0
   order by 1, 2`,
  columns: `select format('%I.%I', n.nspname, c.relname) as name, array_agg(a.attname::text order by a.attnum) as columns
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema')
     and n.nspname not like 'pg\\_toast%'
   group by 1`,
} as const;

export interface ForeignKeyRow {
  name: string;
  from: string;
  from_columns: string[];
  to: string;
  to_columns: string[];
  on_delete: string;
}

/** A Schema from the rows of SCHEMA_QUERIES. */
export function schemaFrom(
  foreignKeys: readonly ForeignKeyRow[],
  columns: ReadonlyArray<{ name: string; columns: string[] }>,
): Schema {
  return {
    foreignKeys: foreignKeys.map((r) => ({
      name: r.name,
      from: r.from,
      fromColumns: r.from_columns,
      to: r.to,
      toColumns: r.to_columns,
      onDelete: r.on_delete,
    })),
    columns: new Map(columns.map((r) => [r.name, r.columns])),
  };
}
