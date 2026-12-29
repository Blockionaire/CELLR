/**
 * EVERY QUERY KEY OF THE APP, in one place (docs/mobile/NATIVE-APP-PLAN.md §2, "Data layer").
 *
 * A key starts with its kind and the person it was fetched for: `[kind, userId, …]`. A kind that belongs to a
 * household carries the household next: `[kind, userId, householdId, …]`. So an answer fetched for one account or
 * household can never be shown for another, even if a wipe were missed, and the cache helpers can act on a whole
 * kind at once (api/query-cache.ts):
 * - `dropOtherHouseholds` drops every HOUSEHOLD kind of the other households when the active one changes;
 * - `refreshAfterChange` fetches the AFTER_BOTTLE_CHANGE kinds again after a bottle was saved, placed, moved or
 *   opened;
 * - the wipe forgets everything, whatever its kind.
 *
 * A work package that needs a new kind adds it here, to exactly one of the two lists (keys.test.ts checks), and to
 * residue.test.ts (B sees nothing of A).
 */

/** Kinds that belong to the person, whatever household is active. */
export const USER_KINDS = [
  "me",
  "households",
  "pin",
  "friends",
  "friend",
  "sharing",
  "recommendations",
  "blocks",
  "reported",
  "contribution",
] as const;

/** Kinds that belong to one household. */
export const HOUSEHOLD_KINDS = [
  "home",
  "reminders",
  "cellar",
  "wine",
  "wines",
  "history",
  "catalog",
  "racks",
  "scanAccess",
  "photoStorage",
  "storage",
  "members",
  "invites",
  "wishlist",
  "journal",
  "taste",
  "stats",
] as const;

export type UserKind = (typeof USER_KINDS)[number];
export type HouseholdKind = (typeof HOUSEHOLD_KINDS)[number];
export type Kind = UserKind | HouseholdKind;

/** What a bottle changing (saved, placed, moved, opened, tasted) makes out of date. */
export const AFTER_BOTTLE_CHANGE: readonly HouseholdKind[] = [
  "home",
  "reminders",
  "cellar",
  "wine",
  "wines",
  "history",
  "racks",
  "storage",
  "wishlist", // how many of the wine are in the cellar already
  "journal",
  "taste",
  "stats",
];

// ---- the person ----

/** `GET /me`: who am I, my households and which one is active. */
export const meKey = (userId: string) => ["me", userId] as const;
/** `GET /households`: the households the person belongs to. */
export const householdsKey = (userId: string) => ["households", userId] as const;
/** `GET /me/pin`: whether a PIN is set (WP1). */
export const pinKey = (userId: string) => ["pin", userId] as const;

/** `GET /friends`: who I am to friends, my friends, and requests both ways (features/friends). */
export const friendsKey = (userId: string) => ["friends", userId] as const;
/** `GET /friends/:userId`: one friend, and what they share with me. The friend comes after the person, never before. */
export const friendKey = (userId: string, friendId: string) =>
  ["friend", userId, friendId] as const;
/** `GET /sharing`: what I share with my friends. */
export const sharingKey = (userId: string) => ["sharing", userId] as const;
/** `GET /recommendations`: the wines friends recommended to me. */
export const recommendationsKey = (userId: string) => ["recommendations", userId] as const;
/** `GET /blocks`: whom I block. */
export const blocksKey = (userId: string) => ["blocks", userId] as const;
/** What I reported in this session (features/report/report.ts): kept here to go at sign-out, never fetched. */
export const reportedKey = (userId: string) => ["reported", userId] as const;
/** `GET /catalog-contribution`: whether my confirmed wines help CELLR's shared list (api/contribution.ts). */
export const contributionKey = (userId: string) => ["contribution", userId] as const;

// ---- the active household ----

/** `GET /home` (WP7). */
export const homeKey = (userId: string, householdId: string) =>
  ["home", userId, householdId] as const;
/** `GET /reminders` (WP7). */
export const remindersKey = (userId: string, householdId: string) =>
  ["reminders", userId, householdId] as const;
/** `GET /cellar`: the list, optionally for a search or filter (WP4). */
export const cellarKey = (userId: string, householdId: string, filter?: string) =>
  filter === undefined
    ? (["cellar", userId, householdId] as const)
    : (["cellar", userId, householdId, filter] as const);
/** `GET /cellar/:vintageId`: one wine and its bottles (WP4). */
export const wineKey = (userId: string, householdId: string, vintageId: string) =>
  ["wine", userId, householdId, vintageId] as const;
/**
 * `GET /cellar/:vintageId/insight`: the stored profile and value of one wine, read only, never an AI call (WP4). Of
 * the `wine` kind, under the wine's own key, so it goes and comes back with the wine.
 */
export const wineInsightKey = (userId: string, householdId: string, vintageId: string) =>
  ["wine", userId, householdId, vintageId, "insight"] as const;
/** `GET /cellar/:vintageId/extras`: per bottle, bought or a gift and what it is kept for. Of the `wine` kind too. */
export const wineExtrasKey = (userId: string, householdId: string, vintageId: string) =>
  ["wine", userId, householdId, vintageId, "extras"] as const;
/** `GET /wines/:id/sources`, as the page of one vintage shows them. Of the `wine` kind too. */
export const wineSourcesKey = (userId: string, householdId: string, vintageId: string) =>
  ["wine", userId, householdId, vintageId, "sources"] as const;
/** `GET /wines/:id/ratings`, as the page of one vintage shows them. Of the `wine` kind too. */
export const wineRatingsKey = (userId: string, householdId: string, vintageId: string) =>
  ["wine", userId, householdId, vintageId, "ratings"] as const;
/** `GET /wines`: the household's wines, to merge one with another. */
export const winesKey = (userId: string, householdId: string) =>
  ["wines", userId, householdId] as const;
/** `GET /cellar/history` (WP4). */
export const historyKey = (userId: string, householdId: string) =>
  ["history", userId, householdId] as const;
/** `GET /catalog/search?q=` (WP5). */
export const catalogKey = (userId: string, householdId: string, query: string) =>
  ["catalog", userId, householdId, query] as const;
/** `GET /racks`: the places and what sits in each spot (api/bottles.ts, fetchRacks). */
export const racksKey = (userId: string, householdId: string) =>
  ["racks", userId, householdId] as const;
/** `GET /scan-sessions/access`: whether this household may scan several bottles in a row. */
export const scanAccessKey = (userId: string, householdId: string) =>
  ["scanAccess", userId, householdId] as const;
/** `GET /images/storage`: how much of the household's label-photo storage is kept. */
export const photoStorageKey = (userId: string, householdId: string) =>
  ["photoStorage", userId, householdId] as const;
/** `GET /storage`: the places as places (WP6). */
export const storageKey = (userId: string, householdId: string) =>
  ["storage", userId, householdId] as const;
/**
 * `GET /smart-cellar/storage`: each place's template, zones and look, where the Smart Cellar API is open
 * (api/smart-places.ts). Of the `storage` kind, so that whatever makes the places out of date makes this so too.
 */
export const smartPlacesKey = (userId: string, householdId: string) =>
  ["storage", userId, householdId, "templates"] as const;
/** `GET /smart-cellar`: whether this server saves a new place's design (api/smart-places.ts). Of the `storage` kind too. */
export const smartCellarKey = (userId: string, householdId: string) =>
  ["storage", userId, householdId, "smart-cellar"] as const;
/**
 * `GET /households/:id`: one of my households with its members (WP8, api/households.ts). Any household of mine, so
 * the household is the one asked for, not always the active one; `dropOtherHouseholds` drops it when another becomes
 * active.
 */
export const membersKey = (userId: string, householdId: string) =>
  ["members", userId, householdId] as const;
/**
 * Unused: the server has no route that lists invites (a code is shown once, when `POST /households/:id/invites` makes
 * it). Kept so that a later list has its kind.
 */
export const invitesKey = (userId: string, householdId: string) =>
  ["invites", userId, householdId] as const;

/** `GET /wines/:id/merge?into=`: what one merge would take away. Of the `wines` kind, as the choice it belongs to. */
export const mergeLossesKey = (
  userId: string,
  householdId: string,
  wineId: string,
  intoWineId: string,
) => ["wines", userId, householdId, "merge", wineId, intoWineId] as const;
/** `GET /wishlist`: the wines the household would like to buy. */
export const wishlistKey = (userId: string, householdId: string) =>
  ["wishlist", userId, householdId] as const;
/** `GET /wishlist/:id`: one wish as a full wine card. Of the `wishlist` kind, so whatever changes a wish renews it. */
export const wishKey = (userId: string, householdId: string, wishId: string) =>
  ["wishlist", userId, householdId, wishId] as const;
/**
 * The ratings and the sources of a wish's wine, as its card shows them. Not of the `wine` kind: that is a vintage of the
 * cellar's, which the saved copy keeps, and a wish has none.
 */
export const wishRatingsKey = (userId: string, householdId: string, wishId: string) =>
  ["wishlist", userId, householdId, wishId, "ratings"] as const;
export const wishSourcesKey = (userId: string, householdId: string, wishId: string) =>
  ["wishlist", userId, householdId, wishId, "sources"] as const;
/** `GET /tastings/mine`: the person's own ratings, in this household. */
export const journalKey = (userId: string, householdId: string) =>
  ["journal", userId, householdId] as const;
/** `GET /taste-profile`: the person's taste, from their tastings in this household, and what they said about it. */
export const tasteKey = (userId: string, householdId: string) =>
  ["taste", userId, householdId] as const;
/** `GET /stats`: the household's cellar in numbers. */
export const statsKey = (userId: string, householdId: string) =>
  ["stats", userId, householdId] as const;

export function isHouseholdKind(kind: unknown): kind is HouseholdKind {
  return typeof kind === "string" && (HOUSEHOLD_KINDS as readonly string[]).includes(kind);
}
