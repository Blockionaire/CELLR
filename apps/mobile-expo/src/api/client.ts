import {
  AI_CONSENT_CLIENT_HEADER,
  CLIENT_PERSON_HEADER,
  ownErrorOf,
  type ErrorCode,
} from "@cellr/domain";
import { RenewalError, SignedOutError } from "../auth/tokens";
import type { MultipartBody } from "./multipart";
import { householdHeader } from "./household-header";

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
  /** Our server's own sentence, when it sent one: never the hosting platform's (`ownErrorOf`). */
  readonly serverMessage: string | null;
  /**
   * For a refusal by a limit (429): in how many seconds the person can go on, when the server says so (the body's
   * `error.limit.retryAfterSeconds`, or a `Retry-After` header in seconds). Null when it does not say.
   */
  readonly retryAfterSeconds: number | null;
  /**
   * The HTTP status of the answer the code came with. Null when there was no answer (`NETWORK`) or the app refused
   * before sending. A caller that must be certain something did not happen (deleting the account) reads it next to
   * the code: a code alone may come from a body this app does not know.
   */
  readonly status: number | null;

  constructor(
    code: ErrorCode | "NETWORK",
    message: string,
    retryable: boolean,
    retryAfterSeconds: number | null = null,
    status: number | null = null,
  ) {
    super(message || code);
    this.name = "ApiError";
    this.code = code;
    this.retryable = retryable;
    this.serverMessage = message || null;
    this.retryAfterSeconds = retryAfterSeconds;
    this.status = status;
  }
}

/**
 * The server refused a household write because the household it was meant for is no longer the active one (409,
 * api/household-header.ts). Nothing was done; the app's `GET /me` is out of date.
 */
export const householdChanged = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "HOUSEHOLD_CHANGED";

/**
 * A write refused here, before anything was sent: the phone has no connection, or shows a saved copy the server has not
 * confirmed (offline/connection.ts). To every screen it is "not reached"; unlike any other `NETWORK` failure it is
 * certain that nothing happened (write-runner.ts, `mayHaveHappened`), and nothing is kept to be sent later.
 */
export class NotSentError extends ApiError {
  constructor() {
    super("NETWORK", "", true);
    this.name = "NotSentError";
  }
}

/** A number of seconds the server gave, if it is a plausible one: whole, positive, at most a day. */
export function retrySeconds(value: unknown): number | null {
  const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 86_400 ? n : null;
}

/**
 * Sent with every request to CELLR (`x-cellr-ai-consent: 1`): this build knows about AI consent (WP3), shows the reason
 * "consent" and asks. Without it the server treats the app as an older build (reason "ai-off", and a 403 that says to
 * reload or update). The sign-out call and the picture requests send it too.
 */
export const CONSENT_AWARE: Readonly<Record<string, string>> = { [AI_CONSENT_CLIENT_HEADER]: "1" };

/**
 * The server's refusal of a request made for someone else than the session's user (finding H5): the person header
 * (`CLIENT_PERSON_HEADER`, the domain's client-person.ts) or a `userId` in the body (the strict `PATCH /me`) names
 * another account. Recognised by this code alone, never by its sentence.
 */
const PERSON_REFUSAL: ErrorCode = "PERSON_CHANGED";

/**
 * The session changed under the screen (409 PERSON_CHANGED). Never retried: what the request was for is dropped,
 * and the session's data and consent are read again (`onPersonChanged`).
 */
export class PersonChangedError extends ApiError {
  constructor(message: string) {
    super(PERSON_REFUSAL, message, false);
    this.name = "PersonChangedError";
  }
}

export interface ApiSession {
  accessToken(): Promise<string>;
  renew(rejected?: string): Promise<string>;
  /**
   * The user id of the session `accessToken` belongs to (the same TokenSet, session.ts), or null when that token is
   * no longer this session's: sent as the person header. Without it no person header is sent.
   */
  person?(accessToken: string): string | null;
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
  /**
   * The household this request is meant for (api/household-header.ts), when its work began earlier for a household of
   * its own (a scan's steps: the household the scan was started in). Left out: the household the app's screens show
   * when the request starts (`expectedHousehold`). Null: none is named.
   */
  household?: string | null;
  /**
   * How long this request may take, when its answer needs longer than most (api/insight.ts, api/export.ts). Left out:
   * the client's own time (REQUEST_TIMEOUT_MS). Renewing the token keeps the client's own time either way.
   */
  timeoutMs?: number;
  /** Nobody waits for this one: it does not count in `onWaiting` (offline/filler.ts). */
  quiet?: boolean;
  /**
   * The version of what is changed that the change was made from (a place's `revision`), sent as `If-Match` as the
   * website does: the server refuses the change when it is no longer the latest, and nothing is saved.
   */
  ifMatch?: string;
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
  /** The same, for a photo that replaces the one there was (the profile photo, api/me.ts). */
  putMultipart<T>(path: string, body: MultipartBody, options?: RequestOptions): Promise<T>;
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

/** How long one request may take before it counts as "not reached", unless it names a time of its own. */
export const REQUEST_TIMEOUT_MS = 20_000;
/**
 * How long a read goes on while the iPhone says there is no connection. It is still sent, since iOS can be wrong, but a
 * dead connection does not always fail by itself, and renewing a token keeps trying: nobody looks at an empty page for
 * that.
 */
export const OFFLINE_WAIT_MS = 5_000;

/** What the iPhone says about its connection (offline/connection.ts). */
export interface PhoneOffline {
  now(): boolean;
  subscribe(listener: () => void): () => void;
}

/** Runs `end` after `ms`, or `OFFLINE_WAIT_MS` after the iPhone lost its connection and did not get it back. */
function patience(ms: number, end: () => void, offline: PhoneOffline | undefined): () => void {
  const timer = setTimeout(end, ms);
  let soon: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    if (offline?.now()) soon ??= setTimeout(end, OFFLINE_WAIT_MS);
    else {
      clearTimeout(soon);
      soon = undefined;
    }
  };
  look();
  const leave = offline?.subscribe(look);
  return () => {
    clearTimeout(timer);
    clearTimeout(soon);
    leave?.();
  };
}

/** The header the server's `parseBearer` accepts. Built in one place so that every call is sent the same way. */
export const bearer = (accessToken: string): string => `Bearer ${accessToken}`;

/** Aborts after `ms`, or as soon as the caller's own signal does. */
export function deadline(
  ms: number,
  outer?: AbortSignal,
  offline?: PhoneOffline,
): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const stop = patience(ms, () => controller.abort(), offline);
  const onAbort = () => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener("abort", onAbort);
  return {
    signal: controller.signal,
    done: () => {
      stop();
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
    // a turn later: work that does listen says itself how it ended
    const onAbort = () => void setTimeout(() => reject(new Error("aborted")), 0);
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

/**
 * A response's JSON body, read under the same deadline as its request. Expo's fetch resolves as soon as the headers are
 * in, so a body that never comes would otherwise be waited for forever: this rejects when `signal` aborts. Every
 * client that reads an answer uses it (here, and auth/pin-sign-in.ts).
 */
export function readJsonWithin(response: Response, signal: AbortSignal): Promise<unknown> {
  return untilAborted(response.json() as Promise<unknown>, signal);
}

export function createApiClient(options: {
  /** The environment's origin, fixed at build time. */
  baseUrl: string;
  session: ApiSession;
  fetch?: Fetch;
  timeoutMs?: number;
  /**
   * Called once for each refusal of the person header (PersonChangedError), with the user the request was made for:
   * the runtime drops that person's cached data and reads `GET /me` (the session and consent) again.
   */
  onPersonChanged?: (userId: string | null) => void;
  /**
   * The household the app's screens show (its latest `GET /me`), sent with every household write
   * (api/household-header.ts): read once when a request starts, so its retry after a 401 names the same one.
   * Undefined or null: not known, nothing is sent.
   */
  expectedHousehold?: () => string | null | undefined;
  /**
   * Called for each refusal of the household header (409 `HOUSEHOLD_CHANGED`): the runtime reads `GET /me` again
   * (auth/person-recovery.ts). Nothing is resent.
   */
  onHouseholdChanged?: () => void;
  /** Whether anything but a read may be sent now (offline/connection.ts). Left out: always. */
  mayWrite?: () => boolean;
  /** Called for every answer in our server's own words, a refusal too: so there is a connection (offline/connection.ts). */
  onAnswer?: () => void;
  /** Called for every change that was sent and did not get through, or was refused: not one that was called off, nor of a session that ended. */
  onWriteFailed?: () => void;
  /** How many requests are under way that someone may be waiting for, whenever that changes. */
  onWaiting?: (count: number) => void;
  /** While the iPhone says there is no connection, a read waits `OFFLINE_WAIT_MS` at most. */
  offline?: PhoneOffline;
}): ApiClient {
  const { baseUrl, session, onPersonChanged, expectedHousehold, onHouseholdChanged } = options;
  const { mayWrite = () => true, onAnswer, onWriteFailed, onWaiting, offline: phone } = options;
  let waiting = 0;
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  const token = async (
    get: () => Promise<string>,
    offline: PhoneOffline | undefined,
  ): Promise<string> => {
    // A renewal may keep trying for a while when Auth does not answer. The screen stops waiting after the timeout;
    // the renewal itself is NOT abandoned (the session manager still stores its result), because walking away from
    // a refresh token that may have been spent is how a session gets lost.
    let stop: (() => void) | undefined;
    const late = new Promise<never>((_, reject) => {
      stop = patience(timeoutMs, () => reject(new ApiError("NETWORK", "", true)), offline);
    });
    try {
      return await Promise.race([get(), late]);
    } catch (error) {
      // Auth could not be reached to renew: to the screen that is the same as the API not being reached.
      if (error instanceof RenewalError) throw new ApiError("NETWORK", "", true);
      throw error; // SignedOutError / SessionEndedError: the app is already on its way to the sign-in screen
    } finally {
      stop?.();
    }
  };

  const send = async (
    method: string,
    path: string,
    accessToken: string,
    payload: Payload,
    household: string | null | undefined,
    { signal: outer, timeoutMs: ownMs = timeoutMs, ifMatch }: RequestOptions,
  ): Promise<Answer> => {
    // From the same session state as the token, looked up by the token itself: a token and a person of two
    // different accounts are never sent together. A session that can name its person and does not know this token
    // has moved on (signed out, or someone else signed in): the request is not sent at all, never sent unnamed.
    const person = session.person?.(accessToken) ?? null;
    if (session.person && person === null) throw new SignedOutError();
    const { signal, done } = deadline(ownMs, outer, method === "GET" ? phone : undefined);
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: bearer(accessToken),
      ...CONSENT_AWARE,
      ...householdHeader(method, path, household),
    };
    if (person !== null) headers[CLIENT_PERSON_HEADER] = person;
    if (ifMatch) headers["if-match"] = `"${ifMatch}"`;
    if (payload.kind === "json") headers["content-type"] = "application/json";
    if (payload.kind === "bytes") {
      headers["content-type"] = payload.body.contentType;
      // The server refuses an upload that does not declare its size (readForm).
      headers["content-length"] = String(payload.body.bytes.byteLength);
    }
    try {
      const sent = doFetch(`${baseUrl}/api/v1${path}`, {
        method,
        headers,
        // No cookie is ever sent or stored: the token is the whole of the session (protocol T9).
        credentials: "omit",
        signal,
        ...(payload.kind === "json" ? { body: payload.text } : {}),
        ...(payload.kind === "bytes" ? { body: payload.body.bytes } : {}),
      });
      // the wait ends with the deadline, also when the phone's own fetch does not notice that it was stopped
      const response = await untilAborted(sent, signal);
      // Expo's fetch resolves as soon as the headers are in: the body is read under the same deadline, so a body
      // that never comes ends in a failure, and the generation check after this covers the body too.
      const { status, ok } = response;
      const retryAfter = response.headers?.get("retry-after") ?? null;
      if (status === 204) return { status, ok, body: undefined, readable: true, retryAfter };
      try {
        return {
          status,
          ok,
          body: await readJsonWithin(response, signal),
          readable: true,
          retryAfter,
        };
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

  async function request<T>(...of: Parameters<typeof answerTo>): Promise<T> {
    const counts = !of[3]?.quiet;
    if (counts) onWaiting?.((waiting += 1));
    const started = session.epoch();
    try {
      return await answerTo<T>(...of);
    } catch (error) {
      const failed = error instanceof ApiError && !(error instanceof NotSentError);
      if (of[0] !== "GET" && failed && session.epoch() === started) onWriteFailed?.();
      throw error;
    } finally {
      if (counts) onWaiting?.((waiting -= 1));
    }
  }

  async function answerTo<T>(
    method: string,
    path: string,
    payload: Payload,
    options: RequestOptions = {},
  ): Promise<T> {
    const started = options.generation ?? session.epoch();
    /** Throws when the generation this request started in has ended. */
    const stillOurs = () => {
      if (session.epoch() !== started) throw new SignedOutError();
    };
    stillOurs(); // work begun for a session that has ended since sends nothing
    if (method !== "GET" && !mayWrite()) throw new NotSentError();
    // the household this request is meant for, the same for its retry after a 401
    const household = options.household !== undefined ? options.household : expectedHousehold?.();
    const offline = method === "GET" ? phone : undefined;
    let accessToken = await token(() => session.accessToken(), offline);
    stillOurs();
    options.beforeSend?.();
    let answer = await send(method, path, accessToken, payload, household, options);
    stillOurs(); // an answer (body included) for someone signed out since: not retried, not used
    if (answer.status === 401) {
      const rejected = accessToken;
      accessToken = await token(() => session.renew(rejected), offline);
      stillOurs();
      options.beforeSend?.(); // cancelled while the token was renewed: no second request
      answer = await send(method, path, accessToken, payload, household, options);
      stillOurs();
    }

    const own = answer.ok ? answer.readable : ownErrorOf(answer.status, answer.body) !== null;
    if (own) onAnswer?.();
    if (answer.status === 204) return undefined as T;
    if (answer.ok) {
      // A success whose body cannot be read (cut off on the way) is not a success: a write may or may not have
      // happened, so it is a failure the caller may retry.
      if (!answer.readable) throw new ApiError("NETWORK", "", true);
      return answer.body as T;
    }
    // Null: not our server's words but the hosting platform's. That is INTERNAL, whatever its status: a write may
    // have happened (write-runner.ts, `mayHaveHappened`), and its sentence is not for the person.
    const error = ownErrorOf(answer.status, answer.body);
    if (error?.code === PERSON_REFUSAL) {
      onPersonChanged?.(session.person?.(accessToken) ?? null);
      throw new PersonChangedError(error.message);
    }
    // a limit's refusal (429): when the person can go on (not on every server yet)
    const limit = error?.limit as { retryAfterSeconds?: unknown } | null | undefined;
    const failure = new ApiError(
      error?.code ?? (answer.status === 401 ? "UNAUTHENTICATED" : "INTERNAL"),
      error?.message ?? "",
      error?.retryable ?? answer.status >= 500,
      retrySeconds(limit?.retryAfterSeconds) ?? retrySeconds(answer.retryAfter),
      answer.status,
    );
    // The household this write was meant for is not the active one any more: the app's `GET /me` is out of date.
    if (householdChanged(failure)) onHouseholdChanged?.();
    throw failure;
  }

  const asJson = (body: unknown): Payload => ({ kind: "json", text: JSON.stringify(body) });
  const upload = <T>(
    method: "POST" | "PUT",
    path: string,
    body: MultipartBody,
    options?: RequestOptions,
  ): Promise<T> => {
    if (body.bytes.byteLength > MAX_UPLOAD_BYTES)
      return Promise.reject(
        new ApiError("UPLOAD_REJECTED", "That photo is too large. Try a smaller one.", false),
      );
    return request(method, path, { kind: "bytes", body }, options);
  };
  return {
    generation: () => session.epoch(),
    get: (path, options) => request("GET", path, { kind: "none" }, options),
    post: (path, body, options) => request("POST", path, asJson(body), options),
    patch: (path, body, options) => request("PATCH", path, asJson(body), options),
    put: (path, body, options) => request("PUT", path, asJson(body), options),
    delete: (path, options, body) =>
      request("DELETE", path, body === undefined ? { kind: "none" } : asJson(body), options),
    postMultipart: (path, body, options) => upload("POST", path, body, options),
    putMultipart: (path, body, options) => upload("PUT", path, body, options),
  };
}
