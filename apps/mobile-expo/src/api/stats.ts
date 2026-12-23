import type { StatsView } from "@cellr/domain";
import type { ApiClient } from "./client";

/** `GET /api/v1/stats`: the household's cellar in numbers, worked out by the server from what is already kept. */
export const fetchStats = (api: ApiClient, signal?: AbortSignal): Promise<StatsView> =>
  api.get<StatsView>("/stats", signal ? { signal } : undefined);
