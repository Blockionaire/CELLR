import type { ErrorCode } from "@cellr/domain";
import { RenewalError, SignedOutError } from "../auth/tokens";
import type { MultipartBody } from "./multipart";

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

  constructor(code: ErrorCode | "NETWORK", message: string, retryable: boolean) {
    super(message || code);
    this.name = "ApiError";
    this.code = code;
    this.retryable = retryable;
    this.serverMessage = message || null;
  }
}

export interface ApiSession {
  accessToken(): Promise<string>;
  renew(rejected?: string): Promise<string>;
  /** The session's generation (session.ts): changes on every sign-in and wipe, not on a renewal. */
  epoch(): number;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface ApiClient {
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  /** A JSON body. */
  post<T>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
  patch<T>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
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

export function createApiClient(options: {
  /** The environment's origin, fixed at build time. */
  baseUrl: string;
  session: ApiSession;
  fetch?: Fetch;
  timeoutMs?: number;
}): ApiClient {
  const { baseUrl, session } = options;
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
  ): Promise<Response> => {
    const { signal, done } = deadline(timeoutMs, outer);
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: bearer(accessToken),
    };
    if (payload.kind === "json") headers["content-type"] = "application/json";
    if (payload.kind === "bytes") {
      headers["content-type"] = payload.body.contentType;
      // The server refuses an upload that does not declare its size (readForm).
      headers["content-length"] = String(payload.body.bytes.byteLength);
    }
    try {
      return await doFetch(`${baseUrl}/api/v1${path}`, {
        method,
        headers,
        // No cookie is ever sent or stored: the token is the whole of the session (protocol T9).
        credentials: "omit",
        signal,
        ...(payload.kind === "json" ? { body: payload.text } : {}),
        ...(payload.kind === "bytes" ? { body: payload.body.bytes } : {}),
      });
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
    signal?: AbortSignal,
  ): Promise<T> {
    const started = session.epoch();
    /** Throws when the generation this request started in has ended. */
    const stillOurs = () => {
      if (session.epoch() !== started) throw new SignedOutError();
    };
    let accessToken = await token(() => session.accessToken());
    stillOurs();
    let response = await send(method, path, accessToken, payload, signal);
    stillOurs(); // an answer for someone signed out since: not retried, not read
    if (response.status === 401) {
      const rejected = accessToken;
      accessToken = await token(() => session.renew(rejected));
      stillOurs();
      response = await send(method, path, accessToken, payload, signal);
      stillOurs();
    }

    if (response.status === 204) return undefined as T;
    if (response.ok) {
      // An answer that cannot be read (cut off on the way) is not a success: a write may or may not have happened,
      // so it is a failure the caller may retry, with the same key.
      try {
        return (await response.json()) as T;
      } catch {
        throw new ApiError("NETWORK", "", true);
      }
    }
    const json: unknown = await response.json().catch(() => null);
    const error = (
      json as { error?: { code?: ErrorCode; message?: string; retryable?: boolean } } | null
    )?.error;
    throw new ApiError(
      error?.code ?? (response.status === 401 ? "UNAUTHENTICATED" : "INTERNAL"),
      error?.message ?? "",
      error?.retryable ?? response.status >= 500,
    );
  }

  const asJson = (body: unknown): Payload => ({ kind: "json", text: JSON.stringify(body) });
  return {
    get: (path, options) => request("GET", path, { kind: "none" }, options?.signal),
    post: (path, body, options) => request("POST", path, asJson(body), options?.signal),
    patch: (path, body, options) => request("PATCH", path, asJson(body), options?.signal),
    postMultipart: (path, body, options) => {
      if (body.bytes.byteLength > MAX_UPLOAD_BYTES)
        return Promise.reject(
          new ApiError("UPLOAD_REJECTED", "That photo is too large. Try a smaller one.", false),
        );
      return request("POST", path, { kind: "bytes", body }, options?.signal);
    },
  };
}
