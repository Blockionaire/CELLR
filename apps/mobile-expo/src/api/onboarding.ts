import type { HouseholdSummary, Me } from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * ONBOARDING'S WRITES (WP7), through the routes the web's onboarding uses (apps/web/src/features/account/hooks.ts),
 * with the bearer token. Kept apart from api/households.ts and api/me.ts (WP8's) so the two packages never edit one
 * file; they can be merged once both are in.
 *
 * None of these carries a key, and none is resent by this client: the person retries
 * (features/onboarding/household.ts says what a retry does after a lost answer).
 * - `PATCH /me { displayName, locale }`: the same name twice is the same profile.
 * - `POST /households { name, currency }`: a new household, the caller its owner. NOT idempotent: a second call
 *   makes a second household. The server makes it the active one when none is (`create_household`).
 * - `POST /households/join { code }`: joins with an invite code. A wrong, expired or used-up code is one answer
 *   (INVITE_INVALID, on purpose). A person who already belongs is answered with that household, and no use of the
 *   code is spent (`join_household`).
 * - `PUT /households/active { householdId }`: makes one of the person's households the active one.
 */

/** `PATCH /api/v1/me`: the person's name (and the language they use the app in, as the web sends it). */
export const updateProfile = (
  api: ApiClient,
  patch: { displayName?: string; locale?: string },
  options?: RequestOptions,
): Promise<Me> => api.patch<Me>("/me", patch, options);

/** `POST /api/v1/households`: a new household with the caller as its owner. */
export const createHousehold = (
  api: ApiClient,
  input: { name: string; currency: string },
  options?: RequestOptions,
): Promise<HouseholdSummary> => api.post<HouseholdSummary>("/households", input, options);

/** `POST /api/v1/households/join`: joins the household an invite code belongs to. */
export const joinHousehold = (
  api: ApiClient,
  code: string,
  options?: RequestOptions,
): Promise<HouseholdSummary> => api.post<HouseholdSummary>("/households/join", { code }, options);

/** `PUT /api/v1/households/active`: which of the person's households the app shows. Answers `GET /me`'s view. */
export const setActiveHousehold = (
  api: ApiClient,
  householdId: string,
  options?: RequestOptions,
): Promise<Me> => api.put<Me>("/households/active", { householdId }, options);
