import {
  HouseholdNameSchema,
  InviteCodeSchema,
  knownMessage,
  UpdateHouseholdSchema,
  UpdateProfileSchema,
  type HouseholdDetail,
  type HouseholdSummary,
  type KnownKey,
  type Me,
  type UpdateHousehold,
} from "@cellr/domain";

/**
 * THE PROFILE'S RULES (WP8), as plain functions over the API's answers, so that they are tested without a phone.
 * Each one follows the web's Profile (apps/web/src/features/account/*) or the server's own rule, and says which.
 */

// ---- Deleting the account ----------------------------------------------------------------------------------------

/**
 * What deleting the account will do to each household, by the server's own rule (server/account/service.ts):
 * - `deleted`: only I am in it, so it goes with me, with all its bottles and photos;
 * - `left`: it is shared, and someone else owns it too (or I am a member): I leave it, and it keeps its cellar;
 * - `blocking`: I am its only owner and others are still in it. The server refuses the whole deletion (409) until I
 *   remove them or delete the household;
 * - `unknown`: its members have not been read yet (offline): the server decides.
 */
export interface DeletionPlan {
  deleted: HouseholdSummary[];
  left: HouseholdSummary[];
  blocking: HouseholdSummary[];
  unknown: HouseholdSummary[];
}

export function deletionPlan(
  userId: string,
  households: readonly HouseholdSummary[],
  detailOf: (householdId: string) => HouseholdDetail | undefined,
): DeletionPlan {
  const plan: DeletionPlan = { deleted: [], left: [], blocking: [], unknown: [] };
  for (const household of households) {
    const detail = detailOf(household.id);
    if (!detail) {
      plan.unknown.push(household);
      continue;
    }
    const others = detail.members.filter((m) => m.userId !== userId);
    const owners = detail.members.filter((m) => m.role === "owner");
    if (others.length === 0) plan.deleted.push(household);
    else if (household.role === "owner" && owners.length === 1) plan.blocking.push(household);
    else plan.left.push(household);
  }
  return plan;
}

/** The typed address is the account's own: trimmed and in any case, as the server compares it. */
export function emailMatches(typed: string, email: string | null): boolean {
  return email !== null && typed.trim().toLowerCase() === email.trim().toLowerCase();
}

// ---- Leaving, removing, deleting a household ---------------------------------------------------------------------

/**
 * Why leaving is not offered, as on the web (profile-view.tsx): `loading` until the members are known; `alone`, as
 * its only member (nobody could get back in: delete it instead); `lastOwner`, as its only owner while others remain
 * (the database refuses that too). Null: leaving is possible.
 */
export function leaveBlock(
  detail: HouseholdDetail | undefined,
): "loading" | "alone" | "lastOwner" | null {
  if (!detail) return "loading";
  if (detail.members.length <= 1) return "alone";
  const owners = detail.members.filter((m) => m.role === "owner");
  if (detail.role === "owner" && owners.length <= 1) return "lastOwner";
  return null;
}

/**
 * Whether the active household still has to be settled, seen from a household that is gone (left or deleted): the
 * server forgot my active household while others remain (`me()` answers none), or it still names the gone one. Then
 * the gone screen offers to finish that (cache.ts `settleActive`) instead of only Back: the removal went through,
 * but its settling did not, and the screen that remembered it may have started again since.
 */
export function needsSettling(me: Me | undefined, goneId: string): boolean {
  if (!me) return false;
  if (me.activeHouseholdId === goneId) return true;
  return me.activeHouseholdId === null && me.households.length > 0;
}

/** Deleting a household asks for its name, typed exactly (the web's `DeleteSheet`). */
export const householdNameMatches = (typed: string, household: { name: string }): boolean =>
  typed.trim() === household.name;

/**
 * The household a create or join made, when its answer was lost: one that is among my households now and was not
 * before the first attempt. With a name, only one of that name counts (a join gives no name).
 */
export function appeared(
  before: ReadonlySet<string>,
  now: readonly HouseholdSummary[],
  name?: string,
): HouseholdSummary | null {
  return (
    now.find((h) => !before.has(h.id) && (name === undefined || h.name === name.trim())) ?? null
  );
}

// ---- Form checks before anything is sent -------------------------------------------------------------------------

/** A check that failed on the phone: the web's translated sentence (`errors.known.*`), or the general one. */
export type Problem = { kind: "known"; key: KnownKey } | { kind: "invalid" };

export type Checked<T> = { ok: true; value: T } | { ok: false; problem: Problem };

function check<T>(result: {
  success: boolean;
  data?: T;
  error?: { issues: { message: string }[] };
}): Checked<T> {
  if (result.success) return { ok: true, value: result.data as T };
  const key = (result.error?.issues ?? []).map((i) => knownMessage(i.message)).find(Boolean);
  return { ok: false, problem: key ? { kind: "known", key } : { kind: "invalid" } };
}

/** My name, as `PATCH /me` takes it (1 to 40 characters). */
export function checkName(raw: string): Checked<string> {
  const result = UpdateProfileSchema.safeParse({ displayName: raw });
  return result.success
    ? { ok: true, value: result.data.displayName ?? raw.trim() }
    : check<string>(result);
}

/** A household's name, as `POST /households` takes it. */
export const checkHouseholdName = (raw: string): Checked<string> =>
  check<string>(HouseholdNameSchema.safeParse(raw));

/**
 * What the owner changed about the household, as `PATCH /households/:id` takes it (the web's household settings,
 * apps/web/src/features/account/household-settings.tsx): only the fields that differ from what is saved, the name
 * trimmed; `null` when nothing differs (there is nothing to save).
 */
export function householdChanges(
  saved: Pick<HouseholdSummary, "name" | "currency">,
  name: string,
  currency: string,
): Checked<UpdateHousehold | null> {
  const patch: UpdateHousehold = {};
  if (name.trim() !== saved.name) patch.name = name;
  if (currency !== saved.currency) patch.currency = currency;
  if (Object.keys(patch).length === 0) return { ok: true, value: null };
  return check<UpdateHousehold>(UpdateHouseholdSchema.safeParse(patch));
}

/** An invite code, typed any way ("ABCD-EF01-2345", spaces…), as `POST /households/join` takes it. */
export const checkInviteCode = (raw: string): Checked<string> =>
  check<string>(InviteCodeSchema.safeParse(raw));

// ---- Links and lines ---------------------------------------------------------------------------------------------

/** The web's public pages (PR #278, apps/web/src/features/legal/body.ts `LEGAL_PATHS`), readable signed out. */
export const LEGAL_PATHS = {
  privacy: "/privacy",
  terms: "/terms",
  support: "/support",
  sources: "/sources",
} as const;
export type LegalDoc = keyof typeof LEGAL_PATHS;

/**
 * A legal page on the web of this build's environment, in the app's language: the configured API origin (the web
 * app serves both) and `?lang=`, which the pages honour whatever the browser asks. No host is written in the code.
 */
export function legalUrl(apiOrigin: string, doc: LegalDoc, locale: string): string {
  return `${apiOrigin.replace(/\/+$/, "")}${LEGAL_PATHS[doc]}?lang=${encodeURIComponent(locale)}`;
}

/** "0.1.0 (12)", "0.1.0", or null when the build does not say. */
export function versionLine(
  version: string | null | undefined,
  build?: string | null,
): string | null {
  if (!version) return null;
  return build ? `${version} (${build})` : version;
}

/**
 * The coarse device line a feedback may carry, the app's counterpart of the web's `coarseDevice`: only the kind of
 * device and that it is the app. Never a version, a model or anything that could tell one phone from another.
 */
export const appDevice = (isPad: boolean): string => `${isPad ? "iPad" : "iPhone"} · iOS app`;
