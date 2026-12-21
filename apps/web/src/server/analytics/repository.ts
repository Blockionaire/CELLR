import "server-only";
import type { RequestContext } from "@/server/context";
import type { Json } from "@/server/db/database.types";
import { recordAnalyticsEvent } from "@/server/privileged/server-calls";
import type { TrackEvent } from "@cellr/domain";

export interface AnalyticsRepository {
  record(event: TrackEvent): Promise<void>;
}

/**
 * Insert-only, and only by the server (0078): after the event budget is spent, for this request's person, with a
 * household of theirs. Nobody reads events back through the app, not even their own.
 */
export function createAnalyticsRepository(ctx: RequestContext): AnalyticsRepository {
  return {
    record: ({ name, props, householdId }) =>
      recordAnalyticsEvent(ctx, { name, props: props as NonNullable<Json>, householdId }),
  };
}
