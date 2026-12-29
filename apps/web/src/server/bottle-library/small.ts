import "server-only";
import { BOTTLE_ART_LIMITS, BOTTLE_ART_SMALL, cleanBottleArt } from "@cellr/domain";
import { logError } from "@/server/log";

/** What is tried in turn until it is small enough: a finished bottle on nothing nearly always is at once. */
const TRIES = [
  { edge: BOTTLE_ART_SMALL.edge, quality: 82 },
  { edge: BOTTLE_ART_SMALL.edge, quality: 65 },
  { edge: BOTTLE_ART_SMALL.edge, quality: 50 },
  { edge: 480, quality: 50 },
] as const;

/**
 * The small version of a finished bottle picture (WebP, transparency kept, never enlarged), or null when it cannot be
 * made: the picture itself is then shown, so nothing waits for this. The picture's own size and measurements are read
 * from its header and checked before sharp opens it, and sharp refuses more pixels than those limits allow.
 *
 * sharp is loaded here only, and this file only by the two admin routes that use it: no other function carries it.
 */
export async function makeSmallBottleArt(input: Uint8Array): Promise<Uint8Array | null> {
  const clean = cleanBottleArt(input);
  if (!clean.ok) return null;
  try {
    const { default: sharp } = await import("sharp");
    for (const { edge, quality } of TRIES) {
      const small = await sharp(clean.bytes, {
        limitInputPixels: BOTTLE_ART_LIMITS.maxEdge ** 2,
        failOn: "error",
      })
        .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
        .webp({ quality, alphaQuality: 90 })
        .toBuffer();
      if (small.byteLength <= BOTTLE_ART_SMALL.bytes) return new Uint8Array(small);
    }
    return null;
  } catch (error) {
    logError("bottle_art_small_failed", error);
    return null;
  }
}
