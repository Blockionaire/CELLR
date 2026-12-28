import type { LearningMode } from "@cellr/domain";
import { ApiError, type ApiClient, type RequestOptions } from "./client";

/**
 * HELPING THE SHARED WINE LIST: whether the wines this person confirms may count towards CELLR's shared list, through the
 * web's own route (apps/web/src/app/api/v1/catalog-contribution/route.ts; docs/CATALOG.md, "Catalogue learning"). It is
 * the person's choice, whatever household is active, so it carries no household header (the domain's
 * client-household.ts). Saying no also takes back what
 * was counted before. The same choice sent twice is the same choice.
 */

/** The server's answer (apps/web/src/server/catalog/contribution.ts, `ContributionView`). */
export interface ContributionView {
  /** Whether CELLR collects at all, and how: the owner's switch. `off`: there is nothing to choose. */
  mode: LearningMode;
  /** This person's own choice; null = none made yet. */
  contribute: boolean | null;
  /** Whether this person's confirmed wines count now: worked out by the server from the two above. */
  active: boolean;
}

/** What a server that says it has no such choice comes to: there is nothing to choose or to say. */
const NOTHING: ContributionView = { mode: "off", contribute: null, active: false };

/**
 * CELLR itself says there is no such thing. Not any 404: during a deploy the hosting platform answers one of its own
 * (INTERNAL to the client, client.ts), and that says nothing about what CELLR collects. The route is older than this
 * app, so no server the app meets answers a 404 page for want of it.
 */
const noRoute = (error: unknown) => error instanceof ApiError && error.code === "NOT_FOUND";

/** `GET /api/v1/catalog-contribution`. */
export async function fetchContribution(
  api: ApiClient,
  options?: RequestOptions,
): Promise<ContributionView> {
  try {
    return await api.get<ContributionView>("/catalog-contribution", options);
  } catch (error) {
    if (noRoute(error)) return NOTHING;
    throw error;
  }
}

/** `PUT /api/v1/catalog-contribution { contribute }` (`CatalogContributionSchema`). Answers the choice as it is now. */
export const putContribution = (
  api: ApiClient,
  contribute: boolean,
  options?: RequestOptions,
): Promise<ContributionView> =>
  api.put<ContributionView>("/catalog-contribution", { contribute }, options);
