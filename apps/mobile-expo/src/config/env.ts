/**
 * Build-time configuration. The ONLY file that reads `process.env` (enforced by eslint.config.js).
 *
 * Expo inlines every variable whose name starts with `EXPO_PUBLIC_` into the bundle, and only when the read from
 * the process environment is written out in full with dot notation, so each name appears literally below (and this
 * comment does not spell such a read out: the architecture inventory collects them as names). Everything here ships
 * to the device and is public by design
 * (docs/mobile/NATIVE-AUTH-CONTRACT.md §4): the environment's API base URL, its Supabase project URL and its
 * publishable key. A service-role key, an `sb_secret_*` key or any other server variable never belongs here.
 */
import { sha256Hex } from "./sha256";

/**
 * The environments a proof build may talk to. Production is deliberately not one of them, but a label is only a
 * label: FORBIDDEN_HOST_SHA256 below refuses production's hosts whatever the build calls itself.
 */
export const ENVIRONMENTS = ["local", "staging"] as const;

/**
 * SHA-256 (lowercase hex) of host names this client must never talk to, whatever EXPO_PUBLIC_CELLR_ENV says:
 * production's API host and its Supabase project host. Only hashes, so no production host appears in this public
 * repository. A hash keeps the name out of sight; it does not make it secret from someone who guesses it.
 * Exact host names, lowercased, without scheme, port or trailing dot (a URL's host is compared the same way, its
 * trailing dots dropped, and a host written with one is refused anyway). To add one:
 *   node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex'))" <host>
 *
 * The gate for builds against a hosted environment (protocol E2; README, "Which environment"): production's API host
 * and production's Supabase project host. A build whose API or Supabase URL names either is refused at start.
 */
export const FORBIDDEN_HOST_SHA256: readonly string[] = [
  "42c2ce15b74f80d74f464d6e81717459b31357ad544491a6b0479175a293c385", // production API host
  "0b3a7e92d8c69f50c067ee3e94df970477a34cb9eab67160b15c9c324723ea95", // production Supabase project host
];
export type Environment = (typeof ENVIRONMENTS)[number];

export interface AppConfig {
  environment: Environment;
  /** Origin of the CELLR API, without a trailing slash; `/api/v1` is appended by the API client. */
  apiBaseUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  /** What a stored session is bound to: a token is never used against another environment (contract §3.2). */
  binding: string;
}

export type ConfigResult = { ok: true; config: AppConfig } | { ok: false; problems: string[] };

export interface RawEnv {
  EXPO_PUBLIC_CELLR_ENV: string | undefined;
  EXPO_PUBLIC_API_BASE_URL: string | undefined;
  EXPO_PUBLIC_SUPABASE_URL: string | undefined;
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: string | undefined;
}

/** The role a legacy Supabase key (a JWT) names in its payload, or null when the key is not such a JWT. */
function legacyKeyRole(key: string): string | null {
  const parts = key.split(".");
  if (parts.length !== 3 || !parts[1] || typeof globalThis.atob !== "function") return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload: unknown = JSON.parse(
      globalThis.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
    );
    const role = (payload as { role?: unknown } | null)?.role;
    return typeof role === "string" ? role : null;
  } catch {
    return null;
  }
}

/**
 * Only a publishable key may ship in a client: `sb_publishable_…`, or a legacy JWT whose role is `anon`. Anything
 * else is refused, with the kind named when it is known and the value never echoed.
 */
function keyProblem(key: string): string | null {
  if (/^sb_publishable_\S+$/.test(key)) return null;
  if (key.startsWith("sb_secret_")) return "holds a Supabase secret key";
  const role = legacyKeyRole(key);
  if (role === "anon") return null;
  if (role === "service_role") return "holds a service-role key";
  return "is not a publishable key (sb_publishable_…, or a legacy key whose role is anon)";
}

/**
 * The host as DNS sees it, for the forbidden-host check: lowercase, without the trailing dot(s) of a fully qualified
 * name ("host." is the same host as "host"). A URL parser may hand such a dot over as ".", as "%2e", or as a Unicode
 * full stop it did not map (U+3002, U+FF0E, U+FF61): each of them counts as a dot.
 */
function dnsName(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/%2e/g, ".")
    .replace(/[\u3002\uff0e\uff61]/g, ".")
    .replace(/\.+$/, "");
}

function parseOrigin(
  name: string,
  value: string,
  environment: Environment | null,
  forbiddenHosts: readonly string[],
): string | string[] {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return [`${name} is not a URL.`];
  }
  const problems: string[] = [];
  if (url.protocol !== "https:" && !(url.protocol === "http:" && environment === "local"))
    problems.push(
      `${name} must use https (plain http is accepted for the local environment only).`,
    );
  if (url.username || url.password) problems.push(`${name} must not carry credentials.`);
  if (url.search || url.hash) problems.push(`${name} must not carry a query or a fragment.`);
  if (url.pathname !== "/" && url.pathname !== "")
    problems.push(`${name} must be an origin, without a path.`);
  const host = dnsName(url.hostname);
  if (host !== url.hostname.toLowerCase())
    problems.push(`${name} must name its host without a trailing dot.`);
  if (forbiddenHosts.includes(sha256Hex(host)))
    problems.push(`${name} points at a host this client must never use (production).`);
  return problems.length > 0 ? problems : `${url.protocol}//${url.host}`;
}

/** Validates the raw values. Problems name variables, never values. `forbiddenHosts` is for tests. */
export function parseConfig(
  raw: RawEnv,
  forbiddenHosts: readonly string[] = FORBIDDEN_HOST_SHA256,
): ConfigResult {
  const problems: string[] = [];
  const need = (name: keyof RawEnv): string | null => {
    const value = raw[name]?.trim();
    if (!value) problems.push(`${name} is not set.`);
    return value || null;
  };

  const envName = need("EXPO_PUBLIC_CELLR_ENV");
  const environment = ENVIRONMENTS.find((e) => e === envName) ?? null;
  if (envName && !environment)
    problems.push(`EXPO_PUBLIC_CELLR_ENV must be one of: ${ENVIRONMENTS.join(", ")}.`);

  const origin = (name: "EXPO_PUBLIC_API_BASE_URL" | "EXPO_PUBLIC_SUPABASE_URL"): string | null => {
    const value = need(name);
    if (!value) return null;
    const parsed = parseOrigin(name, value, environment, forbiddenHosts);
    if (typeof parsed === "string") return parsed;
    problems.push(...parsed);
    return null;
  };
  const apiBaseUrl = origin("EXPO_PUBLIC_API_BASE_URL");
  const supabaseUrl = origin("EXPO_PUBLIC_SUPABASE_URL");

  const key = need("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  const refused = key ? keyProblem(key) : null;
  if (refused)
    problems.push(
      `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ${refused}. Only the publishable key may ship in a client.`,
    );

  if (problems.length > 0 || !environment || !apiBaseUrl || !supabaseUrl || !key)
    return { ok: false, problems };
  return {
    ok: true,
    config: {
      environment,
      apiBaseUrl,
      supabaseUrl,
      supabasePublishableKey: key,
      binding: `${environment}|${apiBaseUrl}|${supabaseUrl}`,
    },
  };
}

/** The configuration this bundle was built with. */
export function readConfig(): ConfigResult {
  return parseConfig({
    EXPO_PUBLIC_CELLR_ENV: process.env.EXPO_PUBLIC_CELLR_ENV,
    EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL,
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}
