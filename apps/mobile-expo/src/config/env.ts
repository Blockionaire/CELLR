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

/** The environments a proof build may talk to. Production is deliberately not one of them. */
export const ENVIRONMENTS = ["local", "staging"] as const;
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

/** A secret key has no place in a client. Names the kind, never echoes the value. */
function looksLikeServerKey(key: string): string | null {
  if (key.startsWith("sb_secret_")) return "a Supabase secret key";
  // A legacy Supabase key is a JWT whose payload names its role; a service_role one bypasses row-level security.
  const payload = key.split(".")[1];
  if (payload && typeof globalThis.atob === "function") {
    try {
      const json = globalThis.atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
      if (/"role"\s*:\s*"service_role"/.test(json)) return "a service-role key";
    } catch {
      // not a JWT: nothing to conclude
    }
  }
  return null;
}

function parseOrigin(
  name: string,
  value: string,
  environment: Environment | null,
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
  return problems.length > 0 ? problems : `${url.protocol}//${url.host}`;
}

/** Validates the raw values. Problems name variables, never values. */
export function parseConfig(raw: RawEnv): ConfigResult {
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
    const parsed = parseOrigin(name, value, environment);
    if (typeof parsed === "string") return parsed;
    problems.push(...parsed);
    return null;
  };
  const apiBaseUrl = origin("EXPO_PUBLIC_API_BASE_URL");
  const supabaseUrl = origin("EXPO_PUBLIC_SUPABASE_URL");

  const key = need("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  const forbidden = key ? looksLikeServerKey(key) : null;
  if (forbidden)
    problems.push(
      `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds ${forbidden}. Only the publishable key may ship in a client.`,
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
