/**
 * WHO A CLIENT'S SCREENS BELONG TO: the person header.
 *
 * A browser tab (or an app) keeps what it showed: the cached `GET /me`, a chat so far, a photo waiting in a batch.
 * When someone else signs in elsewhere on the same browser, the cookie session changes under such a tab; what the
 * tab sends next would be acted on for the new person while it was put together for the previous one (for
 * example a Sommelier conversation of someone who declined the AI, sent to the AI under the consent of someone who
 * agreed).
 *
 * So a client sends, on every request to `/api/v1`, the `userId` of the `GET /me` its screens belong to:
 *
 *   x-cellr-person: <userId>
 *
 * The server compares it with the verified session at one place (`authed` in apps/web/src/server/http.ts) and,
 * when they differ, answers 409 `CONFLICT` with `OTHER_PERSON_MESSAGE` before the route does anything. It is a
 * precondition only, never authorization: who the request acts for is always the verified session, and a request
 * whose header matches is allowed nothing more than one without it.
 *
 * Without the header (a client from before, or a request sent before the client knew who it was signed in as) a
 * request is allowed as before, with one exception: what such a client says about the past is not trusted, so the
 * Sommelier history it sends is dropped before the prompt and its question is answered on its own (the
 * conversation route keeps no turns for it). A route that takes client-held context for the AI checks
 * `confirmsPerson` on the server (server/http.ts) the same way.
 *
 * A client that receives the 409 starts over for whoever is signed in now: it clears what it kept and loads again
 * (the web app reloads the page, as after signing out).
 */
export const CLIENT_PERSON_HEADER = "x-cellr-person";

/** The 409's sentence (known-messages.ts `aiConsentOtherPerson`), the same as a consent change for someone else. */
export const OTHER_PERSON_MESSAGE =
  "You are signed in as someone else now. Look at your choice about the AI again.";
