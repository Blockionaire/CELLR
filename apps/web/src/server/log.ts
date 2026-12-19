import "server-only";

type Fields = Record<string, string | number | boolean | null | undefined>;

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
    name: name === "AuthError" || name === "DomainError" ? name : "Error",
    code: typeof code === "string" && /^[a-z][a-z0-9_]{0,63}$/i.test(code) ? code : undefined,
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
