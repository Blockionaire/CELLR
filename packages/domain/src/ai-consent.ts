import { z } from "zod";

/**
 * A person's consent to send data to the AI provider, per purpose (native app plan, WP3). Stored per person by the
 * server (migration 20270101000082), never shared with the household, and withdrawable at any time. Without a
 * current consent for its purpose, the server makes no AI call for that person (server/ai/consent.ts).
 *
 * Each purpose has its own consent text and version. The person agrees to one version of a text. When a text changes
 * in a way that needs asking again (another provider, more data sent, another use), bump that purpose's version:
 * everyone who agreed to an older version is then asked again, because their consent is no longer `current`. A
 * correction of wording that changes nothing for the person keeps the version. A client shows the text that belongs
 * to the version it sends (the web: messages `aiConsent.<purpose>`), and sends the version it actually showed.
 *
 * - `wine`, version "wine-2026-12-23": wine recognition and wine information. Sent to OpenAI: a label photo taken or
 *   chosen for a scan; the photo of a bottle in a shop for a purchase check; and, for a wine profile or a value
 *   estimate, the wine's producer, name, vintage, type, region, country and appellation, with the currency, the
 *   language and, for a profile that only the household sees, the average price the household paid per bottle. For a
 *   profile and a value estimate the provider also searches the web. CELLR adds no account details (name, email
 *   address); a photo goes with whatever is pictured, and wine fields as they were filled in. (Label text read on the
 *   device goes only to CELLR's own server, for a lookup in its wine list, and needs no consent.)
 * - `sommelier`, version "sommelier-2026-12-23": the Sommelier. Sent to OpenAI: the person's questions, the
 *   conversation and the language to answer in, the household's cellar (wines, vintages, how many bottles, ratings and
 *   favourites, the storage places with their names, kind, size and free places, and the spots in them, when to drink
 *   them, how many bottles are kept for an occasion and for which date, never the occasion's title), the person's taste
 *   summary from their ratings and what they said they like, and what the person adds (a budget, guests, a menu). No
 *   prices paid, and no account details added; what the person typed (a question, a place's name) goes as typed.
 */
export const AI_CONSENT_PURPOSES = ["wine", "sommelier"] as const;
export type AiConsentPurpose = (typeof AI_CONSENT_PURPOSES)[number];

export const AI_CONSENT_VERSIONS: Readonly<Record<AiConsentPurpose, string>> = {
  wine: "wine-2026-12-23",
  sommelier: "sommelier-2026-12-23",
};

/** Same rule as the database's check on ai_consents.text_version. */
export const AI_CONSENT_VERSION_PATTERN = /^[a-z0-9][a-z0-9.-]{0,31}$/;

/** What is stored for a person and purpose. There is no record when they were never asked. */
export interface AiConsentRecord {
  purpose: AiConsentPurpose;
  /** The text they agreed to; null when they withdrew without ever agreeing. */
  version: string | null;
  givenAt: string | null;
  withdrawnAt: string | null;
  /** Moves on with every change of the record (migration 0082). */
  revision: number;
}

/** What GET /me returns about one purpose of the person's AI consent. */
export interface AiConsentView {
  purpose: AiConsentPurpose;
  /** True only when the person agreed to the current text and has not withdrawn: the server may send data. */
  current: boolean;
  /** "none": never asked. "given": agreed to the current text. "outdated": agreed to an older text. */
  status: "none" | "given" | "withdrawn" | "outdated";
  /** The text version they agreed to (also after withdrawing), or null. */
  version: string | null;
  givenAt: string | null;
  withdrawnAt: string | null;
  /** The version a new consent must name: the text a client shows before it asks. */
  requiredVersion: string;
  /**
   * The record's revision (0: no record yet). A consent sends back the revision the person saw; the server keeps it
   * only while that is still the revision, so a consent that arrives late cannot undo a withdrawal.
   */
  revision: number;
  /**
   * The database's consent generation when this was read (migration 0082), the same for every purpose; null when the
   * server cannot record a consent yet. A consent sends it back with the revision: after a backup is restored it
   * changes, and every consent read before is refused (409), even one naming a revision that matches again.
   */
  generation: string | null;
}

export type AiConsents = Readonly<Record<AiConsentPurpose, AiConsentView>>;

export function aiConsentView(
  purpose: AiConsentPurpose,
  record: AiConsentRecord | null,
  {
    generation = null,
    requiredVersion = AI_CONSENT_VERSIONS[purpose],
  }: { generation?: string | null; requiredVersion?: string } = {},
): AiConsentView {
  const base = { purpose, requiredVersion, generation };
  if (!record)
    return {
      ...base,
      current: false,
      status: "none",
      version: null,
      givenAt: null,
      withdrawnAt: null,
      revision: 0,
    };
  const status =
    record.withdrawnAt || record.version === null
      ? "withdrawn"
      : record.version === requiredVersion
        ? "given"
        : "outdated";
  return {
    ...base,
    current: status === "given",
    status,
    version: record.version,
    givenAt: record.givenAt,
    withdrawnAt: record.withdrawnAt,
    revision: record.revision,
  };
}

/** Every purpose's view from a person's records (a purpose without one: never asked). */
export function aiConsentViews(
  records: readonly AiConsentRecord[],
  generation: string | null = null,
): AiConsents {
  const of = (purpose: AiConsentPurpose) =>
    aiConsentView(purpose, records.find((r) => r.purpose === purpose) ?? null, { generation });
  return { wine: of("wine"), sommelier: of("sommelier") };
}

/** True when the person's stored record covers sending data for this purpose now. */
export function hasCurrentAiConsent(
  purpose: AiConsentPurpose,
  record: AiConsentRecord | null,
): boolean {
  return aiConsentView(purpose, record).current;
}

/**
 * `PATCH /me { aiConsent }`, on its own (no other field in the same request). Both forms name `userId`: the person
 * the screen showed (GET /me `userId`). A request whose session is someone else (a tab still showing the person who
 * was signed in before) is refused with 409 and changes nothing.
 * - `{ purpose, given: true, version, revision, generation, userId }` agrees to the text of `version`, as shown to
 *   the person, who saw the record at `revision` in `generation` (GET /me; revision 0 when there was none). Kept
 *   only while all three are still current, else 409.
 * - `{ purpose, given: false, userId }` withdraws. Always kept, also twice, and also when nothing was given yet.
 */
export const AiConsentChangeSchema = z.discriminatedUnion("given", [
  z
    .object({
      purpose: z.enum(AI_CONSENT_PURPOSES),
      given: z.literal(true),
      version: z.string().regex(AI_CONSENT_VERSION_PATTERN),
      revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      generation: z.uuid(),
      userId: z.uuid(),
    })
    .strict(),
  z
    .object({ purpose: z.enum(AI_CONSENT_PURPOSES), given: z.literal(false), userId: z.uuid() })
    .strict(),
]);
export type AiConsentChange = z.infer<typeof AiConsentChangeSchema>;

// ---- Clients from before consent was asked -------------------------------------------------------------------

/**
 * Sent, as `1`, by a client that knows about consent: it shows the reason `consent` and answers a 403
 * `CONSENT_REQUIRED` with the consent card (the web from this change on, and the iPhone app once it shows the card).
 * Tabs that were already open and app builds from before do not send it; for them the server answers what they
 * already understand (`forOlderClient`).
 */
export const AI_CONSENT_CLIENT_HEADER = "x-cellr-ai-consent";

/** The 403's sentence for an older client, which shows the server's own words for a code it does not know. */
export const CONSENT_REQUIRED_OLDER_CLIENT =
  "This uses the AI, which needs your permission first. Reload the page, or update the app, to choose.";

/**
 * An answer as an older client understands it: every `reason: "consent"` (a scan, a purchase check or a Sommelier
 * answer without the AI, because the person has not allowed it) becomes `"ai-off"`, which those clients already
 * explain ("the AI is off, fill it in yourself"). Only plain objects and arrays are looked into; nothing else
 * changes, and the value given is not modified.
 */
export function forOlderClient<T>(body: T): T {
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (value === null || typeof value !== "object") return value;
    // only what is written out as JSON object by object: a Date, a Response or a class instance is left as it is
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value))
      out[key] = key === "reason" && v === "consent" ? "ai-off" : walk(v);
    return out;
  };
  return walk(body) as T;
}
