/**
 * THE HOUSEHOLD A WRITE IS MEANT FOR: the household header (docs/mobile/NATIVE-AUTH-CONTRACT.md, S8; register risk
 * R-NAT-7).
 *
 * No write of /api/v1 names a household: the server writes into the person's ACTIVE household (the profile's
 * pointer, else their first household). A switch made in another tab, on the web or on another device reaches a
 * client only with its next `GET /me` (or the next page it renders), so a save sent in between would land in the
 * other household. A client therefore sends, on every write that depends on the active household, the id of the
 * household its screen showed:
 *
 *   x-cellr-household: <householdId>
 *
 * The server compares it at one place (`clientPreconditions` in apps/web/src/server/http.ts, after the person check
 * of ./client-person) with the active household by that same rule, before the route does anything: not a uuid is a
 * 422 `VALIDATION`; another household, or none, is a 409 `HOUSEHOLD_CHANGED` (errors.ts). A client recognises it by
 * that code, reads the current household again (`GET /me`, or the page), sends nothing again by itself and keeps
 * what the person typed where the screen stays. It is a precondition only, never authorization: the request still
 * acts in the active household its session reads, and a matching header allows nothing more than none.
 *
 * Without the header (an older client, a request sent before the client knew a household, a write about the person)
 * a request is handled as before and costs no extra read.
 *
 * WHICH WRITES carry it (`sendsHousehold`, used by both clients so that they agree): every request other than a read
 * (GET, HEAD), except the writes below, which are about the person or about which household is active rather than
 * into it. A new route needs nothing to be covered; a new route about the person or the choice of household is added
 * to `PERSON_WRITES`.
 */
export const CLIENT_HOUSEHOLD_HEADER = "x-cellr-household";

/**
 * The writes that never carry the header, as paths under /api/v1 (the path itself and everything below it):
 * - `/auth`: signing in and out;
 * - `/me`: the person's profile, consent, avatar, handle, PIN, export and account deletion;
 * - `/households`: making, joining, renaming, leaving and inviting to a household, and choosing the active one (a
 *   switch on purpose must never be refused for being one);
 * - `/feedback`, `/events`, `/push`, `/friends`, `/sharing`: the person's own messages, product events, notifications,
 *   friends and what those may see;
 * - `/blocks`, `/reports`: whom a person blocks, and a report of a person or their words. They are about two people,
 *   whichever household is active, and must work at once;
 * - `/catalog-contribution`: whether the wines this person confirms may help the shared list, in every household of
 *   theirs. Taking that back must never be refused for a switch made elsewhere.
 */
export const PERSON_WRITES = [
  "/auth",
  "/me",
  "/households",
  "/feedback",
  "/events",
  "/push",
  "/friends",
  "/sharing",
  "/blocks",
  "/reports",
  "/catalog-contribution",
] as const;

/** Whether a request to `path` (under /api/v1, a query allowed) with `method` names the household it is meant for. */
export function sendsHousehold(method: string, path: string): boolean {
  const verb = method.toUpperCase();
  if (verb === "GET" || verb === "HEAD") return false;
  const bare = path.split("?")[0] ?? path;
  return !PERSON_WRITES.some((p) => bare === p || bare.startsWith(`${p}/`));
}
