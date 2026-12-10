import "server-only";
import {
  DomainError,
  SHARED_RACKS_NOT_SET_UP,
  SHARED_RACK_EVENT_TYPES,
  sharedRackInvitationState,
  type ExportV2RackSpot,
  type ExportV2SharedRackLine,
  type ExportV2SharedRacks,
  type SharedRackEventType,
  type SharedRackEventView,
  type SharedRackPerson,
  type SharedRackRole,
  type SharedRackSpot,
  type SharedRackWineSnapshot,
  type StorageKind,
  type StoredSharedRack,
  type WineType,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import type { Database } from "@/server/db/database.types";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import type { SharedRacksRepository } from "./types";

type Functions = Database["public"]["Functions"];
type RackRecord = Functions["shared_racks"]["Returns"][number];
type EventRecord = Functions["shared_rack_events"]["Returns"][number];

/**
 * A database without the shared-rack step (migration 0066): PostgREST cannot find the function. ONLY these codes
 * mean that; a permission error, a timeout or anything else is passed on as what it is.
 * PGRST202: no such function in the schema cache · 42883: Postgres itself does not have it.
 */
export const isSharedRacksSchemaMissing = (error: { code?: string | undefined }): boolean =>
  error.code === "PGRST202" || error.code === "42883" || isMissingTable(error);

/** Errors of the Shared Racks API's own calls. */
export function mapSharedRacksError(error: {
  code?: string | undefined;
  message?: string | undefined;
}): DomainError {
  if (isSharedRacksSchemaMissing(error))
    return new DomainError("NOT_FOUND", SHARED_RACKS_NOT_SET_UP, { cause: error });
  // Two writers that ran into each other (a deadlock, a serialisation failure, a lock that was not free): nothing was
  // changed, and trying again is the remedy.
  if (error.code === "40P01" || error.code === "40001" || error.code === "55P03")
    return new DomainError("CONFLICT", "Someone else was changing this rack. Try again.", {
      cause: error,
      retryable: true,
    });
  return mapDbError(error);
}

/** Pure: a row of public.shared_racks() in the domain's words, nothing interpreted. Unit-tested. */
export function toStoredRack(r: RackRecord): StoredSharedRack {
  return {
    id: r.id,
    name: r.name,
    role: r.my_role === "owner" ? "owner" : "member",
    archivedAt: r.archived_at ?? null,
    kind: r.kind as StorageKind,
    template: r.template,
    slotSemantics: r.slot_semantics,
    rows: r.grid_rows,
    cols: r.grid_cols,
    cellCapacity: r.cell_capacity,
    appearance: r.appearance,
    revision: String(r.revision),
    memberCount: r.member_count,
    bottleCount: r.bottle_count,
    myBottleCount: r.my_bottle_count,
    createdAt: r.created_at ?? null,
  };
}

const spotOf = (
  row: number | null,
  col: number | null,
  index: number | null,
): SharedRackSpot | null =>
  row === null || col === null || index === null ? null : { row, col, index };

const personOf = (id: string | null, name: string | null): SharedRackPerson | null =>
  id === null && name === null ? null : { userId: id, name };
/**
 * Someone a line is ABOUT by its kind (the owner of a bottle, the subject of a membership change) is always there,
 * also when their account was deleted and the line no longer says who (both null: "a former member", ADR-010 §15).
 */
const presentPerson = (id: string | null, name: string | null): SharedRackPerson => ({
  userId: id,
  name,
});

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** Pure: the wine of an event as it was written then. Anything that is not such an object is no wine. */
export function toWineSnapshot(value: unknown): SharedRackWineSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const w = value as Record<string, unknown>;
  return {
    producer: text(w.producer),
    name: text(w.name),
    year: count(w.year),
    type: text(w.type),
    formatMl: count(w.format_ml),
  };
}

const exportSpot = (value: unknown): ExportV2RackSpot | null => {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const shelf = count(v.shelf);
  const position = count(v.position);
  const index = count(v.index);
  return shelf === null || position === null || index === null ? null : { shelf, position, index };
};
const exportWine = (value: unknown) => {
  const w = toWineSnapshot(value);
  return w ? { producer: w.producer, name: w.name, vintage: w.year } : null;
};
const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object")
    : [];

/** Lines of history asked for in one page of public.my_shared_rack_history (the most it gives). */
export const SHARED_RACKS_HISTORY_PAGE = 1000;

/** The export's shared-rack section without its history, which is written page by page (ADR-010 §15.5). */
export type SharedRacksExportHead = Omit<ExportV2SharedRacks, "history">;

/**
 * Pure: public.my_shared_rack_export() in the export's words (export version 2, `sharedRacks`). Only what the database
 * gave: the person's own memberships, their households' bottles in a rack, their own privacy requests about shared
 * racks, and the invitations to and from them (without the other person). The lines about them come separately, page
 * by page (toSharedRacksHistoryLine).
 */
export function toSharedRacksExportHead(data: unknown): SharedRacksExportHead {
  const d = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  return {
    memberships: list(d.memberships).map((m) => ({
      rackId: String(m.rack_id),
      rack: text(m.rack),
      role: m.role === "owner" ? "owner" : "member",
      status: m.status === "left" ? "left" : m.status === "removed" ? "removed" : "active",
      joinedAt: String(m.joined_at),
      endedAt: text(m.ended_at),
    })),
    bottles: list(d.bottles).map((b) => {
      const w = exportWine(b.wine);
      return {
        producer: w?.producer ?? null,
        wine: w?.name ?? null,
        vintage: w?.vintage ?? null,
        rack: b.has_access === true ? text(b.rack) : null,
        spot:
          b.has_access === true
            ? exportSpot({ shelf: b.shelf, position: b.position, index: b.index })
            : null,
        placedAt: text(b.placed_at),
      };
    }),
    requests: list(d.requests).map((q) => ({
      kind: String(q.kind),
      rackId: text(q.rack_id),
      status: String(q.status),
      receivedAt: String(q.received_at),
      dueAt: String(q.due_at),
      extendedTo: text(q.extended_to),
      decidedAt: text(q.decided_at),
      closedAt: text(q.closed_at),
      closedReason: text(q.closed_reason),
      cutoff: text(q.cutoff),
    })),
    invitations: list(d.invitations).map((i) => ({
      rackId: String(i.rack_id),
      direction: i.direction === "sent" ? "sent" : "received",
      status: String(i.status),
      createdAt: String(i.created_at),
      expiresAt: String(i.expires_at),
      respondedAt: text(i.responded_at),
    })),
  };
}

/** Pure: one line of public.my_shared_rack_history() in the export's words. */
export function toSharedRacksHistoryLine(value: unknown): ExportV2SharedRackLine {
  const e = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    rackId: String(e.rack_id),
    type: String(e.type),
    occurredAt: String(e.occurred_at),
    asActor: e.as_actor === true,
    asOwner: e.as_owner === true,
    asSubject: e.as_subject === true,
    wine: exportWine(e.wine),
    from: exportSpot(e.from),
    to: exportSpot(e.to),
  };
}

/** Pure: a row of public.shared_rack_events() in the domain's words. A type this server does not know is left out. */
export function toEvent(r: EventRecord): SharedRackEventView | null {
  if (!(SHARED_RACK_EVENT_TYPES as readonly string[]).includes(r.event_type)) return null;
  const detail =
    r.detail && typeof r.detail === "object" && !Array.isArray(r.detail)
      ? (r.detail as Record<string, unknown>)
      : null;
  return {
    id: r.id,
    type: r.event_type as SharedRackEventType,
    occurredAt: r.occurred_at,
    actor: { userId: r.actor_id ?? null, name: r.actor_name ?? null },
    owner: r.event_type.startsWith("bottle_")
      ? presentPerson(r.owner_id ?? null, r.owner_name ?? null)
      : personOf(r.owner_id ?? null, r.owner_name ?? null),
    subject: r.event_type.startsWith("member_")
      ? presentPerson(r.subject_id ?? null, r.subject_name ?? null)
      : personOf(r.subject_id ?? null, r.subject_name ?? null),
    placementId: r.placement_id ?? null,
    bottleId: r.bottle_id ?? null,
    wine: toWineSnapshot(r.wine),
    from: spotOf(r.from_row ?? null, r.from_col ?? null, r.from_index ?? null),
    to: spotOf(r.to_row ?? null, r.to_col ?? null, r.to_index ?? null),
    detail,
  };
}

/**
 * Pure: the answer of a write function, read strictly. It must be an object whose `outcome` is one this server
 * knows for that function; anything else is not taken for a success or for a refusal: it is an error.
 */
export function readOutcome<T extends string>(
  data: unknown,
  known: readonly T[],
): { outcome: T; fields: Record<string, unknown> } {
  const fields =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  const outcome = fields?.outcome;
  if (!fields || typeof outcome !== "string" || !(known as readonly string[]).includes(outcome))
    throw new DomainError("INTERNAL", undefined, { cause: { answer: data }, retryable: false });
  return { outcome: outcome as T, fields };
}

const idField = (fields: Record<string, unknown>, key: string): string => {
  const value = fields[key];
  if (typeof value !== "string")
    throw new DomainError("INTERNAL", undefined, { cause: { answer: fields }, retryable: false });
  return value;
};

const nowOf = (fields: Record<string, unknown>): SharedRackSpot | null =>
  spotOf(count(fields.row), count(fields.col), count(fields.index));

const RENAME = ["renamed", "unchanged", "not_found", "forbidden", "archived"] as const;
const LAYOUT = [
  "saved",
  "not_found",
  "forbidden",
  "archived",
  "stale",
  "in_use",
  "semantics_change",
  "depth_not_enabled",
] as const;
const ARCHIVE = ["archived", "restored", "unchanged", "not_found", "forbidden"] as const;
const CREATE = ["created", "too_many", "depth_not_enabled"] as const;
const INVITE = [
  "invited",
  "already_invited",
  "not_found",
  "forbidden",
  "archived",
  "invalid",
  "no_such_user",
  "already_member",
  "recently_declined",
  "person_limit",
  "full",
  "too_many",
] as const;
const RESPOND = [
  "accepted",
  "declined",
  "not_found",
  "expired",
  "archived",
  "full",
  "too_many_racks",
  "already_accepted",
  "already_declined",
  "already_cancelled",
] as const;
const CANCEL = [
  "cancelled",
  "not_found",
  "forbidden",
  "already_accepted",
  "already_declined",
  "already_cancelled",
] as const;
const ROLE = [
  "changed",
  "unchanged",
  "not_found",
  "forbidden",
  "no_such_member",
  "last_owner",
] as const;
const REMOVE = ["removed", "not_found", "forbidden", "invalid", "no_such_member"] as const;
const LEAVE = ["left", "not_found", "last_owner"] as const;
const PLACE = [
  "placed",
  "already_there",
  "not_found",
  "archived",
  "bottle_not_found",
  "bottle_unavailable",
  "already_placed",
  "out_of_bounds",
  "depth_not_enabled",
  "taken",
] as const;
const MOVE = [
  "moved",
  "already_there",
  "stale",
  "not_found",
  "archived",
  "gone",
  "out_of_bounds",
  "depth_not_enabled",
  "taken",
] as const;
const TAKE_OUT = ["taken_out", "stale", "not_found", "gone", "forbidden"] as const;
const WITHDRAW = ["withdrawn", "not_found", "not_placed"] as const;

export function createSharedRacksRepository(db: Db): SharedRacksRepository {
  return {
    async listRacks(includeArchived) {
      const { data, error } = await db.rpc("shared_racks", { p_include_archived: includeArchived });
      if (error) throw mapSharedRacksError(error);
      return data.map(toStoredRack);
    },

    async getRack(id) {
      const { data, error } = await db.rpc("shared_racks", { p_rack: id });
      if (error) throw mapSharedRacksError(error);
      const row = data[0];
      return row ? toStoredRack(row) : null;
    },

    async members(rackId) {
      const { data, error } = await db.rpc("shared_rack_members", { p_rack: rackId });
      if (error) throw mapSharedRacksError(error);
      return data.map((m) => ({
        userId: m.user_id,
        displayName: m.display_name ?? null,
        handle: m.handle ?? null,
        role: (m.role === "owner" ? "owner" : "member") satisfies SharedRackRole,
        joinedAt: m.joined_at ?? null,
        bottleCount: m.bottle_count,
        isMe: m.is_me === true,
      }));
    },

    async bottles(rackId, owner) {
      const { data, error } = await db.rpc("shared_rack_bottles", {
        p_rack: rackId,
        ...(owner ? { p_owner: owner } : {}),
      });
      if (error) throw mapSharedRacksError(error);
      return data.map((b) => ({
        placementId: b.placement_id,
        bottleId: b.bottle_id ?? null,
        row: b.loc_row,
        col: b.loc_col,
        index: b.loc_index,
        owner: {
          userId: b.owner_user_id ?? null,
          name: b.owner_name ?? null,
          isMember: b.owner_is_member === true,
        },
        mine: b.is_mine === true,
        placedBy: b.placed_by_name ?? null,
        placedAt: b.placed_at ?? null,
        movedAt: b.moved_at ?? null,
        producer: b.producer,
        wineName: b.wine_name,
        year: b.year ?? null,
        type: b.wine_type as WineType,
        region: b.region ?? null,
        countryCode: b.country_code ?? null,
        formatMl: b.format_ml,
      }));
    },

    async events(rackId, query) {
      const { data, error } = await db.rpc("shared_rack_events", {
        p_rack: rackId,
        p_limit: query.limit,
        ...(query.before !== undefined ? { p_before: query.before } : {}),
        ...(query.owner ? { p_owner: query.owner } : {}),
        ...(query.actor ? { p_actor: query.actor } : {}),
        ...(query.placement ? { p_placement: query.placement } : {}),
        ...(query.bottle ? { p_bottle: query.bottle } : {}),
      });
      if (error) throw mapSharedRacksError(error);
      return data.flatMap((row) => {
        const event = toEvent(row);
        return event ? [event] : [];
      });
    },

    async rackInvitations(rackId) {
      const { data, error } = await db.rpc("shared_rack_invitations", { p_rack: rackId });
      if (error) throw mapSharedRacksError(error);
      const now = new Date();
      return data.map((i) => ({
        id: i.id,
        userId: i.invited_user_id,
        displayName: i.invited_name ?? null,
        handle: i.invited_handle ?? null,
        invitedBy: i.invited_by_name ?? null,
        // the database says "expired" itself; this only keeps an unknown word from being read as open
        state: sharedRackInvitationState(i.status, i.expires_at, now),
        createdAt: i.created_at,
        expiresAt: i.expires_at,
        respondedAt: i.responded_at ?? null,
      }));
    },

    async myInvitations() {
      const { data, error } = await db.rpc("my_shared_rack_invitations");
      if (error) throw mapSharedRacksError(error);
      return data.map((i) => ({
        id: i.id,
        rackId: i.rack_id,
        rackName: i.rack_name,
        invitedBy: i.invited_by_name ?? null,
        createdAt: i.created_at,
        expiresAt: i.expires_at,
      }));
    },

    async myBottles() {
      const { data, error } = await db.rpc("my_shared_rack_bottles");
      if (error) throw mapSharedRacksError(error);
      return data.map((b) => ({
        bottleId: b.bottle_id,
        placementId: b.placement_id,
        hasAccess: b.has_access === true,
        rackId: b.rack_id ?? null,
        rackName: b.rack_name ?? null,
        spot: spotOf(b.loc_row ?? null, b.loc_col ?? null, b.loc_index ?? null),
        placedAt: b.placed_at ?? null,
        rackArchivedAt: b.rack_archived_at ?? null,
        archivedLong: b.archived_long === true,
      }));
    },

    async myExportHead() {
      const { data, error } = await db.rpc("my_shared_rack_export");
      if (error) {
        // a database without shared racks has none of my data: the export is written without the section
        if (isSharedRacksSchemaMissing(error)) return null;
        throw mapSharedRacksError(error);
      }
      return toSharedRacksExportHead(data);
    },

    async *myHistory() {
      // Page after page, each after the last line of the one before (its id), until a page comes back EMPTY: a short
      // page is not taken as the end, as the Data API may give fewer rows than asked for (its max_rows).
      let after: string | null = null;
      for (;;) {
        const args: Functions["my_shared_rack_history"]["Args"] =
          after === null
            ? { p_limit: SHARED_RACKS_HISTORY_PAGE }
            : { p_after: after, p_limit: SHARED_RACKS_HISTORY_PAGE };
        const { data, error } = await db.rpc("my_shared_rack_history", args);
        if (error) throw mapSharedRacksError(error);
        const rows: Functions["my_shared_rack_history"]["Returns"] = data ?? [];
        if (rows.length === 0) return;
        yield rows.map((r) => toSharedRacksHistoryLine(r.line));
        after = rows[rows.length - 1]!.id;
      }
    },

    async create(name, layout) {
      const { data, error } = await db.rpc("shared_rack_create", {
        p_name: name,
        p_kind: layout.kind,
        p_template: layout.template,
        p_slot_semantics: layout.semantics,
        p_rows: layout.rows,
        p_cols: layout.cols,
        p_cell_capacity: layout.cellCapacity,
        p_appearance: layout.appearance,
      });
      if (error) throw mapSharedRacksError(error);
      const { outcome, fields } = readOutcome(data, CREATE);
      return outcome === "created" ? { outcome, rackId: idField(fields, "rack_id") } : { outcome };
    },

    async rename(rackId, name) {
      const { data, error } = await db.rpc("shared_rack_rename", { p_rack: rackId, p_name: name });
      if (error) throw mapSharedRacksError(error);
      return readOutcome(data, RENAME).outcome;
    },

    async saveLayout(rackId, layout, expectedRevision) {
      const { data, error } = await db.rpc("shared_rack_save_layout", {
        p_rack: rackId,
        p_kind: layout.kind,
        p_template: layout.template,
        p_slot_semantics: layout.semantics,
        p_rows: layout.rows,
        p_cols: layout.cols,
        p_cell_capacity: layout.cellCapacity,
        p_appearance: layout.appearance,
        // compared by the database, inside the transaction that saves
        ...(expectedRevision !== null ? { p_expected_revision: Number(expectedRevision) } : {}),
      });
      if (error) throw mapSharedRacksError(error);
      return { outcome: readOutcome(data, LAYOUT).outcome };
    },

    async setArchived(rackId, archived) {
      const { data, error } = await db.rpc("shared_rack_set_archived", {
        p_rack: rackId,
        p_archived: archived,
      });
      if (error) throw mapSharedRacksError(error);
      return readOutcome(data, ARCHIVE).outcome;
    },

    async invite(rackId, userId) {
      const { data, error } = await db.rpc("shared_rack_invite", {
        p_rack: rackId,
        p_user: userId,
      });
      if (error) throw mapSharedRacksError(error);
      const { outcome, fields } = readOutcome(data, INVITE);
      return outcome === "invited" || outcome === "already_invited"
        ? { outcome, invitationId: idField(fields, "invitation_id") }
        : { outcome };
    },

    async respond(invitationId, accept) {
      const { data, error } = await db.rpc("shared_rack_respond_invitation", {
        p_invitation: invitationId,
        p_accept: accept,
      });
      if (error) throw mapSharedRacksError(error);
      const { outcome, fields } = readOutcome(data, RESPOND);
      if (outcome === "accepted") return { outcome, rackId: idField(fields, "rack_id") };
      if (outcome === "already_accepted") return { outcome, rackId: text(fields.rack_id) };
      return { outcome };
    },

    async cancelInvitation(invitationId) {
      const { data, error } = await db.rpc("shared_rack_cancel_invitation", {
        p_invitation: invitationId,
      });
      if (error) throw mapSharedRacksError(error);
      return readOutcome(data, CANCEL).outcome;
    },

    async setRole(rackId, userId, role) {
      const { data, error } = await db.rpc("shared_rack_set_member_role", {
        p_rack: rackId,
        p_user: userId,
        p_role: role,
      });
      if (error) throw mapSharedRacksError(error);
      return readOutcome(data, ROLE).outcome;
    },

    async removeMember(rackId, userId) {
      const { data, error } = await db.rpc("shared_rack_remove_member", {
        p_rack: rackId,
        p_user: userId,
      });
      if (error) throw mapSharedRacksError(error);
      return readOutcome(data, REMOVE).outcome;
    },

    async leave(rackId) {
      const { data, error } = await db.rpc("shared_rack_leave", { p_rack: rackId });
      if (error) throw mapSharedRacksError(error);
      return readOutcome(data, LEAVE).outcome;
    },

    async place(rackId, bottleId, to) {
      // The bottle and the spot, and nothing else: whose it is and who places it are the session's, in the database.
      const { data, error } = await db.rpc("shared_rack_place", {
        p_rack: rackId,
        p_bottle: bottleId,
        p_row: to.row,
        p_col: to.col,
        p_index: to.index,
      });
      if (error) throw mapSharedRacksError(error);
      const { outcome, fields } = readOutcome(data, PLACE);
      return outcome === "placed" || outcome === "already_there"
        ? { outcome, placementId: idField(fields, "placement_id") }
        : { outcome };
    },

    async move(rackId, placementId, from, to) {
      const { data, error } = await db.rpc("shared_rack_move", {
        p_rack: rackId,
        p_placement: placementId,
        p_from_row: from.row,
        p_from_col: from.col,
        p_from_index: from.index,
        p_to_row: to.row,
        p_to_col: to.col,
        p_to_index: to.index,
      });
      if (error) throw mapSharedRacksError(error);
      const { outcome, fields } = readOutcome(data, MOVE);
      return outcome === "stale" ? { outcome, now: nowOf(fields) } : { outcome };
    },

    async takeOut(rackId, placementId, from) {
      const { data, error } = await db.rpc("shared_rack_take_out", {
        p_rack: rackId,
        p_placement: placementId,
        p_from_row: from.row,
        p_from_col: from.col,
        p_from_index: from.index,
      });
      if (error) throw mapSharedRacksError(error);
      const { outcome, fields } = readOutcome(data, TAKE_OUT);
      return outcome === "stale" ? { outcome, now: nowOf(fields) } : { outcome };
    },

    async withdraw(bottleId) {
      const { data, error } = await db.rpc("shared_rack_withdraw_bottle", { p_bottle: bottleId });
      if (error) throw mapSharedRacksError(error);
      return readOutcome(data, WITHDRAW).outcome;
    },
  };
}
