import { z } from "zod";
import { type StorageKind, type WineType } from "./cellar";
import { indexMeaningOf, type IndexMeaning } from "./smart-cellar";
import { resolveStorage, type ResolvedStorage, type StorageFallback } from "./storage-compat";
import {
  StorageAppearanceSchema,
  StorageStructureSchema,
  unsupportedStyle,
  type StorageAppearance,
} from "./storage-config";
import {
  STORAGE_LIMITS,
  getStorageTemplate,
  type LayoutFamily,
  type StorageTemplateId,
} from "./storage-templates";

/**
 * SHARED RACKS (ADR-010): one physical rack that people of several households use together, while every bottle in it
 * stays one person's own. This file is the contract between the server and its clients, and the rules both follow.
 *
 * Four identities that are never one another:
 * - household membership: who shares a cellar (unchanged, and nothing here touches it);
 * - rack membership: who may use this rack, per PERSON (`SharedRackRole`);
 * - the bottle's owner in the rack: the member who put it there (`SharedRackBottleView.owner`);
 * - the actor: who did a thing (`SharedRackEventView.actor`). The taker of a bottle is the actor of
 *   `bottle_taken_out`; the consumer is the actor of `bottle_opened`.
 *
 * Nothing here writes. The database decides in the end (migration 0066): these rules exist so that a screen can
 * show what is possible and a person is told plainly, before the database is asked.
 */

/** The version of this representation. A client that does not know a newer one must not guess it. */
export const SHARED_RACKS_API_VERSION = 1;

/** The limits the database enforces (0066). Here so a screen can say them. */
export const SHARED_RACK_LIMITS = {
  nameLength: 60,
  members: 12,
  pendingInvitations: 20,
  racksPerPerson: 20,
  invitationDays: 14,
  /**
   * After a decline that person is not asked again for this long: not for that rack by anyone, and not by the same
   * inviter for any rack.
   */
  declineCoolDownDays: 7,
  /** Open invitations one person may have to one other person, over all racks. */
  openInvitationsPerPerson: 3,
  eventsPerPage: 100,
} as const;

// ---- People and roles ---------------------------------------------------------------------------------------------

export const SHARED_RACK_ROLES = ["owner", "member"] as const;
export type SharedRackRole = (typeof SHARED_RACK_ROLES)[number];

/** What a person may do in a rack. Whether the rack is archived is part of the answer. */
export interface SharedRackPermissions {
  /** Rename, change the layout. */
  manageRack: boolean;
  /** Archive (owner, not archived) or restore (owner, archived). */
  archive: boolean;
  restore: boolean;
  /** Invite, cancel invitations, change roles, remove members. */
  manageMembers: boolean;
  invite: boolean;
  /** Put a bottle of one's own household in. */
  place: boolean;
  /** Move any bottle to a free spot. */
  move: boolean;
  /** Record taking one's OWN bottle out. Stays possible in an archived rack. */
  takeOut: boolean;
  /**
   * Record taking SOMEONE ELSE's bottle out: owners (managers) of the rack only (owner decision 2026-12-06). A plain
   * member takes out only their own bottles. Stays possible in an archived rack.
   */
  takeOutOthers: boolean;
}

/**
 * The permission matrix of ADR-010 §4, as one pure function. A plain member reorganises the rack and takes out their
 * own bottles; only an owner manages the rack and its people, and records taking out someone else's bottle; nobody
 * can change whose bottle it is (there is no permission for it, because there is no such action).
 */
export function sharedRackPermissions(
  role: SharedRackRole,
  archived: boolean,
): SharedRackPermissions {
  const owner = role === "owner";
  return {
    manageRack: owner && !archived,
    archive: owner && !archived,
    restore: owner && archived,
    manageMembers: owner,
    invite: owner && !archived,
    place: !archived,
    move: !archived,
    takeOut: true,
    takeOutOthers: owner,
  };
}

/**
 * Whether this person may record taking THIS bottle out of the rack (owner decision 2026-12-06): their own bottle
 * always, anyone else's only as an owner (manager) of the rack. The database decides the same in
 * `shared_rack_take_out` ('forbidden'); a screen asks this so it never offers what would be refused.
 */
export function canTakeOutSharedRackBottle(
  permissions: Pick<SharedRackPermissions, "takeOut" | "takeOutOthers">,
  bottle: { mine: boolean },
): boolean {
  return bottle.mine ? permissions.takeOut : permissions.takeOutOthers;
}

/** Why someone cannot leave, or null when they can. The last owner hands the role over first, or archives the rack. */
export function sharedRackLeaveProblem(
  role: SharedRackRole,
  otherOwners: number,
): "last_owner" | null {
  return role === "owner" && otherOwners < 1 ? "last_owner" : null;
}

/** Why a role cannot be changed like this, or null when it can. There is always at least one owner. */
export function sharedRackRoleChangeProblem(change: {
  from: SharedRackRole;
  to: SharedRackRole;
  /** Owners of the rack other than the person whose role changes. */
  otherOwners: number;
}): "unchanged" | "last_owner" | null {
  if (change.from === change.to) return "unchanged";
  if (change.to === "member" && change.otherOwners < 1) return "last_owner";
  return null;
}

// ---- Invitations --------------------------------------------------------------------------------------------------

export const SHARED_RACK_INVITATION_STATES = [
  "pending",
  "accepted",
  "declined",
  "cancelled",
  "expired",
] as const;
export type SharedRackInvitationState = (typeof SHARED_RACK_INVITATION_STATES)[number];

/** The state of an invitation as a reader may rely on it: a pending one past its date is expired. */
export function sharedRackInvitationState(
  stored: string,
  expiresAt: string,
  now: Date,
): SharedRackInvitationState {
  if (stored === "pending")
    return new Date(expiresAt).getTime() <= now.getTime() ? "expired" : "pending";
  return stored === "accepted" ||
    stored === "declined" ||
    stored === "cancelled" ||
    stored === "expired"
    ? stored
    : "cancelled";
}

/** An invitation as the rack's owners see it. */
export interface SharedRackInvitationView {
  id: string;
  userId: string;
  displayName: string | null;
  handle: string | null;
  invitedBy: string | null;
  state: SharedRackInvitationState;
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
}

/** An invitation as the invited person sees it: the rack's name and who asked. Nothing else before accepting. */
export interface MySharedRackInvitationView {
  id: string;
  rackId: string;
  rackName: string;
  invitedBy: string | null;
  createdAt: string;
  expiresAt: string;
}

// ---- The rack -----------------------------------------------------------------------------------------------------

/**
 * A rack as its members see it: the same words as a place of one's own cellar (`SmartStorageUnitView`), read through
 * `resolveStorage`, so the same renderer draws it (`resolveSharedRack`).
 */
export interface SharedRackView {
  id: string;
  name: string;
  role: SharedRackRole;
  archived: boolean;
  archivedAt: string | null;
  kind: StorageKind;
  /** As stored. An id this server does not know is returned as it is, and `arrangementKnown` is then false. */
  templateId: string;
  layoutTemplateId: StorageTemplateId;
  family: LayoutFamily;
  rows: number;
  cols: number;
  cellCapacity: number;
  /** As stored, so a client reading the rack with `resolveStorage` reaches the server's result. */
  slotSemantics: string;
  indexMeaning: IndexMeaning;
  appearance: StorageAppearance;
  capacity: number;
  occupied: number;
  free: number;
  arrangementKnown: boolean;
  fallbacks: StorageFallback[];
  /**
   * The rack's version: a new opaque token with every change (not a count). A layout save may send it back (If-Match).
   */
  revision: string;
  memberCount: number;
  /** Bottles in it that are mine (I put them there). */
  myBottleCount: number;
  /** When the rack was made: only when that was at or after my own (latest) joining, else null (history). */
  createdAt: string | null;
  permissions: SharedRackPermissions;
}

/** The rack as `resolveStorage` reads it: what the 3D renderer and the placement rules take. */
export function resolveSharedRack(
  rack: Pick<
    SharedRackView,
    "kind" | "rows" | "cols" | "templateId" | "cellCapacity" | "slotSemantics" | "appearance"
  >,
): ResolvedStorage {
  return resolveStorage({
    kind: rack.kind,
    rows: rack.rows,
    cols: rack.cols,
    template: rack.templateId,
    cellCapacity: rack.cellCapacity,
    semantics: rack.slotSemantics,
    appearance: rack.appearance,
  });
}

/** A rack as the database holds it, before anything is interpreted. */
export interface StoredSharedRack {
  id: string;
  name: string;
  role: SharedRackRole;
  archivedAt: string | null;
  kind: StorageKind;
  template: string;
  slotSemantics: string;
  rows: number;
  cols: number;
  cellCapacity: number;
  /** Unread: it may be of another version, or not a look at all. */
  appearance: unknown;
  revision: string;
  memberCount: number;
  bottleCount: number;
  myBottleCount: number;
  createdAt: string | null;
}

/** Pure: a stored rack as the API shows it. All interpreting is `resolveStorage`'s. */
export function toSharedRackView(stored: StoredSharedRack): SharedRackView {
  const resolved = resolveStorage({
    kind: stored.kind,
    rows: stored.rows,
    cols: stored.cols,
    template: stored.template,
    cellCapacity: stored.cellCapacity,
    semantics: stored.slotSemantics,
    appearance: stored.appearance,
  });
  const capacity = stored.rows * stored.cols * stored.cellCapacity;
  const archived = stored.archivedAt !== null;
  return {
    id: stored.id,
    name: stored.name,
    role: stored.role,
    archived,
    archivedAt: stored.archivedAt,
    kind: stored.kind,
    templateId: stored.template,
    layoutTemplateId: resolved.template.id,
    family: resolved.layout.family,
    rows: stored.rows,
    cols: stored.cols,
    cellCapacity: stored.cellCapacity,
    slotSemantics: stored.slotSemantics,
    indexMeaning: indexMeaningOf(resolved),
    appearance: resolved.appearance,
    capacity,
    occupied: stored.bottleCount,
    free: Math.max(0, capacity - stored.bottleCount),
    arrangementKnown: resolved.arrangementKnown,
    fallbacks: resolved.fallbacks,
    revision: stored.revision,
    memberCount: stored.memberCount,
    myBottleCount: stored.myBottleCount,
    createdAt: stored.createdAt,
    permissions: sharedRackPermissions(stored.role, archived),
  };
}

export interface SharedRackMemberView {
  userId: string;
  displayName: string | null;
  handle: string | null;
  role: SharedRackRole;
  /** When they joined: only when that was at or after my own (latest) joining, else null (history). */
  joinedAt: string | null;
  /** Bottles in the rack that are this person's. */
  bottleCount: number;
  isMe: boolean;
}

// ---- Bottles: the projection --------------------------------------------------------------------------------------

/** A spot within a rack: the whole of it. The index is 1 while more than one bottle per position is off. */
export const SharedRackSpotSchema = z.strictObject({
  row: z.number().int().min(1).max(STORAGE_LIMITS.rows),
  col: z.number().int().min(1).max(STORAGE_LIMITS.cols),
  index: z.number().int().min(1).max(STORAGE_LIMITS.cellCapacity).default(1),
});
export type SharedRackSpot = z.infer<typeof SharedRackSpotSchema>;

/**
 * Someone named in a rack: by the account and the name as it read then, while the account exists. Once the account is
 * deleted BOTH are null (owner decision 2026-12-06, ADR-010 §15): the line stays, and no longer says who. A screen
 * shows such a person as "a former member".
 */
export interface SharedRackPerson {
  /** Null once the account is deleted. */
  userId: string | null;
  /** Null once the account is deleted (and when the person has no name at all). */
  name: string | null;
}

/**
 * ONE BOTTLE AS EVERY MEMBER SEES IT: what someone standing at the rack sees, and nothing more. Never a price, where
 * or when it was bought, a note, a rating, a photo, the household, or the ids of the wine and vintage.
 */
export interface SharedRackBottleView {
  /** The handle every member uses for this bottle in this rack (move, take out, history). */
  placementId: string;
  /** The bottle's own id: only for the bottle's own household. Null for everyone else. */
  bottleId: string | null;
  row: number;
  col: number;
  index: number;
  /** Whose bottle it is: the member who put it there. `isMember` false: they left or were removed; it is still theirs. */
  owner: SharedRackPerson & { isMember: boolean };
  /** I put it there. */
  mine: boolean;
  /**
   * Who put it there and when, and when it was last moved: HISTORY, so given only when it happened at or after my own
   * (latest) joining (owner decision 2026-12-06); null for a bottle that already stood there: it simply stands there.
   */
  placedBy: string | null;
  placedAt: string | null;
  movedAt: string | null;
  producer: string;
  wineName: string;
  year: number | null;
  type: WineType;
  region: string | null;
  countryCode: string | null;
  formatMl: number;
}

export interface SharedRackBottlesView {
  rack: SharedRackView;
  bottles: SharedRackBottleView[];
}

/** A bottle of MY households that stands in a shared rack, for my own cellar's screens. */
export interface MySharedRackBottleView {
  bottleId: string;
  placementId: string;
  /** False: I am not (or no longer) a member of that rack. The rack and the spot are then not named. */
  hasAccess: boolean;
  rackId: string | null;
  rackName: string | null;
  spot: SharedRackSpot | null;
  /** When it was put there: only when that was at or after my own joining while I have access (else null). */
  placedAt: string | null;
  /** When the rack was archived: only while I have access (else null). */
  rackArchivedAt: string | null;
  /**
   * The rack has been archived for 12 months or more while this bottle still stands in it: the reminder to take it home
   * (ADR-010 §15). Given with or without access; computed by the database, never stored, never pushed.
   */
  archivedLong: boolean;
}

/** One reminder: `count` bottles of mine still stand in a rack archived 12 months or more. */
export interface ArchivedRackReminder {
  /** Null: a rack I am no longer in (its name is then not mine to see). */
  rackId: string | null;
  rackName: string | null;
  count: number;
}

/**
 * Pure: the reminders for MY bottles left in long-archived racks, one per rack I can see and one for all the racks I
 * left, in a stable order (named racks by name, then the unnamed one). Only my own households' bottles are ever in
 * the input, so a reminder never names or counts anyone else.
 */
export function archivedRackReminders(
  bottles: readonly MySharedRackBottleView[],
): ArchivedRackReminder[] {
  const byRack = new Map<string, ArchivedRackReminder>();
  for (const b of bottles) {
    if (!b.archivedLong) continue;
    const id = b.hasAccess ? b.rackId : null;
    const key = id ?? "";
    const cur = byRack.get(key);
    if (cur) cur.count += 1;
    else byRack.set(key, { rackId: id, rackName: id ? b.rackName : null, count: 1 });
  }
  return [...byRack.values()].sort((a, b) =>
    a.rackId === null
      ? 1
      : b.rackId === null
        ? -1
        : (a.rackName ?? "").localeCompare(b.rackName ?? "") || a.rackId.localeCompare(b.rackId),
  );
}

// ---- History ------------------------------------------------------------------------------------------------------

export const SHARED_RACK_EVENT_TYPES = [
  "rack_created",
  "rack_renamed",
  "rack_layout_changed",
  "rack_archived",
  "rack_restored",
  "member_joined",
  "member_left",
  "member_removed",
  "member_role_changed",
  "bottle_placed",
  "bottle_moved",
  "bottle_taken_out",
  "bottle_withdrawn",
  "bottle_relocated",
  "bottle_opened",
  "bottle_gifted",
  "bottle_removed",
] as const;
export type SharedRackEventType = (typeof SHARED_RACK_EVENT_TYPES)[number];

/**
 * The events that end a placement, and what each says about the bottle:
 * - `bottle_taken_out`: a member took it out of the rack. NOT consumed: its owner's record is untouched.
 * - `bottle_withdrawn`: its owner said, from their own side, that it is no longer in the rack.
 * - `bottle_relocated`: its household gave it a place in their own cellar. Still a bottle.
 * - `bottle_opened`: its household opened it. This, and only this, is "consumed".
 * - `bottle_gifted`, `bottle_removed`: its household gave it away, or removed or deleted the record.
 */
export const SHARED_RACK_ENDING_EVENTS = [
  "bottle_taken_out",
  "bottle_withdrawn",
  "bottle_relocated",
  "bottle_opened",
  "bottle_gifted",
  "bottle_removed",
] as const satisfies readonly SharedRackEventType[];

export const isSharedRackEndingEvent = (type: SharedRackEventType): boolean =>
  (SHARED_RACK_ENDING_EVENTS as readonly string[]).includes(type);

/** Whether an event says the bottle was drunk. Leaving the rack never means that by itself. */
export const isSharedRackConsumedEvent = (type: SharedRackEventType): boolean =>
  type === "bottle_opened";

/** The wine of an event as it read when it happened. */
export interface SharedRackWineSnapshot {
  producer: string | null;
  name: string | null;
  year: number | null;
  type: string | null;
  formatMl: number | null;
}

export interface SharedRackEventView {
  /**
   * The line's name, and the paging cursor (`before`). Says nothing about order or count: lines are given newest
   * first, and no number that counts lines (of this rack or any other) is ever shown.
   */
  id: string;
  type: SharedRackEventType;
  occurredAt: string;
  /**
   * Who did it: named only when that person is in the rack. A change made in the owner's own cellar by someone of
   * that household who is not in the rack has no actor here (both fields null): see `sharedRackEventByHousehold`.
   */
  actor: SharedRackPerson;
  /** Whose bottle it was: on every bottle event (both fields null once that account is deleted), else null. */
  owner: SharedRackPerson | null;
  /** Whom it is about: on every membership event (both fields null once that account is deleted), else null. */
  subject: SharedRackPerson | null;
  placementId: string | null;
  /** Only on my own bottles. */
  bottleId: string | null;
  wine: SharedRackWineSnapshot | null;
  from: SharedRackSpot | null;
  to: SharedRackSpot | null;
  /** Small extras: a reason, a role, a name. Never anything private. */
  detail: Record<string, unknown> | null;
}

/**
 * Whether a change was made in the bottle's own household by someone who is not in the rack. The rack's members are
 * told that it happened and whose bottle it was ("by Ann's household"), never who in that household did it.
 */
export const sharedRackEventByHousehold = (event: Pick<SharedRackEventView, "detail">): boolean =>
  event.detail?.by === "owners_household";

/** A history as one member may read it: from their own (latest) joining onwards, never anything before. */
export interface SharedRackEventsView {
  /** Newest first. */
  events: SharedRackEventView[];
  /** Pass as `before` for the next (older) page (an event id); null when there is none. */
  nextBefore: string | null;
}

/**
 * Replays a history, in the order the API gives it (newest first), into the occupancy it describes: placement → spot.
 * Returns null when the history contradicts itself (a move from where the bottle was not, a second bottle on a
 * spot, an ending of something that was not there): a lost or doubled line. The database's concurrency rehearsal
 * holds the real history to the same rule.
 */
export function replaySharedRackEvents(
  events: readonly Pick<SharedRackEventView, "type" | "placementId" | "from" | "to">[],
): Map<string, SharedRackSpot> | null {
  const key = (s: SharedRackSpot) => `${s.row}:${s.col}:${s.index}`;
  const same = (a: SharedRackSpot, b: SharedRackSpot) => key(a) === key(b);
  const where = new Map<string, SharedRackSpot>();
  const taken = new Set<string>();
  for (const e of [...events].reverse()) {
    if (!e.type.startsWith("bottle_")) continue;
    if (!e.placementId) return null;
    const now = where.get(e.placementId);
    if (e.type === "bottle_placed") {
      if (now || !e.to || taken.has(key(e.to))) return null;
      where.set(e.placementId, e.to);
      taken.add(key(e.to));
    } else if (e.type === "bottle_moved") {
      if (!now || !e.from || !e.to || !same(now, e.from) || taken.has(key(e.to))) return null;
      taken.delete(key(now));
      where.set(e.placementId, e.to);
      taken.add(key(e.to));
    } else {
      if (!now || !e.from || !same(now, e.from)) return null;
      taken.delete(key(now));
      where.delete(e.placementId);
    }
  }
  return where;
}

// ---- What the API takes -------------------------------------------------------------------------------------------

const RackNameSchema = z
  .string()
  .trim()
  .min(1, "Give it a name.")
  .max(SHARED_RACK_LIMITS.nameLength);

/**
 * The layout of a shared rack as it may be WRITTEN: a place's structure and look under the catalogue's own rules
 * (`StorageStructureSchema`, `StorageAppearanceSchema`), without temperature zones (not part of a shared rack yet).
 * The template decides the kind and what an index means; neither is taken from a request.
 */
export const SharedRackLayoutSchema = z
  .strictObject({
    structure: StorageStructureSchema,
    appearance: StorageAppearanceSchema,
  })
  .superRefine((config, ctx) => {
    if (config.structure.zones.length > 0)
      ctx.addIssue({
        code: "custom",
        path: ["structure", "zones"],
        message: "A shared rack has no temperature zones.",
      });
    const template = getStorageTemplate(config.structure.template);
    if (!template) return;
    for (const field of unsupportedStyle(template, config.appearance))
      ctx.addIssue({
        code: "custom",
        path: ["appearance", field],
        message: "This kind of place does not come like that.",
      });
  });
export type SharedRackLayout = z.infer<typeof SharedRackLayoutSchema>;

/** POST /shared-racks */
export const SharedRackCreateSchema = z
  .strictObject({
    name: RackNameSchema,
    structure: StorageStructureSchema,
    appearance: StorageAppearanceSchema,
  })
  .superRefine((body, ctx) => {
    const layout = SharedRackLayoutSchema.safeParse({
      structure: body.structure,
      appearance: body.appearance,
    });
    if (!layout.success)
      for (const issue of layout.error.issues)
        ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
  });
export type SharedRackCreate = z.infer<typeof SharedRackCreateSchema>;

/** PATCH /shared-racks/:id */
export const SharedRackRenameSchema = z.strictObject({ name: RackNameSchema });

/** POST /shared-racks/:id/invitations: the id comes from the existing exact search (GET /friends/search). */
export const SharedRackInviteSchema = z.strictObject({ userId: z.uuid() });

/** POST /shared-racks/invitations/:id */
export const SharedRackRespondSchema = z.strictObject({ accept: z.boolean() });

/** PATCH /shared-racks/:id/members/:userId */
export const SharedRackRoleSchema = z.strictObject({ role: z.enum(SHARED_RACK_ROLES) });

/**
 * POST /shared-racks/:id/bottles: a bottle of MY household onto a spot. There is no owner in it: the owner is the
 * person who places it. (A strict object: an `ownerId`, an `actorId` or anything else unknown is refused.)
 */
export const SharedRackPlaceSchema = z.strictObject({
  bottleId: z.uuid(),
  to: SharedRackSpotSchema,
});
export type SharedRackPlace = z.infer<typeof SharedRackPlaceSchema>;

/** POST …/bottles/:placementId/move: from the spot the caller SAW it on, to a free spot of the same rack. */
export const SharedRackMoveSchema = z.strictObject({
  from: SharedRackSpotSchema,
  to: SharedRackSpotSchema,
});
export type SharedRackMove = z.infer<typeof SharedRackMoveSchema>;

/** POST …/bottles/:placementId/take-out: from the spot the caller SAW it on. */
export const SharedRackTakeOutSchema = z.strictObject({ from: SharedRackSpotSchema });
export type SharedRackTakeOut = z.infer<typeof SharedRackTakeOutSchema>;

const optionalUuid = z.preprocess(
  (v) => (v === null || v === "" ? undefined : v),
  z.uuid().optional(),
);

/** GET /shared-racks/:id/bottles?owner= */
export const SharedRackBottlesQuerySchema = z.strictObject({ owner: optionalUuid });

/**
 * GET /shared-racks/:id/events?before=&limit=&owner=&actor=&placement=&bottle=. Every member, owners included, is
 * answered only with what happened from their CURRENT membership's joining onwards (owner decision 2026-12-06): every
 * filter and the cursor work inside that window.
 */
export const SharedRackEventsQuerySchema = z.strictObject({
  /** The id of the last line of the page before (`nextBefore`). */
  before: optionalUuid,
  limit: z.preprocess(
    (v) => (v === null || v === "" ? undefined : v),
    z.coerce.number().int().min(1).max(SHARED_RACK_LIMITS.eventsPerPage).default(50),
  ),
  owner: optionalUuid,
  actor: optionalUuid,
  placement: optionalUuid,
  bottle: optionalUuid,
});
export type SharedRackEventsQuery = z.infer<typeof SharedRackEventsQuerySchema>;

// ---- What the API answers on a write ------------------------------------------------------------------------------

export interface SharedRackPlaceResult {
  placementId: string;
  /** "placed", or "already_there": a repeat of a placement that had already happened. */
  outcome: "placed" | "already_there";
  to: SharedRackSpot;
}

export interface SharedRackMoveResult {
  placementId: string;
  /** "moved", or "already_there": a repeat of a move that had already happened. */
  outcome: "moved" | "already_there";
  from: SharedRackSpot;
  to: SharedRackSpot;
}

/** What the Shared Racks API answers on a database without its step (migration 0066). */
export const SHARED_RACKS_NOT_SET_UP = "Shared racks aren't set up on this server yet.";

// ---- The operator's view of privacy and retention (System › Health) -------------------------------------------------

const count = z.number().int().nonnegative();

/**
 * public.admin_shared_racks_privacy() (0066, section 8), for the admin portal: COUNTS ONLY. Strict: a key the database
 * adds is refused here rather than shown unread, so nothing but counts and two moments can ever reach the page.
 */
export const SharedRacksPrivacyOpsSchema = z.strictObject({
  lastRun: z
    .strictObject({
      ranAt: z.string(),
      invitations: count,
      memberships: count,
      historyLines: count,
      racksSettled: count,
      racks: count,
      requests: count,
      /** granted access or portability requests the run closed because their hold's bound had passed */
      requestsClosed: count,
    })
    .nullable(),
  runs90d: count,
  overdue: z.strictObject({
    invitations: count,
    memberships: count,
    historyLines: count,
    racksUnsettled: count,
    racks: count,
    requests: count,
    /** people who left more than two days ago, not under a legal hold, of whom a rack still keeps more than it may */
    departures: count,
  }),
  archivedWithBottles: z.strictObject({ racks: count, bottles: count }),
  requests: z.strictObject({
    open: count,
    pastDue: count,
    nearestDue: z.string().nullable(),
    objections: count,
    restrictions: count,
    /**
     * legal holds in force (private.shared_rack_hold_ends) and the age in days of the oldest request holding one;
     * `continuous`: of the people held now, how many have been held without a break (a chain of requests) for more
     * than 60 days, and the longest such stretch in days
     */
    holds: z.strictObject({
      active: count,
      oldestDays: count.nullable(),
      continuous: z.strictObject({ over60Days: count, longestDays: count.nullable() }),
    }),
    /** granted requests still not closed more than 32 days after their decision (the 30-day bound and two of slack) */
    grantedOverdue: count,
  }),
});
export type SharedRacksPrivacyOps = z.infer<typeof SharedRacksPrivacyOpsSchema>;

/**
 * How long the retention may go without a run before the view says so: it runs hourly (shared-racks-retention), so
 * three missed runs.
 */
export const SHARED_RACKS_RETENTION_LATE_HOURS = 3;

export type SharedRacksPrivacyAttention =
  "requests_past_due" | "requests_granted_overdue" | "retention_late" | "retention_behind";

/**
 * Pure: what needs an operator's attention, worst first. `requests_past_due` when a privacy request is past its
 * answer date, `requests_granted_overdue` when a granted request was not closed within the hold's bound, `late` when
 * the retention has not run for three hours (or never), `behind` when it ran but left work older than its period.
 */
export function sharedRacksPrivacyAttention(
  o: SharedRacksPrivacyOps,
  now: Date,
): SharedRacksPrivacyAttention[] {
  const out: SharedRacksPrivacyAttention[] = [];
  if (o.requests.pastDue > 0) out.push("requests_past_due");
  if (o.requests.grantedOverdue > 0) out.push("requests_granted_overdue");
  const ran = o.lastRun ? Date.parse(o.lastRun.ranAt) : NaN;
  if (!Number.isFinite(ran) || now.getTime() - ran > SHARED_RACKS_RETENTION_LATE_HOURS * 3_600_000)
    out.push("retention_late");
  if (Object.values(o.overdue).some((n) => n > 0)) out.push("retention_behind");
  return out;
}

// ---- The admin portal's handling of privacy requests (System › Privacy) ---------------------------------------------

/** The rights a request about shared racks can be about (0066, section 8). */
export const SHARED_RACK_REQUEST_KINDS = [
  "access",
  "portability",
  "rectification",
  "erasure",
  "objection",
  "restriction",
] as const;
export type SharedRackRequestKind = (typeof SHARED_RACK_REQUEST_KINDS)[number];

/** Why a request's deadline may be extended (art. 12(3) GDPR): a fixed list, never free text. */
export const SHARED_RACK_EXTENSION_REASONS = ["complexity", "number_of_requests"] as const;
export type SharedRackExtensionReason = (typeof SHARED_RACK_EXTENSION_REASONS)[number];

/**
 * public.admin_shared_rack_requests(): one person's requests that are not finished, as the admin sees them. Strict:
 * kind, scope, state and dates only; never an id of the person, a rack or any of their data.
 */
export const AdminSharedRackRequestsSchema = z.discriminatedUnion("outcome", [
  z.strictObject({ outcome: z.literal("forbidden") }),
  z.strictObject({ outcome: z.literal("not_found") }),
  z.strictObject({
    outcome: z.literal("found"),
    requests: z.array(
      z.strictObject({
        id: z.uuid(),
        kind: z.enum(SHARED_RACK_REQUEST_KINDS),
        scope: z.enum(["all", "one_rack"]),
        status: z.enum(["open", "granted"]),
        receivedAt: z.string(),
        dueAt: z.string(),
        extendedTo: z.string().nullable(),
        extensionReason: z.enum(SHARED_RACK_EXTENSION_REASONS).nullable(),
        identityVerified: z.boolean(),
        decidedAt: z.string().nullable(),
      }),
    ),
  }),
]);
export type AdminSharedRackRequests = z.infer<typeof AdminSharedRackRequestsSchema>;
export type AdminSharedRackRequest = Extract<
  AdminSharedRackRequests,
  { outcome: "found" }
>["requests"][number];

/** What a step of the admin portal answers: an outcome, nothing else (the removal adds two counts). */
export const ADMIN_SHARED_RACK_OUTCOMES = [
  "forbidden",
  "not_found",
  "invalid",
  "opened",
  "verified",
  "already_verified",
  "extended",
  "already_extended",
  "too_late",
  "not_verified",
  "granted",
  "refused",
  "closed",
  "not_decided",
  "already_open",
  "already_granted",
  "already_refused",
  "already_closed",
  "removed",
] as const;
export type AdminSharedRackOutcome = (typeof ADMIN_SHARED_RACK_OUTCOMES)[number];
export const AdminSharedRackStepSchema = z.strictObject({
  outcome: z.enum(ADMIN_SHARED_RACK_OUTCOMES),
  id: z.uuid().optional(),
  racksLeft: count.optional(),
  racksArchived: count.optional(),
});
export type AdminSharedRackStep = z.infer<typeof AdminSharedRackStepSchema>;

/** Pure: the deadline that counts for a request: its extension, else a month after receipt. */
export const sharedRackRequestDue = (r: Pick<AdminSharedRackRequest, "dueAt" | "extendedTo">) =>
  r.extendedTo ?? r.dueAt;
