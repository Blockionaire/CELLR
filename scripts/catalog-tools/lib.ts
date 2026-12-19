import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import pg, { type Client } from "pg";

export type Args = Record<string, string | true>;

/**
 * Whether the module at `moduleUrl` (its `import.meta.url`) is the script this process was started with, on every
 * platform: `argv1` is resolved and turned into a file URL the way the module's own URL is made. Splitting the path on
 * "/" never matched on Windows, where a guard such as the staging guard then ran nothing and still exited 0 ("go").
 * Windows paths are compared without regard to case (a drive letter may be typed either way).
 */
export function isEntryPoint(
  moduleUrl: string,
  argv1: string | undefined = process.argv[1],
): boolean {
  if (!argv1) return false;
  const started = pathToFileURL(path.resolve(argv1)).href;
  return process.platform === "win32"
    ? started.toLowerCase() === moduleUrl.toLowerCase()
    : started === moduleUrl;
}

/** --key value / --flag. */
export function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[a.slice(2)] = true;
    else {
      out[a.slice(2)] = next;
      i++;
    }
  }
  return out;
}

export function str(args: Args, key: string, fallback?: string): string {
  const v = args[key];
  if (typeof v === "string") return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`--${key} is required`);
}

/** CELLR's production Supabase project (docs/MIGRATIONS.md §3). These tools never write to it, whatever the flags. */
export const PRODUCTION_PROJECT_REFS: readonly string[] = ["vvelgyhbjfmjvxkzekyz"];

/** Staging projects an owner approved for imports, by Supabase project ref (scripts/catalog-tools/approved-targets.json). */
export interface ApprovedTargets {
  staging_project_refs: string[];
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
/** A database on this machine (no pooler, no network): the only target besides approved staging projects. */
export const isLocalHost = (host: string): boolean => LOCAL_HOSTS.has(host);

/**
 * Where a tool may connect, decided from the URL before connecting:
 * - a local database (the pilot workflow); or
 * - a remote one only with `--staging-project <ref>`, where that ref is in the approved list, is not production, and
 *   the URL itself names that project (`db.<ref>.supabase.co`, or a Supabase pooler with user `postgres.<ref>`).
 * Any URL that mentions a production ref is refused. The database is then asked who it is (`assertTargetIdentity`).
 * A refusal names no host and no project ref: the run logs of the staging workflow are readable by anyone who can
 * read the repository, and the address refused is by definition not the approved one.
 */
export function assertSafeTarget(
  url: string,
  args: Args,
  approved: ApprovedTargets,
): { local: boolean; ref: string | null } {
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  const user = decodeURIComponent(u.username).toLowerCase();
  for (const prod of PRODUCTION_PROJECT_REFS)
    if (host.includes(prod) || user.includes(prod) || url.toLowerCase().includes(prod))
      throw new Error("refusing the production project: these tools never write to production");
  // the driver lets query parameters (host, user, port, …) override the URL checked here: only sslmode is accepted
  const extra = [...u.searchParams.keys()].filter((k) => k !== "sslmode");
  if (extra.length > 0)
    throw new Error(`refusing: the database URL may not carry ${extra.join(", ")}`);
  if (LOCAL_HOSTS.has(host)) return { local: true, ref: null };
  if (args["allow-remote-staging"] !== undefined)
    throw new Error(
      "--allow-remote-staging is no longer accepted: name the approved project with --staging-project <ref>",
    );
  const ref = args["staging-project"];
  if (typeof ref !== "string")
    throw new Error(
      "refusing: local databases only, or --staging-project <ref> for an approved staging project",
    );
  if (!/^[a-z0-9]{8,40}$/.test(ref))
    throw new Error("--staging-project must be a Supabase project ref");
  if (PRODUCTION_PROJECT_REFS.includes(ref))
    throw new Error("refusing the production project: these tools never write to production");
  if (!approved.staging_project_refs.includes(ref))
    throw new Error(
      "the project named with --staging-project is not an approved staging project " +
        "(scripts/catalog-tools/approved-targets.json)",
    );
  const names =
    host === `db.${ref}.supabase.co` ||
    (host.endsWith(".pooler.supabase.com") && user === `postgres.${ref}`);
  if (!names)
    throw new Error("the database URL does not belong to the project named with --staging-project");
  return { local: false, ref };
}

/**
 * The ref a throwaway rehearsal database on this machine is marked with (staging-rehearsal.sh, lwin-rehearsal.sh,
 * ratings-rehearsal.sh): it starts with "local" and is not the shape of a hosted project's ref (twenty lower-case
 * letters), so no hosted project, approved or not, can answer with it.
 */
export const isRehearsalRef = (ref: string): boolean =>
  /^local[a-z0-9]*$/.test(ref) && !/^[a-z]{20}$/.test(ref);

/**
 * After connecting: the database must say it is a pilot or staging database (private.catalog_settings, set only by
 * its owner). An unmarked database is production and is refused; a remote one must also be the approved project.
 *
 * A LOCAL address that answers as staging may not be on this machine: it can be a tunnel (or a forwarded port) to a
 * hosted project, which the URL cannot name. Such a database must say which project it is, and that project must be
 * an approved staging project, exactly as for a remote address. The one other ref accepted there is a throwaway
 * rehearsal database's (`isRehearsalRef`: the staging rehearsals mark a temporary local cluster that way), which no
 * hosted project can carry. A local pilot database needs no ref. Messages name no project ref: run logs of the
 * staging workflow are readable by anyone who can read the repository.
 */
export async function assertTargetIdentity(
  client: Client,
  target: { local: boolean; ref: string | null },
  approved: ApprovedTargets,
): Promise<string> {
  const r = await client.query<{ id: { environment: string; project_ref: string | null } }>(
    "select public.catalog_target_identity() as id",
  );
  const { environment, project_ref } = r.rows[0]!.id;
  if (environment === "production")
    throw new Error("refusing: the target database says it is production");
  if (project_ref !== null && PRODUCTION_PROJECT_REFS.includes(project_ref))
    throw new Error("refusing: the target database says it is the production project");
  if (target.local) {
    if (environment === "pilot") return environment;
    if (environment !== "staging")
      throw new Error(`refusing: unexpected environment ${environment}`);
    const known =
      project_ref !== null &&
      (approved.staging_project_refs.includes(project_ref) || isRehearsalRef(project_ref));
    if (!known)
      throw new Error(
        "refusing: this local address leads to a staging project that is not an approved one " +
          "(scripts/catalog-tools/approved-targets.json)",
      );
    return environment;
  }
  if (environment !== "staging" || project_ref !== target.ref)
    throw new Error(
      `refusing: the target says it is ${environment}, and not the approved staging project named`,
    );
  return environment;
}

export async function connect(url: string): Promise<Client> {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch (e) {
    // a half-opened client (the socket was opened, the session refused) is closed too
    await client.end().catch(() => undefined);
    throw e;
  }
  return client;
}

/** Runs the rest of this connection as a signed-in person (row-level security applies), as PostgREST would. */
export async function actAs(client: Client, userId: string): Promise<void> {
  const claims = JSON.stringify({ sub: userId, role: "authenticated" });
  await client.query(
    "select set_config('request.jwt.claims', $1, false), set_config('request.jwt.claim.sub', $2, false)",
    [claims, userId],
  );
  await client.query("set role authenticated");
}

export async function actAsService(client: Client): Promise<void> {
  await client.query(
    "select set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false)",
  );
  await client.query("set role service_role");
}

export const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}

/** Deterministic shuffle (mulberry32), so a run can be repeated exactly. */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
