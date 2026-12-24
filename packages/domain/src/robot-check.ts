import { z } from "zod";

/**
 * The check that a person, and not a script, asks for an e-mailed code (docs/OPEN-SIGNUP.md, "The robot check").
 * Cloudflare Turnstile does it in the person's browser and gives a token; Supabase Auth has Cloudflare confirm that
 * token before it sends a code. CELLR only fetches the token and passes it on: it never judges one itself.
 *
 * The check itself is one small page of CELLR's own (ROBOT_CHECK_PAGE_PATH). The web shows it in a frame, the iPhone app
 * in a web view, and both read the same messages from it. So Cloudflare's script is loaded by that page alone. In the app
 * that is a real wall: the web view has no session. On the web it is not: the frame has the web app's own origin, so the
 * script could reach the page around it, and is trusted there as CELLR's own code is. A real wall needs another origin.
 */

/** A token as Cloudflare makes it: at most 2048 characters, used once, and good for five minutes. */
export const RobotCheckTokenSchema = z.string().min(1).max(2048);

/** `GET /api/v1/auth/check`, below /api/v1: whether a code can only be asked for after a check, and which one. */
export const SIGN_IN_CHECK_PATH = "/auth/check";
/** CELLR's own page with the check. The whole path: it answers a page, not JSON. */
export const ROBOT_CHECK_PAGE_PATH = "/api/v1/auth/robot-check";

/**
 * The check this code knows. Raise `version` whenever an app already in people's hands could no longer pass the check
 * as it is: those apps then say "please update" (`readSignInCheck`) instead of failing without a reason.
 */
export const SIGN_IN_CHECK = { kind: "turnstile", version: 1 } as const;

/** What `GET /api/v1/auth/check` answers. Null: no check, ask for a code as always. */
export interface SignInCheckAnswer {
  check: { kind: string; version: number } | null;
}

/**
 * What an answer of that route means to an app. `unknown`: there is a check, and this app is too old for it. Null: this
 * is not that route's answer at all (an error, or somebody else's page), which says nothing about a check.
 */
export function readSignInCheck(body: unknown): "off" | "known" | "unknown" | null {
  if (!body || typeof body !== "object" || !("check" in body)) return null;
  const { check } = body as { check: unknown };
  if (check === null) return "off";
  if (!check || typeof check !== "object") return null;
  const { kind, version } = check as Record<string, unknown>;
  return kind === SIGN_IN_CHECK.kind && version === SIGN_IN_CHECK.version ? "known" : "unknown";
}

/**
 * What the page tells whoever shows it (as JSON text in the app, as `{ cellrRobotCheck: … }` on the web):
 *  - `ready`: the page itself is there;
 *  - `asks`: Cloudflare wants the person to do something (tick a box), so there is no hurry any more;
 *  - `token`: passed;
 *  - `failed`: no token will come (Cloudflare could not be reached, or refused).
 */
export const RobotCheckMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("asks") }),
  z.object({ type: z.literal("token"), token: RobotCheckTokenSchema }),
  z.object({ type: z.literal("failed") }),
]);
export type RobotCheckMessage = z.infer<typeof RobotCheckMessageSchema>;

/** How long the check may take while it asks nothing of the person. After that: go on without a token. */
export const ROBOT_CHECK_SECONDS = 20;
