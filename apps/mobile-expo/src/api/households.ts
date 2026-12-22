import type { HouseholdDetail, HouseholdSummary, InviteView, Me } from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * THE HOUSEHOLDS (WP8), through the routes the web's Profile uses (apps/web/src/app/api/v1/households/**), with the
 * bearer token. The person's households and which one is active come with `GET /me` (api/cellar.ts `fetchMe`);
 * one household with its members is `GET /households/:id` (key `membersKey`).
 *
 * None of these writes carries a key, and none is resent by this client: the person retries (README, "Profile").
 * - `PUT /households/active` makes one active and answers `Me`: the same switch twice is the same result.
 * - `POST /households` makes one. Not idempotent: after a lost answer the screen looks for a household that was not
 *   there before (features/account/model.ts `appeared`) before it offers to send again.
 * - `POST /households/join { code }`: the same check after a lost answer.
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

/** `POST /api/v1/households { name }`: a new household with me as its owner (the currency is the server's EUR). */
export const createHousehold = (
  api: ApiClient,
  name: string,
  options?: RequestOptions,
): Promise<HouseholdSummary> => api.post<HouseholdSummary>("/households", { name }, options);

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
