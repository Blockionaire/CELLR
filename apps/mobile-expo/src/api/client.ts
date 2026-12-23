import type { ErrorCode } from "@cellr/domain";
import { RenewalError, SignedOutError } from "../auth/tokens";
import type { MultipartBody } from "./multipart";
import { HOUSEHOLD_CHANGED, householdHeader } from "./household-header";

/**
 * The client's only way to CELLR's data: /api/v1 with `Authorization: Bearer`, never cookies
 * (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.3). The native `fetch` sends no `Origin` and is not subject to CORS.
 *
 * On a 401 the session is renewed once and the call retried once (§3.4). The renewal is the session manager's
 * single-flight one, so five calls that are refused together cause one renewal. Resending a write after a 401 is
 * safe: `authed` refuses the token before the handler runs, so nothing was done the first time.
 *
 * A write that must not happen twice carries the API's own key (a bottle add's `idempotencyKey`, §3.3). This client
 * never resends a write by itself after a network failure: the caller decides, with the same key.
 *
 * A request belongs to the session generation it started in (`epoch()`). When that generation has ended by the time
 * an answer comes (sign-out, or another account signed in), the request is neither retried nor resolved: it rejects
 * with SignedOutError, so nothing of one account is ever sent or answered under the next one's token.
 */

/** A failed API call, with a code the UI can word. `NETWORK`: the server was never reached. */
export class ApiError extends Error {
  readonly code: ErrorCode | "NETWORK";
  readonly retryable: boolean;
  /** The server's own sentence, when it sent one. */
  readonly serverMessage: string | null;
  /**
   * For a refusal by a limit (429): in how many seconds the person can go on, when the server says so (the body's
   * `error.limit.retryAfterSeconds`, or a `Retry-After` header in seconds). Null when it does not say.
   */
  readonly retryAfterSeconds: number | null;

  constructor(
    code: ErrorCode | "NETWORK",
    message: string,
    retryable: boolean,
    retryAfterSeconds: number | null = null,
  ) {
    super(message || code);
    this.name = "ApiError";
    this.code = code;
    this.retryable = retryable;
    this.serverMessage = message || null;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * The server refused a household write because the household it was meant for is no longer the active one (409,
 * api/household-header.ts). Nothing was done; the app's `GET /me` is out of date.
 */
export const householdChanged = (error: unknown): boolean =>
  error instanceof ApiError && (error.code as string) === HOUSEHOLD_CHANGED;

/** A number of seconds the server gave, if it is a plausible one: whole, positive, at most a day. */
export function retrySeconds(value: unknown): number | null {
  const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 86_400 ? n : null;
}

export interface ApiSession {
  accessToken(): Promise<string>;
  renew(rejected?: string): Promise<string>;
  /** The session's generation (session.ts): changes on every sign-in and wipe, not on a renewal. */
  epoch(): number;
}

export interface RequestOptions {
  signal?: AbortSignal;
  /**
   * The session generation this request belongs to, when its work began before the call (the scan reads its files
   * first): taken from `generation()` at that moment. The request is refused (SignedOutError) if it has ended.
   */
  generation?: number;
  /**
   * Runs right before every send, the first and the retry after a 401, so after any wait for a token: throwing
   * stops the request there (the work it was for has been cancelled). A request already sent is not called back.
   */
  beforeSend?: () => void;
}

export interface ApiClient {
  /** The session's generation now (session.ts `epoch`), for work that must stay within one session. */
  generation(): number;
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  /** A JSON body. */
  post<T>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
  patch<T>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
  /**
   * A JSON body that replaces what was there (a tasting note, a favourite, the active household): sending it twice
   * changes nothing.
   */
  put<T>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
  /**
   * No body (`DELETE /storage/:id`, api/places.ts; `DELETE /bottles/:id/tasting`, api/tastings.ts), or a JSON one for
   * a route that reads it: `DELETE /me { email }` (api/me.ts).
   */
  delete<T>(path: string, options?: RequestOptions, body?: unknown): Promise<T>;
  /** A multipart body (a photo), as bytes (api/multipart.ts), sent with its type and its length. */
  postMultipart<T>(path: string, body: MultipartBody, options?: RequestOptions): Promise<T>;
}

/** What goes in a request besides the token. */
type Payload =
  { kind: "none" } | { kind: "json"; text: string } | { kind: "bytes"; body: MultipartBody };

/**
 * The most one upload may carry: the server's own limit (MAX_UPLOAD_BYTES, apps/web/src/server/http.ts). A bigger
 * body is refused here, before anything is sent.
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** How long one request may take before it counts as "not reached". */
export const REQUEST_TIMEOUT_MS = 20_000;

/** The header the server's `parseBearer` accepts. Built in one place so that every call is sent the same way. */
export const bearer = (accessToken: string): string => `Bearer ${accessToken}`;

/** Aborts after `ms`, or as soon as the caller's own signal does. */
export function deadline(
  ms: number,
  outer?: AbortSignal,
): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const onAbort = () => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener("abort", onAbort);
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    },
  };
}

/** A response, read whole: its body is part of the answer, read within the request's deadline. */
interface Answer {
  status: number;
  ok: boolean;
  /** The parsed JSON body; null when it could not be read. */
  body: unknown;
  readable: boolean;
  /** The `Retry-After` header, as sent (a limit's refusal). */
  retryAfter: string | null;
}

/** Waits for `work` until the signal aborts, whether or not the work itself listens to the signal. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error("aborted"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error("aborted"));
    signal.addEventListener("abort", onAbort);
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

export function createApiClient(options: {
  /** The environment's origin, fixed at build time. */
  baseUrl: string;
  session: ApiSession;
  fetch?: Fetch;
  timeoutMs?: number;
  /**
   * The household the app believes is active (its latest `GET /me`), sent with every household write
   * (api/household-header.ts). Undefined or null: not known, nothing is sent.
   */
  expectedHousehold?: () => string | null | undefined;
  /** Told when the server refused a write for that reason, so the app fetches `GET /me` again. */
  onHouseholdChanged?: () => void;
}): ApiClient {
  const { baseUrl, session, expectedHousehold, onHouseholdChanged } = options;
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  const token = async (get: () => Promise<string>): Promise<string> => {
    // A renewal may keep trying for a while when Auth does not answer. The screen stops waiting after the timeout;
    // the renewal itself is NOT abandoned (the session manager still stores its result), because walking away from
    // a refresh token that may have been spent is how a session gets lost.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ApiError("NETWORK", "", true)), timeoutMs);
    });
    try {
      return await Promise.race([get(), late]);
    } catch (error) {
      // Auth could not be reached to renew: to the screen that is the same as the API not being reached.
      if (error instanceof RenewalError) throw new ApiError("NETWORK", "", true);
      throw error; // SignedOutError / SessionEndedError: the app is already on its way to the sign-in screen
    } finally {
      clearTimeout(timer);
    }
  };

  const send = async (
    method: string,
    path: string,
    accessToken: string,
    payload: Payload,
    outer?: AbortSignal,
  ): Promise<Answer> => {
    const { signal, done } = deadline(timeoutMs, outer);
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: bearer(accessToken),
      ...householdHeader(method, path, expectedHousehold?.()),
    };
    if (payload.kind === "json") headers["content-type"] = "application/json";
    if (payload.kind === "bytes") {
      headers["content-type"] = payload.body.contentType;
      // The server refuses an upload that does not declare its size (readForm).
      headers["content-length"] = String(payload.body.bytes.byteLength);
    }
    try {
      const response = await doFetch(`${baseUrl}/api/v1${path}`, {
        method,
        headers,
        // No cookie is ever sent or stored: the token is the whole of the session (protocol T9).
        credentials: "omit",
        signal,
        ...(payload.kind === "json" ? { body: payload.text } : {}),
        ...(payload.kind === "bytes" ? { body: payload.body.bytes } : {}),
      });
      // Expo's fetch resolves as soon as the headers are in: the body is read under the same deadline, so a body
      // that never comes ends in a failure, and the generation check after this covers the body too.
      const { status, ok } = response;
      const retryAfter = response.headers?.get("retry-after") ?? null;
      if (status === 204) return { status, ok, body: undefined, readable: true, retryAfter };
      try {
        const body: unknown = await untilAborted(response.json(), signal);
        return { status, ok, body, readable: true, retryAfter };
      } catch (error) {
        if (outer?.aborted) throw error;
        return { status, ok, body: null, readable: false, retryAfter };
      }
    } catch (error) {
      if (outer?.aborted) throw error; // the screen cancelled it; not a network failure
      throw new ApiError("NETWORK", "", true);
    } finally {
      done();
    }
  };

  async function request<T>(
    method: string,
    path: string,
    payload: Payload,
    options: RequestOptions = {},
  ): Promise<T> {
    const { signal } = options;
    const started = options.generation ?? session.epoch();
    /** Throws when the generation this request started in has ended. */
    const stillOurs = () => {
      if (session.epoch() !== started) throw new SignedOutError();
    };
    stillOurs(); // work begun for a session that has ended since sends nothing
    let accessToken = await token(() => session.accessToken());
    stillOurs();
    options.beforeSend?.();
    let answer = await send(method, path, accessToken, payload, signal);
    stillOurs(); // an answer (body included) for someone signed out since: not retried, not used
    if (answer.status === 401) {
      const rejected = accessToken;
      accessToken = await token(() => session.renew(rejected));
      stillOurs();
      options.beforeSend?.(); // cancelled while the token was renewed: no second request
      answer = await send(method, path, accessToken, payload, signal);
      stillOurs();
    }

    if (answer.status === 204) return undefined as T;
    if (answer.ok) {
      // A success whose body cannot be read (cut off on the way) is not a success: a write may or may not have
      // happened, so it is a failure the caller may retry.
      if (!answer.readable) throw new ApiError("NETWORK", "", true);
      return answer.body as T;
    }
    const error = (
      answer.body as {
        error?: {
          code?: ErrorCode;
          message?: string;
          retryable?: boolean;
          /** A limit's refusal (429): which limit, and when the person can go on (not on every server yet). */
          limit?: { retryAfterSeconds?: unknown } | null;
        };
      } | null
    )?.error;
    const failure = new ApiError(
      error?.code ?? (answer.status === 401 ? "UNAUTHENTICATED" : "INTERNAL"),
      error?.message ?? "",
      error?.retryable ?? answer.status >= 500,
      retrySeconds(error?.limit?.retryAfterSeconds) ?? retrySeconds(answer.retryAfter),
    );
    // The household this write was meant for is not the active one any more: the app's `GET /me` is out of date.
    if (householdChanged(failure)) onHouseholdChanged?.();
    throw failure;
  }

  const asJson = (body: unknown): Payload => ({ kind: "json", text: JSON.stringify(body) });
  return {
    generation: () => session.epoch(),
    get: (path, options) => request("GET", path, { kind: "none" }, options),
    post: (path, body, options) => request("POST", path, asJson(body), options),
    patch: (path, body, options) => request("PATCH", path, asJson(body), options),
    put: (path, body, options) => request("PUT", path, asJson(body), options),
    delete: (path, options, body) =>
      request("DELETE", path, body === undefined ? { kind: "none" } : asJson(body), options),
    postMultipart: (path, body, options) => {
      if (body.bytes.byteLength > MAX_UPLOAD_BYTES)
        return Promise.reject(
          new ApiError("UPLOAD_REJECTED", "That photo is too large. Try a smaller one.", false),
        );
      return request("POST", path, { kind: "bytes", body }, options);
    },
  };
}
