import "server-only";
import { DomainError } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { mapDbError } from "@/server/db/errors";
import { logError } from "@/server/log";
import { isMissingFunction } from "@/server/privileged/db-errors";
import type { ServerCalls } from "@/server/privileged/server-calls";

/**
 * WHO MADE A WINE THE HOUSEHOLD ENTERED ITSELF, CORRECTED (`correct_wine_producer`, migration 0100). The wine is hung under
 * another producer; no producer is ever renamed, since other wines hang under it too. The database decides, and either
 * does all of it or nothing: what goes with the wrong producer and what stays is written in that file.
 */
export interface ProducerCorrection {
  /** Whether this database can do it. False, never a failure, when that cannot be asked. */
  available(): Promise<boolean>;
  /** The producer a wine hangs under now. */
  current(wineId: string): Promise<{ id: string; name: string } | null>;
  /** From the producer that was seen to the right one. Every refusal is a DomainError, with nothing changed. */
  correct(wineId: string, from: string, to: string): Promise<void>;
}

/** No wine has this id, so asking about it only shows whether the function is there. */
const NOBODY = "00000000-0000-0000-0000-000000000000";
/** Not there yet: asked again after this long, so that it is found soon after the migration. */
const ASK_AGAIN_MS = 60_000;

export interface Availability {
  known: { there: boolean; at: number } | null;
}
/** Of this process: once there it stays there, and a wine's page asks nothing more. */
const ofThisProcess: Availability = { known: null };

export const wineChanged = (cause?: unknown): DomainError =>
  new DomainError(
    "CONFLICT",
    "This wine was changed at the same moment, so nothing was done. Try again.",
    { retryable: true, ...(cause === undefined ? {} : { cause }) },
  );

export const wineOfThatProducer = (): DomainError =>
  new DomainError(
    "CONFLICT",
    "You already have this wine under that producer. Move the bottles there instead.",
  );

export const producerChanged = (): DomainError =>
  new DomainError(
    "CONFLICT",
    "Someone else changed the producer in the meantime. Open the wine again to see it.",
  );

/** What the database answered, as an error to show; null when the producer is the right one now. */
export function refusalOf(answer: unknown): DomainError | null {
  const result = (answer as { result?: unknown } | null)?.result;
  switch (result) {
    case "corrected":
      return null;
    case "not_found":
      return new DomainError("NOT_FOUND");
    case "shared":
      return new DomainError(
        "FORBIDDEN",
        "That wine comes from the shared catalogue, so it can't be edited.",
      );
    case "stale":
      return producerChanged();
    case "conflict":
      return wineOfThatProducer();
    case "busy":
      return new DomainError(
        "CONFLICT",
        "This wine's profile or price is being looked up right now, so the producer was not changed. Try again in a few minutes.",
        { retryable: true },
      );
    case "reviewed":
      return new DomainError(
        "CONFLICT",
        "There is a published review of this wine, so its producer can't be changed. The review has to be taken back first.",
      );
    default:
      return new DomainError("INTERNAL");
  }
}

/** What a failed call says. Undone by the database because of something at the same moment: trying again works. */
export function correctionError(error: { code?: string; message?: string }): DomainError {
  if (isMissingFunction(error))
    return new DomainError("CONFLICT", "The producer can't be corrected here yet.");
  if (
    error.code === "40001" ||
    error.code === "40P01" ||
    error.code === "55P03" ||
    error.message === "producer_not_found"
  )
    return wineChanged(error);
  return mapDbError(error);
}

export function createProducerCorrection(
  db: Db,
  calls: Pick<ServerCalls, "correctProducer">,
  {
    state = ofThisProcess,
    now = Date.now,
  }: { state?: Availability | undefined; now?: (() => number) | undefined } = {},
): ProducerCorrection {
  return {
    async available() {
      const { known } = state;
      if (known && (known.there || now() - known.at < ASK_AGAIN_MS)) return known.there;
      try {
        const { error } = await calls.correctProducer({
          p_wine_id: NOBODY,
          p_from: NOBODY,
          p_to: NOBODY,
        });
        if (error && !isMissingFunction(error)) throw error;
        state.known = { there: !error, at: now() };
        return !error;
      } catch (error) {
        // not known: no field for it for now, and asked again as when it is not there
        logError("producer_correction_unknown", error);
        state.known = { there: false, at: now() };
        return false;
      }
    },

    async current(wineId) {
      const { data, error } = await db
        .from("wines")
        .select("producers!inner(id, name)")
        .eq("id", wineId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data ? { id: data.producers.id, name: data.producers.name } : null;
    },

    async correct(wineId, from, to) {
      const { data, error } = await calls.correctProducer({
        p_wine_id: wineId,
        p_from: from,
        p_to: to,
      });
      const refused = error ? correctionError(error) : refusalOf(data);
      if (refused) throw refused;
    },
  };
}
