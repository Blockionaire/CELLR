import { z } from "zod";
import { IMAGE_LIMITS, sanitizeJpeg } from "./image";
import { WINE_TYPES, type WineType } from "./cellar";

/**
 * The demand-driven 2D bottle library. People may send a photo of a whole bottle of a wine they own (with consent);
 * the admin turns it into a finished 2D bottle picture and publishes it on the canonical wine, which then shows it
 * by default. The photo people send is raw material and is never shown in the app; only the published picture is.
 */

/** What the first photo of a wine earns a person (once per person and wine; see 20261105000028_bottle_library.sql). */
export const BOTTLE_PHOTO_POINTS = 10;

/** A sent bottle photo as it is kept: the browser shrinks it like a label photo; too small says too little. */
export const BOTTLE_PHOTO_LIMITS = { bytes: IMAGE_LIMITS.photoBytes, minEdge: 400 } as const;

/** A finished 2D bottle picture the admin uploads: PNG (usually with transparency) or JPEG. */
export const BOTTLE_ART_LIMITS = { bytes: 4 * 1024 * 1024, minEdge: 200, maxEdge: 4096 } as const;
/**
 * Its small version, for lists and for the copy a phone keeps: made once by the server when the picture is uploaded
 * (WebP, with its transparency), and always the same picture as the original.
 */
export const BOTTLE_ART_SMALL = { edge: 640, bytes: 150 * 1024 } as const;
export const BOTTLE_ART_TYPES = ["image/png", "image/jpeg"] as const;
export type BottleArtType = (typeof BOTTLE_ART_TYPES)[number];

/** A wine's published 2D bottle picture, as the app shows it. */
export interface BottleArtRef {
  id: string;
  width: number;
  height: number;
  /** A catalogue wine's picture (seen by everyone); otherwise one household's private picture. */
  shared?: boolean;
}

/**
 * Where the app fetches a published picture (the server checks, every time, that the viewer may see it). `small` is
 * answered with the picture itself while it has no small version.
 */
export const bottleArtUrl = (id: string, size: "full" | "small" = "full") =>
  `/api/v1/bottle-art/${id}${size === "small" ? "?size=small" : ""}`;

export const BottlePhotoFieldsSchema = z.object({
  vintageId: z.uuid(),
  // the explicit "yes, CELLR may use this photo" — anything but "true" is no
  consent: z.literal("true", { error: "Tick the box to let CELLR use your photo." }),
});

/** The three places of a contribution. The database stores each photo's role (20261211000061). */
export const BOTTLE_PHOTO_ROLES = ["front", "back", "extra"] as const;
export type BottlePhotoRole = (typeof BOTTLE_PHOTO_ROLES)[number];

/**
 * The roles a client sent with its photos, checked: one per photo, each of front, back and extra at most once, and
 * exactly one front. `null`: the client sent none (an app from before roles: the order is all it says, and no role
 * is stored). "invalid": anything else, which is refused; a role is never guessed.
 */
export function parsePhotoRoles(
  values: unknown[],
  photos: number,
): BottlePhotoRole[] | null | "invalid" {
  if (values.length === 0) return null;
  if (values.length !== photos) return "invalid";
  const roles = values.filter((v): v is BottlePhotoRole =>
    (BOTTLE_PHOTO_ROLES as readonly unknown[]).includes(v),
  );
  if (roles.length !== photos || new Set(roles).size !== roles.length) return "invalid";
  return roles.includes("front") ? roles : "invalid";
}

/**
 * Why a contribution, or its withdrawal, was refused, where the reason is worth its own sentence. The server sends
 * the English sentence; the app recognises it (`bottlePhotoRefusal`) and shows its own translation.
 *  - duplicate: the same photo twice in one contribution;
 *  - rejectedBefore: exactly this photo was sent for this wine before and could not be used;
 *  - notWithdrawable: nothing is waiting any more (it was used for the picture, or already reviewed and rejected);
 *  - pointsUnclear: it earned points that cannot be taken back with certainty, so it is not withdrawn in the app;
 *  - withdrawUnavailable: this deployment cannot withdraw yet (the database step is not taken).
 */
export const BOTTLE_PHOTO_REFUSALS = {
  duplicate: "That is the same photo twice. Choose a different one for each place.",
  rejectedBefore:
    "You sent exactly this photo of this wine before, and we couldn't use it then. A new photo is very welcome.",
  notWithdrawable:
    "These photos can't be withdrawn any more: they were already used for this wine's picture, or there is nothing waiting.",
  pointsUnclear:
    "These photos can't be withdrawn here, because the points they earned can't be taken back automatically. Write to us and we will remove them for you.",
  withdrawUnavailable:
    "Withdrawing photos isn't available yet. Write to us and we will remove them for you.",
} as const;
export type BottlePhotoRefusal = keyof typeof BOTTLE_PHOTO_REFUSALS;

/** Which known refusal a server sentence is, if any. */
export const bottlePhotoRefusal = (message: string | null | undefined): BottlePhotoRefusal | null =>
  (Object.keys(BOTTLE_PHOTO_REFUSALS) as BottlePhotoRefusal[]).find(
    (k) => BOTTLE_PHOTO_REFUSALS[k] === message,
  ) ?? null;

/**
 * What sending a photo gave back: the points it earned (0 when this wine was already rewarded) and my total, or null
 * when the total could not be read just now (the photo is sent all the same).
 */
export interface BottlePhotoResult {
  id: string;
  points: number;
  total: number | null;
}

// ---- Checking an uploaded picture -------------------------------------------------------------------------------

export type CleanImageResult =
  | { ok: true; bytes: Uint8Array; width: number; height: number; type: BottleArtType }
  | { ok: false; reason: "not-image" | "corrupt" | "unsupported" | "too-big" };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Chunks that are words about the picture, not the picture: dropped. */
const PNG_DROPPED = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

/**
 * A PNG with its text and EXIF chunks removed, and its size; or why it cannot be used. Reads the file's structure only
 * (never decodes the picture).
 */
export function sanitizePng(input: Uint8Array, maxBytes: number): CleanImageResult {
  if (input.length > maxBytes) return { ok: false, reason: "too-big" };
  if (input.length < 8 || PNG_SIGNATURE.some((b, i) => input[i] !== b))
    return { ok: false, reason: "not-image" };
  const out: number[] = [...PNG_SIGNATURE];
  let i = 8;
  let size: { width: number; height: number } | null = null;
  let data = false;
  for (;;) {
    if (i + 12 > input.length) return { ok: false, reason: "corrupt" };
    const length =
      ((input[i]! << 24) | (input[i + 1]! << 16) | (input[i + 2]! << 8) | input[i + 3]!) >>> 0;
    const type = String.fromCharCode(input[i + 4]!, input[i + 5]!, input[i + 6]!, input[i + 7]!);
    const end = i + 12 + length;
    if (!/^[A-Za-z]{4}$/.test(type) || end > input.length) return { ok: false, reason: "corrupt" };
    if (size === null) {
      if (type !== "IHDR" || length !== 13) return { ok: false, reason: "corrupt" };
      const at = i + 8;
      const width =
        ((input[at]! << 24) | (input[at + 1]! << 16) | (input[at + 2]! << 8) | input[at + 3]!) >>>
        0;
      const height =
        ((input[at + 4]! << 24) |
          (input[at + 5]! << 16) |
          (input[at + 6]! << 8) |
          input[at + 7]!) >>>
        0;
      if (width === 0 || height === 0) return { ok: false, reason: "corrupt" };
      if (
        width > IMAGE_LIMITS.maxEdge ||
        height > IMAGE_LIMITS.maxEdge ||
        width * height > IMAGE_LIMITS.maxPixels
      )
        return { ok: false, reason: "too-big" };
      size = { width, height };
    }
    if (type === "IDAT") data = true;
    if (!PNG_DROPPED.has(type)) for (let k = i; k < end; k++) out.push(input[k]!);
    i = end;
    if (type === "IEND") break;
  }
  if (!size || !data) return { ok: false, reason: "corrupt" };
  return { ok: true, bytes: Uint8Array.from(out), ...size, type: "image/png" };
}

/** An admin's finished picture: a clean PNG or JPEG within the limits, or why not. */
export function cleanBottleArt(input: Uint8Array): CleanImageResult {
  const png = sanitizePng(input, BOTTLE_ART_LIMITS.bytes);
  const clean: CleanImageResult =
    png.ok || png.reason !== "not-image"
      ? png
      : (() => {
          const jpeg = sanitizeJpeg(input, BOTTLE_ART_LIMITS.bytes);
          return jpeg.ok
            ? { ...jpeg, type: "image/jpeg" as const }
            : {
                ok: false as const,
                reason: jpeg.reason === "not-jpeg" ? "not-image" : jpeg.reason,
              };
        })();
  if (!clean.ok) return clean;
  const longest = Math.max(clean.width, clean.height);
  if (longest > BOTTLE_ART_LIMITS.maxEdge) return { ok: false, reason: "too-big" };
  if (Math.min(clean.width, clean.height) < BOTTLE_ART_LIMITS.minEdge)
    return { ok: false, reason: "unsupported" };
  return clean;
}

// ---- The admin's side ---------------------------------------------------------------------------------------------

export const BOTTLE_PHOTO_STATUSES = ["pending", "approved", "rejected", "used"] as const;
export type BottlePhotoStatus = (typeof BOTTLE_PHOTO_STATUSES)[number];
export const parseBottlePhotoFilter = (v: unknown): BottlePhotoStatus | "all" =>
  v === "all" || (BOTTLE_PHOTO_STATUSES as readonly unknown[]).includes(v)
    ? (v as BottlePhotoStatus | "all")
    : "pending";

export const WINE_VISUAL_FILTERS = ["all", "wanted", "published"] as const;
export type WineVisualFilter = (typeof WINE_VISUAL_FILTERS)[number];
export const parseWineVisualFilter = (v: unknown): WineVisualFilter =>
  (WINE_VISUAL_FILTERS as readonly unknown[]).includes(v) ? (v as WineVisualFilter) : "all";

/** Which wines the admin's list shows: every wine, the shared catalogue, or households' own. */
export const WINE_VISUAL_SCOPES = ["all", "catalogue", "household"] as const;
export type WineVisualScope = (typeof WINE_VISUAL_SCOPES)[number];
export const parseWineVisualScope = (v: unknown): WineVisualScope =>
  (WINE_VISUAL_SCOPES as readonly unknown[]).includes(v) ? (v as WineVisualScope) : "all";

const year = z.number().int().nullable();
export const BottlePhotoRowSchema = z.object({
  id: z.uuid(),
  status: z.enum(BOTTLE_PHOTO_STATUSES),
  createdAt: z.string(),
  userId: z.uuid(),
  submitter: z.string().nullable(),
  householdId: z.uuid().nullable(),
  household: z.string().nullable(),
  producer: z.string(),
  wine: z.string(),
  type: z.enum(WINE_TYPES),
  year,
  sourceWineId: z.uuid().nullable(),
  sourceCanonical: z.boolean().nullable(),
  canonicalWineId: z.uuid().nullable(),
  canonicalName: z.string().nullable(),
  consentAt: z.string().nullable(),
  rewardPoints: z.number().int().nullable(),
  rewardAt: z.string().nullable(),
  width: z.number().int(),
  height: z.number().int(),
  artId: z.uuid().nullable(),
  note: z.string().nullable(),
  reviewedAt: z.string().nullable(),
});
export type BottlePhotoRow = z.infer<typeof BottlePhotoRowSchema>;

/**
 * Where a contribution is in the bottle-photo → 2D-artwork workflow (Sprint U). Derived, never stored: from the review
 * status, and for an approved or used photo from the CURRENT artwork of its wine (the database computes the same in
 * private.bottle_photo_stage). A used photo whose picture was taken off or removed is not published any more: it is a
 * draft again, or needs artwork. When a published picture and an unpublished one coexist, an approved photo says draft
 * (a replacement waits: a step to take) and a used one says published (its artwork is live).
 */
export const PHOTO_STAGES = [
  "pending",
  "artwork_needed",
  "draft",
  "published",
  "rejected",
] as const;
export type PhotoStage = (typeof PHOTO_STAGES)[number];
export const parsePhotoStage = (v: unknown): PhotoStage | "all" | null =>
  v === "all" || (PHOTO_STAGES as readonly unknown[]).includes(v)
    ? (v as PhotoStage | "all")
    : null;

export function photoStage(
  status: BottlePhotoStatus,
  art: { published: boolean; draft: boolean },
): PhotoStage {
  if (status === "pending") return "pending";
  if (status === "rejected") return "rejected";
  if (status === "used" && art.published) return "published";
  return art.draft ? "draft" : art.published ? "published" : "artwork_needed";
}

export const BottlePhotoListSchema = z.object({
  counts: z.record(z.string(), z.number().int()),
  rows: BottlePhotoRowSchema.array(),
});
export type BottlePhotoList = z.infer<typeof BottlePhotoListSchema>;

export const BottlePhotoQueueSchema = z.object({
  total: z.number().int(),
  counts: z.record(z.string(), z.number().int()),
  stages: z.record(z.string(), z.number().int()),
  rows: BottlePhotoRowSchema.extend({ stage: z.enum(PHOTO_STAGES) }).array(),
});
export type BottlePhotoQueue = z.infer<typeof BottlePhotoQueueSchema>;
export type BottlePhotoQueueRow = BottlePhotoQueue["rows"][number];

/** At most this many photos in one contribution (the database enforces it too). */
export const BOTTLE_PHOTO_MAX = 3;

// ---- Where a person stands with a wine (Sprint T) -----------------------------------------------------------------

/**
 * Per person and wine (any vintage; a household wine counts with the catalogue wine it is verifiably mapped to):
 * eligible = nothing sent yet; submitted = a contribution is pending, approved or used; rejected = every one was
 * rejected, new photos are welcome; published = the wine already shows a 2D picture (its own or inherited).
 */
export const CONTRIBUTION_STATUSES = ["eligible", "submitted", "rejected", "published"] as const;
export type ContributionStatus = (typeof CONTRIBUTION_STATUSES)[number];

export const ContributionStateSchema = z.object({
  wineId: z.uuid(),
  status: z.enum(CONTRIBUTION_STATUSES),
  /** What the points ledger actually holds for this person for this wine (0 or the one-time reward). */
  points: z.number().int().min(0),
});
export type ContributionState = z.infer<typeof ContributionStateSchema> & {
  /**
   * My own contribution for this wine that is waiting or was used, when the database can say (20261211000061): its
   * id, what THAT contribution earned (`points` above is what the ledger holds for the wine), when it was sent, and
   * whether I can still withdraw it. Absent: none, or not known.
   */
  mine?: ActiveContribution;
};

export const ActiveContributionSchema = z.object({
  id: z.uuid(),
  points: z.number().int().min(0),
  sentAt: z.string(),
  withdrawable: z.boolean(),
});
export type ActiveContribution = z.infer<typeof ActiveContributionSchema>;

/** What withdrawing a contribution did: which one went, and the points that went with it. */
export interface BottlePhotoWithdrawal {
  id: string;
  points: number;
  /** My total afterwards, or null when it could not be read just now. */
  total: number | null;
}

/**
 * The retention report for raw photos (a dry run; nothing is removed by reading it). `configured`: the periods set
 * in the database, null = keep. `due`: what is past a configured period now. `preview`: what would be past the
 * periods asked about.
 */
const RetentionCountsSchema = z.object({
  rejected: z.number().int(),
  published: z.number().int(),
  photos: z.number().int(),
});
export const BottlePhotoRetentionReportSchema = z.object({
  configured: z.object({
    rejectedDays: z.number().int().nullable(),
    publishedDays: z.number().int().nullable(),
  }),
  due: RetentionCountsSchema,
  preview: RetentionCountsSchema,
});
export type BottlePhotoRetentionReport = z.infer<typeof BottlePhotoRetentionReportSchema>;

/** The one wine Home may invite the person to picture (see bottle_photo_invite). */
export interface BottlePhotoInvite {
  wineId: string;
  vintageId: string;
  producer: string;
  wineName: string;
  type: WineType;
  year: number | null;
}

/**
 * What to show for a wine. "ask": the 1–3 photo request; "again": the request after a rejection; "received": a quiet
 * thank-you (with the points earned, if any); "none": a picture exists. `reward` is the points to promise, only when the
 * ledger holds none for this person and wine (never another 10 to someone already rewarded). An unknown status (the
 * database step not taken yet) asks as before, without promising a number. `invite`: whether to ask unprompted (Home,
 * after adding bottles): only someone who has sent nothing for this wine and was never rewarded for it.
 */
export function contributionView(status: ContributionState | null): {
  show: "ask" | "again" | "received" | "none";
  reward: number | null;
  earned: number;
  invite: boolean;
} {
  if (!status) return { show: "ask", reward: null, earned: 0, invite: false };
  const reward = status.points > 0 ? null : BOTTLE_PHOTO_POINTS;
  switch (status.status) {
    case "published":
      return { show: "none", reward: null, earned: status.points, invite: false };
    case "submitted":
      return { show: "received", reward: null, earned: status.points, invite: false };
    case "rejected":
      return { show: "again", reward, earned: status.points, invite: false };
    default:
      return { show: "ask", reward, earned: status.points, invite: status.points === 0 };
  }
}

export const BottlePhotoDetailSchema = BottlePhotoRowSchema.extend({
  photoPath: z.string(),
  /** Every photo of the contribution, in the order sent (one for contributions from before Sprint R). */
  photos: z
    .object({
      position: z.number().int(),
      width: z.number().int(),
      height: z.number().int(),
      /** As the sender placed it; null or absent for a photo sent without roles (read the position instead). */
      role: z.enum(BOTTLE_PHOTO_ROLES).nullish(),
      /** How many photos of OTHER contributions have exactly these bytes (0 where the database cannot say). */
      duplicates: z.number().int().default(0),
      /** The earliest other contribution with these bytes, to look at. */
      duplicateOf: z.uuid().nullish(),
    })
    .array()
    .default([]),
  /** When the raw photos were removed by the retention purge (then `photos` is empty); absent or null: they are there. */
  photosPurgedAt: z.string().nullish(),
  related: z
    .object({ id: z.uuid(), status: z.enum(BOTTLE_PHOTO_STATUSES), createdAt: z.string() })
    .array(),
});
export type BottlePhotoDetail = z.infer<typeof BottlePhotoDetailSchema>;

export const WineVisualRowSchema = z.object({
  id: z.uuid(),
  producer: z.string(),
  name: z.string(),
  type: z.enum(WINE_TYPES),
  country: z.string().nullable(),
  status: z.enum(["canonical", "provisional"]),
  householdId: z.uuid().nullable(),
  household: z.string().nullable(),
  published: z.boolean(),
  drafts: z.number().int(),
  pending: z.number().int(),
  photos: z.number().int(),
});
export type WineVisualRow = z.infer<typeof WineVisualRowSchema>;

export const BottleArtAdminSchema = z.object({
  id: z.uuid(),
  width: z.number().int(),
  height: z.number().int(),
  contentType: z.enum(BOTTLE_ART_TYPES),
  note: z.string().nullable(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type BottleArtAdmin = z.infer<typeof BottleArtAdminSchema>;

export const WineVisualSchema = z.object({
  id: z.uuid(),
  producer: z.string(),
  name: z.string(),
  type: z.enum(WINE_TYPES),
  status: z.enum(["canonical", "provisional"]),
  country: z.string().nullable(),
  region: z.string().nullable(),
  appellation: z.string().nullable(),
  householdId: z.uuid().nullable(),
  household: z.string().nullable(),
  art: BottleArtAdminSchema.array(),
  photos: BottlePhotoRowSchema.array(),
  labelPhotos: z.number().int(),
});
export type WineVisual = z.infer<typeof WineVisualSchema>;

export const BottlePhotoReviewSchema = z.object({
  status: z.enum(BOTTLE_PHOTO_STATUSES),
  canonicalWineId: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  note: z.string().trim().max(500),
});
