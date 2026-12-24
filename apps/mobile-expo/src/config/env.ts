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
import { sha256Hex } from "./sha256.ts"; // ".ts": Node reads this file too (build-check.ts)

/**
 * The environments a build may talk to. Each one is held to its own hosts: a production build must name
 * production's hosts and nothing else, and every other build must name none of them (PRODUCTION_HOST_SHA256 below),
 * whatever the build calls itself.
 */
export const ENVIRONMENTS = ["local", "staging", "production"] as const;

/**
 * SHA-256 (lowercase hex) of production's two host names: its API host and its Supabase project host. Only hashes,
 * so no production host appears in this public repository. A hash keeps the name out of sight; it does not make it
 * secret from someone who guesses it. Exact host names, lowercased, without scheme, port or trailing dot (a URL's
 * host is compared the same way, its trailing dots dropped, and a host written with one is refused anyway). To make
 * one:
 *   node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex'))" <host>
 *
 * The guard works in both directions (README, "Configuration"):
 * - a build that is not `production` refuses both hosts, for either URL;
 * - a `production` build accepts exactly these: production's API host for the API and production's Supabase project
 *   host for Supabase. Every other host is refused, and so is a development bundle (it carries the debug switch).
 * It is a guard against a mistake in a build's variables, not against someone who wants to get round it: another
 * name for the same server (a CNAME, an IP address) is not recognised.
 */
export interface ProductionHosts {
  api: string;
  supabase: string;
}
const PRODUCTION_HOSTS = [
  "42c2ce15b74f80d74f464d6e81717459b31357ad544491a6b0479175a293c385", // production API host
  "0b3a7e92d8c69f50c067ee3e94df970477a34cb9eab67160b15c9c324723ea95", // production Supabase project host
] as const;
export const PRODUCTION_HOST_SHA256: ProductionHosts = {
  api: PRODUCTION_HOSTS[0],
  supabase: PRODUCTION_HOSTS[1],
};
export type Environment = (typeof ENVIRONMENTS)[number];

/**
 * The one switch of the friends area (friends, sharing, recommendations; src/features/friends): `on` or `off`. What
 * friends write and share with each other is user-generated content (App Store guideline 1.2), and the server cannot
 * yet block a person, take a report or filter text (docs/mobile/STORE-SUBMISSION.md §7, "Friends"). So a production
 * build that does not say otherwise has it off, and every other build has it on. eas.json also writes `off` out in the
 * production profile.
 */
const FRIENDS_SWITCH = ["on", "off"] as const;

export interface AppConfig {
  environment: Environment;
  /** Origin of the CELLR API, without a trailing slash; `/api/v1` is appended by the API client. */
  apiBaseUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  /** What a stored session is bound to: a token is never used against another environment (contract §3.2). */
  binding: string;
  /** Whether this build has the friends area at all: its screens, its rows and its requests. */
  friends: boolean;
}

export type ConfigResult = { ok: true; config: AppConfig } | { ok: false; problems: string[] };

export interface RawEnv {
  EXPO_PUBLIC_CELLR_ENV: string | undefined;
  EXPO_PUBLIC_API_BASE_URL: string | undefined;
  EXPO_PUBLIC_SUPABASE_URL: string | undefined;
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: string | undefined;
  /** `on` or `off`; unset is on, except in production, where only exactly `on` is on. */
  EXPO_PUBLIC_CELLR_FRIENDS?: string | undefined;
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
 * The host as DNS sees it, for the production-host check: lowercase, without the trailing dot(s) of a fully qualified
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

type OriginName = "EXPO_PUBLIC_API_BASE_URL" | "EXPO_PUBLIC_SUPABASE_URL";

function parseOrigin(
  name: OriginName,
  value: string,
  environment: Environment | null,
  production: ProductionHosts,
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
  const hash = sha256Hex(host);
  if (environment === "production") {
    const own = name === "EXPO_PUBLIC_API_BASE_URL" ? production.api : production.supabase;
    if (hash !== own)
      problems.push(`${name} must name production's own host in a production build.`);
  } else if (hash === production.api || hash === production.supabase)
    problems.push(`${name} points at a host this client must never use (production).`);
  return problems.length > 0 ? problems : `${url.protocol}//${url.host}`;
}

export interface ParseOptions {
  /** Production's host hashes. Tests pass made-up ones. */
  production?: ProductionHosts;
  /** A development bundle (`__DEV__`): it can never be a production build. */
  development?: boolean;
}

/** Validates the raw values. Problems name variables, never values. */
export function parseConfig(raw: RawEnv, options: ParseOptions = {}): ConfigResult {
  const production = options.production ?? PRODUCTION_HOST_SHA256;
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
  if (environment === "production" && options.development)
    problems.push(
      "EXPO_PUBLIC_CELLR_ENV is production, but this is a development bundle. Production is for release builds only.",
    );

  const origin = (name: OriginName): string | null => {
    const value = need(name);
    if (!value) return null;
    const parsed = parseOrigin(name, value, environment, production);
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

  const friendsValue = raw.EXPO_PUBLIC_CELLR_FRIENDS?.trim() || null;
  const friends = FRIENDS_SWITCH.find((v) => v === friendsValue) ?? null;
  // In production an unknown value is "off": a typing error must neither open the area nor stop the whole app.
  if (friendsValue && !friends && environment !== "production")
    problems.push(`EXPO_PUBLIC_CELLR_FRIENDS must be one of: ${FRIENDS_SWITCH.join(", ")}.`);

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
      friends:
        environment === "production"
          ? raw.EXPO_PUBLIC_CELLR_FRIENDS === "on" // exactly this, and nothing that looks like it
          : friends !== "off",
    },
  };
}

/** The configuration this bundle was built with. */
export function readConfig(): ConfigResult {
  return parseConfig(
    {
      EXPO_PUBLIC_CELLR_ENV: process.env.EXPO_PUBLIC_CELLR_ENV,
      EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL,
      EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      EXPO_PUBLIC_CELLR_FRIENDS: process.env.EXPO_PUBLIC_CELLR_FRIENDS,
    },
    { development: __DEV__ },
  );
}
