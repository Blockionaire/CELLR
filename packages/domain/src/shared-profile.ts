import { z } from "zod";
import { WINE_TYPES, normalizeText, type WineType } from "./cellar";
import {
  IDENTITY_LIMITS,
  IDENTITY_FIELDS,
  labelProblems,
  nameWithoutVintage,
  WINE_COLOURS,
  type CheckedWineIdentity,
  type IdentityField,
  type IdentityProblemReason,
  type IdentityResult,
} from "./checked-identity";
import {
  grapeNamed,
  readGrapes,
  sameVariety,
  WHITE_GRAPES,
  RED_GRAPES,
  type GrapeName,
} from "./grapes";
import {
  FLAVOR_GROUPS,
  InsightOutputSchema,
  PAIRING_KINDS,
  PROFILE_LANGUAGES,
  shareableInsight,
  type InsightOutput,
  type ProfileLanguage,
} from "./insights";
import { FOUNDED, labelLines } from "./label-text";
import { identityRelation } from "./catalog-identity";
import { unsafeText, unwantedClaim } from "./public-text";
import type { LabelFacts } from "./scan";
import {
  derivePlace,
  exactPlace,
  fillPlace,
  knownPlace,
  placeContradicts,
  placeKey,
  wholeOriginNames,
  type PlaceFields,
} from "./wine-places";

/**
 * THE LAST CHECK BEFORE A WINE PROFILE IS SHARED WITH EVERYONE WHO HAS THAT WINE. Plain code, no AI and nothing asked
 * anywhere: the confirmed identity (./checked-identity), what the server itself read on the label, and the researched
 * profile (./insights) go in; out comes what each field rests on and one of three answers.
 *
 * - `share`: everything the profile says may be shared.
 * - `share_without`: some optional fields are doubtful and are left out, never filled in or softened.
 * - `private`: the wine or the profile is not sure enough. The person keeps their own profile either way.
 *
 * Of a list of aromas or dishes only the wrong item goes; the field counts as left out when nothing of it remains.
 *
 * A doubtful fact must not live on in a sentence. Nothing is rewritten, only left out (one exception: `withoutShares`):
 * - a text that rests on a fact that was dropped goes as a whole: the next sentence builds on it without naming it;
 * - a sentence with a figure, a year or a grape that no field has, or with a claim a profile should not make, goes
 *   alone, with what follows it when that points back ("This makes it ...").
 * The summary is the one text a profile cannot do without: when nothing of it is left, the profile stays private.
 *
 * A shared text is a stranger's text (./public-text): shown as plain text, and data in any later prompt.
 */

/** Raise it when a rule below becomes stricter: a profile shared under older rules is checked again. */
export const SHARED_PROFILE_RULES = 1;

export const FIELD_STATUSES = [
  /** Read on the label by the server, and confirmed by the person. */
  "confirmed",
  /** The person's choice, this exact wine's research, a record or a fixed rule says so. */
  "supported",
  /** The AI's estimate, within what is possible. */
  "estimate",
  /** Not sure enough: left out. In the identity it keeps the profile private. */
  "uncertain",
  /** Contradicted by something stronger: the profile stays private. */
  "conflict",
] as const;
export type FieldStatus = (typeof FIELD_STATUSES)[number];

export const PROFILE_FIELDS = [
  "region",
  "appellation",
  "grapes",
  "abv",
  "serving",
  "decanting",
  "drinkWindow",
  "body",
  "tannin",
  "sweetness",
  "acidity",
  "flavors",
  "pairings",
  "pairingKinds",
  "summary",
  "style",
  "tasting",
  "aging",
  "sources",
] as const;
export type SharedField = IdentityField | (typeof PROFILE_FIELDS)[number];

export const FIELD_REASONS = [
  "read_from_label",
  "confirmed_by_person",
  "derived_from_place",
  "exact_wine_research",
  "record_agrees",
  "model_estimate",
  // ---- why not
  "not_read_clearly",
  "differs_from_label",
  "disputed",
  "unknown_name",
  "not_plausible",
  "not_applicable",
  "other_wine",
  "unwanted_claim",
  "rests_on_dropped_field",
] as const;
export type FieldReason = (typeof FIELD_REASONS)[number];

export interface FieldResult {
  status: FieldStatus;
  reason: FieldReason;
}
export type FieldResults = Partial<Record<SharedField, FieldResult>>;

export type PrivateReason =
  | FieldReason
  | IdentityProblemReason
  | "not_confirmed"
  | "no_reading"
  | "invalid_profile"
  | "below_quality_bar"
  | "unsafe_text";
export interface PrivateCause {
  /** What it is about: a field, or the profile or the scan as a whole. */
  field: SharedField | "profile" | "scan";
  reason: PrivateReason;
}

// ---- What is shared: the whole list ----------------------------------------------------------------------------------

const scale = z.number().int().min(1).max(5).nullable();
const line = (max: number) => z.string().min(1).max(max);
const basis = z.strictObject({ status: z.enum(FIELD_STATUSES), reason: z.enum(FIELD_REASONS) });

/**
 * A shared profile, whole. Strict at every level: a key that is not here is refused, so nothing about a person, a
 * household, a bottle, a price or a scan can travel along.
 */
export const PublicWineProfileSchema = z.strictObject({
  identityRules: z.number().int().min(1),
  profileRules: z.number().int().min(1),
  profileVersion: z.number().int().min(1),
  language: z.enum(PROFILE_LANGUAGES),
  wine: z.strictObject({
    producer: line(IDENTITY_LIMITS.producer),
    name: line(IDENTITY_LIMITS.name),
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    region: line(IDENTITY_LIMITS.region).nullable(),
    appellation: line(IDENTITY_LIMITS.appellation).nullable(),
    type: z.enum(WINE_TYPES),
    colour: z.enum(WINE_COLOURS),
    vintage: z.union([z.number().int(), z.literal("nv")]),
    volumeMl: z.number().int().min(IDENTITY_LIMITS.minMl).max(IDENTITY_LIMITS.maxMl),
    release: line(IDENTITY_LIMITS.release).nullable(),
  }),
  summary: line(700),
  style: line(200).nullable(),
  tasting: line(500).nullable(),
  aging: line(400).nullable(),
  grapes: z.array(line(60)).max(8),
  abvPercent: z.number().min(0.5).max(25).nullable(),
  serving: z.strictObject({ minC: z.number(), maxC: z.number() }).nullable(),
  decantMinutes: z.number().int().min(0).max(240).nullable(),
  drinkWindow: z.strictObject({ from: z.number().int(), until: z.number().int() }).nullable(),
  structure: z.strictObject({ body: scale, tannin: scale, sweetness: scale, acidity: scale }),
  flavors: z
    .array(z.strictObject({ group: z.enum(FLAVOR_GROUPS), notes: z.array(line(40)).min(1).max(6) }))
    .max(5),
  pairings: z.array(line(80)).max(6),
  pairingKinds: z.array(z.enum(PAIRING_KINDS)).max(6),
  sources: z.array(z.strictObject({ name: line(80), url: line(500) })).max(5),
  /** What each field that is here rests on. */
  basis: z.partialRecord(z.enum([...IDENTITY_FIELDS, ...PROFILE_FIELDS]), basis),
});
export type PublicWineProfile = z.infer<typeof PublicWineProfileSchema>;

/** What a public profile is made from. An object with more in it than this gives the same profile. */
export interface PublicProfileParts {
  identity: CheckedWineIdentity;
  region: string | null;
  appellation: string | null;
  language: ProfileLanguage;
  profile: Pick<
    InsightOutput,
    | "version"
    | "summary"
    | "style"
    | "tasting"
    | "aging"
    | "grapes"
    | "abvPercent"
    | "serving"
    | "decantMinutes"
    | "drinkWindow"
    | "structure"
    | "flavors"
    | "pairings"
    | "pairingKinds"
    | "sources"
  >;
  basis: FieldResults;
}

/**
 * The public profile, built from nothing: each value is named here and copied one by one, never an object as it came.
 * The only way to make one. A new field of a wine or a profile is therefore private until somebody writes it down here.
 */
export function publicWineProfile(parts: PublicProfileParts): PublicWineProfile {
  const { identity: wine, profile: p } = parts;
  return {
    identityRules: wine.rules,
    profileRules: SHARED_PROFILE_RULES,
    profileVersion: p.version,
    language: parts.language,
    wine: {
      producer: wine.producer,
      name: wine.name,
      countryCode: wine.countryCode,
      region: parts.region,
      appellation: parts.appellation,
      type: wine.type,
      colour: wine.colour,
      vintage: wine.vintage,
      volumeMl: wine.volumeMl,
      release: wine.release,
    },
    summary: p.summary,
    style: p.style || null,
    tasting: p.tasting || null,
    aging: p.aging || null,
    grapes: [...p.grapes],
    abvPercent: p.abvPercent,
    serving: p.serving && { minC: p.serving.minC, maxC: p.serving.maxC },
    decantMinutes: p.decantMinutes,
    drinkWindow: p.drinkWindow && { from: p.drinkWindow.from, until: p.drinkWindow.until },
    structure: {
      body: p.structure?.body ?? null,
      tannin: p.structure?.tannin ?? null,
      sweetness: p.structure?.sweetness ?? null,
      acidity: p.structure?.acidity ?? null,
    },
    flavors: p.flavors.map((f) => ({ group: f.group, notes: [...f.notes] })),
    pairings: [...p.pairings],
    pairingKinds: [...p.pairingKinds],
    sources: p.sources.map((s) => ({ name: s.name, url: s.url })),
    basis: Object.fromEntries(
      Object.entries(parts.basis)
        .filter(([, r]) => isKept(r))
        .map(([field, r]) => [field, { status: r.status, reason: r.reason }]),
    ),
  };
}

const isKept = (r: FieldResult) => r.status !== "uncertain" && r.status !== "conflict";

// ---- The check -------------------------------------------------------------------------------------------------------

/** Facts of a record about exactly this wine, that may be used and shown: the caller has checked both. */
export interface RecordFacts {
  grapes: readonly string[];
  abv: number | null;
  /** The record is of this vintage: only then does its alcohol say something. */
  sameVintage: boolean;
}

export interface SharedProfileInput {
  /** Of the wine as the person confirmed it. */
  identity: IdentityResult;
  evidence: {
    /** The person added the bottle as this wine. */
    confirmed: boolean;
    /** What the SERVER read on the photo, from its own record. Never what a client says was read. */
    reading: LabelFacts | null;
    /** The text of that same reading; it is compared and goes nowhere. Without it nothing is shared. */
    labelText: string;
    records?: readonly RecordFacts[];
  };
  /** The researched profile after `checkInsight`, as it was stored: judged again from scratch. */
  profile: unknown;
  /** Where the research says the wine is from (`checkOrigin`). */
  origin?: PlaceFields;
  language: ProfileLanguage;
  now: Date;
}

export type SharedProfileCheck =
  | { outcome: "share"; fields: FieldResults; profile: PublicWineProfile }
  | {
      outcome: "share_without";
      fields: FieldResults;
      without: SharedField[];
      profile: PublicWineProfile;
    }
  | { outcome: "private"; fields: FieldResults; because: PrivateCause[] };

/** The alcohol a type of wine can have. Outside it only the label's own figure counts. */
const ABV: Record<WineType, readonly [number, number]> = {
  red: [8, 17],
  white: [7, 16],
  rose: [8, 16],
  orange: [8, 16],
  sparkling: [4.5, 15],
  dessert: [5, 17],
  fortified: [14, 23],
};
/** How far a label's alcohol may be from the wine's own by law in the EU: closer is the same figure. */
const ABV_TOLERANCE = 0.5;

const ok = (status: "confirmed" | "supported" | "estimate", reason: FieldReason): FieldResult => ({
  status,
  reason,
});
const doubt = (reason: FieldReason): FieldResult => ({ status: "uncertain", reason });
const conflict = (reason: FieldReason): FieldResult => ({ status: "conflict", reason });
const ESTIMATE = ok("estimate", "model_estimate");

const isWhite = (g: GrapeName) => (WHITE_GRAPES as readonly string[]).includes(g);
const isRed = (g: GrapeName) => (RED_GRAPES as readonly string[]).includes(g);

export function checkSharedProfile(input: SharedProfileInput): SharedProfileCheck {
  const { evidence, now } = input;
  const because: PrivateCause[] = [];
  const stop = (field: PrivateCause["field"], reason: PrivateReason) => {
    if (!because.some((c) => c.field === field && c.reason === reason))
      because.push({ field, reason });
  };
  const nothing = (): SharedProfileCheck => ({ outcome: "private", fields: {}, because });

  if (!evidence.confirmed) stop("scan", "not_confirmed");
  if (!evidence.reading) stop("scan", "no_reading");
  if (!input.identity.ok) for (const p of input.identity.problems) stop(p.field, p.reason);
  // refused, not tidied: a profile with more or longer things in it than it can have is not one of ours
  const parsed = InsightOutputSchema.strict().safeParse(input.profile);
  if (!parsed.success) stop("profile", "invalid_profile");
  if (!input.identity.ok || !evidence.reading || !parsed.success) return nothing();

  const { identity } = input.identity;
  const { reading } = evidence;
  const raw = parsed.data;

  // ---- text that is not (only) about wine: nothing it came with is trusted
  const texts: Array<[SharedField, string | null]> = [
    ["producer", identity.producer],
    ["name", identity.name],
    ["region", identity.region],
    ["appellation", identity.appellation],
    ["release", identity.release],
    ["region", input.origin?.region ?? null],
    ["appellation", input.origin?.appellation ?? null],
    ["summary", raw.summary],
    ["style", raw.style],
    ["tasting", raw.tasting],
    ["aging", raw.aging],
    ...raw.grapes.map((g): [SharedField, string] => ["grapes", g]),
    ...raw.pairings.map((p): [SharedField, string] => ["pairings", p]),
    ...raw.flavors.flatMap((f) => f.notes).map((n): [SharedField, string] => ["flavors", n]),
  ];
  for (const [field, text] of texts) if (text && unsafeText(text)) stop(field, "unsafe_text");
  if (because.length > 0) return nothing();

  const fields: FieldResults = judgeIdentity(identity, reading);
  for (const p of labelProblems(identity, evidence.labelText, now)) {
    fields[p.field] =
      p.reason === "no_text" ? doubt("not_read_clearly") : conflict("differs_from_label");
    stop(p.field, p.reason);
  }

  // ---- the facts
  /** What was offered and is left out, to be looked for in the texts. */
  const dropped: string[] = [];

  const place = judgePlace(identity, reading, evidence.labelText, input.origin ?? {});
  Object.assign(fields, place.fields);
  dropped.push(...place.dropped);

  const grapes = judgeGrapes(raw.grapes, identity, reading, evidence.records ?? []);
  if (grapes.result) fields.grapes = grapes.result;
  dropped.push(...grapes.dropped);

  const abv = judgeAbv(raw.abvPercent, identity.type, reading.abv, evidence.records ?? []);
  if (abv.result) fields.abv = abv.result;

  const year = identity.vintage === "nv" ? null : identity.vintage;
  const { serving: temp, drinkWindow: window } = raw;
  const serving = temp && temp.minC >= 4 && temp.maxC <= 20 && temp.minC <= temp.maxC ? temp : null;
  if (temp) fields.serving = serving ? ESTIMATE : doubt("not_plausible");
  const drinkWindow =
    window &&
    year !== null &&
    window.from >= year &&
    window.until > window.from &&
    window.until - year <= 80
      ? window
      : null;
  if (window)
    fields.drinkWindow = drinkWindow
      ? ESTIMATE
      : doubt(year === null ? "not_applicable" : "not_plausible");
  if (raw.decantMinutes !== null) fields.decanting = ESTIMATE;

  // a white wine is not judged on its tannin
  const structure = raw.structure && {
    ...raw.structure,
    tannin: identity.colour === "white" ? null : raw.structure.tannin,
  };
  for (const key of ["body", "tannin", "sweetness", "acidity"] as const)
    if (raw.structure && raw.structure[key] !== null)
      fields[key] = structure?.[key] === null ? doubt("not_applicable") : ESTIMATE;

  // ---- the texts, last: they may only repeat what is kept
  const facts: KeptFacts = {
    identity,
    grapes: grapes.names,
    // the ones that were offered, or read, and are not kept
    grapesDropped: [...readGrapes(raw.grapes).names, ...readGrapes(reading.grapes).names].filter(
      (g) => !grapes.names.some((k) => sameVariety(g, k)),
    ),
    abv: abv.value,
    abvDropped: abv.result?.status === "uncertain",
    serving,
    drinkWindow,
    windowDropped: window !== null && drinkWindow === null,
    dropped,
  };
  const text = (field: "summary" | "style" | "tasting" | "aging"): string => {
    if (raw[field].trim() === "") return "";
    let { kept, wrong } = keptText(raw[field], facts);
    // the one text a profile cannot do without
    if (field === "summary" && kept === "") {
      const bare = withoutShares(raw[field], facts.grapes);
      if (bare !== null) ({ kept, wrong } = keptText(bare, facts));
    }
    fields[field] = kept === "" ? doubt(wrong ?? "rests_on_dropped_field") : ESTIMATE;
    return kept;
  };
  const summary = text("summary");
  const style = text("style");
  const tasting = text("tasting");
  // what it is about is the window
  const aging = facts.windowDropped && raw.aging.trim() !== "" ? "" : text("aging");
  if (facts.windowDropped && raw.aging.trim() !== "")
    fields.aging = doubt("rests_on_dropped_field");

  const fits = (item: string) => item.trim() !== "" && textProblem(item, facts) === null;
  const flavors = raw.flavors
    .map((f) => ({ group: f.group, notes: f.notes.filter(fits) }))
    .filter((f) => f.notes.length > 0);
  if (raw.flavors.length > 0)
    fields.flavors = flavors.length > 0 ? ESTIMATE : doubt("unwanted_claim");
  const pairings = raw.pairings.filter(fits);
  if (raw.pairings.length > 0)
    fields.pairings = pairings.length > 0 ? ESTIMATE : doubt("unwanted_claim");
  if (raw.pairingKinds.length > 0) fields.pairingKinds = ESTIMATE;

  const sources = publicSources(raw.sources);
  if (sources.length > 0) fields.sources = ok("supported", "exact_wine_research");

  // ---- the answer
  for (const [field, r] of Object.entries(fields) as Array<[SharedField, FieldResult]>)
    if (r.status === "conflict" || (r.status === "uncertain" && REQUIRED.has(field)))
      if (!because.some((c) => c.field === field)) stop(field, r.reason);
  if (
    !shareableInsight({ ...raw, drinkWindow, sources }, { year, countryCode: identity.countryCode })
  )
    stop("profile", "below_quality_bar");
  if (because.length > 0) return { outcome: "private", fields, because };

  const profile = PublicWineProfileSchema.safeParse(
    publicWineProfile({
      identity,
      region: place.region,
      appellation: place.appellation,
      language: input.language,
      profile: {
        ...raw,
        summary,
        style,
        tasting,
        aging,
        grapes: grapes.names,
        abvPercent: abv.value,
        serving,
        drinkWindow,
        structure,
        flavors,
        pairings,
        sources,
      },
      basis: fields,
    }),
  );
  if (!profile.success)
    return {
      outcome: "private",
      fields,
      because: [{ field: "profile", reason: "invalid_profile" }],
    };
  const without = (Object.entries(fields) as Array<[SharedField, FieldResult]>)
    .filter(([, r]) => !isKept(r))
    .map(([field]) => field);
  return without.length > 0
    ? { outcome: "share_without", fields, without, profile: profile.data }
    : { outcome: "share", fields, profile: profile.data };
}

/** Without these there is no profile to share; anything else may be left out. */
const REQUIRED: ReadonlySet<SharedField> = new Set<SharedField>([
  "producer",
  "name",
  "type",
  "colour",
  "country",
  "place",
  "vintage",
  "size",
  "release",
  "summary",
]);

// ---- Each field ------------------------------------------------------------------------------------------------------

/**
 * The confirmed wine against the server's own reading. The person's word completes a reading (a size or a type that is
 * not printed) and never replaces it: what somebody corrected by hand is theirs, and is not published as read.
 */
function judgeIdentity(wine: CheckedWineIdentity, read: LabelFacts): FieldResults {
  const confirmed = ok("confirmed", "read_from_label");
  const chosen = ok("supported", "confirmed_by_person");
  const compared = <T>(own: T, printed: T | null): FieldResult =>
    printed === null ? chosen : printed === own ? confirmed : conflict("differs_from_label");

  const { relation } = identityRelation(wine, {
    producer: read.producer ?? "",
    name: nameWithoutVintage(read.name ?? "", wine.vintage),
  });
  const written = (sure: boolean): FieldResult =>
    relation !== "same"
      ? conflict("differs_from_label")
      : sure
        ? confirmed
        : doubt("not_read_clearly");
  const vintage = (): FieldResult => {
    const same = wine.vintage === "nv" ? read.nonVintage : read.year === wine.vintage;
    if (!same)
      return read.year === null && !read.nonVintage
        ? doubt("not_read_clearly")
        : conflict("differs_from_label");
    const sure =
      wine.vintage === "nv" ? read.confidence.year !== "low" : read.confidence.year === "high";
    return sure ? confirmed : doubt("not_read_clearly");
  };
  const country = (): FieldResult => {
    const derived = derivePlace({ region: wine.region, appellation: wine.appellation });
    if (read.countryCode !== null && !read.derived?.includes("countryCode"))
      return compared(wine.countryCode, read.countryCode);
    return derived.countryCode === wine.countryCode
      ? ok("supported", "derived_from_place")
      : compared<string>(wine.countryCode, read.countryCode);
  };
  const still = wine.type === wine.colour;
  return {
    producer: written(read.confidence.producer === "high"),
    name: written(read.confidence.name === "high"),
    type: compared(wine.type, read.type),
    // the label's words for a colour were held against it already (`labelProblems`)
    colour: still ? compared(wine.type, read.type) : chosen,
    country: country(),
    vintage: vintage(),
    size: compared(wine.volumeMl, read.volumeMl),
    ...(wine.release ? { release: confirmed } : {}),
  };
}

/**
 * Two appellations we know that are not one inside the other by name ("Rioja", "Rioja Alavesa") and neither of them a
 * whole region ("Bourgogne"). Regions are not kept for every country, so `placeContradicts` alone lets "Priorat" pass
 * for "Rioja".
 */
function otherAppellation(own: string | null, offered: string | null): boolean {
  if (!own || !offered || !knownPlace(own) || !knownPlace(offered)) return false;
  // "Lower Austria" and "Niederösterreich"
  const kept = (text: string) => {
    const { key } = exactPlace(text);
    return wholeOriginNames(key).length > 0 ? key : placeKey(text);
  };
  const [a, b] = [kept(own), kept(offered)];
  const inside = (x: string, y: string) => ` ${x} `.includes(` ${y} `);
  const whole = (key: string) => normalizeText(knownPlace(key)?.region ?? "") === key;
  return !inside(a, b) && !inside(b, a) && !whole(a) && !whole(b);
}

interface JudgedPlace {
  fields: FieldResults;
  region: string | null;
  appellation: string | null;
  dropped: string[];
}
/**
 * A "California" or a "Vin de France" tells two wines apart only when it is what the label says: chosen by hand, it may
 * stand for a smaller name that nobody read. Null for any other place.
 */
function judgeWholeOrigin(place: string, read: LabelFacts, labelText: string): FieldResult | null {
  const names = wholeOriginNames(place);
  if (names.length === 0) return null;
  const told = read.appellation ?? read.region;
  if (told !== null) {
    const { key, broad } = exactPlace(told);
    if (key === place) return ok("confirmed", "read_from_label");
    if (!broad) return conflict("differs_from_label");
  }
  const printed = labelLines(labelText).map((line) => ` ${line.join(" ")} `);
  return printed.some((line) => names.some((name) => line.includes(` ${name} `)))
    ? ok("confirmed", "read_from_label")
    : doubt("not_read_clearly");
}

/** The wine's own place stays as it is; the research may add a name that is known and fits, and may not contradict it. */
function judgePlace(
  wine: CheckedWineIdentity,
  read: LabelFacts,
  labelText: string,
  origin: PlaceFields,
): JudgedPlace {
  const fields: FieldResults = {};
  const dropped: string[] = [];
  const own = { region: wine.region, appellation: wine.appellation };
  for (const key of ["region", "appellation"] as const) {
    const [mine, printed] = [own[key], read[key]];
    if (mine === null) continue;
    if (printed !== null)
      fields[key] =
        exactPlace(printed).key === exactPlace(mine).key
          ? ok("confirmed", "read_from_label")
          : conflict("differs_from_label");
    else if (knownPlace(mine))
      fields[key] =
        key === "region" && derivePlace({ appellation: own.appellation }).region === mine
          ? ok("supported", "derived_from_place")
          : ok("supported", "confirmed_by_person");
    // typed by hand and a name nobody knows: it is not for strangers, and it is part of what the wine is
    else fields[key] = conflict("unknown_name");
  }

  const whole = judgeWholeOrigin(wine.match.place, read, labelText);
  if (whole) fields.place = whole;

  const offered = {
    countryCode: origin.countryCode?.trim().toUpperCase() || null,
    region: origin.region?.trim() || null,
    appellation: origin.appellation?.trim() || null,
  };
  if (offered.countryCode && offered.countryCode !== wine.countryCode)
    fields.country = conflict("other_wine");
  const at = (region: string | null, appellation: string | null) =>
    placeContradicts({ countryCode: wine.countryCode, region, appellation });
  if (
    at(offered.region, offered.appellation) ||
    at(offered.region, own.appellation ?? own.region) ||
    at(own.region ?? own.appellation, offered.appellation) ||
    // research about a "Napa Valley" is not about this "California"
    otherAppellation(own.appellation ?? (whole ? own.region : null), offered.appellation)
  )
    fields.place = conflict("other_wine");

  const filled = fillPlace({ countryCode: wine.countryCode, ...own }, offered);
  const add = (key: "region" | "appellation", max: number): string | null => {
    const theirs = offered[key];
    if (own[key] !== null || theirs === null) return own[key];
    const fits = filled[key] === theirs && theirs.length <= max && knownPlace(theirs) !== null;
    fields[key] = fits ? ok("supported", "exact_wine_research") : doubt("unknown_name");
    if (!fits) dropped.push(theirs);
    return fits ? theirs : null;
  };
  return {
    fields,
    region: add("region", IDENTITY_LIMITS.region),
    appellation: add("appellation", IDENTITY_LIMITS.appellation),
    dropped,
  };
}

/**
 * The grapes. A label that names them decides; one that names only the main ones ("Cabernet Sauvignon") may be completed
 * by the research. A grape we do not know makes the list uncertain as a whole: a part of it would read as all of it.
 */
function judgeGrapes(
  offered: readonly string[],
  wine: CheckedWineIdentity,
  read: LabelFacts,
  records: readonly RecordFacts[],
): { names: GrapeName[]; result: FieldResult | null; dropped: string[] } {
  const label = readGrapes(read.grapes);
  const theirs = readGrapes(offered);
  const unknown = [...label.unknown, ...theirs.unknown];
  const without = (result: FieldResult) => ({ names: [], result, dropped: unknown });
  if (offered.length === 0 && read.grapes.length === 0)
    return { names: [], result: null, dropped: [] };

  const within = (a: readonly GrapeName[], b: readonly GrapeName[]) =>
    a.every((g) => b.some((h) => sameVariety(g, h)));
  const overlap = (a: readonly GrapeName[], b: readonly GrapeName[]) =>
    a.some((g) => b.some((h) => sameVariety(g, h)));
  if (label.names.length > 0 && theirs.names.length > 0 && !overlap(label.names, theirs.names))
    return without(unknown.length > 0 ? doubt("disputed") : conflict("other_wine"));
  if (unknown.length > 0) return without(doubt("unknown_name"));

  let names = theirs.names;
  let result = ok("supported", "exact_wine_research");
  if (label.names.length > 0) {
    if (within(theirs.names, label.names)) {
      names = label.names;
      result = ok("confirmed", "read_from_label");
    } else if (!within(label.names, theirs.names)) return without(doubt("disputed"));
  } else {
    const others = records.map((r) => readGrapes(r.grapes)).filter((r) => r.names.length > 0);
    if (others.some((r) => !within(r.names, names) || !within(names, r.names)))
      return without(doubt("disputed"));
    if (others.length > 0) result = ok("supported", "record_agrees");
  }

  // The colour. A red wine needs a red grape. Every other odd pair exists (blanc de noirs, a rosé of Pinot Gris), so
  // it takes the label, or a wine that is often made so, to say it.
  if (wine.colour === "red" && names.every(isWhite)) return without(conflict("other_wine"));
  const usual =
    wine.colour === "white"
      ? !names.every(isRed) ||
        wine.type === "sparkling" ||
        normalizeText(wine.name).split(" ").includes("noirs")
      : wine.colour === "orange"
        ? !names.every(isRed)
        : wine.colour === "rose"
          ? !names.every(isWhite)
          : true;
  if (!usual && result.status !== "confirmed") return without(doubt("not_plausible"));
  return { names: names.slice(0, 8), result, dropped: [] };
}

/** The alcohol: the label's figure where it has one, and none at all where two figures are apart. */
function judgeAbv(
  offered: number | null,
  type: WineType,
  printed: number | null,
  records: readonly RecordFacts[],
): { value: number | null; result: FieldResult | null } {
  const near = (a: number, b: number) => Math.abs(a - b) <= ABV_TOLERANCE + 1e-9;
  const [min, max] = ABV[type];
  const possible = (v: number) => v >= min && v <= max;
  const without = (reason: FieldReason) => ({ value: null, result: doubt(reason) });
  if (printed !== null) {
    if (offered !== null && !near(printed, offered)) return without("disputed");
    // one unusual figure may be a misread; two that agree are not
    if (offered === null && !possible(printed)) return without("not_plausible");
    return { value: printed, result: ok("confirmed", "read_from_label") };
  }
  if (offered === null) return { value: null, result: null };
  const others = records.flatMap((r) => (r.sameVintage && r.abv !== null ? [r.abv] : []));
  if (others.some((v) => !near(v, offered))) return without("disputed");
  if (!possible(offered)) return without("not_plausible");
  return {
    value: offered,
    result: ok("supported", others.length > 0 ? "record_agrees" : "exact_wine_research"),
  };
}

/**
 * The pages it rests on, as addresses anyone may open. The name shown is the site's own: a page's title is text of a
 * stranger.
 */
function publicSources(sources: InsightOutput["sources"]): InsightOutput["sources"] {
  const seen = new Set<string>();
  return sources.flatMap((s) => {
    const url = URL.canParse(s.url.trim()) ? new URL(s.url.trim()) : null;
    if (url?.protocol !== "https:" || url.username || url.password || url.port) return [];
    // what stands behind the "?" may say who looked, or from where
    url.search = "";
    url.hash = "";
    if (url.href.length > 500 || url.href.includes("@")) return [];
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    // a public site: no address in numbers, no name without a dot
    if (!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host) || host.length > 80) return [];
    if (seen.has(url.href)) return [];
    seen.add(url.href);
    return [{ name: host, url: url.href }];
  });
}

// ---- The texts against the facts -------------------------------------------------------------------------------------

interface KeptFacts {
  identity: CheckedWineIdentity;
  grapes: readonly GrapeName[];
  grapesDropped: readonly GrapeName[];
  abv: number | null;
  abvDropped: boolean;
  serving: { minC: number; maxC: number } | null;
  drinkWindow: { from: number; until: number } | null;
  windowDropped: boolean;
  dropped: readonly string[];
}

/** Names of grapes that are an everyday word or an aroma in a wine text. */
const NOT_A_GRAPE = new Set(["melon", "steen", "cot", "regent", "muscat"]);
const LONGEST_GRAPE = 4;

/** The grapes a text names, the longest name first: "Cabernet Sauvignon" is one, and no Sauvignon. */
function grapesIn(text: string): GrapeName[] {
  const words = normalizeText(text).split(" ").filter(Boolean);
  const found: GrapeName[] = [];
  for (let at = 0; at < words.length;) {
    let taken = 1;
    for (let n = Math.min(LONGEST_GRAPE, words.length - at); n > 0; n--) {
      const run = words.slice(at, at + n).join(" ");
      const name = NOT_A_GRAPE.has(run) ? null : grapeNamed(run);
      if (!name) continue;
      found.push(name);
      taken = n;
      break;
    }
    at += taken;
  }
  return found;
}

const PERCENT =
  /(\d+(?:[.,]\d+)?)\s*(?:%|percent\b|procent\b|vol\b)|%|\b(?:percent|procent|percentage)\b/gi;
const DEGREES = /(\d+(?:[.,]\d+)?)?\s*(?:°\s*[CF]?|\b(?:degrees|graden|fahrenheit)\b)/gi;
const VOLUME = /(\d+(?:[.,]\d+)?)\s*(ml|cl|l|lit(?:er|re)s?)\b/gi;
const YEAR = /^(?:1[89]|2[01])\d\d(?:s|er)?$/;
const FOUNDED_TOO = new Set(["opgericht", "gesticht", "sedert"]);
const SPAN = /\b(?:years?|jaar|jaren|decades?|decennia|decennium)\b/;

const figure = (text: string) => Number(text.replace(",", "."));

/** Where a next sentence begins, but not after "St." or an initial: then two are judged as one. */
const NEXT_SENTENCE = /(?<=[.!?…]["”')]?)\s+(?=["“'(]?[\p{Lu}\d])/u;
const NO_END =
  /(?:^|[\s("“'])(?:\p{L}|ch|cht|dom|st|ste|sta|mt|dr|mr|mrs|no|nr|ca|approx|incl|vs|jr|sr|bv)\.$/iu;
function sentences(text: string): string[] {
  const out: string[] = [];
  for (const part of text.trim().split(NEXT_SENTENCE)) {
    const last = out.at(-1);
    if (last !== undefined && NO_END.test(last)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out;
}
/** It says something about the sentence before it. */
const POINTS_BACK =
  /^(?:it|its|this|that|these|those|they|their|such|both|here|there|he|she|dit|dat|deze|die|ze|zij|hij|het|beide|zulke|daar\w*|hier\w*)\b/;

/** What of a text may be shared, and why the rest may not. Nothing is changed in a sentence that stays. */
function keptText(text: string, kept: KeptFacts): { kept: string; wrong: FieldReason | null } {
  if (restsOnDropped(text, kept)) return { kept: "", wrong: "rests_on_dropped_field" };
  let wrong: FieldReason | null = null;
  let after = false;
  const stay = sentences(text).filter((s) => {
    const problem = textProblem(s, kept);
    after = problem !== null || (after && POINTS_BACK.test(normalizeText(s)));
    wrong ??= problem;
    return !after;
  });
  if (wrong === null) return { kept: text, wrong };
  const joined = stay.join(" ");
  // two sentences that were apart may say something together
  return { kept: textProblem(joined, kept) ? "" : joined, wrong };
}

/** A share before its grape, where the sentence goes on without it: not "up to 80% Merlot", or "it is 80% Merlot". */
const SHARE =
  /(^|[,;:(&]\s*|\b(?:of|from|with|and|plus|combines|blends|van|uit|met|en|combineert)\s+)(?:(?:about|around|some|circa|ongeveer|zo'n)\s+)?\d+(?:[.,]\d+)?\s*(?:%|percent\b|procent\b)\s*(?:of\s+)?(?=(\p{L}[\p{L}'’ -]*))/giu;
/** A share behind it: "Merlot (80%)". */
const SHARE_BEHIND = /(\p{L})\s*\(\s*\d+(?:[.,]\d+)?\s*%\s*\)/gu;
/**
 * The text without the shares of a blend, for a summary that is lost without this; null when it had none, or when it does
 * not name every grape: "from 80% Tempranillo" would then read as "from Tempranillo" and nothing else.
 */
function withoutShares(text: string, grapes: readonly GrapeName[]): string | null {
  const startsWithGrape = (rest: string) => {
    const words = rest.split(" ").slice(0, LONGEST_GRAPE);
    return words.some((_, n) => grapeNamed(words.slice(0, n + 1).join(" ")) !== null);
  };
  const bare = text
    .replace(SHARE, (all, before: string, rest: string) => (startsWithGrape(rest) ? before : all))
    .replace(SHARE_BEHIND, "$1");
  const named = grapesIn(bare);
  return bare !== text && grapes.every((g) => named.some((n) => sameVariety(g, n))) ? bare : null;
}

/** Whether a text is about a fact that was offered and is not kept. */
function restsOnDropped(text: string, kept: KeptFacts): boolean {
  const words = normalizeText(text);
  const harvest = kept.identity.vintage === "nv" ? 1900 : kept.identity.vintage;
  const padded = ` ${words} `;
  return (
    kept.dropped.some((d) => padded.includes(` ${normalizeText(d)} `)) ||
    grapesIn(text).some((g) => kept.grapesDropped.some((d) => sameVariety(g, d))) ||
    (kept.abvDropped && (/\b(?:alcohol\w*|abv)\b/.test(words) || text.search(PERCENT) >= 0)) ||
    (kept.windowDropped &&
      (SPAN.test(words) ||
        words.split(" ").some((w) => YEAR.test(w) && Number(w.slice(0, 4)) > harvest)))
  );
}

/** Why a sentence or an item may not be shared, or null. Every figure and grape in it has to be one that is kept. */
function textProblem(text: string, kept: KeptFacts): FieldReason | null {
  if (unwantedClaim(text)) return "unwanted_claim";
  return !restsOnDropped(text, kept) && repeatsOnlyKept(text, kept)
    ? null
    : "rests_on_dropped_field";
}

function repeatsOnlyKept(text: string, kept: KeptFacts): boolean {
  const { identity } = kept;
  const words = normalizeText(text);

  // a grape in the wine's own name or place ("Vino Nobile di Montepulciano") is that name
  const own = [identity.producer, identity.name, identity.region, identity.appellation].flatMap(
    (t) => grapesIn(t ?? ""),
  );
  if (grapesIn(text).some((g) => ![...kept.grapes, ...own].some((k) => sameVariety(g, k))))
    return false;

  for (const [, n] of text.matchAll(PERCENT)) {
    const value = n === undefined ? null : figure(n);
    // "100% Nebbiolo" says what the list of one grape says
    if (value === null || !(value === kept.abv || (value === 100 && kept.grapes.length === 1)))
      return false;
  }
  for (const [found, n] of text.matchAll(DEGREES)) {
    const value = n === undefined ? null : figure(n);
    const { serving } = kept;
    // "to varying degrees" is no temperature
    if (value === null && !found.includes("°")) continue;
    if (value === null || /f/i.test(found) || !serving) return false;
    if (value < serving.minC || value > serving.maxC) return false;
  }
  for (const [, n, unit] of text.matchAll(VOLUME)) {
    const per = unit!.toLowerCase();
    const ml = figure(n!) * (per === "ml" ? 1 : per === "cl" ? 10 : 1000);
    // larger than any bottle: a barrel
    if (ml <= IDENTITY_LIMITS.maxMl && Math.round(ml) !== identity.volumeMl) return false;
  }

  // Years: this vintage, its window, a founding year, or history. Any other is another vintage or another window.
  const list = words.split(" ");
  for (const [i, w] of list.entries()) {
    if (!YEAR.test(w)) continue;
    const year = Number(w.slice(0, 4));
    const { drinkWindow: window } = kept;
    if (year < 1900 || year === identity.vintage) continue;
    if (window && year >= window.from && year <= window.until) continue;
    if (list.slice(Math.max(0, i - 3), i).some((p) => FOUNDED.has(p) || FOUNDED_TOO.has(p)))
      continue;
    return false;
  }
  return true;
}
