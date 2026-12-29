import {
  checkZones,
  defaultStorageConfig,
  defaultZones,
  fridgeLayout,
  fridgeModel,
  STORAGE_TEMPLATES,
  StorageConfigSchema,
  ZONE_TEMP_C,
  type FridgeModel,
  type SmartCellarCapabilities,
  type StorageConfig,
  type StorageKind,
  type StorageTemplate,
  type StorageZone,
  type ZonePurpose,
} from "@cellr/domain";
import type { CoolerShape } from "./front-model";
import { MAX_POSITIONS, MAX_SHELVES, templateFor } from "./model";
import { COOLER_TEMPLATES, TONES, type CoolerTemplate } from "./templates";

/**
 * WHAT A NEW PLACE IS, AS IT IS DESIGNED: the type chosen when making a place, its shelves and positions, and for a
 * wine cooler its temperature zones, before anything is saved. Pure, so the tests drive it.
 *
 * It is the website's Rack Builder draft (apps/web/src/features/cellar/builder/draft.ts) for what the app offers, and
 * adds no rule of its own: every limit, default and check is the domain's (packages/domain: storage-templates,
 * storage-config), so the app and the website start from the same templates, with the same defaults and limits.
 * - the classic rack and the three wine coolers are made from their template: a plain place first (`POST /storage`),
 *   then its design (`PUT /smart-cellar/storage/:id/layout`, `designConfig`), as the website does;
 * - the other kinds (a cabinet, shelving, a wall mount, other) are made as plain places, as before;
 * - where the server does not save designs (`designWrites`), every type is made as a plain place, and the screen says
 *   so before it is saved.
 */

export const DESIGNED = ["rack_classic", ...COOLER_TEMPLATES] as const;
export type Designed = (typeof DESIGNED)[number];
export const PLAIN_KINDS = ["cabinet", "shelving", "wall", "other"] as const;
export type PlainKind = (typeof PLAIN_KINDS)[number];
/** What the person chooses: a template the app designs with, or a kind made plain. In the order offered. */
export const PLACE_TYPES = [...DESIGNED, ...PLAIN_KINDS] as const;
export type PlaceType = (typeof PLACE_TYPES)[number];

export const isDesigned = (type: PlaceType): type is Designed =>
  (DESIGNED as readonly string[]).includes(type);
export const isCoolerType = (type: PlaceType): type is CoolerTemplate =>
  (COOLER_TEMPLATES as readonly string[]).includes(type);

export interface PlaceDesign {
  type: PlaceType;
  rows: number;
  cols: number;
  /** Top zone first. Empty: none set up (and always for a type without zones). */
  zones: StorageZone[];
}

export type Dimension = "rows" | "cols";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const templateOf = (type: Designed): StorageTemplate => STORAGE_TEMPLATES[type];

/** The kind the place is filed under: the template's (a cooler is a wine fridge), or the plain kind itself. */
export const kindOf = (type: PlaceType): StorageKind =>
  isDesigned(type) ? templateOf(type).kind : type;

/** A new place of a type, exactly as it comes out of the box: the template's defaults, or the kind's usual size. */
export function designOf(type: PlaceType): PlaceDesign {
  if (!isDesigned(type)) return { type, ...templateFor(type), zones: [] };
  const { structure } = defaultStorageConfig(type);
  return {
    type,
    rows: structure.rows,
    cols: structure.cols,
    zones: structure.zones.map((z) => ({ ...z })),
  };
}

/** The place a wine fridge of the list makes (domain: fridge-models.ts), to go on from as from any other design. */
export function designOfFridge(model: FridgeModel): PlaceDesign {
  const { template, rows, cols, zones } = fridgeLayout(model);
  return { type: template, rows, cols, zones };
}

/** Whether the shelves, spots or zones are no longer the model's. What a zone is for or set to is no change to it. */
export function differsFromFridge(design: PlaceDesign, model: FridgeModel): boolean {
  const own = designOfFridge(model);
  return (
    design.type !== own.type ||
    design.rows !== own.rows ||
    design.cols !== own.cols ||
    design.zones.length !== own.zones.length ||
    design.zones.some((zone, i) => zone.toRow !== own.zones[i]!.toRow)
  );
}

/** The rows of the design that hold fewer bottles in the real fridge than they have spots here. */
export function narrowerRows(model: FridgeModel): { row: number; bottles: number }[] {
  const { rowBottles, cols } = fridgeLayout(model);
  return rowBottles.flatMap((bottles, i) => (bottles < cols ? [{ row: i + 1, bottles }] : []));
}

/** How many changes Undo can take back, as the website's builder keeps. */
const HISTORY = 50;

/** The design with the wine fridge of the list it was filled in from (its id), whatever was changed since. */
interface DesignStep {
  design: PlaceDesign;
  fridge: string | null;
}
/** The form's design and the steps before it, which Undo takes back one by one. */
export interface DesignSteps extends DesignStep {
  history: readonly DesignStep[];
  /** The last change moved the zones along. */
  rezoned: boolean;
}

export const firstStep = (): DesignSteps => ({
  design: designOf("cooler_single"),
  fridge: null,
  history: [],
  rezoned: false,
});

/** The next design. A tap that changes nothing (a type already chosen, a value at its end) is no step for Undo. */
export function nextStep(
  steps: DesignSteps,
  design: PlaceDesign,
  { fridge = steps.fridge, rezoned = false }: { fridge?: string | null; rezoned?: boolean } = {},
): DesignSteps {
  if (fridge === steps.fridge && JSON.stringify(design) === JSON.stringify(steps.design))
    return steps;
  const before = { design: steps.design, fridge: steps.fridge };
  return { design, fridge, rezoned, history: [...steps.history.slice(-(HISTORY - 1)), before] };
}

/** Another type of place starts from its own defaults, and is no longer the fridge that was chosen. */
export const pickType = (steps: DesignSteps, type: PlaceType): DesignSteps =>
  type === steps.design.type ? steps : nextStep(steps, designOf(type), { fridge: null });

/** The shelves, spots and zones of a wine fridge of the list; an unknown one changes nothing. */
export function pickFridge(steps: DesignSteps, id: string): DesignSteps {
  const model = fridgeModel(id);
  return model ? nextStep(steps, designOfFridge(model), { fridge: id }) : steps;
}

/** One step back: the design and the fridge it came from together. */
export function undoStep(steps: DesignSteps): DesignSteps {
  const last = steps.history.at(-1);
  return last ? { ...last, history: steps.history.slice(0, -1), rezoned: false } : steps;
}

/** The smallest and largest a dimension can be now: the template's limit, and its capacity with the other one. */
export function dimensionRange(
  design: PlaceDesign,
  field: Dimension,
): { min: number; max: number } {
  if (!isDesigned(design.type))
    return { min: 1, max: field === "rows" ? MAX_SHELVES : MAX_POSITIONS };
  const template = templateOf(design.type);
  const { min, max } = template[field];
  const other = field === "rows" ? design.cols : design.rows;
  const byCapacity = Math.floor(template.maxCapacity / Math.max(1, other));
  return { min, max: Math.max(min, Math.min(max, byCapacity)) };
}

/**
 * Zones over a new number of shelves (the website's `rezone`): the same zones, the same proportions, every zone at
 * least one shelf; with fewer shelves than zones, the last ones go. The result always splits the shelves.
 */
export function rezone(
  template: StorageTemplate,
  zones: readonly StorageZone[],
  rows: number,
): StorageZone[] {
  if (zones.length === 0 || !template.zones) return [];
  const oldRows = zones[zones.length - 1]!.toRow;
  const kept = zones.slice(0, Math.min(zones.length, rows, template.zones.max));
  const out: StorageZone[] = [];
  let from = 1;
  kept.forEach((zone, i) => {
    const last = i === kept.length - 1;
    const ideal = Math.round((zone.toRow / Math.max(1, oldRows)) * rows);
    const to = last ? rows : clamp(ideal, from, rows - (kept.length - 1 - i));
    out.push({ ...zone, fromRow: from, toRow: to });
    from = to + 1;
  });
  return checkZones(template, rows, out) === null ? out : defaultZones(template, rows);
}

/** A new number of shelves or positions, kept inside the limits; `rezoned` when the zones had to follow. */
export function setDimension(
  design: PlaceDesign,
  field: Dimension,
  value: number,
): { design: PlaceDesign; rezoned: boolean } {
  const { min, max } = dimensionRange(design, field);
  const next = { ...design, [field]: clamp(Math.round(value), min, max) };
  if (field !== "rows" || next.rows === design.rows || !isDesigned(design.type))
    return { design: next, rezoned: false };
  const zones = rezone(templateOf(design.type), design.zones, next.rows);
  const moved =
    zones.length !== design.zones.length ||
    zones.some((z, i) => z.toRow !== design.zones[i]?.toRow);
  return { design: { ...next, zones }, rezoned: moved && design.zones.length > 0 };
}

/** The most zones this design can have now (0: none at all). */
export function maxZones(design: PlaceDesign): number {
  if (!isDesigned(design.type)) return 0;
  const zones = templateOf(design.type).zones;
  return zones ? Math.min(zones.max, design.rows) : 0;
}

/** How many zones (0: none set up): the template's default split for that many (the website's `setZoneCount`). */
export function setZoneCount(design: PlaceDesign, count: number): PlaceDesign {
  if (!isDesigned(design.type)) return design;
  const template = templateOf(design.type);
  if (!template.zones) return { ...design, zones: [] };
  const n = clamp(Math.round(count), 0, maxZones(design));
  if (n === 0) return { ...design, zones: [] };
  if (n === design.zones.length) return design;
  const presets = template.zones.defaults;
  const like: StorageTemplate = {
    ...template,
    zones: {
      max: template.zones.max,
      defaults: Array.from({ length: n }, (_, i) => presets[Math.min(i, presets.length - 1)]!).map(
        (p) => ({ ...p, share: 1 / n }),
      ),
    },
  };
  return { ...design, zones: defaultZones(like, design.rows) };
}

/** Where the first of two zones ends: every shelf in exactly one zone, each zone at least one shelf. */
export function setZoneSplit(design: PlaceDesign, lastShelfOfFirst: number): PlaceDesign {
  if (design.zones.length !== 2) return design;
  const to = clamp(Math.round(lastShelfOfFirst), 1, design.rows - 1);
  const [a, b] = design.zones as [StorageZone, StorageZone];
  return {
    ...design,
    zones: [
      { ...a, toRow: to },
      { ...b, fromRow: to + 1, toRow: design.rows },
    ],
  };
}

export const setZonePurpose = (
  design: PlaceDesign,
  index: number,
  purpose: ZonePurpose,
): PlaceDesign => ({
  ...design,
  zones: design.zones.map((z, i) => (i === index ? { ...z, purpose } : z)),
});

/** The temperature a zone is SET to (half degrees, within the domain's range), or null: not said. Never a reading. */
export function setZoneTemp(design: PlaceDesign, index: number, value: number | null): PlaceDesign {
  const temp =
    value === null ? null : clamp(Math.round(value * 2) / 2, ZONE_TEMP_C.min, ZONE_TEMP_C.max);
  return {
    ...design,
    zones: design.zones.map((z, i) => (i === index ? { ...z, targetTempC: temp } : z)),
  };
}

/** A zone's temperature to start from when one is set: the template's own for that zone, or the middle of the range. */
export function startTemp(design: PlaceDesign, index: number): number {
  if (isDesigned(design.type)) {
    const preset = templateOf(design.type).zones?.defaults[index];
    if (preset) return preset.targetTempC;
  }
  return 12;
}

/**
 * The design as the layout save sends it, checked by the domain's own schema: the template's structure (one bottle
 * per spot) and its default look. Null for a type made plain, or a design the schema refuses (never sent).
 */
export function designConfig(design: PlaceDesign): StorageConfig | null {
  if (!isDesigned(design.type)) return null;
  const config: StorageConfig = {
    structure: {
      template: design.type,
      rows: design.rows,
      cols: design.cols,
      cellCapacity: 1,
      zones: design.zones,
    },
    appearance: defaultStorageConfig(design.type).appearance,
  };
  return StorageConfigSchema.safeParse(config).success ? config : null;
}

/**
 * Whether this server saves designs (`GET /smart-cellar`): only when it says it writes layouts and its database does
 * not lack what they are saved with. Not known (null: no answer, a closed API, an older server): it does not.
 */
export function designWrites(capabilities: SmartCellarCapabilities | null | undefined): boolean {
  return (
    capabilities?.writes === true &&
    capabilities.schema !== null &&
    typeof capabilities.schema === "object" &&
    capabilities.schema.writes !== "missing"
  );
}

/** What the preview draws: a cooler as it will be saved, or null: the place as its kind (made plain). */
export function previewCooler(design: PlaceDesign, writes: boolean): CoolerShape | null {
  if (!writes || !isCoolerType(design.type)) return null;
  const look = defaultStorageConfig(design.type).appearance;
  return {
    builtIn: design.type === "cooler_undercounter",
    tone: TONES[look.color],
    door: look.door,
    light: look.lighting,
    zones: design.zones,
  };
}
