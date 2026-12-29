import sharp from "sharp";
import { BOTTLE_ART_LIMITS, BOTTLE_ART_SMALL } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { makeSmallBottleArt } from "./small";

vi.mock("@/server/log", () => ({ logError: vi.fn() }));

/** A bottle on nothing: a filled shape in the middle, transparent around it. */
const bottle = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      {
        input: Buffer.from(
          `<svg width="${width}" height="${height}"><rect x="25%" y="10%" width="50%" height="85%" rx="20" fill="#3b0d18"/></svg>`,
        ),
      },
    ])
    .png()
    .toBuffer();
/** The hardest there is to make small: every pixel another colour. */
const noise = (edge: number) => {
  const raw = Buffer.alloc(edge * edge * 3);
  let seed = 7;
  for (let i = 0; i < raw.length; i += 1) raw[i] = (seed = (seed * 48271) % 2147483647) & 255;
  return sharp(raw, { raw: { width: edge, height: edge, channels: 3 } })
    .jpeg({ quality: 80 })
    .toBuffer();
};

describe("the small version of a bottle picture", () => {
  it("is WebP, 640 px on its longest side, in the same shape, and still transparent around the bottle", async () => {
    const small = (await makeSmallBottleArt(await bottle(800, 2400)))!;
    const { format, width, height, hasAlpha } = await sharp(small).metadata();
    expect({ format, width, height, hasAlpha }).toEqual({
      format: "webp",
      width: 213,
      height: BOTTLE_ART_SMALL.edge,
      hasAlpha: true,
    });
    const { data, info } = await sharp(small).raw().toBuffer({ resolveWithObject: true });
    const alpha = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
    expect(alpha(2, 2)).toBe(0);
    expect(alpha(106, 320)).toBe(255);
    expect(small.byteLength).toBeLessThan(20 * 1024);
  });

  it("is never larger than the picture itself", async () => {
    const small = (await makeSmallBottleArt(await bottle(200, 500)))!;
    expect(await sharp(small).metadata()).toMatchObject({ width: 200, height: 500 });
  });

  it("stays under its limit, or is not made", async () => {
    const small = await makeSmallBottleArt(await noise(1200));
    expect(small === null || small.byteLength <= BOTTLE_ART_SMALL.bytes).toBe(true);
  });

  it("is not made of what is no picture, broken, or larger than a bottle picture may be", async () => {
    expect(await makeSmallBottleArt(new TextEncoder().encode("<svg/>"))).toBeNull();
    const whole = await bottle(400, 1200);
    expect(await makeSmallBottleArt(whole.subarray(0, whole.length / 2))).toBeNull();
    // its header says more pixels than allowed: refused before sharp opens it
    const wide = new Uint8Array(whole);
    new DataView(wide.buffer).setUint32(16, BOTTLE_ART_LIMITS.maxEdge + 1);
    expect(await makeSmallBottleArt(wide)).toBeNull();
  });
});
