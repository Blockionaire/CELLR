import { knownMessage, type BlocksView, type ContentReport } from "@cellr/domain";
import { ApiError, type ApiClient, type RequestOptions } from "./client";

/**
 * SAFETY BETWEEN PEOPLE (App Store guideline 1.2): blocking a person and reporting a person or what they wrote,
 * through the web's routes (apps/web/src/app/api/v1/{blocks,reports}; docs/SOCIAL-SAFETY.md). They are about the
 * person, not a household, so they carry no household header (packages/domain/src/client-household.ts).
 *
 * What a repeat does, which is what the screens say after a lost answer:
 * - `POST /blocks { userId }` and `DELETE /blocks/:userId`: the same `ok`, and nothing twice.
 * - `POST /reports`: the first report stands while it is open; a second about the same thing is answered `ok` and not
 *   kept. The server does not say which of the two happened. Every send counts towards the day's limit.
 *
 * A server without migration 0086 has nothing to keep these in, and one older than these routes answers a 404 page:
 * reading says `ready: false`, and a write is refused with `SafetyNotReadyError`. That is a definite no: nothing was kept,
 * so it is never "may have happened".
 */
export class SafetyNotReadyError extends Error {
  constructor() {
    super("The server cannot block or take reports yet.");
    this.name = "SafetyNotReadyError";
  }
}

/**
 * `POST /reports` refused this report: the day's limit (429), or nothing of someone else's under that id (404). Told
 * apart from the same codes of another route, which mean something else to the person.
 */
export class ReportRefusedError extends ApiError {}

/** The route is not there: a 404 page or the hosting platform's own 404, both INTERNAL to the client (client.ts). */
const noRoute = (error: ApiError) => error.code === "INTERNAL" && error.status === 404;

const refusal = (error: unknown): unknown =>
  error instanceof ApiError && (knownMessage(error.serverMessage) === "notReady" || noRoute(error))
    ? new SafetyNotReadyError()
    : error;

async function write<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    throw refusal(error);
  }
}

/** `GET /api/v1/blocks`: whom I block. */
export async function fetchBlocks(api: ApiClient, options?: RequestOptions): Promise<BlocksView> {
  try {
    return await api.get<BlocksView>("/blocks", options);
  } catch (error) {
    if (refusal(error) instanceof SafetyNotReadyError) return { ready: false, people: [] };
    throw error;
  }
}

/** `POST /api/v1/blocks { userId }`: 404 for nobody, and for someone whose block keeps me from them. */
export const blockPerson = (
  api: ApiClient,
  userId: string,
  options?: RequestOptions,
): Promise<{ ok: true }> => write(api.post<{ ok: true }>("/blocks", { userId }, options));

/** `DELETE /api/v1/blocks/:userId`. */
export const unblockPerson = (
  api: ApiClient,
  userId: string,
  options?: RequestOptions,
): Promise<{ ok: true }> =>
  write(api.delete<{ ok: true }>(`/blocks/${encodeURIComponent(userId)}`, options));

/** `POST /api/v1/reports`: 404 when nothing of someone else's is visible to me under that id; 429 after the day's limit. */
export async function sendContentReport(
  api: ApiClient,
  report: ContentReport,
  options?: RequestOptions,
): Promise<{ ok: true }> {
  try {
    return await write(api.post<{ ok: true }>("/reports", report, options));
  } catch (error) {
    if (error instanceof ApiError && (error.code === "RATE_LIMITED" || error.code === "NOT_FOUND"))
      throw new ReportRefusedError(
        error.code,
        error.serverMessage ?? "",
        error.retryable,
        error.retryAfterSeconds,
        error.status,
      );
    throw error;
  }
}
