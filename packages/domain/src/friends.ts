import { z } from "zod";
import type { WineType } from "./cellar";

// ---- Account name -----------------------------------------------------------------------------------------

/** "@joost": 3–20 lowercase letters, digits, dots and underscores, starting with a letter or digit. */
export const HandleSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/^@/, "").toLowerCase())
  .pipe(
    z
      .string()
      .regex(/^[a-z0-9][a-z0-9_.]{2,19}$/, "3–20 letters, digits, dots or underscores.")
      .refine((v) => !v.includes(".."), "No two dots in a row."),
  );

export const SetHandleSchema = z.object({ handle: HandleSchema });

/** What someone types to find a friend: an account name or a friend code. */
export const FindPersonSchema = z.object({ q: z.string().trim().min(3).max(40) });

// ---- People and requests ----------------------------------------------------------------------------------

export type Relation = "none" | "requested" | "incoming" | "friends";

export interface PersonCard {
  userId: string;
  handle: string | null;
  displayName: string | null;
  /**
   * Someone else's friend code is theirs alone: only the code this person was just found BY (the searcher typed it),
   * otherwise null. One's own code is `FriendsView.me`.
   */
  friendCode: string | null;
}

export interface FoundPerson extends PersonCard {
  relation: Relation;
}

export interface FriendEntry extends PersonCard {
  friendshipId: string;
  status: "pending" | "accepted";
  /** For a request: who asked. */
  direction: "incoming" | "outgoing";
  since: string;
}

export interface FriendsView {
  /** False until the database step for friends has been taken. */
  ready: boolean;
  me: { handle: string | null; friendCode: string | null };
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

export const SendRequestSchema = z.object({ userId: z.uuid() });
export const RespondSchema = z.object({ accept: z.boolean() });

/**
 * What to call someone: the name they gave, else their account name, else the friend code they were just found by,
 * else `someone` (another person's code is never shown otherwise).
 */
export const personName = (
  p: Pick<PersonCard, "displayName" | "handle" | "friendCode">,
  someone: string,
): string => p.displayName?.trim() || (p.handle ? `@${p.handle}` : p.friendCode || someone);

/** The colour of someone's monogram, as a hue in degrees: it follows the person (their id), the same everywhere. */
export function personHue(userId: string): number {
  let hash = 0;
  for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return hash;
}

/** "ABCD2345" → "ABCD 2345": easier to read out loud. */
export const spacedCode = (code: string): string => `${code.slice(0, 4)} ${code.slice(4)}`;

// ---- Sharing ----------------------------------------------------------------------------------------------

export const SHARE_ITEMS = ["ratings", "taste", "cellar"] as const;
export type ShareItem = (typeof SHARE_ITEMS)[number];
export const SHARE_MODES = ["friends", "none", "chosen"] as const;
export type ShareMode = (typeof SHARE_MODES)[number];

/** Ratings and taste are for friends unless you say otherwise; the cellar only when you choose to. */
export const DEFAULT_SHARING: Record<ShareItem, ShareMode> = {
  ratings: "friends",
  taste: "friends",
  cellar: "none",
};

export interface SharingView {
  modes: Record<ShareItem, ShareMode>;
  /** With "chosen": which friends, per item. */
  picks: Record<ShareItem, string[]>;
}

export const SaveSharingSchema = z.object({
  modes: z.object({
    ratings: z.enum(SHARE_MODES),
    taste: z.enum(SHARE_MODES),
    cellar: z.enum(SHARE_MODES),
  }),
  picks: z.object({
    ratings: z.array(z.uuid()).max(500),
    taste: z.array(z.uuid()).max(500),
    cellar: z.array(z.uuid()).max(500),
  }),
});
export type SaveSharing = z.infer<typeof SaveSharingSchema>;

/** Whether two choices share the same: the picked friends count only where "chosen" is on, in any order. */
export const sameSharing = (a: SharingView, b: SharingView): boolean =>
  SHARE_ITEMS.every(
    (i) =>
      a.modes[i] === b.modes[i] &&
      (a.modes[i] !== "chosen" || [...a.picks[i]].sort().join() === [...b.picks[i]].sort().join()),
  );

// ---- What a friend shares -----------------------------------------------------------------------------

export interface FriendRating {
  id: string;
  producer: string;
  wine: string;
  year: number | null;
  type: WineType;
  region: string | null;
  countryCode: string | null;
  /** 0.5–5 */
  stars: number | null;
  words: string[];
  note: string | null;
  tastedAt: string;
}

export interface FriendTaste {
  tastings: number;
  /** Average stars, 0.5–5. */
  average: number | null;
  byType: Array<{ type: WineType; count: number; average: number | null }>;
  regions: Array<{ region: string; count: number; average: number | null }>;
  words: Array<{ word: string; count: number }>;
  /** How the wines they rated 4 stars or more tend to feel, 1–5 each. */
  structure: {
    body: number | null;
    tannin: number | null;
    sweetness: number | null;
    acidity: number | null;
  } | null;
  favourites: Array<{
    producer: string;
    wine: string;
    year: number | null;
    type: WineType;
    stars: number;
  }>;
}

export interface FriendCellarWine {
  producer: string;
  wine: string;
  year: number | null;
  type: WineType;
  region: string | null;
  countryCode: string | null;
  bottles: number;
  places: string[];
}

export interface FriendRack {
  label: string;
  kind: string;
  rows: number;
  cols: number;
  bottles: Array<{
    row: number;
    col: number;
    type: WineType;
    producer: string;
    wine: string;
    year: number | null;
  }>;
}

export interface FriendView {
  person: PersonCard;
  since: string;
  access: Record<ShareItem, boolean>;
  ratings: FriendRating[] | null;
  taste: FriendTaste | null;
  cellar: { wines: FriendCellarWine[]; racks: FriendRack[] } | null;
}

/** A taste profile in a sentence's worth of parts: what they drink most, and how they like it to feel. */
export function tasteHeadline(taste: FriendTaste): {
  favouriteType: WineType | null;
  leanings: Array<"full" | "light" | "firm" | "soft" | "dry" | "sweet" | "fresh">;
} {
  const favouriteType = taste.byType[0]?.type ?? null;
  const s = taste.structure;
  const leanings: Array<"full" | "light" | "firm" | "soft" | "dry" | "sweet" | "fresh"> = [];
  if (s) {
    if (s.body !== null && (s.body >= 3.5 || s.body <= 2.5))
      leanings.push(s.body >= 3.5 ? "full" : "light");
    if (s.tannin !== null && (s.tannin >= 3.5 || s.tannin <= 2.5))
      leanings.push(s.tannin >= 3.5 ? "firm" : "soft");
    if (s.sweetness !== null) leanings.push(s.sweetness >= 3 ? "sweet" : "dry");
    if (s.acidity !== null && s.acidity >= 3.5) leanings.push("fresh");
  }
  return { favouriteType, leanings: [...new Set(leanings)] };
}

/** Whether a friend's wine matches what was typed in the filter: any of its words or its year. */
export function matchesFriendFilter(q: string, ...parts: Array<string | null | number>): boolean {
  const needle = q.trim().toLowerCase();
  return !needle || parts.some((p) => p !== null && String(p).toLowerCase().includes(needle));
}

// ---- Recommending a wine to friends ------------------------------------------------------------------

/** At most this many friends in one request, and this many recommendations an hour (the database's own limit, 0016). */
export const RECOMMEND_FRIENDS_MAX = 50;
export const RECOMMENDATIONS_PER_HOUR = 40;

export const RecommendSchema = z.object({
  vintageId: z.uuid(),
  friendIds: z.array(z.uuid()).min(1, "Choose a friend.").max(RECOMMEND_FRIENDS_MAX),
  note: z.string().trim().max(500).default(""),
  /** One per submission: a server that knows it delivers a submission to each friend once, however often it is sent. */
  key: z.uuid().optional(),
});
export type Recommend = z.infer<typeof RecommendSchema>;

export interface Recommendation {
  id: string;
  from: PersonCard;
  producer: string;
  wine: string;
  year: number | null;
  type: WineType;
  region: string | null;
  countryCode: string | null;
  note: string | null;
  createdAt: string;
  seenAt: string | null;
  /** When it was put on the wishlist. */
  savedAt: string | null;
}

export interface RecommendationsView {
  /** False until the database step for recommendations has been taken. */
  ready: boolean;
  items: Recommendation[];
  unseen: number;
}

// ---- What is waiting, for Home ---------------------------------------------------------------------------

/**
 * What friends are waiting on, or have sent, for Home. One list, so nothing hides behind something else:
 * requests that need an answer come first (actionable), then wines recommended and not seen yet (informational).
 * A new kind (for instance a request to rate a wine, once that exists) is one more variant here.
 */
export type FriendActivityItem =
  | {
      kind: "invite";
      key: string;
      actionable: true;
      from: PersonCard;
      friendshipId: string;
      since: string;
    }
  | {
      kind: "recommendation";
      key: string;
      actionable: false;
      from: PersonCard;
      recommendationId: string;
      wine: string;
      since: string;
    };

export interface FriendActivity {
  items: FriendActivityItem[];
  /** People waiting for an answer. */
  requests: number;
  /** Recommendations not seen yet. */
  recommendations: number;
}

export function buildFriendActivity(
  friends: Pick<FriendsView, "ready" | "incoming"> | undefined,
  recommendations: Pick<RecommendationsView, "ready" | "items"> | undefined,
): FriendActivity {
  const invites: FriendActivityItem[] =
    friends?.ready === false
      ? []
      : (friends?.incoming ?? [])
          .filter((f) => f.status === "pending" && f.direction === "incoming")
          .map((f) => ({
            kind: "invite" as const,
            key: `invite:${f.friendshipId}`,
            actionable: true as const,
            from: f,
            friendshipId: f.friendshipId,
            since: f.since,
          }))
          .sort((a, b) => b.since.localeCompare(a.since));
  const recs: FriendActivityItem[] =
    recommendations?.ready === false
      ? []
      : (recommendations?.items ?? [])
          .filter((r) => r.seenAt === null && r.savedAt === null)
          .map((r) => ({
            kind: "recommendation" as const,
            key: `rec:${r.id}`,
            actionable: false as const,
            from: r.from,
            recommendationId: r.id,
            wine: [r.producer, r.wine, r.year ?? null].filter(Boolean).join(" "),
            since: r.createdAt,
          }))
          .sort((a, b) => b.since.localeCompare(a.since));
  return { items: [...invites, ...recs], requests: invites.length, recommendations: recs.length };
}
