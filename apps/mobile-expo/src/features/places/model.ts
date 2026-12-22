import {
  CreateStorageSchema,
  DEFAULT_TEMPLATE_FOR_KIND,
  STORAGE_TEMPLATES,
  UpdateStorageSchema,
  knownMessage,
  type CreateStorage,
  type KnownKey,
  type PlacedBottle,
  type RackUnit,
  type RackView,
  type StorageKind,
} from "@cellr/domain";

/**
 * THE PLACES, AS THE SCREENS NEED THEM (WP6): plain TypeScript, no React Native, so that every rule here is unit
 * tested (model.test.ts). The screens in src/app/(tabs)/places only show what these functions decide.
 */

// ---- A place as a map --------------------------------------------------------------------------------------------

/** One spot of a place: its shelf (row, top to bottom), its position (col, left to right) and what lies there. */
export interface Cell {
  row: number;
  col: number;
  bottle: PlacedBottle | null;
}

/** Every shelf of a place with its spots, top to bottom, left to right. Built once: a lookup, not a search per spot. */
export function shelvesOf(unit: RackUnit): Cell[][] {
  const at = new Map<string, PlacedBottle>();
  for (const bottle of unit.bottles)
    if (bottle.row !== null && bottle.col !== null) at.set(`${bottle.row}:${bottle.col}`, bottle);
  return Array.from({ length: unit.rows }, (_, r) =>
    Array.from({ length: unit.cols }, (_, c) => ({
      row: r + 1,
      col: c + 1,
      bottle: at.get(`${r + 1}:${c + 1}`) ?? null,
    })),
  );
}

/** How full a place is, from 0 to 1: the bar on the list. */
export const fillShare = (unit: Pick<RackUnit, "used" | "capacity">): number =>
  unit.capacity > 0 ? Math.min(1, Math.max(0, unit.used / unit.capacity)) : 0;

/** "Producer · Wine 2019", the way the web's racks name a bottle. */
export const wineLine = (bottle: Pick<PlacedBottle, "producer" | "wineName" | "year">): string =>
  `${bottle.producer} · ${bottle.wineName} ${bottle.year === null ? "NV" : bottle.year}`;

/**
 * Spot numbers as short runs, for VoiceOver and for the eye: [1, 2, 3, 5, 7, 8] is "1–3, 5, 7–8". A list of 30
 * free spots on a shelf is read as one phrase, not 30.
 */
export function runs(numbers: readonly number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j += 1;
    parts.push(i === j ? String(sorted[i]) : `${sorted[i]}–${sorted[j]}`);
    i = j + 1;
  }
  return parts.join(", ");
}

/** A shelf, read as a list: the bottles on it and its free spots as runs. */
export interface ShelfSummary {
  row: number;
  taken: Cell[];
  free: number[];
}

export function shelfSummaries(unit: RackUnit): ShelfSummary[] {
  return shelvesOf(unit).map((cells, i) => ({
    row: i + 1,
    taken: cells.filter((cell) => cell.bottle !== null),
    free: cells.filter((cell) => cell.bottle === null).map((cell) => cell.col),
  }));
}

/** Where a bottle is now, in the answer of `GET /racks`: a place and a spot, no place, or gone from the cellar. */
export type BottleWhere =
  | { kind: "placed"; bottle: PlacedBottle; unit: RackUnit }
  | { kind: "unplaced"; bottle: PlacedBottle }
  | { kind: "gone" };

export function findBottle(view: RackView, bottleId: string): BottleWhere {
  for (const unit of view.units) {
    const bottle = unit.bottles.find((b) => b.bottleId === bottleId);
    if (bottle) return { kind: "placed", bottle, unit };
  }
  const bottle = view.unplaced.find((b) => b.bottleId === bottleId);
  return bottle ? { kind: "unplaced", bottle } : { kind: "gone" };
}

// ---- A new place, from a template --------------------------------------------------------------------------------

/**
 * The size a new place starts with: the default of the template a place of that kind is read as
 * (`DEFAULT_TEMPLATE_FOR_KIND`, packages/domain/src/storage-templates.ts). These are the web's starting grids too
 * (`DEFAULT_GRID` in its new-place sheet). Only the plain grid templates, one bottle per spot: what `POST /storage`
 * makes. Bins, double depth and zones are Smart Cellar's, and not offered here.
 */
export function templateFor(kind: StorageKind): { rows: number; cols: number } {
  const template = STORAGE_TEMPLATES[DEFAULT_TEMPLATE_FOR_KIND[kind]];
  return { rows: template.rows.default, cols: template.cols.default };
}

/** The most shelves and positions a place may have (the database's own limits, 1 to 30). */
export const MAX_SHELVES = 30;
export const MAX_POSITIONS = 30;

const fold = (name: string) => name.trim().toLowerCase();

/** "Wine fridge" if no place has that name yet, else "Wine fridge 2", "Wine fridge 3"… (the web's rule). */
export function uniqueName(base: string, units: readonly Pick<RackUnit, "label">[]): string {
  const taken = new Set(units.map((u) => fold(u.label)));
  if (!taken.has(fold(base))) return base;
  for (let n = 2; ; n += 1) if (!taken.has(fold(`${base} ${n}`))) return `${base} ${n}`;
}

/** Why a name or a size cannot be sent: a sentence the web knows (`errors.known.*`), a taken name, or "not right". */
export type FormProblem =
  { kind: "known"; key: KnownKey } | { kind: "nameTaken"; name: string } | { kind: "invalid" };

function problemOf(issues: readonly { message: string }[]): FormProblem {
  const key = knownMessage(issues[0]?.message);
  return key ? { kind: "known", key } : { kind: "invalid" };
}

/** A new place, checked as the server will check it, and its name against the household's other places. */
export function checkNewPlace(
  input: { label: string; kind: StorageKind; rows: number; cols: number },
  units: readonly Pick<RackUnit, "label">[],
): { ok: true; place: CreateStorage } | { ok: false; problem: FormProblem } {
  const parsed = CreateStorageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problem: problemOf(parsed.error.issues) };
  if (units.some((u) => fold(u.label) === fold(parsed.data.label)))
    return { ok: false, problem: { kind: "nameTaken", name: parsed.data.label } };
  return { ok: true, place: parsed.data };
}

/** A new name for a place: `unchanged` when it is the name it has (nothing is sent). */
export function checkRename(
  unit: Pick<RackUnit, "id" | "label">,
  label: string,
  units: readonly Pick<RackUnit, "id" | "label">[],
): { ok: true; label: string } | { ok: false; problem: FormProblem } | { ok: "unchanged" } {
  if (label.trim() === unit.label) return { ok: "unchanged" };
  const parsed = UpdateStorageSchema.safeParse({ label });
  if (!parsed.success || parsed.data.label === undefined)
    return { ok: false, problem: problemOf(parsed.success ? [] : parsed.error.issues) };
  const next = parsed.data.label;
  if (units.some((u) => u.id !== unit.id && fold(u.label) === fold(next)))
    return { ok: false, problem: { kind: "nameTaken", name: next } };
  return { ok: true, label: next };
}

/**
 * Whether a place can be deleted as far as the phone knows: the server deletes only an EMPTY place, and only for
 * the household's owner (`deleteStorage`). The phone does not decide the second: a person's role can change on the
 * web at any moment, so the button is there for everyone and the server's refusal is shown in its own words. A place
 * with bottles in it is refused by the server too, and the phone already knows that one: it says so first.
 */
export const holdsBottles = (unit: Pick<RackUnit, "used">): boolean => unit.used > 0;

/** A place by its exact name: how a create whose answer was lost is found again (names are unique, exactly). */
export const placeNamed = <T extends Pick<RackUnit, "label">>(
  units: readonly T[],
  label: string,
): T | null => units.find((u) => u.label === label.trim()) ?? null;
