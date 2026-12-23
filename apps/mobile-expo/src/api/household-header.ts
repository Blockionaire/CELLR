import { CLIENT_HOUSEHOLD_HEADER } from "@cellr/domain";

/**
 * THE HOUSEHOLD A WRITE IS MEANT FOR (register risk R-NAT-7; docs/mobile/NATIVE-AUTH-CONTRACT.md, S8). No write of
 * /api/v1 names a household: the server writes into the person's ACTIVE household. A switch made on the web or on
 * another device reaches the app only with its next `GET /me`, so a save sent in between would land in the other
 * household. Every household write therefore carries the household the app believes is active, and the server
 * refuses it (409 `HOUSEHOLD_CHANGED`) before it does anything when that is not the active one. The app then fetches
 * `GET /me`, and the household-scoped state follows that answer (scan/scope.ts drops a scan of the other household;
 * the keyed screens start again).
 *
 * The header and the code are the server's (packages/domain/src/client-household.ts, errors.ts). Plain functions that
 * import nothing of the app: api/client.ts adds the header and tells a refusal apart (`householdChanged`).
 *
 * Which writes: every one under the paths below, the household's wines, bottles, scans and places. Not the
 * person's own (`/me`, `/feedback`, sign-out) and not choosing, making, joining or leaving a household
 * (`/households…`), which name their household themselves or concern the person.
 */
export const HOUSEHOLD_HEADER = CLIENT_HOUSEHOLD_HEADER;

const HOUSEHOLD_WRITE_PATHS = [
  "/bottles",
  "/wines",
  "/scans",
  "/scan-sessions",
  "/storage",
] as const;

/** Whether a request writes into the active household: a method other than GET to one of its paths. */
export function isHouseholdWrite(method: string, path: string): boolean {
  if (method.toUpperCase() === "GET") return false;
  const bare = path.split("?")[0] ?? path;
  return HOUSEHOLD_WRITE_PATHS.some((p) => bare === p || bare.startsWith(`${p}/`));
}

/**
 * The header for this request: the household the app believes is active, on a household write. Nothing when the app
 * does not know one yet (no answer of `GET /me`): such a write cannot be made from any screen, and an unknown
 * expectation is better not sent than guessed.
 */
export function householdHeader(
  method: string,
  path: string,
  expected: string | null | undefined,
): Record<string, string> {
  return typeof expected === "string" && expected.length > 0 && isHouseholdWrite(method, path)
    ? { [HOUSEHOLD_HEADER]: expected }
    : {};
}
