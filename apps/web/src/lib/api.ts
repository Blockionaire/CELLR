import {
  AI_CONSENT_CLIENT_HEADER,
  CLIENT_HOUSEHOLD_HEADER,
  CLIENT_PERSON_HEADER,
  knownMessage,
  ownErrorOf,
  parseRateLimitInfo,
  sendsHousehold,
  type ErrorCode,
  type KnownKey,
  type RateLimitInfo,
} from "@cellr/domain";

/** The error keys a screen's translator must know: one per code, plus the known server sentences. */
export type ErrorKey =
  | `errors.${ErrorCode | "network"}`
  | `errors.known.${KnownKey}`
  | `errors.limit.short.${NamedLimit}`;

/**
 * The limits with a short message of their own: the hourly ones a person meets while digitising a cellar (see
 * limit-message), and the sign-in codes' (server/privileged/sign-in-budget.ts), which take longer than "a minute".
 */
const NAMED_LIMITS = ["scans", "uploads", "insights", "sign_in_code", "sign_in_check"] as const;
type NamedLimit = (typeof NAMED_LIMITS)[number];
const isNamedLimit = (name: string): name is NamedLimit =>
  (NAMED_LIMITS as readonly string[]).includes(name);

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

/** The household's label photos are full (STORAGE_FULL): no photo is kept, so none can be read. */
export const storageFullOf = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "STORAGE_FULL";

/**
 * Who this tab's screens belong to, and what to do when the server says that is no longer who is signed in
 * (packages/domain/src/client-person.ts). Bound once by the app's providers to the cached `GET /me`; until then (and
 * on the server) no person is sent, as from a client from before.
 */
let personOfScreens: () => string | null = () => null;
let onOtherPerson: () => void = () => {};

/** Binds the person header to `person` and the 409 for someone else to `otherPerson`. Returns the unbinding. */
export function bindClientPerson(person: () => string | null, otherPerson: () => void): () => void {
  personOfScreens = person;
  onOtherPerson = otherPerson;
  return () => {
    if (personOfScreens !== person) return;
    personOfScreens = () => null;
    onOtherPerson = () => {};
  };
}

/**
 * Which household this tab's screens show, and what to do when the server says that is no longer the active one
 * (packages/domain/src/client-household.ts, R-NAT-7). Bound by the signed-in layout to the household it rendered
 * (ui/household-of-screens.tsx); until then (onboarding, the sign-in pages, the server) none is named.
 */
let householdOfScreens: () => string | null = () => null;
let onOtherHousehold: () => void = () => {};

/** Binds the household header to `household` and the 409 for another household to `changed`. Returns the unbinding. */
export function bindClientHousehold(
  household: () => string | null,
  changed: () => void,
): () => void {
  householdOfScreens = household;
  onOtherHousehold = changed;
  return () => {
    if (householdOfScreens !== household) return;
    householdOfScreens = () => null;
    onOtherHousehold = () => {};
  };
}

/** The household the screens show now, for a screen whose later write must go into this one or nowhere. */
export const householdShown = (): string | null => householdOfScreens();

/**
 * The household header for a request: on every write that depends on the active household (the domain's rule, the
 * same as the app's), the household the screens show, or the one the write was put together for (`meant`). A new route
 * is covered without doing anything.
 */
function householdHeaders(
  method: string,
  path: string,
  meant: string | null = null,
): Record<string, string> {
  const household = meant ?? householdOfScreens();
  return household && sendsHousehold(method, path) ? { [CLIENT_HOUSEHOLD_HEADER]: household } : {};
}

/**
 * The headers every request to `/api/v1` carries, for a call that cannot go through `api` (a download, a beacon):
 * this client asks for consent itself (AI_CONSENT_CLIENT_HEADER), and says whose screens it shows.
 */
export function clientHeaders(): Record<string, string> {
  const person = personOfScreens();
  return {
    [AI_CONSENT_CLIENT_HEADER]: "1",
    ...(person ? { [CLIENT_PERSON_HEADER]: person } : {}),
  };
}

/**
 * The server refused a request put together for someone else (409 `PERSON_CHANGED`, recognised by its code): nothing
 * of theirs may stay on screen. Call it with the response's error, for a call that does not go through `api`.
 */
export function noticeOtherPerson(error: ApiError, sentFor: string | undefined): void {
  if (sentFor && error.code === "PERSON_CHANGED") onOtherPerson();
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  headers?: Record<string, string>,
  household?: string | null,
): Promise<T> {
  let response: Response;
  // this client asks for consent itself (the server may answer `reason: "consent"` and a 403 CONSENT_REQUIRED) and
  // says whose screens it shows (a 409 when that is no longer who is signed in): see clientHeaders
  // and, on a write into the household, which household its screen showed (a 409 when that is no longer the active
  // one): see householdHeaders
  const sent: Record<string, string> = {
    ...headers,
    ...clientHeaders(),
    ...householdHeaders(method, path, household),
  };
  try {
    const init: RequestInit = { method, credentials: "same-origin", headers: sent };
    if (signal) init.signal = signal;
    if (body instanceof FormData) {
      init.body = body; // the browser adds the multipart boundary itself
    } else if (body !== undefined) {
      init.headers = { ...sent, "content-type": "application/json" };
      init.body = JSON.stringify(body);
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
    const failure = failureOf(response.status, json);
    noticeOtherPerson(failure, sent[CLIENT_PERSON_HEADER]);
    // the household changed elsewhere: the screens read it again; nothing is sent again by itself
    if (sent[CLIENT_HOUSEHOLD_HEADER] && failure.code === "HOUSEHOLD_CHANGED") onOtherHousehold();
    throw failure;
  }
  return json as T;
}

export const api = {
  /** `signal` lets the caller cancel a request that a newer one has replaced (search as you type). */
  get: <T>(path: string, options?: { signal?: AbortSignal }) =>
    request<T>("GET", path, undefined, options?.signal),
  /**
   * `household`: the one a write was put together for, when the screens may show another by the time it is sent (a
   * second try after a switch in another tab). Left out or null: the one they show.
   */
  post: <T>(path: string, body?: unknown, options?: { household?: string | null }) =>
    request<T>("POST", path, body ?? {}, undefined, undefined, options?.household),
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
  delete: <T = void>(path: string) => request<T>("DELETE", path),
};

/**
 * A failed answer as an error. Not our server's words but the hosting platform's (`ownErrorOf`): INTERNAL without its
 * sentence, so a write may have happened.
 */
export function failureOf(status: number, body: unknown): ApiError {
  const error = ownErrorOf(status, body);
  return new ApiError(
    error?.code ?? "INTERNAL",
    error?.message ?? "",
    error?.retryable ?? status >= 500,
    parseRateLimitInfo(error?.limit),
  );
}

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
    // A named limit says which one, everywhere; the screens that know the locale also say at what time
    // (lib/limit-message.ts).
    if (error.limit && isNamedLimit(error.limit.name))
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
