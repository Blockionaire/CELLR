/**
 * THE HOUSEHOLD A WRITE IS MEANT FOR: the household header (docs/mobile/NATIVE-AUTH-CONTRACT.md, S8; register risk
 * R-NAT-7).
 *
 * No write of /api/v1 names a household: the server writes into the person's ACTIVE household (the profile's
 * pointer, else their first household). A switch made on the web or on another device reaches a client only with its
 * next `GET /me`, so a save sent in between would land in the other household. A client therefore sends, on a write
 * into the household, the id of the household it believes is active:
 *
 *   x-cellr-household: <householdId>
 *
 * The server compares it at one place (`clientPreconditions` in apps/web/src/server/http.ts, after the person check
 * of ./client-person) with the active household by that same rule, before the route does anything: not a uuid is a
 * 422 `VALIDATION`; another household, or none, is a 409 `HOUSEHOLD_CHANGED` (errors.ts). A client recognises it by
 * that code, fetches `GET /me` again and lets what belongs to a household follow the answer. It is a precondition
 * only, never authorization: the request still acts in the active household its session reads, and a matching header
 * allows nothing more than none.
 *
 * Without the header (the web app, an older app build, a request that is not a household write) a request is
 * handled as before and costs no extra read.
 */
export const CLIENT_HOUSEHOLD_HEADER = "x-cellr-household";
