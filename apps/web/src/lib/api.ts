import { parseRateLimitInfo, type ErrorCode, type RateLimitInfo } from "@cellr/domain";
import { knownMessage, type KnownKey } from "./known-messages";

/** The error keys a screen's translator must know: one per code, plus the known server sentences. */
export type ErrorKey =
  | `errors.${ErrorCode | "network"}`
  | `errors.known.${KnownKey}`
  | `errors.limit.short.${HourlyLimit}`;

/** The hourly limits a person meets while digitising a cellar; each has its own short message (see limit-message). */
const HOURLY_LIMITS = ["scans", "uploads", "insights"] as const;
type HourlyLimit = (typeof HOURLY_LIMITS)[number];
const isHourlyLimit = (name: string): name is HourlyLimit =>
  (HOURLY_LIMITS as readonly string[]).includes(name);

/** A failed API call, with a code the UI can translate. `NETWORK` means we never reached the server. */
export class ApiError extends Error {
  readonly code: ErrorCode | "NETWORK";
  readonly retryable: boolean;
  /** True when the server sent its own wording (custom text beyond the code's default). */
  readonly serverMessage: string | null;
  /** RATE_LIMITED by a per-person limit: which one, and when the person can go on (null otherwise). */
  readonly limit: RateLimitInfo | null;

  constructor(
    code: ErrorCode | "NETWORK",
    message: string,
    retryable: boolean,
    limit: RateLimitInfo | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.retryable = retryable;
    this.serverMessage = message || null;
    this.limit = code === "RATE_LIMITED" ? limit : null;
  }
}

/** The per-person limit an error was refused by, or null (any other error, or a server that does not say). */
export const limitOf = (error: unknown): RateLimitInfo | null =>
  error instanceof ApiError ? error.limit : null;

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  headers?: Record<string, string>,
): Promise<T> {
  let response: Response;
  try {
    const init: RequestInit = { method, credentials: "same-origin" };
    if (signal) init.signal = signal;
    if (body instanceof FormData) {
      init.body = body; // the browser adds the multipart boundary itself
      if (headers) init.headers = headers;
    } else if (body !== undefined) {
      init.headers = { ...headers, "content-type": "application/json" };
      init.body = JSON.stringify(body);
    } else if (headers) {
      init.headers = headers;
    }
    response = await fetch(`/api/v1${path}`, init);
  } catch (error) {
    // A request the screen itself cancelled (a newer search replaced it) is not a network failure.
    if (signal?.aborted) throw error;
    throw new ApiError("NETWORK", "", true);
  }

  if (response.status === 204) return undefined as T;
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (
      json as {
        error?: { code?: ErrorCode; message?: string; retryable?: boolean; limit?: unknown };
      } | null
    )?.error;
    throw new ApiError(
      error?.code ?? "INTERNAL",
      error?.message ?? "",
      error?.retryable ?? response.status >= 500,
      parseRateLimitInfo(error?.limit),
    );
  }
  return json as T;
}

export const api = {
  /** `signal` lets the caller cancel a request that a newer one has replaced (search as you type). */
  get: <T>(path: string, options?: { signal?: AbortSignal }) =>
    request<T>("GET", path, undefined, options?.signal),
  /** `signal`: as for get (a search sent as a POST, so its words are not in an address). */
  post: <T>(path: string, body?: unknown, options?: { signal?: AbortSignal }) =>
    request<T>("POST", path, body ?? {}, options?.signal),
  /** Sends files (a photo); everything else goes as JSON. */
  upload: <T>(path: string, form: FormData, method: "POST" | "PUT" = "POST") =>
    request<T>(method, path, form),
  /** `ifMatch`: as for put (a rename the server applies only to the version it names). */
  patch: <T>(path: string, body: unknown, options?: { ifMatch?: string | undefined }) =>
    request<T>(
      "PATCH",
      path,
      body,
      undefined,
      options?.ifMatch ? { "if-match": `"${options.ifMatch}"` } : undefined,
    ),
  /** `ifMatch`: the revision the change was made against; the server refuses it when that is no longer current. */
  put: <T>(path: string, body: unknown, options?: { ifMatch?: string | undefined }) =>
    request<T>(
      "PUT",
      path,
      body,
      undefined,
      options?.ifMatch ? { "if-match": `"${options.ifMatch}"` } : undefined,
    ),
  /** `body`: for a delete that has to say what it means (every conversation: `{ confirm }`). */
  delete: <T = void>(path: string, body?: unknown) => request<T>("DELETE", path, body),
};

/**
 * Picks the wording for an error. Server text that is just the code's stock sentence is replaced by
 * the translated one, and so is a custom sentence we know (e.g. "You're the last owner…"); any other custom
 * server text is kept as it is.
 */
export function errorMessage(
  error: unknown,
  t: (key: ErrorKey) => string,
  stock: Record<ErrorCode, string>,
): string {
  if (error instanceof ApiError) {
    if (error.code === "NETWORK") return t("errors.network");
    // An hourly limit says which one, everywhere; the screens that know the locale also say at what time
    // (lib/limit-message.ts).
    if (error.limit && isHourlyLimit(error.limit.name))
      return t(`errors.limit.short.${error.limit.name}`);
    const known = knownMessage(error.serverMessage);
    if (known) return t(`errors.known.${known}`);
    if (error.serverMessage && error.serverMessage !== stock[error.code])
      return error.serverMessage;
    return t(`errors.${error.code}`);
  }
  return t("errors.INTERNAL");
}

/**
 * The wording for a form check that failed on this side (a zod issue): the translated sentence when we know it,
 * else the general "something doesn't look right", never a library's English.
 */
export function checkMessage(
  issues: ReadonlyArray<{ message: string }>,
  t: (key: ErrorKey) => string,
): string {
  const known = knownMessage(issues[0]?.message);
  return known ? t(`errors.known.${known}`) : t("errors.VALIDATION");
}
