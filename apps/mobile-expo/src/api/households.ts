import type {
  CreateHousehold,
  HouseholdDetail,
  HouseholdSummary,
  InviteView,
  Me,
  UpdateHousehold,
} from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * THE HOUSEHOLDS, for Profile (WP8) and onboarding (WP7, features/onboarding/household.ts), through the routes the
 * web's Profile and onboarding use (apps/web/src/app/api/v1/households/**), with the bearer token. The person's households and which one is active come with `GET /me` (api/cellar.ts `fetchMe`);
 * one household with its members is `GET /households/:id` (key `membersKey`).
 *
 * None of these writes carries a key, and none is resent by this client: the person retries (README, "Profile" and
 * "Home and onboarding").
 * - `PUT /households/active` makes one of the person's households active and answers `Me`: the same switch twice is
 *   the same result.
 * - `POST /households { name, currency }` makes one, the caller its owner; the server makes it the active one when
 *   none is (`create_household`). NOT idempotent: a second call makes a second household, so after a lost answer
 *   the caller looks for a household that was not there before (features/account/add-household.ts,
 *   features/onboarding/household.ts) before it sends again.
 * - `POST /households/join { code }`: a wrong, expired or used-up code is one answer (INVITE_INVALID, on purpose). A
 *   person who already belongs is answered with that household, and no use of the code is spent
 *   (`join_household`). The same check after a lost answer, because a repeat could be refused when the first used
 *   the code's last use.
 * - `PATCH /households/:id { name?, currency? }` renames it or sets its currency (owner only): the same values twice
 *   are the same result.
 * - `POST /households/:id/invites` makes a new code (owner only); a lost answer only leaves an unused code.
 * - `DELETE /households/:id/members/:userId`: leave (your own id) or remove someone (owner). A second time answers
 *   404, which means it is done.
 * - `DELETE /households/:id`: the household and everything in it, photos included (owner only). The same 404.
 */

const at = (id: string) => `/households/${encodeURIComponent(id)}`;

/** `GET /api/v1/households/:id`: one of my households, with its members (owners first). */
export const fetchHousehold = (
  api: ApiClient,
  householdId: string,
  signal?: AbortSignal,
): Promise<HouseholdDetail> =>
  api.get<HouseholdDetail>(at(householdId), signal ? { signal } : undefined);

/** `PUT /api/v1/households/active { householdId }`: answers `Me`, with that household active. */
export const setActiveHousehold = (
  api: ApiClient,
  householdId: string,
  options?: RequestOptions,
): Promise<Me> => api.put<Me>("/households/active", { householdId }, options);

/** `POST /api/v1/households` (`CreateHouseholdSchema`'s output): a new household with the caller as its owner. */
export const createHousehold = (
  api: ApiClient,
  input: CreateHousehold,
  options?: RequestOptions,
): Promise<HouseholdSummary> => api.post<HouseholdSummary>("/households", input, options);

/**
 * `PATCH /api/v1/households/:id { name?, currency? }` (`UpdateHouseholdSchema`'s output): renames the household or
 * sets its currency. Owner only (anyone else is refused). The same values twice are the same result, so a repeat
 * after a lost answer does no harm. A new currency converts nothing (features/account/household-settings.ts).
 */
export const updateHousehold = (
  api: ApiClient,
  householdId: string,
  patch: UpdateHousehold,
  options?: RequestOptions,
): Promise<HouseholdSummary> => api.patch<HouseholdSummary>(at(householdId), patch, options);

/** `POST /api/v1/households/join { code }`: joins with an invite code, typed any way. */
export const joinHousehold = (
  api: ApiClient,
  code: string,
  options?: RequestOptions,
): Promise<HouseholdSummary> => api.post<HouseholdSummary>("/households/join", { code }, options);

/** `POST /api/v1/households/:id/invites`: a new code with the server's defaults (7 days, 5 people). */
export const createInvite = (
  api: ApiClient,
  householdId: string,
  options?: RequestOptions,
): Promise<InviteView> => api.post<InviteView>(`${at(householdId)}/invites`, {}, options);

/** `DELETE /api/v1/households/:id/members/:userId`: leave (my own id), or remove someone as the owner. */
export const removeMember = (
  api: ApiClient,
  householdId: string,
  userId: string,
  options?: RequestOptions,
): Promise<void> =>
  api.delete<void>(`${at(householdId)}/members/${encodeURIComponent(userId)}`, options);

/** `DELETE /api/v1/households/:id`: the household and everything in it, for everyone. Owner only. */
export const deleteHousehold = (
  api: ApiClient,
  householdId: string,
  options?: RequestOptions,
): Promise<void> => api.delete<void>(at(householdId), options);
