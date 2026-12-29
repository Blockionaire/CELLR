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
  type UpdateStorage,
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
export const runs = (numbers: readonly number[]): string =>
  runsOf(numbers)
    .map(({ from, to }) => (from === to ? String(from) : `${from}–${to}`))
    .join(", ");

/** Spot numbers next to each other: the first and the last. */
export interface Run {
  from: number;
  to: number;
}

export function runsOf(numbers: readonly number[]): Run[] {
  const found: Run[] = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    const last = found.at(-1);
    if (last && n === last.to + 1) last.to = n;
    else found.push({ from: n, to: n });
  }
  return found;
}

/** Up to so many free spots on a shelf are a button each, also where runs would do. */
export const SPOTS_EACH = 6;

/**
 * The buttons for a shelf's free spots: one each, or with `byRun` one per run when there are many of them, so that a
 * list of thirty is not thirty buttons to swipe past. A run stands for its first spot; the map has every single one.
 */
export const freeButtons = (free: readonly number[], byRun: boolean): Run[] =>
  byRun && free.length > SPOTS_EACH ? runsOf(free) : free.map((n) => ({ from: n, to: n }));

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

/** What "Manage place" changes: the name, the kind and the size. */
export interface PlaceForm {
  label: string;
  kind: StorageKind;
  rows: number;
  cols: number;
}

export type PlaceField = keyof PlaceForm;

/**
 * The bottles a new size leaves without their spot, shelf by shelf. This is the server's own rule
 * (`check_location_resize`): it refuses such a size, so the person is told which bottles to move first. The phone
 * never moves one or takes one out of its place by itself.
 */
export const wontFit = (
  unit: Pick<RackUnit, "bottles">,
  size: { rows: number; cols: number },
): PlacedBottle[] =>
  unit.bottles
    .filter((b) => (b.row ?? 0) > size.rows || (b.col ?? 0) > size.cols)
    .sort((a, b) => a.row! - b.row! || a.col! - b.col!);

const PLACE_FIELDS = ["label", "kind", "rows", "cols"] as const satisfies readonly PlaceField[];

/** The form of a place, and the place it is compared with. */
export interface PlaceEdit {
  base: PlaceForm & Pick<RackUnit, "id">;
  form: PlaceForm;
}

/**
 * The form after the place was fetched again: a field the person did not change shows the place's new value, one they
 * did keeps theirs. A field an attempt without an answer may have saved is left alone altogether. The same object when
 * there is nothing to follow.
 */
export function followPlace(
  edit: PlaceEdit,
  unit: PlaceEdit["base"],
  unsure: ReadonlySet<PlaceField>,
): PlaceEdit {
  const moved = PLACE_FIELDS.filter((f) => !unsure.has(f) && unit[f] !== edit.base[f]);
  if (moved.length === 0) return edit;
  const next = { base: { ...edit.base }, form: { ...edit.form } };
  const take = <F extends PlaceField>(f: F) => {
    if (edit.form[f] === edit.base[f]) next.form[f] = unit[f];
    next.base[f] = unit[f];
  };
  moved.forEach(take);
  return next;
}

/**
 * The form of a fridge whose shelves are changed with its zones: what was entered here before that was known is dropped,
 * so that a stepper that is off never holds, or sends, a number nobody can change back. Not one an attempt without an
 * answer may have saved. The same object when there is nothing to drop.
 */
export const withoutShelves = (edit: PlaceEdit, unsure: ReadonlySet<PlaceField>): PlaceEdit =>
  unsure.has("rows") || edit.form.rows === edit.base.rows
    ? edit
    : { ...edit, form: { ...edit.form, rows: edit.base.rows } };

/**
 * The changes to send for a place: only the fields that differ from the place the form is compared with (`followPlace`),
 * so that a change someone else made meanwhile is not put back by a form that never touched it. `unsure` are the fields an
 * earlier attempt sent and may have saved: they are sent again whatever they say now. `unchanged`: nothing to send.
 */
export function checkPlaceEdit(
  { base, form }: PlaceEdit,
  now: { unit: Pick<RackUnit, "rows" | "cols" | "bottles">; units: readonly RackUnit[] },
  unsure: ReadonlySet<PlaceField> = new Set(),
):
  | { ok: true; patch: UpdateStorage }
  | { ok: false; problem: FormProblem }
  | { ok: "wontFit"; bottles: PlacedBottle[] }
  | { ok: "unchanged" } {
  const changed: UpdateStorage = {};
  if (form.label.trim() !== base.label || unsure.has("label")) changed.label = form.label;
  if (form.kind !== base.kind || unsure.has("kind")) changed.kind = form.kind;
  if (form.rows !== base.rows || unsure.has("rows")) changed.rows = form.rows;
  if (form.cols !== base.cols || unsure.has("cols")) changed.cols = form.cols;
  if (Object.keys(changed).length === 0) return { ok: "unchanged" };
  const parsed = UpdateStorageSchema.safeParse(changed);
  if (!parsed.success) return { ok: false, problem: problemOf(parsed.error.issues) };
  const patch = parsed.data;
  const { label } = patch;
  if (
    label !== undefined &&
    now.units.some((u) => u.id !== base.id && fold(u.label) === fold(label))
  )
    return { ok: false, problem: { kind: "nameTaken", name: label } };
  if (patch.rows !== undefined || patch.cols !== undefined) {
    const bottles = wontFit(now.unit, {
      rows: patch.rows ?? now.unit.rows,
      cols: patch.cols ?? now.unit.cols,
    });
    if (bottles.length > 0) return { ok: "wontFit", bottles };
  }
  return { ok: true, patch };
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

/**
 * The place the picker opens on (place-picker.tsx): the one the bottle is in, else the first with a free spot, else
 * the first; null without places.
 */
export function firstPlace<T extends Pick<RackUnit, "free" | "bottles">>(
  units: readonly T[],
  bottleId: string | null,
): T | null {
  const holding = bottleId
    ? units.find((u) => u.bottles.some((b) => b.bottleId === bottleId))
    : undefined;
  return holding ?? units.find((u) => u.free > 0) ?? units[0] ?? null;
}

/** The dot map on a place's tile (fill-ring.tsx): 9 points a spot, shrunk to fit 144 by 72 points. */
export const DOT_STEP = 9;
export const DOT_MAP_MAX = { width: 144, height: 72 } as const;

export function dotMapSize(
  rows: number,
  cols: number,
): { width: number; height: number; scale: number } {
  if (rows <= 0 || cols <= 0) return { width: 0, height: 0, scale: 0 };
  const scale = Math.min(
    1,
    DOT_MAP_MAX.width / (cols * DOT_STEP),
    DOT_MAP_MAX.height / (rows * DOT_STEP),
  );
  return { width: cols * DOT_STEP * scale, height: rows * DOT_STEP * scale, scale };
}
