import "server-only";
import { createHash } from "node:crypto";
import {
  DomainError,
  wijnkelderFileText,
  type EarlierImport,
  type ImportCounts,
  type WijnkelderBackup,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { mapDbError } from "@/server/db/errors";

/**
 * A BACKUP COMES OVER ONCE (migration 0091, supabase/migrations/20270110000091_wijnkelder_import_once.sql): the claim of
 * an import's key, everything it writes and its first answer are one transaction in the database. This file is the
 * server's side of those two functions; what is written is worked out in import-run.ts.
 *
 * Every call answers null while the database does not have them: the import then runs as it did before.
 */

/** What is known of an import in a household. */
export interface ImportKnown {
  /** One is being written into this household right now. */
  running: boolean;
  /** The import with the key that was asked for, and the hash of the file it brought over. */
  byKey: { hash: string; import: EarlierImport } | null;
  /** The newest import of the file that was asked for. */
  byFile: EarlierImport | null;
}

/** An import plan with the ids of its wines and vintages filled in, as the database function takes it. */
export interface OncePlan {
  wines: number;
  units: Array<{ label: string; kind: string; rows: number; cols: number }>;
  bottles: Array<{
    vintage_id: string;
    format_ml: number;
    /** Which of `units`, counted from 0; null without a spot. */
    unit: number | null;
    loc_row: number | null;
    loc_col: number | null;
    purchase_price_cents: number | null;
    currency: string | null;
    purchased_at: string | null;
    purchased_from: string | null;
    notes: string | null;
    opened: boolean;
    opened_at: string | null;
  }>;
  tastings: Array<{
    vintage_id: string;
    /** Which of `bottles`, counted from 0. */
    bottle: number | null;
    score: number | null;
    note: string | null;
    tasted_at: string;
  }>;
  /** Wine ids. */
  favorites: string[];
  wishes: Array<{
    wine_id: string;
    year: number | null;
    note: string | null;
    max_price_cents: number | null;
  }>;
  values: Array<{ vintage_id: string; my_value_cents: number }>;
}

const STATUSES = ["added", "replayed", "same_file", "mismatch"] as const;
export interface OnceOutcome {
  /** Only `added` wrote anything. `same_file`: this file came over before, and that is not the import they saw. */
  status: (typeof STATUSES)[number];
  import: EarlierImport;
}

export interface ImportOnce {
  /** Null when the database does not have the step yet. Asked before every write, so only this one can say so. */
  lookup(
    householdId: string,
    asked: { key?: string | null; hash?: string | null },
  ): Promise<ImportKnown | null>;
  write(
    householdId: string,
    claim: { key: string; hash: string; seen: string | null },
    plan: OncePlan,
  ): Promise<OnceOutcome>;
}

/**
 * The hash a file is known by: of a fixed part of it (`wijnkelderFileText`), not of whatever fields this build or the
 * app that sent it reads. So the same cellar is the same file for the website and for every build of the app, older ones
 * included, and photos, settings or fields that are read later do not make it another one.
 */
export const backupHash = (backup: WijnkelderBackup): string =>
  createHash("sha256").update(wijnkelderFileText(backup)).digest("hex");

/** What is kept in its place for a file with only a wishlist: every such file has the same hash, so it knows its own key only. */
export const hashOfKey = (key: string): string =>
  createHash("sha256").update(`only wishes ${key}`).digest("hex");

/**
 * The database step (0091) is not taken: PostgREST does not know the function that was called, and says so before
 * anything runs. Only that. Postgres's own "no such function" (42883) comes from inside a function that is there, so
 * something in the database is broken: an error, because going on as before the step would drop the protection silently.
 */
const missingFunction = (error: { code?: string }) => error.code === "PGRST202";

const COUNTS = [
  "units",
  "wines",
  "bottles",
  "opened",
  "tastings",
  "favorites",
  "wishes",
  "values",
] as const;

/** Reads what the database says of an import; anything not shaped as expected is an error, never guessed at. */
function importOf(raw: unknown): EarlierImport {
  const r = (raw ?? {}) as Record<string, unknown>;
  const counts = (r.counts ?? {}) as Record<string, unknown>;
  if (
    typeof r.key !== "string" ||
    typeof r.at !== "string" ||
    typeof r.mine !== "boolean" ||
    !COUNTS.every((name) => Number.isInteger(counts[name]) && (counts[name] as number) >= 0)
  )
    throw new DomainError("INTERNAL");
  return {
    key: r.key,
    at: new Date(r.at).toISOString(),
    mine: r.mine,
    counts: Object.fromEntries(
      COUNTS.map((name) => [name, counts[name]]),
    ) as unknown as ImportCounts,
  };
}

/** Run as the signed-in person: the database checks that the household is theirs, and writes under their own rights. */
export function createImportOnce(db: Db): ImportOnce {
  return {
    async lookup(householdId, { key = null, hash = null }) {
      const { data, error } = await db.rpc("wijnkelder_import_lookup", {
        p_household: householdId,
        // either may be left out; the generated types do not know that an argument may be null
        p_key: key as string,
        p_file_hash: hash as string,
      });
      if (error) {
        if (missingFunction(error)) return null;
        throw mapDbError(error);
      }
      const known = (data ?? {}) as Record<string, unknown>;
      if (typeof known.running !== "boolean") throw new DomainError("INTERNAL");
      const byKey = known.key as { hash?: unknown } | null | undefined;
      if (byKey && typeof byKey.hash !== "string") throw new DomainError("INTERNAL");
      return {
        running: known.running,
        byKey: byKey ? { hash: byKey.hash as string, import: importOf(byKey) } : null,
        byFile: known.file ? importOf(known.file) : null,
      };
    },

    async write(householdId, { key, hash, seen }, plan) {
      const { data, error } = await db.rpc("import_wijnkelder_once", {
        p_household: householdId,
        p_key: key,
        p_file_hash: hash,
        p_seen: seen as string,
        p_plan: plan as never,
      });
      // The look-up was there a moment ago and came in the same step, so nothing here means "not yet".
      if (error) throw mapDbError(error);
      const said = (data ?? {}) as Record<string, unknown>;
      const status = STATUSES.find((s) => s === said.status);
      if (!status) throw new DomainError("INTERNAL");
      return { status, import: importOf(said.import) };
    },
  };
}
