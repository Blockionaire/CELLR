import "server-only";

type Fields = Record<string, string | number | boolean | null | undefined>;

/** Error names that carry no upstream text: ours, Supabase Auth's, and the built-in JavaScript ones. */
const SAFE_NAMES = new Set([
  "AuthError",
  "DomainError",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "AbortError",
  "TimeoutError",
]);

/**
 * Structured one-line JSON logs. Rule: never log emails, tokens, names, photos or request bodies —
 * pass ids and codes only.
 */
export function logError(event: string, error: unknown, fields: Fields = {}): void {
  // SDKs may throw directly, bypassing our error mappers. Never stringify arbitrary values or
  // copy messages, stacks, names or nested causes from upstream errors.
  const source = error && typeof error === "object" ? error : {};
  const name = "name" in source ? source.name : undefined;
  const code = "code" in source ? source.code : undefined;
  const status = "status" in source ? source.status : undefined;
  const err = {
    name: typeof name === "string" && SAFE_NAMES.has(name) ? name : "Error",
    // Identifier-like codes (Auth, PostgREST) and five-character Postgres SQLSTATEs such as 42501.
    code:
      typeof code === "string" &&
      (/^[a-z][a-z0-9_]{0,63}$/i.test(code) || /^[0-9A-Z]{5}$/.test(code))
        ? code
        : undefined,
    status:
      typeof status === "number" &&
      Number.isInteger(status) &&
      (status === 0 || (status >= 100 && status < 600))
        ? status
        : undefined,
  };
  console.error(JSON.stringify({ level: "error", event, ...fields, error: err }));
}

export function logWarn(event: string, fields: Fields = {}): void {
  console.warn(JSON.stringify({ level: "warn", event, ...fields }));
}

/**
 * For deliberate lines an owner watches: e.g. one per Sommelier answer while a V1+ part is on, and one per catalogue
 * search (`catalog_search_timing`: status and durations only, the HTTP check and Phase D of ACTIVATION.md; bounded by
 * the search budget of 600 an hour per person).
 */
export function logInfo(event: string, fields: Fields = {}): void {
  console.info(JSON.stringify({ level: "info", event, ...fields }));
}
