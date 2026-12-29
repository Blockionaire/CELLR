import "server-only";
import { z, ZodError, type ZodType } from "zod";
import {
  AI_CONSENT_CLIENT_HEADER,
  CLIENT_HOUSEHOLD_HEADER,
  CLIENT_PERSON_HEADER,
  CONSENT_REQUIRED_OLDER_CLIENT,
  DomainError,
  ERROR_HTTP_STATUS,
  forOlderClient,
  FUTURE_VINTAGE,
  isDomainError,
  utf8Bytes,
  type ApiErrorBody,
} from "@cellr/domain";
import { createCellarRepository } from "./cellar/repository";
import { requireContext, type RequestContext } from "./context";
import { claimsBearer, parseBearer } from "./db/session";
import { getTrustedDemoOrigins } from "./env";
import { sessionWrittenThisRequest } from "./db/session-writes";
import { baseHeaders, jsonResponse } from "./http-response";
import { logError } from "./log";

// The response shape lives in http-response.ts; it is exported from here too, so route handlers keep one import.
export { jsonResponse };

export const MAX_BODY_BYTES = 64 * 1024;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function errorResponse(error: unknown): Response {
  const domainError = isDomainError(error)
    ? error
    : error instanceof ZodError
      ? new DomainError("VALIDATION")
      : new DomainError("INTERNAL", undefined, { cause: error, retryable: true });

  if (domainError.code === "INTERNAL") logError("api_error", domainError.cause ?? domainError);

  const limit = domainError.code === "RATE_LIMITED" ? domainError.limit : null;
  const body: ApiErrorBody = {
    error: {
      code: domainError.code,
      message: domainError.message,
      retryable: domainError.retryable,
      // which per-person limit it was and when the person can go on (the app says it in their words)
      ...(limit ? { limit } : {}),
    },
  };
  const res = jsonResponse(body, ERROR_HTTP_STATUS[domainError.code]);
  if (limit?.retryAfterSeconds) res.headers.set("Retry-After", String(limit.retryAfterSeconds));
  return res;
}

/** The caller's well-formed bearer token (a native client), or null: a browser, or a header that does not parse. */
export function bearerToken(request: Request): string | null {
  return parseBearer(request.headers.get("authorization"));
}

/**
 * The caller names the Bearer scheme, well-formed or not: a native client (or something posing as one), which is
 * resolved by its token or by nobody, never by the cookie session (`resolveSession`).
 */
export function namesBearer(request: Request): boolean {
  return claimsBearer(request.headers.get("authorization"));
}

/**
 * The bearer token this request was resolved by, or null for a cookie session. Only a context that `resolveSession`
 * built from the token itself (`via: "bearer"`, so the token has just been verified) yields one: whatever is done
 * with it is done with a verified token, never with whatever the header happened to say.
 */
export function verifiedBearer(request: Request, ctx: RequestContext): string | null {
  return ctx.via === "bearer" ? bearerToken(request) : null;
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * CSRF defence for cookie-authenticated requests: a state-changing request must come from our own
 * origin. It exempts nobody, whatever the Authorization header says. The one exemption, for a native client's bearer
 * token, is granted by `authed` alone, because there the request is then resolved by that token and never by cookies.
 * The sign-in routes (`open`) and the admin forms get none: they write session cookies, send mail or act on the
 * admin's cookie session, so a bearer header changes nothing about whom they act for.
 *
 * One exception, for the local demonstration only: a request that reached this server on a loopback host (the
 * Codespaces port forward delivers it as localhost) from exactly one of the trusted demo origins (this server's own
 * configuration, `getTrustedDemoOrigins`). Not a pattern, not a domain: the one forwarded address of this server's port.
 */
export function checkOrigin(
  request: Request,
  demoOrigins: ReadonlySet<string> = getTrustedDemoOrigins(),
): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;

  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) throw new DomainError("FORBIDDEN");
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    throw new DomainError("FORBIDDEN");
  }
  if (originUrl.host === host) return;
  if (origin === originUrl.origin && demoOrigins.has(origin) && isLoopbackHost(host)) return;
  throw new DomainError("FORBIDDEN");
}

function isLoopbackHost(host: string): boolean {
  try {
    return LOOPBACK_HOSTNAMES.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/**
 * Reads and validates a JSON body. `optional` allows an empty body (the schema then sees `{}` so
 * defaults apply). Oversized or non-JSON bodies are rejected before parsing.
 */
export async function readJson<T>(
  request: Request,
  schema: ZodType<T>,
  options: { optional?: boolean; maxBytes?: number; tooLarge?: string } = {},
): Promise<T> {
  const limit = options.maxBytes ?? MAX_BODY_BYTES;
  const tooLarge = options.tooLarge ?? "That request is too large.";
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > limit) throw new DomainError("VALIDATION", tooLarge);

  const text = await request.text();
  if (utf8Bytes(text) > limit) throw new DomainError("VALIDATION", tooLarge);

  let raw: unknown = {};
  if (text.trim() !== "") {
    if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
      throw new DomainError("VALIDATION");
    }
    try {
      raw = JSON.parse(text);
    } catch {
      throw new DomainError("VALIDATION");
    }
  } else if (!options.optional) {
    throw new DomainError("VALIDATION");
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    // said by name: an older app, and a photo of a batch, can then point to the year
    const future = parsed.error.issues.some((issue) => issue.message === FUTURE_VINTAGE);
    throw future ? new DomainError("VALIDATION", FUTURE_VINTAGE) : new DomainError("VALIDATION");
  }
  return parsed.data;
}

/** The most one upload may carry: a label photo and its small copy (hosting platforms stop at ~4.5 MB). */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Reads a multipart form (a photo upload), refusing anything oversized before it is buffered. */
export async function readForm(request: Request, maxBytes = MAX_UPLOAD_BYTES): Promise<FormData> {
  // The size must be declared up front: a body that doesn't say how big it is would be buffered whole first.
  const declared = Number(request.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0) throw new DomainError("VALIDATION");
  if (declared > maxBytes)
    throw new DomainError("UPLOAD_REJECTED", "That photo is too large. Try a smaller one.");
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("multipart/form-data"))
    throw new DomainError("VALIDATION");
  try {
    return await request.formData();
  } catch {
    throw new DomainError("VALIDATION");
  }
}

/**
 * A photo, for the signed-in person's own screens. The address of a photo never changes what it shows, so
 * the browser may keep it; "private" stops shared caches from ever holding someone's cellar.
 */
export function imageResponse(
  bytes: Uint8Array,
  options: {
    changes?: boolean;
    noStore?: boolean;
    /** It stands in for a better one that may come: kept for a day, not for a year. */
    forNow?: boolean;
    type?: "image/jpeg" | "image/png" | "image/webp";
  } = {},
): Response {
  const headers = new Headers({
    "Content-Type": options.type ?? "image/jpeg",
    // A straightened label can be redone under the same address, so that one is always checked again. A photo whose
    // access can be taken away (a profile photo, once someone leaves the household) is never kept at all: every
    // showing asks the server, so a revoked viewer or the next account on the same browser can't see it from cache.
    "Cache-Control": options.noStore
      ? "private, no-store"
      : options.changes
        ? "private, no-cache"
        : options.forNow
          ? "private, max-age=86400"
          : "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
    "Content-Length": String(bytes.byteLength),
  });
  return new Response(new Blob([new Uint8Array(bytes)]), { status: 200, headers });
}

type RouteContext<P> = { params: Promise<P> };

/**
 * An answer that carries a session cookie written in this request (a refresh, a sign-in, a sign-out) is never cached,
 * an image's included; an answer without one keeps its own Cache-Control. JSON answers are private, no-store anyway.
 */
async function sent(response: Response): Promise<Response> {
  if (!(await sessionWrittenThisRequest())) return response;
  try {
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    // headers that cannot be changed (a redirect, a fetched answer): the same answer, copied
    const copy = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers),
    });
    copy.headers.set("Cache-Control", "private, no-store");
    return copy;
  }
}

/** Handler results: a Response is passed through, `undefined` becomes 204, anything else is JSON 200. */
function toResponse(result: unknown): Response {
  if (result instanceof Response) return result;
  if (result === undefined) return new Response(null, { status: 204, headers: baseHeaders() });
  return jsonResponse(result);
}

export function created(body: unknown): Response {
  return jsonResponse(body, 201);
}

/**
 * Route that needs no session (sign-in itself). Always origin-checked, a bearer header included: these routes write
 * session cookies or send mail, and a token in the header is not what they act on.
 */
export function open<P = Record<string, never>>(
  handler: (args: { request: Request; params: P }) => Promise<unknown>,
): (request: Request, context: RouteContext<P>) => Promise<Response> {
  return async (request, context) => {
    try {
      checkOrigin(request);
      return await sent(toResponse(await handler({ request, params: await context.params })));
    } catch (error) {
      return sent(errorResponse(error));
    }
  };
}

/** A path id must be a UUID; anything else is simply "not found" (never a validation hint). */
export function uuidParam(value: string): string {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new DomainError("NOT_FOUND");
  return parsed.data;
}

/**
 * Route that requires a signed-in user (cookie session or bearer token).
 *
 * A request with a well-formed bearer token (a native client, which sends no Origin) skips the origin check: it is
 * resolved by that token alone, verified by `resolveSession`, never by cookies, so a cross-site page has no session
 * to ride on. Every other request, a malformed bearer included, is origin-checked before anything else.
 *
 * A client that does not say it knows about AI consent (no `x-cellr-ai-consent: 1`: a tab opened before, an older app
 * build) is answered as it understands: `reason: "consent"` becomes `"ai-off"`, and a 403 `CONSENT_REQUIRED` says to
 * reload or update, since such a client shows the server's own words for a code it does not know and has no card to
 * agree with. The refusal itself stands: nothing is sent to the AI either way.
 *
 * What the client says it was put together for is checked next (`clientPreconditions`), after the session is verified
 * and before the route runs.
 *
 * `startedAt`: when the route was entered, before the origin check and the session lookup. A route with a deadline of
 * its own (`maxDuration`) counts from this.
 */
export function authed<P = Record<string, never>>(
  handler: (args: {
    request: Request;
    params: P;
    ctx: RequestContext;
    startedAt: number;
  }) => Promise<unknown>,
): (request: Request, context: RouteContext<P>) => Promise<Response> {
  return async (request, context) => {
    const startedAt = Date.now();
    try {
      const viaToken = bearerToken(request) !== null;
      if (!viaToken) checkOrigin(request);
      const ctx = await requireContext(request);
      // The exemption holds only for a request its token resolved. resolveSession never resolves a well-formed
      // bearer by cookies; this keeps the exemption honest should that ever change.
      if (viaToken && ctx.via !== "bearer") throw new DomainError("FORBIDDEN");
      await clientPreconditions(request, ctx);
      const result = await handler({ request, params: await context.params, ctx, startedAt });
      return await sent(
        toResponse(
          knowsConsent(request) || result instanceof Response ? result : forOlderClient(result),
        ),
      );
    } catch (error) {
      // every refusal goes through sent() too, clientPreconditions' included: one that also renewed the session
      // carries its cookie and must not be cached
      return sent(
        errorResponse(
          !knowsConsent(request) && isDomainError(error) && error.code === "CONSENT_REQUIRED"
            ? new DomainError("CONSENT_REQUIRED", CONSENT_REQUIRED_OLDER_CLIENT)
            : error,
        ),
      );
    }
  };
}

/**
 * What the client says its request was put together for, against the verified session: after the session, before
 * the route, so a refusal here has done nothing. Preconditions only, never authorization: what the request may do is
 * decided by the session, as without them. One check per header, each with its own code:
 *
 * - `x-cellr-person` (packages/domain/src/client-person.ts): the person whose screens it shows. Someone else than
 *   the session (another account signed in on this browser or device since): 409 `PERSON_CHANGED`.
 * - `x-cellr-household` (packages/domain/src/client-household.ts): on a write into the household, the household it
 *   believes is active. Not a uuid: 422 `VALIDATION`. Another household than the active one by the services' own
 *   rule (`getActiveHousehold`: the profile's pointer, else the first household), or none: 409 `HOUSEHOLD_CHANGED`.
 *   One read, only when the header is sent.
 *
 * In that order: a request for someone else is refused as that, whatever household it names.
 */
async function clientPreconditions(request: Request, ctx: RequestContext): Promise<void> {
  const person = request.headers.get(CLIENT_PERSON_HEADER);
  if (person !== null && person !== ctx.userId) throw new DomainError("PERSON_CHANGED");

  const household = request.headers.get(CLIENT_HOUSEHOLD_HEADER);
  if (household === null) return;
  if (!householdId.safeParse(household).success) throw new DomainError("VALIDATION");
  const active = await createCellarRepository(ctx.db).getActiveHousehold(ctx.userId);
  if (active?.id !== household.toLowerCase()) throw new DomainError("HOUSEHOLD_CHANGED");
}

const householdId = z.uuid();

/** The client says it knows about AI consent: it shows the reason `consent` and asks for consent on a 403. */
const knowsConsent = (request: Request) => request.headers.get(AI_CONSENT_CLIENT_HEADER) === "1";

/**
 * The request says whose screens it was put together for (`x-cellr-person`), and `authed` found that to be the
 * signed-in person: what it carries from the client (a conversation so far) may be used as theirs. Without it, a
 * route that would hand client-held context to the AI uses only what the request itself asks
 * (packages/domain/src/client-person.ts).
 */
export const confirmsPerson = (request: Request) =>
  request.headers.get(CLIENT_PERSON_HEADER) !== null;
