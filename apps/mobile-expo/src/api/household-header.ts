import { CLIENT_HOUSEHOLD_HEADER, sendsHousehold } from "@cellr/domain";

/**
 * THE HOUSEHOLD A WRITE IS MEANT FOR (register risk R-NAT-7; docs/mobile/NATIVE-AUTH-CONTRACT.md, S8). No write of
 * /api/v1 names a household: the server writes into the person's ACTIVE household. A switch made on the web or on
 * another device reaches the app only with its next `GET /me`, so a save sent in between would land in the other
 * household. Every write that depends on the active household therefore carries the household the app's screens
 * show, and the server refuses it (409 `HOUSEHOLD_CHANGED`) before it does anything when that is not the active one.
 * The app then reads `GET /me` again (auth/person-recovery.ts, `household`), and the household-scoped state follows
 * that answer (scan/scope.ts drops a scan of the other household; the keyed screens start again).
 *
 * Which writes: the domain's rule (`sendsHousehold`, packages/domain/src/client-household.ts), the same as the web's:
 * every write except those about the person or about which household is active. The header is added in one place,
 * the API client (api/client.ts), from the scope the runtime gives it; a new write gets it without doing anything. A
 * write whose work began earlier for a household of its own (a scan's steps) passes that one (`household` in
 * RequestOptions), so that it is never sent for a household it was not made for.
 *
 * One read names it too (`HOUSEHOLD_READS`): the pages for the saved copy are kept for one household, and nobody looks at
 * them when they come.
 */
export const HOUSEHOLD_HEADER = CLIENT_HOUSEHOLD_HEADER;

/** Whether a write names the household it is meant for (the domain's rule). */
export const isHouseholdWrite = sendsHousehold;
/** `GET /cellar/pages` (api/cellar.ts, `fetchPages`). */
const HOUSEHOLD_READS = /^\/cellar\/pages\?/;

/**
 * The header for this request: the household it is meant for, on a household write. Nothing when that is not known
 * (no answer of `GET /me` yet, or no household: onboarding): an unknown expectation is better not sent than guessed.
 */
export function householdHeader(
  method: string,
  path: string,
  expected: string | null | undefined,
): Record<string, string> {
  return typeof expected === "string" &&
    expected.length > 0 &&
    (isHouseholdWrite(method, path) || (method === "GET" && HOUSEHOLD_READS.test(path)))
    ? { [HOUSEHOLD_HEADER]: expected }
    : {};
}
