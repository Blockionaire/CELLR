import type {
  RackUnit,
  SmartStorageUnitView,
  StorageAppearance,
  StorageColor,
  StorageDoor,
  StorageLighting,
  StorageZone,
} from "@cellr/domain";

/**
 * WHAT A PLACE IS BUILT AS, beyond its kind: the website's templates as the app shows them (api/smart-places.ts).
 * Pure, so the tests drive it.
 *
 * For now one family is drawn as its own furniture: the wine coolers (single, dual-zone and undercounter), with their
 * body in the colour chosen on the website, a glass or solid door, the light inside and the temperature zones. Every
 * other template, a place from before templates, and every place where the Smart Cellar API is closed, is drawn as its
 * kind, rows and columns, exactly as before.
 *
 * A cooler is only drawn as one when the website's answer says its arrangement is known and its shelves and positions
 * are the same as in the place the app shows (the two are read apart, so for a moment they may differ): otherwise the
 * zones could split shelves that are not there.
 */

export const COOLER_TEMPLATES = ["cooler_single", "cooler_dual", "cooler_undercounter"] as const;
export type CoolerTemplate = (typeof COOLER_TEMPLATES)[number];

/** A shelf and its zone: what the drawing and VoiceOver say about it. */
export type Zone = StorageZone & { number: number };

export interface Cooler {
  template: CoolerTemplate;
  /** Built in under a worktop (the undercounter cooler), or standing on its own. */
  builtIn: boolean;
  /** The body's colour, as the website's palette has it (storage3d/palette.ts TONES). */
  tone: string;
  door: StorageDoor;
  light: StorageLighting;
  /** Top zone first; empty when the cooler has none (or they did not split the shelves). */
  zones: Zone[];
}

/** The website's tones for the colours a cooler comes in (apps/web/src/features/cellar/storage3d/palette.ts). */
export const TONES: Readonly<Record<StorageColor, string>> = {
  oak: "#a47a4e",
  walnut: "#5b3a27",
  mahogany: "#4a2218",
  ebony: "#211b18",
  pine: "#c9a26b",
  black: "#18191b",
  graphite: "#2c2f34",
  stainless: "#a4a8ad",
  brass: "#a07e3e",
  white: "#e8e4dc",
  sage: "#7f917b",
  navy: "#1f2b45",
};

const isCooler = (id: string | null): id is CoolerTemplate =>
  id !== null && (COOLER_TEMPLATES as readonly string[]).includes(id);

/** Zones that split shelves 1..rows from the top, without a gap or an overlap; otherwise none. */
function splitOf(zones: readonly StorageZone[] | undefined, rows: number): Zone[] {
  if (!Array.isArray(zones) || zones.length === 0) return [];
  let next = 1;
  for (const z of zones) {
    if (z.fromRow !== next || z.toRow < z.fromRow) return [];
    next = z.toRow + 1;
  }
  if (next !== rows + 1) return [];
  return zones.map((z, i) => ({ ...z, number: i + 1 }));
}

/** The cooler a place is, or null when it is not one (or not known to be one). */
export function coolerOf(
  unit: Pick<RackUnit, "id" | "rows" | "cols">,
  views: ReadonlyMap<string, SmartStorageUnitView> | null | undefined,
): Cooler | null {
  const view = views?.get(unit.id);
  if (!view || !view.arrangementKnown) return null;
  if (!isCooler(view.templateId) || view.layoutTemplateId !== view.templateId) return null;
  if (view.rows !== unit.rows || view.cols !== unit.cols) return null;
  // a look this version cannot read (written by a newer website) is the cooler's default
  const look: Partial<StorageAppearance> = view.appearance ?? {};
  return {
    template: view.templateId,
    builtIn: view.templateId === "cooler_undercounter",
    tone: (look.color && TONES[look.color]) || TONES.graphite,
    door: look.door ?? "glass",
    light: look.lighting ?? "warm",
    zones: splitOf(view.zones, unit.rows),
  };
}

/** The website's answer, by place. */
export const byPlace = (
  views: readonly SmartStorageUnitView[] | null | undefined,
): ReadonlyMap<string, SmartStorageUnitView> | null =>
  views ? new Map(views.map((v) => [v.id, v])) : null;

/** The zone a shelf is in (null without zones). */
export const zoneOfShelf = (cooler: Cooler | null, row: number): Zone | null =>
  cooler?.zones.find((z) => row >= z.fromRow && row <= z.toRow) ?? null;

/** A zone's set temperature as a cooler's small display shows it: "12", "12.5" (or "12,5" in Dutch), "–" when not said. */
export function tempText(tempC: number | null, locale: string): string {
  if (tempC === null || !Number.isFinite(tempC)) return "–";
  const text = Number.isInteger(tempC) ? String(tempC) : tempC.toFixed(1);
  return locale.startsWith("nl") ? text.replace(".", ",") : text;
}

/**
 * A zone's set temperature in words, as the website writes it (features/cellar/zone-legend.tsx: always one decimal,
 * "12.0"), in the language's own notation ("12,0" in Dutch); null when it is not said.
 */
export function tempWords(tempC: number | null, locale: string): string | null {
  if (tempC === null || !Number.isFinite(tempC)) return null;
  const text = tempC.toFixed(1);
  return locale.startsWith("nl") ? text.replace(".", ",") : text;
}

/**
 * Each zone of a cooler in words, as under the plan and in VoiceOver's label of the plan and of 3D:
 * "Zone 1, Serving, shelves 1–3, set to 8.0 °C" (the website's words, placement.zoneLine and placement.setTo).
 */
export function zoneWords(
  t: (key: string, values?: Record<string, string | number>) => string,
  cooler: Pick<Cooler, "zones"> | null,
  locale: string,
): string[] {
  return (cooler?.zones ?? []).map((z) => {
    const temp = tempWords(z.targetTempC, locale);
    return [
      t("placement.zoneLine", {
        n: z.number,
        purpose: t(`placement.zone.${z.purpose}`),
        count: z.toRow - z.fromRow + 1,
        from: z.fromRow,
        to: z.toRow,
      }),
      temp === null ? t("placement.notSet") : t("placement.setTo", { temp }),
    ].join(", ");
  });
}

/**
 * Whether Racks and 3D hold their places back for a moment (hooks.ts, useTemplatesWait): only while the website's
 * answer is being asked for the first time, within the short wait, and with a connection. Without one (the iPhone
 * says so, or the saved copy is on screen), the places are drawn at once, a cooler as a plain fridge: the answer
 * could only come late, or not at all.
 */
export const holdForTemplates = (state: {
  patient: boolean;
  readOnly: boolean;
  isPending: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
}): boolean =>
  state.patient && !state.readOnly && state.isPending && state.fetchStatus === "fetching";
