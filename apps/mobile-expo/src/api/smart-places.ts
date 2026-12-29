import {
  SMART_CELLAR_API_VERSION,
  STORAGE_APPEARANCE_VERSION,
  StorageAppearanceSchema,
  StorageZoneSchema,
  type SmartCellarCapabilities,
  type SmartStorageUnitView,
  type StorageConfig,
  type StorageZone,
} from "@cellr/domain";
import { ApiError, type ApiClient, type RequestOptions } from "./client";

/**
 * WHAT EACH PLACE IS BUILT AS, read from the website's Smart Cellar API: `GET /api/v1/smart-cellar/storage`, every
 * place of the active household with its template (a single, dual-zone or undercounter wine cooler, a rack, ...), its
 * temperature zones and its look (colour, door, light). A new place's design, and a wine fridge's new zones, are saved with
 * saveLayout, below.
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
): Promise<SmartPlace[] | null> {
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

/** A place as this version read it. */
export interface SmartPlace extends SmartStorageUnitView {
  /** It has zones this version cannot read. It is drawn without them, but never said, or saved, to have none. */
  zonesUnread?: true;
}

const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1;

/**
 * The answer as far as this version can read it: null when it is not a list; a place that is not one this version
 * can read is left out (it is then drawn as its kind, rows and columns); zones of another shape are left out and
 * marked (`zonesUnread`), and a look of another shape counts as the cooler's default.
 */
export function readSmartPlaces(answer: unknown): SmartPlace[] | null {
  if (!Array.isArray(answer)) return null;
  const out: SmartPlace[] = [];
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
      ...(zones.success ? {} : { zonesUnread: true as const }),
      // a look this version cannot read: the cooler's default (templates.ts)
      appearance: (look.success ? look.data : null) as SmartStorageUnitView["appearance"],
    });
  }
  return out;
}

/**
 * `GET /api/v1/smart-cellar`: what this server offers of the Smart Cellar API, before a design is saved. Null where
 * the API is closed (404), not for this person (403), or the answer is not one this version reads (an older or a
 * newer server): then no design is saved, and the place is made plain. Anything else is an error, as any read's.
 */
export async function fetchSmartCellarCapabilities(
  api: ApiClient,
  signal?: AbortSignal,
): Promise<SmartCellarCapabilities | null> {
  try {
    const answer = await api.get<unknown>("/smart-cellar", signal ? { signal } : undefined);
    return readCapabilities(answer);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}

/**
 * The catalogue version the templates the app designs with were released in (rack_classic and the three coolers:
 * packages/domain, storage-templates, version 1). The catalogue only ever grows ("add-only evolution: an id, once
 * released, keeps its meaning for ever ... it never loses one a stored place could be using"), so every server whose
 * catalogue is this version or newer knows them, with every option the app uses; and the server checks each design
 * against its own catalogue all the same (422, nothing changed).
 */
export const DESIGNED_SINCE_CATALOG = 1;

/**
 * The capabilities as far as this version reads them; null for another shape, another Smart Cellar API version (a
 * client must not guess a newer one), a catalogue older than the app's templates, or looks written in another version
 * than the one the app writes (STORAGE_APPEARANCE_VERSION). A newer catalogue is fine: see DESIGNED_SINCE_CATALOG.
 */
export function readCapabilities(answer: unknown): SmartCellarCapabilities | null {
  if (!answer || typeof answer !== "object") return null;
  const c = answer as Record<string, unknown>;
  if (c.version !== SMART_CELLAR_API_VERSION) return null;
  if (typeof c.catalogVersion !== "number" || !Number.isInteger(c.catalogVersion)) return null;
  if (c.catalogVersion < DESIGNED_SINCE_CATALOG) return null;
  if (c.appearanceVersion !== STORAGE_APPEARANCE_VERSION) return null;
  if (typeof c.writes !== "boolean" || !c.schema || typeof c.schema !== "object") return null;
  const writes = (c.schema as Record<string, unknown>).writes;
  if (writes !== "ready" && writes !== "missing" && writes !== "unverified") return null;
  return answer as SmartCellarCapabilities;
}

/**
 * `PUT /api/v1/smart-cellar/storage/:id/layout`: a place's whole design (template, shelves, positions, zones, look)
 * replaced in one database transaction, or nothing changed at all. Sending the same design again is harmless: it
 * replaces the place's design with the same one, so a retry never makes anything twice. Refused where layouts are
 * not saved (403, or 404 where the API is closed), for a design the catalogue does not allow (422), and for one that
 * would take a bottle's spot away (409). With `ifMatch` (the `revision` the change was made from) also when somebody
 * changed the place since (409, `layoutStale`).
 */
export const saveLayout = (
  api: ApiClient,
  placeId: string,
  config: StorageConfig,
  options?: RequestOptions,
): Promise<SmartStorageUnitView> =>
  api.put<SmartStorageUnitView>(
    `/smart-cellar/storage/${encodeURIComponent(placeId)}/layout`,
    config,
    options,
  );
