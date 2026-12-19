/**
 * WHICH DATABASE A SMART CELLAR LAYOUT MAY BE WRITTEN TO (Smart Cellar 3D, sprint 3). The API's write switch
 * (smart-cellar-gate.ts) asks the DEPLOYMENT whether it is a test one: `next dev`, or a Vercel preview. That is not
 * enough. A mistake in the hosted variables could give a Vercel preview the same Supabase project as production
 * (lib/database-isolation.ts refuses such a build, but this check does not rely on that), so "this is a preview" says
 * nothing about whose data a write would change. This file asks the second question: is the database the server
 * actually connects to one that is known NOT to be production?
 *
 * Writes may be open only when the database host is:
 *   1. a loopback address (localhost, 127.0.0.1, ::1): the local stack on this machine; or
 *   2. EXACTLY the host named in CELLR_SMART_CELLAR_WRITE_DATABASE: an isolated test database someone declared for
 *      this deployment, on purpose, by name;
 * and in neither case one of PRODUCTION_DATABASE_HOSTS below. That list is code: no variable can take a host off it,
 * so naming production in CELLR_SMART_CELLAR_WRITE_DATABASE (by accident, or on purpose) opens nothing.
 *
 * Everything else keeps writes closed: a URL that cannot be read, a host nobody declared, a declaration that names
 * another host than the one connected to, a declaration with a scheme, a path, a wildcard or spaces in it.
 *
 * The host comes from the server's own configuration (NEXT_PUBLIC_SUPABASE_URL, which is what lib/public-env.ts
 * connects with), never from a request. The browser cannot name a database here.
 */
export type WriteTargetEnv = Readonly<Record<string, string | undefined>>;

/**
 * The production database(s) of CELLR. Public identifiers, not secrets: the host is in every browser bundle and in
 * docs/BACKUP-RECOVERY.md. Adding a host here is a reviewed change; removing one is never needed.
 */
export const PRODUCTION_DATABASE_HOSTS: readonly string[] = Object.freeze([
  "vvelgyhbjfmjvxkzekyz.supabase.co",
]);

export type WriteTarget =
  /** The local stack on this machine. */
  | { verified: true; kind: "local"; host: string }
  /** The isolated database declared for this deployment by name. */
  | { verified: true; kind: "declared"; host: string }
  /** Production: never written to from here. */
  | { verified: false; kind: "production"; host: string }
  /** A database nobody declared as a test one (or the declaration names another host). */
  | { verified: false; kind: "undeclared"; host: string }
  /** The configuration cannot be read: no URL, not a URL, not http(s). */
  | { verified: false; kind: "unknown"; host: null };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
/** What a declared host may look like: a bare DNS name or loopback, lower case. Nothing else is compared. */
const HOST_NAME =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/**
 * THE DATABASE ADDRESS, READ ONE WAY ONLY. Every judgement of which database this app talks to (preview isolation at
 * build and while serving, the staging label, the Smart Cellar gates) and the Supabase clients that then talk to it
 * must see the same address. If each read the variable its own way, a check could judge one address while the
 * clients are given another: the environment schema (Zod's `z.url()`) trims a value before it parses it, while the
 * URL parser cannot read "\u00A0https://…" at all, so production's address behind an invisible character would be
 * judged "no address" and then served, trimmed, as production.
 *
 * So the address is normalised here, and every reader takes it from here (lib/public-env.ts creates the clients with
 * exactly the address it judged). Invisible characters at either end are removed: every Unicode space and line break,
 * every control and format character (no-break space, byte order mark, zero-width space and joiners, direction
 * marks), and every other character Unicode marks as ignorable. Nothing inside the address is changed: the URL parser
 * that reads the host is the one the clients' requests go through, so what it makes of the inside is what the
 * requests reach. An address that is nothing but such characters is no address.
 *
 * (It lives in this file because this file imports nothing: the real-build check, scripts/preview-isolation-check.mjs,
 * loads it with plain Node.)
 */
const INVISIBLE_EDGES =
  /^[\s\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]+|[\s\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]+$/gu;

/** The address without invisible characters at its ends; undefined where nothing else is left. */
export function normalizedDatabaseAddress(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const address = value.replace(INVISIBLE_EDGES, "");
  return address === "" ? undefined : address;
}

/** The database address this app is configured with (NEXT_PUBLIC_SUPABASE_URL), normalised. */
export function databaseAddressIn(env: WriteTargetEnv): string | undefined {
  return normalizedDatabaseAddress(env.NEXT_PUBLIC_SUPABASE_URL);
}

/**
 * The host of a database URL, lower case; null where it cannot be read (not http(s), credentials in it). The address
 * is normalised first, the one way the clients get it too.
 */
export function hostOf(url: string | undefined): string | null {
  const address = normalizedDatabaseAddress(url);
  if (address === undefined) return null;
  try {
    const parsed = new URL(address);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** The database this server writes to, judged. Pure: the app asks through getSmartCellarAccess() (server/env.ts). */
export function writeTargetIn(env: WriteTargetEnv): WriteTarget {
  const host = hostOf(env.NEXT_PUBLIC_SUPABASE_URL);
  if (host === null) return { verified: false, kind: "unknown", host: null };
  // production first: neither loopback tricks nor a declaration can make it a test database
  if (PRODUCTION_DATABASE_HOSTS.includes(host))
    return { verified: false, kind: "production", host };
  if (LOOPBACK.has(host)) return { verified: true, kind: "local", host };
  const declared = env.CELLR_SMART_CELLAR_WRITE_DATABASE;
  if (declared !== undefined && HOST_NAME.test(declared) && declared === host)
    return { verified: true, kind: "declared", host };
  return { verified: false, kind: "undeclared", host };
}
