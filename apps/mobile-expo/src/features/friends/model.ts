import {
  SHARE_ITEMS,
  FEEDBACK_MESSAGE_MIN,
  FindPersonSchema,
  HandleSchema,
  personHue,
  personName,
  STORAGE_KINDS,
  SubmitFeedbackSchema,
  type FoundPerson,
  type FriendRack,
  type FriendsView,
  type FriendTaste,
  type FriendView,
  type PersonCard,
  type RackUnit,
  type Relation,
  type ShareItem,
  type SharingView,
  type ShareMode,
  type SubmitFeedback,
  type WineType,
} from "@cellr/domain";
import { ApiError } from "../../api/client";

/**
 * THE FRIENDS AREA'S RULES, as plain functions over the API's answers, so that they are tested without a phone. The
 * rules it shares with the web (names, the code's spacing, what is waiting, what two sharing choices have in common)
 * are in packages/domain/src/friends.ts and are not repeated here.
 */

// ---- Finding someone ------------------------------------------------------------------------------------------------

/** What was typed to find someone, ready to send, or null when it is too short (the web's `findTooShort`). */
export function findQuery(typed: string): string | null {
  const parsed = FindPersonSchema.safeParse({ q: typed });
  return parsed.success ? parsed.data.q : null;
}

/** An account name as it is saved ("@Wine.Lover" is "wine.lover"), or null when it cannot be one. */
export function handleFrom(typed: string): string | null {
  const parsed = HandleSchema.safeParse(typed);
  return parsed.success ? parsed.data : null;
}

/** What someone is to me by the lists of `GET /friends`. */
export function relationIn(view: FriendsView, userId: string): Relation {
  const has = (list: readonly PersonCard[]) => list.some((p) => p.userId === userId);
  if (has(view.friends)) return "friends";
  if (has(view.incoming)) return "incoming";
  return has(view.outgoing) ? "requested" : "none";
}

/**
 * What someone found is to me now. The search said it once; the lists are fetched again after every request, answer
 * and removal, so when they are newer than the search they decide. No second search is needed (each one counts
 * against the person's hourly limit).
 */
export const relationNow = (
  found: { person: FoundPerson; at: number },
  view: FriendsView,
  viewAt: number,
): Relation => (viewAt > found.at ? relationIn(view, found.person.userId) : found.person.relation);

// ---- A friend's page --------------------------------------------------------------------------------------------------

/**
 * We are not friends any more (they removed me, or left CELLR): `GET /friends/:id` answers 404 (a 403 is read alike).
 * What an earlier answer held is then no "older version" to keep showing: it is theirs, and no longer shared.
 */
export const noLongerFriends = (error: unknown): boolean =>
  error instanceof ApiError && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN");

/**
 * What a visit to a friend's page may show: only an answer that came during this visit. `before` is when the answer
 * that was already here had come (0: none). What they share can have been switched off since, so an older answer is
 * never shown while the new one is on its way, nor when it does not come.
 */
export const readThisVisit = <T>(
  query: { data: T | undefined; dataUpdatedAt: number },
  before: number,
): T | undefined => (query.dataUpdatedAt === before ? undefined : query.data);

/** Back to where the page was opened from, or to the friends screen when it was opened by its address. */
export function leaveFriend(router: {
  canGoBack: () => boolean;
  back: () => void;
  replace: (to: "/friends") => void;
}): void {
  if (router.canGoBack()) router.back();
  else router.replace("/friends");
}

export const FRIEND_TABS = ["taste", "ratings", "cellar"] as const satisfies readonly ShareItem[];

/** The first part they share with me, which their page opens on; null when they share nothing. */
export const firstShared = (access: FriendView["access"]): ShareItem | null =>
  FRIEND_TABS.find((item) => access[item]) ?? null;

export const bottleCount = (wines: readonly { bottles: number }[]): number =>
  wines.reduce((sum, wine) => sum + wine.bottles, 0);

/** The places that can be drawn: a place without shelves or positions has no map. */
export const drawnRacks = (racks: readonly FriendRack[]): FriendRack[] =>
  racks.filter((rack) => rack.rows > 0 && rack.cols > 0);

/**
 * A friend's place as the flat map takes one of mine (features/places/spot-map.tsx). Its bottles have no ids: what a
 * friend shares is to look at, never to open or move, so the map gets made-up ones and nothing on it can be tapped.
 */
export function rackUnit(rack: FriendRack): RackUnit {
  const capacity = rack.rows * rack.cols;
  return {
    id: rack.label,
    label: rack.label,
    kind: STORAGE_KINDS.find((kind) => kind === rack.kind) ?? "other",
    rows: rack.rows,
    cols: rack.cols,
    capacity,
    used: rack.bottles.length,
    free: Math.max(0, capacity - rack.bottles.length),
    bottles: rack.bottles.map((b) => ({
      bottleId: `${rack.label}:${b.row}:${b.col}`,
      vintageId: "",
      producer: b.producer,
      wineName: b.wine,
      type: b.type,
      year: b.year,
      region: null,
      countryCode: null,
      row: b.row,
      col: b.col,
      image: null,
    })),
  };
}

/** One bar of a small chart: what it is of, its length from 0 to 1, and the number beside it. */
export interface Bar {
  key: string;
  label: string;
  share: number;
  value: string;
}

/** What they drink: each kind of wine against the most drunk one. */
export function typeBars(taste: FriendTaste, name: (type: WineType) => string): Bar[] {
  const most = Math.max(1, ...taste.byType.map((row) => row.count));
  return taste.byType.map((row) => ({
    key: row.type,
    label: name(row.type),
    share: row.count / most,
    value: String(row.count),
  }));
}

/** Their best regions, out of 5 stars. */
export const regionBars = (taste: FriendTaste, number: (value: number) => string): Bar[] =>
  taste.regions.map((row) => ({
    key: row.region,
    label: row.region,
    share: (row.average ?? 0) / 5,
    value: row.average === null ? "–" : number(row.average),
  }));

// ---- What I share ----------------------------------------------------------------------------------------------------

/** One setting: who sees this item. */
export interface ShareSetting {
  mode: ShareMode;
  picks: string[];
}

/** What I changed and did not save yet, with what the setting was when I began to change it. */
export type ShareEdits = Partial<Record<ShareItem, { from: ShareSetting; to: ShareSetting }>>;

export const settingOf = (view: SharingView, item: ShareItem): ShareSetting => ({
  mode: view.modes[item],
  picks: view.picks[item],
});

/** The picked friends count only where "chosen" is on, in any order (as the domain's `sameSharing`). */
const sameSetting = (a: ShareSetting, b: ShareSetting): boolean =>
  a.mode === b.mode &&
  (a.mode !== "chosen" || [...a.picks].sort().join() === [...b.picks].sort().join());

/** The newest answer with my edits over it; every setting I did not touch is the server's. */
export function withEdits(now: SharingView, edits: ShareEdits): SharingView {
  const view = { modes: { ...now.modes }, picks: { ...now.picks } };
  for (const item of SHARE_ITEMS) {
    const edit = edits[item];
    if (!edit) continue;
    view.modes[item] = edit.to.mode;
    view.picks[item] = edit.to.picks;
  }
  return view;
}

/** Changes one setting; changed back to what it was, it is no edit. */
export function editSetting(
  edits: ShareEdits,
  now: SharingView,
  item: ShareItem,
  to: ShareSetting,
): ShareEdits {
  const from = edits[item]?.from ?? settingOf(now, item);
  const { [item]: _, ...rest } = edits;
  return sameSetting(from, to) && sameSetting(from, settingOf(now, item))
    ? rest
    : { ...rest, [item]: { from, to } };
}

/** The settings that were changed here and, meanwhile, to something else on another device: the person decides. */
export const editConflicts = (edits: ShareEdits, now: SharingView): ShareItem[] =>
  SHARE_ITEMS.filter((item) => {
    const edit = edits[item];
    const current = settingOf(now, item);
    return edit !== undefined && !sameSetting(edit.from, current) && !sameSetting(edit.to, current);
  });

/** The person's answer to a conflict: my choice after all, knowing what it is now, or what it is now. */
export function settleConflict(
  edits: ShareEdits,
  now: SharingView,
  item: ShareItem,
  keep: "mine" | "now",
): ShareEdits {
  const { [item]: edit, ...rest } = edits;
  if (!edit || keep === "now") return rest;
  return { ...rest, [item]: { from: settingOf(now, item), to: edit.to } };
}

export const toggled = (ids: readonly string[], id: string): string[] =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];

// ---- Reporting -------------------------------------------------------------------------------------------------------

/** What a report is about, and the id the CELLR team finds it by. */
export interface ReportAbout {
  kind: "person" | "request" | "recommendation";
  id: string;
  person: PersonCard;
}

/** Room for the words in the feedback's 2000 characters, with who it is about under them. */
export const REPORT_WORDS_MAX = 1500;
export { FEEDBACK_MESSAGE_MIN as REPORT_WORDS_MIN };

/**
 * The lines that go with the person's words, shown to them before they send: what it is about with its id, and who.
 * Nothing else is added (the promise of packages/domain/src/feedback.ts).
 */
export function reportLines(
  about: ReportAbout,
  words: { what: string; someone: string },
): { location: string; who: string } {
  const name = personName(about.person, words.someone);
  const handle = about.person.handle;
  return {
    location: `${words.what} ${about.id}`,
    who: handle && name !== `@${handle}` ? `${name} (@${handle})` : name,
  };
}

/**
 * A report as the server takes it today: feedback (`POST /feedback`), because it has no route to report a person or
 * what they wrote (docs/mobile/STORE-SUBMISSION.md §7). Null when the words are too short.
 */
export function reportFeedback(
  typed: string,
  lines: { location: string; who: string },
): SubmitFeedback | null {
  const words = typed.trim();
  if (words.length < FEEDBACK_MESSAGE_MIN) return null;
  const parsed = SubmitFeedbackSchema.safeParse({
    category: "other",
    message: `${words}\n\n${lines.who}`,
    location: lines.location,
    device: null,
  });
  return parsed.success ? parsed.data : null;
}

// ---- A monogram's colours --------------------------------------------------------------------------------------------

const channel = (linear: number): string => {
  const v = Math.min(1, Math.max(0, linear));
  const srgb = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(srgb * 255)
    .toString(16)
    .padStart(2, "0");
};

/** `oklch(l c h)` as `#rrggbb` (React Native reads no oklch), by the CSS Color 4 matrices; clipped to sRGB. */
export function oklch(l: number, c: number, h: number): string {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return `#${channel(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S)}${channel(
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
  )}${channel(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S)}`;
}

/** The web's `light-dark(oklch(…))` pairs of PersonAvatar (apps/web/src/features/friends/person.tsx). */
export function avatarColours(
  userId: string,
  scheme: "light" | "dark",
): { background: string; ink: string } {
  const hue = personHue(userId);
  return scheme === "dark"
    ? { background: oklch(0.36, 0.07, hue), ink: oklch(0.92, 0.05, hue) }
    : { background: oklch(0.9, 0.05, hue), ink: oklch(0.38, 0.09, hue) };
}

/** The letter in the monogram: the first of their name, or of their account name without the @. */
export const initialOf = (person: PersonCard): string =>
  Array.from(personName(person, "").replace(/^@/, "").trim())[0]?.toUpperCase() ?? "?";
