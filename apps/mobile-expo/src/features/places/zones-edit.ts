import {
  STORAGE_TEMPLATES,
  StorageConfigSchema,
  defaultZones,
  knownMessage,
  readAppearance,
  sameRevision,
  type PlacedBottle,
  type SmartStorageUnitView,
  type StorageAppearance,
  type StorageConfig,
  type StorageTemplate,
  type StorageZone,
} from "@cellr/domain";
import { ApiError } from "../../api/client";
import { readSmartPlaces, type SmartPlace } from "../../api/smart-places";
import { rezone, setDimension, type PlaceDesign } from "./place-design";
import { COOLER_TEMPLATES, type CoolerTemplate } from "./templates";

/**
 * A WINE FRIDGE'S ZONES, CHANGED AFTER IT WAS MADE: which fridge it is, its shelves, how they are split into zones,
 * what each zone is for and what it is set to. Pure, so the tests drive it.
 *
 * It is the website's Rack Builder for an existing place (apps/web/src/features/cellar/builder/draft.ts), as far as
 * the zones go, and adds no rule of its own: the limits and checks are the domain's, the changes to a design are
 * place-design.ts. The whole layout is saved at once (`PUT /smart-cellar/storage/:id/layout`), so what this screen
 * does not change (the positions, the look) is sent back exactly as it was read, against the version it was read in.
 *
 * No bottle is ever moved by it. A zone that becomes smaller or goes leaves its shelves, and the bottles on them, to
 * the zone that takes them; only fewer shelves or another fridge can leave a bottle without its spot, and that is
 * refused, here and by the server.
 */
export interface FridgeDraft {
  design: PlaceDesign & { type: CoolerTemplate };
  /**
   * Whether the person said what fridge it is. False for a place from before templates: its type is a suggestion,
   * and nothing is saved until one is chosen, so changing a zone never decides what a place is (the website's rule).
   */
  typeChosen: boolean;
  /**
   * The zones as they were before the number of shelves was changed, while that is all that changes: every next number
   * is worked out from these. So going down to one shelf and up again brings back the second zone with what it is for
   * and set to, and the split does not creep with each tap.
   */
  zonesBefore?: readonly StorageZone[];
}

export interface FridgeEdit {
  /** The fridge as it was read, and the version that was. */
  base: FridgeDraft;
  revision: string;
  cellCapacity: number;
  appearance: StorageAppearance;
  draft: FridgeDraft;
}

const isCooler = (id: string | null): id is CoolerTemplate =>
  id !== null && (COOLER_TEMPLATES as readonly string[]).includes(id);

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** The fridge as a draft: exactly what is stored, never narrowed. */
export function draftOf(view: SmartStorageUnitView): FridgeDraft {
  const known =
    !view.legacy && view.arrangementKnown && isCooler(view.templateId) ? view.templateId : null;
  const type = known ?? (isCooler(view.layoutTemplateId) ? view.layoutTemplateId : "cooler_single");
  return {
    design: { type, rows: view.rows, cols: view.cols, zones: view.zones.map((z) => ({ ...z })) },
    typeChosen: known !== null,
  };
}

/**
 * The fridge to change, or null for a place this version cannot change without risk: not a wine fridge, or an answer
 * without what a save sends back (a look a newer website wrote would be replaced by an older one, and zones it wrote
 * would be taken for none and removed).
 */
export function editOf(view: SmartPlace | null | undefined): FridgeEdit | null {
  if (!view || view.kind !== "fridge" || view.zonesUnread) return null;
  if (typeof view.revision !== "string" || view.revision === "") return null;
  if (!Number.isInteger(view.cellCapacity) || view.cellCapacity < 1 || !view.appearance)
    return null;
  const base = draftOf(view);
  const { revision, cellCapacity, appearance } = view;
  return { base, revision, cellCapacity, appearance, draft: base };
}

/**
 * Why the number of shelves cannot be changed by itself: zones divide the shelves, and the server refuses another number
 * without other zones (zones_not_a_split, migration 0044). `unread`: zones this version cannot show, so it cannot
 * change them either. Null: no zones, as far as this answer says.
 */
export const shelvesHeldBy = (view: SmartPlace | null | undefined): "zones" | "unread" | null =>
  view?.zonesUnread ? "unread" : (editOf(view)?.base.design.zones.length ?? 0) > 0 ? "zones" : null;

// ---- Changes --------------------------------------------------------------------------------------------------------

/** What followed a change by itself, so that it is said: the zones went along with the shelves, or the size changed. */
export type Followed = "zones" | "size";

/**
 * A new number of shelves: the zones keep their proportions, and what each is for and set to; with fewer shelves than
 * zones the last ones go, and come back with the shelves (`zonesBefore`), until something else is changed.
 */
export function setShelves(
  draft: FridgeDraft,
  rows: number,
): { draft: FridgeDraft; followed: Followed[] } {
  const { type } = draft.design;
  const zonesBefore = draft.zonesBefore ?? draft.design.zones;
  const { design } = setDimension(draft.design, "rows", rows);
  if (design.rows === draft.design.rows) return { draft, followed: [] };
  const zones = rezone(STORAGE_TEMPLATES[type], zonesBefore, design.rows);
  return {
    draft: { ...draft, design: { ...design, type, zones }, zonesBefore },
    followed: sameZones(zones, draft.design.zones) ? [] : ["zones"],
  };
}

/**
 * Another fridge (the website's `chooseTemplate` for an existing place): it keeps its size where the type allows it,
 * and is brought inside its limits otherwise (said; a bottle that would lose its spot stops the save). Its zones
 * become the type's own.
 */
export function chooseType(
  draft: FridgeDraft,
  type: CoolerTemplate,
): { draft: FridgeDraft; followed: Followed[] } {
  if (draft.typeChosen && draft.design.type === type) return { draft, followed: [] };
  const template: StorageTemplate = STORAGE_TEMPLATES[type];
  let rows = clamp(draft.design.rows, template.rows.min, template.rows.max);
  let cols = clamp(draft.design.cols, template.cols.min, template.cols.max);
  while (rows * cols > template.maxCapacity && cols > template.cols.min) cols -= 1;
  while (rows * cols > template.maxCapacity && rows > template.rows.min) rows -= 1;
  return {
    draft: {
      design: { type, rows, cols, zones: defaultZones(template, rows) },
      typeChosen: true,
    },
    followed: rows !== draft.design.rows || cols !== draft.design.cols ? ["size"] : [],
  };
}

// ---- What differs ---------------------------------------------------------------------------------------------------

export type ChangeKind = "template" | "size" | "zones";

export function changesBetween(before: FridgeDraft, after: FridgeDraft): ChangeKind[] {
  const out: ChangeKind[] = [];
  const a = before.design;
  const b = after.design;
  if (a.type !== b.type || before.typeChosen !== after.typeChosen) out.push("template");
  if (a.rows !== b.rows || a.cols !== b.cols) out.push("size");
  if (!sameZones(a.zones, b.zones)) out.push("zones");
  return out;
}

const sameZones = (a: readonly StorageZone[], b: readonly StorageZone[]): boolean =>
  a.length === b.length &&
  a.every((z, i) => {
    const o = b[i]!;
    return (
      z.fromRow === o.fromRow &&
      z.toRow === o.toRow &&
      z.purpose === o.purpose &&
      z.targetTempC === o.targetTempC
    );
  });

export const isChanged = (edit: FridgeEdit): boolean =>
  changesBetween(edit.base, edit.draft).length > 0;

/** Another fridge or size is asked about before it is saved (the website's SIGNIFICANT); a zone is not. */
export const asksFirst = (changes: readonly ChangeKind[]): boolean =>
  changes.includes("template") || changes.includes("size");

// ---- Somebody else's change -----------------------------------------------------------------------------------------

/** Whether the server refused a save because the place is no longer the version it was made from: nothing was saved. */
export const refusedAsStale = (error: unknown): boolean =>
  error instanceof ApiError && knownMessage(error.serverMessage) === "layoutStale";

/**
 * The fridge was read again. The same version: nothing to do. Another version, with nothing changed here, or one that
 * is exactly what is on screen (this phone's own save, whose answer was lost): it becomes the starting point.
 * Otherwise the person decides (`news`), and what they changed stays on screen.
 */
export function follow(
  edit: FridgeEdit,
  view: SmartPlace | null | undefined,
): { edit: FridgeEdit; news: boolean } {
  const latest = editOf(view);
  if (!latest || sameRevision(latest.revision, edit.revision)) return { edit, news: false };
  if (!isChanged(edit) || changesBetween(latest.base, edit.draft).length === 0)
    return { edit: latest, news: false };
  return { edit, news: true };
}

/**
 * The person's changes on the latest version (the website's `rebaseDraft`): each part follows whoever changed it, and
 * where both did, the person. Another fridge brings its size and zones with it: they belong together. A draft, not
 * saved: it is checked again against the bottles as they are now.
 */
export function rebase(
  edit: FridgeEdit,
  latest: FridgeEdit,
): { edit: FridgeEdit; theirs: ChangeKind[]; both: ChangeKind[] } {
  const mine = changesBetween(edit.base, edit.draft);
  const theirs = changesBetween(edit.base, latest.base);
  const from = edit.draft.design;
  let design = latest.base.design;
  let { typeChosen } = latest.base;
  if (mine.includes("template")) {
    design = from;
    ({ typeChosen } = edit.draft);
  } else {
    if (mine.includes("size")) design = { ...design, rows: from.rows, cols: from.cols };
    if (mine.includes("zones")) design = { ...design, zones: from.zones };
    // the zones of one and the shelves of the other: fitted together, so they always split the shelves
    design = {
      ...design,
      zones: rezone(STORAGE_TEMPLATES[design.type], design.zones, design.rows),
    };
  }
  return {
    edit: { ...latest, draft: { design, typeChosen } },
    theirs,
    both: mine.filter((kind) => theirs.includes(kind)),
  };
}

// ---- Saving ---------------------------------------------------------------------------------------------------------

/** The whole layout as the save sends it: the look and the bottles per spot as they were. */
export function layoutOf(edit: FridgeEdit): StorageConfig {
  const { type, rows, cols, zones } = edit.draft.design;
  return {
    structure: { template: type, rows, cols, cellCapacity: edit.cellCapacity, zones },
    appearance: readAppearance(type, edit.appearance).appearance,
  };
}

/**
 * Whether the fridge as the server answered after a save is what was sent (the website's `savedAsDrafted`). When it is
 * not, somebody else's change landed right after it: this one was saved, but it is not how the fridge is now. An answer
 * this version cannot read says nothing against the save.
 */
export function savedAsSent(edit: FridgeEdit, answer: SmartStorageUnitView): boolean {
  const now = editOf(readSmartPlaces([answer])?.[0]);
  return now === null || changesBetween(now.base, edit.draft).length === 0;
}

/** Why it cannot be saved, in the website's words (`builder.problems.*`); null when it can. */
export function problemOf(edit: FridgeEdit): "no_template" | "preview_only" | "invalid" | null {
  if (!edit.draft.typeChosen) return "no_template";
  if (edit.cellCapacity > 1) return "preview_only";
  return StorageConfigSchema.safeParse(layoutOf(edit)).success ? null : "invalid";
}

/** How many bottles stand on a zone's shelves, as the draft splits them: they come along, they are not moved. */
export const bottlesIn = (
  zone: Pick<StorageZone, "fromRow" | "toRow">,
  bottles: readonly Pick<PlacedBottle, "row">[],
): number =>
  bottles.filter((b) => b.row !== null && b.row >= zone.fromRow && b.row <= zone.toRow).length;
