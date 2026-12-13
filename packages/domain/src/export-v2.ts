import type { StorageKind } from "./cellar";
import type { CellrExport } from "./export";
import type { IndexMeaning } from "./smart-cellar";
import type { StorageFallback } from "./storage-compat";
import type { StorageAppearance } from "./storage-config";
import type { ZonePurpose } from "./storage-templates";

/**
 * YOUR DATA, TAKEN WITH YOU, VERSION 2 (Smart Cellar 3D, sprint 1C). Everything version 1 has, exactly as version 1
 * writes it, and on top what a place is since templates: which piece of furniture, how many bottles a position
 * holds, its look, its temperature zones, and for every bottle its index within its position.
 *
 * Version 1 (export.ts) is unchanged and stays the default; version 2 is only written when asked for by number.
 *
 * Read `index` with its place's `indexMeaning`: an index is a physical depth only where that says "depth". In a bin
 * ("ordinal") it is a counter that shifts when a bottle is taken out, and in a place whose arrangement is not known
 * it is never a position: the file says so, so that nothing reading it later can take it for one.
 */
export const EXPORT_V2_VERSION = 2;

/** The export versions this app can write. */
export const EXPORT_VERSIONS = [1, EXPORT_V2_VERSION] as const;
export type ExportVersion = (typeof EXPORT_VERSIONS)[number];

export interface ExportV2Zone {
  /** Shelves, both ends included, top to bottom. */
  fromShelf: number;
  toShelf: number;
  purpose: ZonePurpose;
  /** The temperature the owner SET this zone to (°C), or null. A setting someone typed in, never a measurement. */
  setToC: number | null;
}

export interface ExportV2Place {
  name: string;
  kind: StorageKind;
  /** The template's id as stored. Null: a place from before templates. */
  template: string | null;
  /**
   * `legacy`: a place from before templates, one bottle per position, as it always was.
   * `known`: the template says how the place is built.
   * `unknown`: the app could not tell (a template it does not know, or one that does not fit what is stored);
   * positions and their capacity are exact, but nothing is claimed about where in a position a bottle lies.
   */
  arrangement: "legacy" | "known" | "unknown";
  shelves: number;
  positionsPerShelf: number;
  bottlesPerPosition: number;
  /** shelves × positionsPerShelf × bottlesPerPosition. */
  capacity: number;
  /** What a bottle's `index` means here: "single" (always 1), "depth" (1 is the front), or "ordinal" (a counter). */
  indexMeaning: IndexMeaning;
  look: StorageAppearance;
  zones: ExportV2Zone[];
  /** What was stored but could not be read as it is, and so is written here as the app read it. */
  fallbacks: StorageFallback[];
}

export type ExportV2Bottle = CellrExport["bottles"][number] & {
  /** The bottle's index within its position (1 = the first). Null exactly when it has no place. */
  index: number | null;
};

/** A spot in a shared rack, in the export's words. */
export interface ExportV2RackSpot {
  shelf: number;
  position: number;
  index: number;
}

/**
 * MY DATA IN SHARED RACKS (ADR-010 §15: right of access and portability). Only what is about the person exporting,
 * and only what they could see themselves: never another member's name or id, nothing of another household.
 */
export interface ExportV2SharedRacks {
  /** Every rack I am or was in. `rack` is its name now, or as it read when I left. */
  memberships: Array<{
    rackId: string;
    rack: string | null;
    role: "owner" | "member";
    status: "active" | "left" | "removed";
    joinedAt: string;
    endedAt: string | null;
  }>;
  /** My households' bottles that stand in a shared rack: the rack and spot while I am a member of it. */
  bottles: Array<{
    producer: string | null;
    wine: string | null;
    vintage: number | null;
    rack: string | null;
    spot: ExportV2RackSpot | null;
    placedAt: string | null;
  }>;
  /**
   * My own privacy requests about shared racks (ADR-010 §15): which right, which rack (null: all of mine), where it
   * stands and when (an extended deadline, and for a granted erasure or objection the moment up to which the history
   * forgot me). Kept 24 months after it was closed or refused. `closedReason` "expired": closed by the system when its
   * hold's bound passed (30 days after an access or portability request was granted), else null.
   */
  requests: Array<{
    kind: string;
    rackId: string | null;
    status: string;
    receivedAt: string;
    dueAt: string;
    extendedTo: string | null;
    decidedAt: string | null;
    closedAt: string | null;
    closedReason: string | null;
    cutoff: string | null;
  }>;
  /**
   * The invitations to me and those I sent, without the other person (that is their data): which rack, which way,
   * where it stands and when.
   */
  invitations: Array<{
    rackId: string;
    direction: "received" | "sent";
    status: string;
    createdAt: string;
    expiresAt: string;
    respondedAt: string | null;
  }>;
  /**
   * EVERY line of a rack's history in which I acted, owned the bottle or was the one it was about, whenever it was
   * written (also from an earlier stay, and about my bottle after I left), oldest first. No limit of lines (owner
   * decision 2026-12-07, ADR-010 §15.5): the file is written page by page as the database reads it.
   */
  history: ExportV2SharedRackLine[];
}

/** One line of a shared rack's history in my export: what happened, when, where, and which of the three I was. */
export interface ExportV2SharedRackLine {
  rackId: string;
  type: string;
  occurredAt: string;
  asActor: boolean;
  asOwner: boolean;
  asSubject: boolean;
  wine: { producer: string | null; name: string | null; vintage: number | null } | null;
  from: ExportV2RackSpot | null;
  to: ExportV2RackSpot | null;
}

export interface CellrExportV2 extends Omit<CellrExport, "version" | "places" | "bottles"> {
  version: typeof EXPORT_V2_VERSION;
  places: ExportV2Place[];
  bottles: ExportV2Bottle[];
  /**
   * Only where Shared Racks is open for this person (lib/shared-racks-gate.ts); absent everywhere else, so a file
   * written there reads exactly as before. Added after version 2 was first written: a reader that does not know it
   * may skip it.
   */
  sharedRacks?: ExportV2SharedRacks;
}
