import type { ErrorCode } from "@cellr/domain";
import { RenewalError, SignedOutError } from "../auth/tokens";

/**
 * The client's only way to CELLR's data: /api/v1 with `Authorization: Bearer`, never cookies
 * (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.3). The native `fetch` sends no `Origin` and is not subject to CORS.
 *
 * On a 401 the session is renewed once and the call retried once (§3.4). The renewal is the session manager's
 * single-flight one, so five calls that are refused together cause one renewal.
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

export interface ApiClient {
  get<T>(path: string, options?: { signal?: AbortSignal }): Promise<T>;
}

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
    outer?: AbortSignal,
  ): Promise<Response> => {
    const { signal, done } = deadline(timeoutMs, outer);
    try {
      return await doFetch(`${baseUrl}/api/v1${path}`, {
        method,
        headers: { accept: "application/json", authorization: bearer(accessToken) },
        // No cookie is ever sent or stored: the token is the whole of the session (protocol T9).
        credentials: "omit",
        signal,
      });
    } catch (error) {
      if (outer?.aborted) throw error; // the screen cancelled it; not a network failure
      throw new ApiError("NETWORK", "", true);
    } finally {
      done();
    }
  };

  async function request<T>(method: string, path: string, signal?: AbortSignal): Promise<T> {
    const started = session.epoch();
    /** Throws when the generation this request started in has ended. */
    const stillOurs = () => {
      if (session.epoch() !== started) throw new SignedOutError();
    };
    let accessToken = await token(() => session.accessToken());
    stillOurs();
    let response = await send(method, path, accessToken, signal);
    stillOurs(); // an answer for someone signed out since: not retried, not read
    if (response.status === 401) {
      const rejected = accessToken;
      accessToken = await token(() => session.renew(rejected));
      stillOurs();
      response = await send(method, path, accessToken, signal);
      stillOurs();
    }

    if (response.status === 204) return undefined as T;
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = (
        json as { error?: { code?: ErrorCode; message?: string; retryable?: boolean } } | null
      )?.error;
      throw new ApiError(
        error?.code ?? (response.status === 401 ? "UNAUTHENTICATED" : "INTERNAL"),
        error?.message ?? "",
        error?.retryable ?? response.status >= 500,
      );
    }
    return json as T;
  }

  return {
    get: (path, options) => request("GET", path, options?.signal),
  };
}
