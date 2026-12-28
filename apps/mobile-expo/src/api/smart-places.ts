import {
  StorageAppearanceSchema,
  StorageZoneSchema,
  type SmartStorageUnitView,
  type StorageZone,
} from "@cellr/domain";
import { ApiError, type ApiClient } from "./client";

/**
 * WHAT EACH PLACE IS BUILT AS, read from the website's Smart Cellar API: `GET /api/v1/smart-cellar/storage`, every
 * place of the active household with its template (a single, dual-zone or undercounter wine cooler, a rack, ...), its
 * temperature zones and its look (colour, door, light). Read only: the app never writes a layout here.
 *
 * The Smart Cellar API is a gated server feature (`CELLR_SMART_CELLAR`): where it is closed it answers 404, and 403
 * where it is not for this person. Both mean "nothing more is known here", so the answer is null and every place is
 * drawn as its kind, rows and columns, exactly as before. Anything else that goes wrong is an error, as any read's.
 *
 * The answer is checked before it is used (readSmartPlaces): this is extra detail over places the app already has,
 * so an answer of a shape this version does not know is "not known" too, and never the error screen.
 */
export async function fetchSmartPlaces(
  api: ApiClient,
  signal?: AbortSignal,
): Promise<SmartStorageUnitView[] | null> {
  try {
    const answer = await api.get<unknown>("/smart-cellar/storage", signal ? { signal } : undefined);
    return readSmartPlaces(answer);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}

/** The fields of a zone this version reads, whatever else an answer carries with them. */
const zoneFields = (z: unknown): unknown => {
  if (!z || typeof z !== "object") return z;
  const { fromRow, toRow, purpose, targetTempC } = z as Record<string, unknown>;
  return { fromRow, toRow, purpose, targetTempC };
};

const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1;

/**
 * The answer as far as this version can read it: null when it is not a list; a place that is not one this version
 * can read is left out (it is then drawn as its kind, rows and columns); zones of another shape count as none, and a
 * look of another shape as the cooler's default.
 */
export function readSmartPlaces(answer: unknown): SmartStorageUnitView[] | null {
  if (!Array.isArray(answer)) return null;
  const out: SmartStorageUnitView[] = [];
  for (const item of answer as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const v = item as Record<string, unknown>;
    if (typeof v.id !== "string" || !whole(v.rows) || !whole(v.cols)) continue;
    if (typeof v.arrangementKnown !== "boolean") continue;
    if (v.templateId !== null && typeof v.templateId !== "string") continue;
    if (typeof v.layoutTemplateId !== "string") continue;
    // a zone's own fields only: a field a newer website adds is left aside, not a reason to drop the zones
    const zones = StorageZoneSchema.array().safeParse(
      Array.isArray(v.zones) ? (v.zones as unknown[]).map(zoneFields) : v.zones,
    );
    const look = StorageAppearanceSchema.safeParse(v.appearance);
    out.push({
      ...(v as unknown as SmartStorageUnitView),
      zones: zones.success ? (zones.data as StorageZone[]) : [],
      // a look this version cannot read: the cooler's default (templates.ts)
      appearance: (look.success ? look.data : null) as SmartStorageUnitView["appearance"],
    });
  }
  return out;
}
