import { describe, expect, it } from "vitest";
import { BOTTLE_PHOTO_LIMITS, IMAGE_LIMITS } from "@cellr/domain";
import {
  assessPhoto,
  edgeContact,
  exposure,
  inspectPhoto,
  luminance,
  mainIssue,
  preparedSize,
  QUALITY,
  QUALITY_ISSUES,
  reducedSize,
  sharpness,
  tooSmallToSend,
  type Pixels,
} from "./photo-quality";

/**
 * Synthetic pictures only: a "bottle" is a dark upright rectangle with a pale label on a plain wall. They show that
 * each check reacts to what it is meant to and stays silent otherwise; they say nothing about real photos.
 */
const W = 192;
const H = 256;
const PHONE = { width: 3024, height: 4032 };

type Grey = (x: number, y: number) => number;

function picture(shade: Grey, width = W, height = H): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const v = shade(x, y);
      const p = (y * width + x) * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  return { data, width, height };
}

/** A box blur of the given radius, as a (crude) stand-in for a shaken or unfocused photo. */
function blurred(source: Pixels, radius: number): Pixels {
  const grey = luminance(source);
  const { width, height } = source;
  const pass = (input: Float32Array, dx: number, dy: number) => {
    const out = new Float32Array(input.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = x + k * dx;
          const yy = y + k * dy;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          sum += input[yy * width + xx]!;
          n += 1;
        }
        out[y * width + x] = sum / n;
      }
    return out;
  };
  const soft = pass(pass(grey, 1, 0), 0, 1);
  return picture((x, y) => soft[y * width + x]!, width, height);
}

/** A deterministic "random" value in [0, 1) per pixel (no Math.random: the tests must not flicker). */
const noise = (x: number, y: number) => {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** A bottle from `top` to `bottom` (shares of the height), centred, a third of the width, with a label. */
const bottle =
  (top: number, bottom: number, wall = 200, glass = 40): Grey =>
  (x, y) => {
    const inside = x >= W * 0.34 && x < W * 0.66 && y >= H * top && y < H * bottom;
    if (!inside) return wall;
    const label = y >= H * 0.5 && y < H * 0.72 && x >= W * 0.38 && x < W * 0.62;
    if (!label) return glass;
    // "print" on the label: fine dark lines
    return y % 6 < 2 && x % 5 < 3 ? 60 : 225;
  };

const whole = picture(bottle(0.1, 0.9));
const assess = (frame: Pixels, source = PHONE, detail?: Pixels) =>
  assessPhoto({ frame, source, detail });

describe("a good photo", () => {
  it("gets no advice", () => {
    const quality = assess(whole);
    expect(quality.issues).toEqual([]);
    expect(mainIssue(quality)).toBeNull();
  });

  it("gets none on a dark wall either (a dark bottle against a dark background is not a dark photo)", () => {
    // the label and a lit wall keep parts of the frame bright
    expect(assess(picture(bottle(0.1, 0.9, 120, 25))).issues).toEqual([]);
  });

  it("gets none for a white wall with a centred bottle: a pale background is not a blown-out photo", () => {
    expect(assess(picture(bottle(0.1, 0.9, 252, 40))).issues).not.toContain("bright");
  });
});

describe("luminance", () => {
  it("weighs green most and blue least, and ignores transparency", () => {
    const px = (r: number, g: number, b: number): Pixels => ({
      data: [r, g, b, 0],
      width: 1,
      height: 1,
    });
    expect(luminance(px(255, 255, 255))[0]).toBeCloseTo(255, 3);
    expect(luminance(px(0, 0, 0))[0]).toBe(0);
    expect(luminance(px(0, 255, 0))[0]!).toBeGreaterThan(luminance(px(255, 0, 0))[0]!);
    expect(luminance(px(255, 0, 0))[0]!).toBeGreaterThan(luminance(px(0, 0, 255))[0]!);
  });

  it("takes plain arrays as well as canvas data", () => {
    expect(luminance({ data: [10, 10, 10, 255, 20, 20, 20, 255], width: 2, height: 1 })).toEqual(
      new Float32Array([10, 20]),
    );
  });
});

describe("exposure", () => {
  it("calls a photo with nothing bright in it dark", () => {
    // the same good photo at a fifth of the light
    const dim = picture((x, y) => bottle(0.1, 0.9)(x, y) * 0.2);
    expect(assess(dim).issues).toEqual(["dark"]);
    expect(mainIssue(assess(dim))).toBe("dark");
  });

  it("does not call a low-key photo with bright parts dark", () => {
    // mostly dark, but a tenth of the frame and more is properly lit
    const lowKey = picture((x, y) => (y < H * 0.2 ? 210 : 30 + noise(x, y) * 10));
    const light = exposure(luminance(lowKey), W, H);
    expect(light.mean).toBeLessThan(QUALITY.darkMean + 30);
    expect(light.p90).toBeGreaterThanOrEqual(QUALITY.darkP90);
    expect(assess(lowKey).issues).not.toContain("dark");
  });

  it("calls a photo whose middle is burnt out bright", () => {
    const flash = picture((x, y) => {
      const centre = Math.hypot((x - W / 2) / W, (y - H / 2) / H);
      return centre < 0.3 ? 255 : bottle(0.1, 0.9)(x, y);
    });
    const light = exposure(luminance(flash), W, H);
    expect(light.centreClipped).toBeGreaterThanOrEqual(QUALITY.centreClipped);
    expect(assess(flash).issues).toContain("bright");
  });

  it("calls an all-pale photo bright", () => {
    expect(assess(picture((x, y) => 240 + noise(x, y) * 8)).issues).toContain("bright");
  });

  it("never says dark and bright together", () => {
    for (const level of [0, 20, 49, 51, 128, 237, 239, 255]) {
      const { issues } = assess(picture(() => level));
      expect(issues.includes("dark") && issues.includes("bright")).toBe(false);
    }
    expect(assess(picture(() => 0)).issues).toEqual(["dark"]);
    expect(assess(picture(() => 255)).issues).toEqual(["bright"]);
  });

  it("reports the level nine in ten pixels stay under", () => {
    const steps = picture((x) => (x < W * 0.95 ? 100 : 250));
    expect(exposure(luminance(steps), W, H).p90).toBe(100);
    const more = picture((x) => (x < W * 0.8 ? 100 : 250));
    expect(exposure(luminance(more), W, H).p90).toBe(250);
  });
});

describe("sharpness", () => {
  it("is far lower for a blurred picture than for the sharp one, at about the same contrast", () => {
    const sharp = sharpness(luminance(whole), W, H);
    const soft = blurred(whole, 4);
    const softened = sharpness(luminance(soft), W, H);
    expect(softened.laplacianVariance).toBeLessThan(sharp.laplacianVariance / 20);
    expect(softened.contrast).toBeGreaterThan(sharp.contrast * 0.6);
  });

  it("advises on a clearly blurred photo, and not on the sharp one", () => {
    expect(assess(whole).issues).not.toContain("blurry");
    const soft = blurred(whole, 5);
    expect(assess(soft).issues).toEqual(["blurry"]);
  });

  it("does not advise on a barely softened photo (it cannot see mild blur, and says nothing)", () => {
    expect(assess(blurred(whole, 1)).issues).not.toContain("blurry");
  });

  it("judges the detail picture when there is one", () => {
    const soft = blurred(whole, 5);
    expect(assess(whole, PHONE, soft).issues).toEqual(["blurry"]);
    expect(assess(soft, PHONE, whole).issues).toEqual([]);
  });

  it("says nothing about a flat picture: there is nothing to measure", () => {
    const flat = picture(() => 128);
    const measured = sharpness(luminance(flat), W, H);
    expect(measured.laplacianVariance).toBe(0);
    expect(measured.contrast).toBe(0);
    expect(assess(flat).issues).toEqual([]);
    // a smooth, faint gradient: still too little contrast to judge
    expect(assess(picture((x) => 120 + (x / W) * 20)).issues).not.toContain("blurry");
  });

  it("says nothing about the sharpness of a dark photo (only that it is dark)", () => {
    const dimSoft = blurred(
      picture((x, y) => bottle(0.1, 0.9)(x, y) * 0.2),
      5,
    );
    expect(assess(dimSoft).issues).toEqual(["dark"]);
  });

  it("does not call a noisy, grainy photo blurry", () => {
    const grainy = picture((x, y) => bottle(0.1, 0.9)(x, y) * 0.8 + noise(x, y) * 40);
    expect(assess(grainy).issues).not.toContain("blurry");
  });

  it("survives pictures too small for a Laplacian", () => {
    expect(sharpness(new Float32Array([1, 2, 3, 4]), 2, 2)).toEqual({
      laplacianVariance: 0,
      contrast: 1.25,
    });
  });
});

describe("the whole bottle", () => {
  it("notices a bottle running out of the top of the frame", () => {
    const cut = picture(bottle(0, 0.85));
    expect(edgeContact(luminance(cut), W, H)).toEqual({ top: true, bottom: false });
    expect(assess(cut).issues).toEqual(["cutTop"]);
  });

  it("notices a bottle running out of the bottom of the frame", () => {
    const cut = picture(bottle(0.15, 1));
    expect(edgeContact(luminance(cut), W, H)).toEqual({ top: false, bottom: true });
    expect(assess(cut).issues).toEqual(["cutBottom"]);
  });

  it("notices both, top first", () => {
    const cut = picture(bottle(0, 1));
    expect(assess(cut).issues).toEqual(["cutTop", "cutBottom"]);
    expect(mainIssue(assess(cut))).toBe("cutTop");
  });

  it("notices a light bottle on a dark wall just the same", () => {
    expect(assess(picture(bottle(0, 0.85, 60, 190))).issues).toContain("cutTop");
  });

  it("leaves a bottle with room around it alone, however little", () => {
    expect(assess(picture(bottle(0.06, 0.94))).issues).toEqual([]);
  });

  it("says nothing when the background is busy (it cannot tell, so it stays silent)", () => {
    const busy = picture((x, y) => {
      const b = bottle(0, 1)(x, y);
      return b === 200 ? 60 + noise(x, y) * 180 : b;
    });
    expect(edgeContact(luminance(busy), W, H)).toEqual({ top: false, bottom: false });
  });

  it("says nothing when the two ends of the edge differ (a wall and a doorway, say)", () => {
    const uneven = picture((x, y) => {
      const b = bottle(0, 1)(x, y);
      return b === 200 ? (x < W / 2 ? 220 : 120) : b;
    });
    expect(edgeContact(luminance(uneven), W, H)).toEqual({ top: false, bottom: false });
  });

  it("says nothing when the bottle is about as light as the wall", () => {
    expect(assess(picture(bottle(0, 1, 200, 175))).issues).not.toContain("cutTop");
  });

  it("is not triggered by a table: an edge that is the same all the way across", () => {
    const onTable = picture((x, y) => (y > H * 0.9 ? 90 : bottle(0.1, 0.9)(x, y)));
    expect(assess(onTable).issues).toEqual([]);
  });

  it("gives no verdict on pictures too small to have an edge band", () => {
    expect(edgeContact(new Float32Array(9 * 9), 9, 9)).toEqual({ top: false, bottom: false });
    expect(edgeContact(new Float32Array(40 * 6), 40, 6)).toEqual({ top: false, bottom: false });
  });
});

describe("shape and size", () => {
  it("advises holding the phone upright for a landscape photo, not for a square one", () => {
    expect(assess(whole, { width: 4032, height: 3024 }).issues).toEqual(["landscape"]);
    expect(assess(whole, { width: 3000, height: 3000 }).issues).toEqual([]);
    expect(assess(whole, { width: 3200, height: 3000 }).issues).toEqual([]);
  });

  it("says a photo the server would refuse is too small, and not one just big enough", () => {
    const min = BOTTLE_PHOTO_LIMITS.minEdge;
    expect(assess(whole, { width: min - 1, height: 900 }).issues).toEqual(["small"]);
    expect(assess(whole, { width: min, height: 900 }).issues).toEqual([]);
    expect(assess(whole, { width: 900, height: min - 1 }).issues).toEqual(["small", "landscape"]);
  });

  it("judges the size the photo has when it is sent: reduced to the upload limit, never enlarged", () => {
    expect(IMAGE_LIMITS.photoEdge).toBe(1600);
    expect(preparedSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(preparedSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(preparedSize(900, 1600)).toEqual({ width: 900, height: 1600 });
    expect(preparedSize(300, 500)).toEqual({ width: 300, height: 500 });
  });

  it("never calls a phone camera's photo too small, at any usual shape or resolution", () => {
    const cameras: [number, number][] = [
      [3024, 4032], // 12 MP, 4:3
      [4284, 5712], // 24 MP
      [6000, 8000], // 48 MP
      [9000, 12000], // 108 MP
      [2268, 4032], // 16:9
      [1816, 4032], // 20:9
      [1728, 4032], // 21:9
      [3000, 3000], // square
      [1080, 1920], // a video still
      [720, 1280], // an old phone
      [480, 640], // VGA, the smallest camera there ever was
    ];
    for (const [w, h] of cameras) {
      expect(tooSmallToSend({ width: w, height: h })).toBe(false);
      expect(tooSmallToSend({ width: h, height: w })).toBe(false);
    }
  });

  it("calls a small picture too small, exactly at the server's limit", () => {
    const min = BOTTLE_PHOTO_LIMITS.minEdge;
    expect(tooSmallToSend({ width: min, height: min })).toBe(false);
    expect(tooSmallToSend({ width: min - 1, height: 2000 })).toBe(true);
    expect(tooSmallToSend({ width: 2000, height: min - 1 })).toBe(true);
    expect(tooSmallToSend({ width: 150, height: 200 })).toBe(true);
    expect(tooSmallToSend({ width: 0, height: 0 })).toBe(true);
  });

  it("calls a picture too small when reducing its long side leaves the short side too narrow", () => {
    // 4 to 1 is the last shape that fits: 1600 × 400
    expect(tooSmallToSend({ width: 1000, height: 4000 })).toBe(false);
    expect(tooSmallToSend({ width: 996, height: 4000 })).toBe(true);
    // a panorama: plenty of pixels, but 1600 × 200 once sent
    expect(tooSmallToSend({ width: 8000, height: 1000 })).toBe(true);
    expect(assess(whole, { width: 500, height: 4000 }).issues).toEqual(["small"]);
  });

  it("orders several issues by what matters most", () => {
    const bad = blurred(picture(bottle(0, 1)), 5);
    const { issues } = assess(bad, { width: 800, height: 300 });
    expect(issues).toEqual(["small", "landscape", "cutTop", "cutBottom", "blurry"]);
    expect(
      [...issues].sort((a, b) => QUALITY_ISSUES.indexOf(a) - QUALITY_ISSUES.indexOf(b)),
    ).toEqual(issues);
  });

  it("reduces to at most 256 px on the longest side and never enlarges", () => {
    expect(reducedSize(3024, 4032)).toEqual({ width: 192, height: 256 });
    expect(reducedSize(4032, 3024)).toEqual({ width: 256, height: 192 });
    expect(reducedSize(100, 80)).toEqual({ width: 100, height: 80 });
    expect(reducedSize(8000, 2)).toEqual({ width: 256, height: 1 });
    expect(reducedSize(0, 0)).toEqual({ width: 1, height: 1 });
    const { width, height } = reducedSize(5000, 7000);
    expect(width * height).toBeLessThanOrEqual(QUALITY.edge * QUALITY.edge);
  });
});

describe("where there is no canvas", () => {
  it("gives no advice and does not throw (the server, a test, a browser without one)", async () => {
    await expect(inspectPhoto(new Blob([new Uint8Array([1, 2, 3])]))).resolves.toBeNull();
  });

  it("has no advice for a missing result", () => {
    expect(mainIssue(null)).toBeNull();
    expect(mainIssue(undefined)).toBeNull();
  });
});
