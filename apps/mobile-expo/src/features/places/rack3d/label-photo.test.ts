import { rack3d } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { jpegSize, labelFit, labelKey, labelSource, MAX_LABEL_SIDE } from "./label-photo";

const BASE = "http://192.168.1.20:3000";
const A = { value: "access-1", person: "user-a" };
const photo = { id: "0f9a-11", blurColor: null, width: 1200, height: 1600 };

/** The first bytes of a JPEG: a JFIF header, then a frame of this kind, size, precision and colour. */
function jpeg(frame: number, width: number, height: number, precision = 8, components = 3) {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const sof = [
    0xff,
    frame,
    0x00,
    8 + components * 3,
    precision,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    components,
    ...Array.from({ length: components * 3 }, () => 0),
  ];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0xff, 0xda, 0x00, 0x02]);
}

describe("the real label's picture", () => {
  it("is the straightened label when there is one, else the photo, with the token in the header only", () => {
    const flat = labelSource({ ...photo, texture: true }, BASE, A)!;
    expect(flat.uri).toBe(`${BASE}/api/v1/images/0f9a-11?size=texture`);
    expect(flat.textured).toBe(true);
    expect(flat.headers.authorization).toBe("Bearer access-1");
    expect(flat.uri).not.toContain("access-1");
    const plain = labelSource(photo, BASE, A)!;
    expect(plain.uri).toBe(`${BASE}/api/v1/images/0f9a-11?size=photo`);
    expect(plain.textured).toBe(false);
  });

  it("is a file named by the picture alone, nothing that could reach outside its folder", () => {
    expect(labelSource({ ...photo, id: "../../x/y" }, BASE, A)!.name).toBe("xy-photo");
  });

  it("is known by the bottle, the picture and which picture: a new or straightened photo is another label", () => {
    expect(labelKey("b1", photo)).toBe("b1|0f9a-11|photo");
    expect(labelKey("b1", { ...photo, texture: true })).toBe("b1|0f9a-11|texture");
    // straightened again: the same id, another revision, another label (an older server sends none)
    expect(labelKey("b1", { ...photo, texture: true, textureRev: "0a1b2c3d" })).toBe(
      "b1|0f9a-11|texture@0a1b2c3d",
    );
    expect(labelKey("b1", { ...photo, texture: true, textureRev: "0a1b2c3d" })).not.toBe(
      labelKey("b1", { ...photo, texture: true, textureRev: "99999999" }),
    );
    // a revision without a straightened picture does not count
    expect(labelKey("b1", { ...photo, texture: false, textureRev: "0a1b2c3d" })).toBe(
      "b1|0f9a-11|photo",
    );
    expect(labelKey("b1", { ...photo, id: "new" })).not.toBe(labelKey("b1", photo));
    expect(labelKey("b2", photo)).not.toBe(labelKey("b1", photo));
    expect(labelKey("b1", null)).toBeNull();
  });

  it("is not fetched without a photo or without a token", () => {
    expect(labelSource(null, BASE, A)).toBeNull();
    expect(labelSource(photo, BASE, null)).toBeNull();
  });
});

describe("a JPEG expo-gl can read", () => {
  it("gives its size, baseline or progressive, grey or colour", () => {
    expect(jpegSize(jpeg(0xc0, 1200, 900))).toEqual({ width: 1200, height: 900 });
    expect(jpegSize(jpeg(0xc2, 640, 760))).toEqual({ width: 640, height: 760 });
    expect(jpegSize(jpeg(0xc1, 300, 200, 8, 1))).toEqual({ width: 300, height: 200 });
  });

  it("skips fill bytes before a marker", () => {
    const bytes = jpeg(0xc0, 10, 20);
    const filled = new Uint8Array([...bytes.slice(0, 20), 0xff, ...bytes.slice(20)]);
    expect(jpegSize(filled)).toEqual({ width: 10, height: 20 });
  });

  it("refuses what its decoder cannot read: arithmetic, lossless, 12 bits, four colours", () => {
    expect(jpegSize(jpeg(0xc9, 100, 100))).toBeNull();
    expect(jpegSize(jpeg(0xc3, 100, 100))).toBeNull();
    expect(jpegSize(jpeg(0xc0, 100, 100, 12))).toBeNull();
    expect(jpegSize(jpeg(0xc0, 100, 100, 8, 4))).toBeNull();
  });

  it("refuses what is not a JPEG, a cut-off one, and one too large for a texture", () => {
    expect(jpegSize(new TextEncoder().encode('{"error":"NOT_FOUND"}'))).toBeNull();
    expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(jpegSize(jpeg(0xc0, 100, 100).slice(0, 24))).toBeNull();
    expect(jpegSize(jpeg(0xc0, MAX_LABEL_SIDE + 1, 100))).toBeNull();
    expect(jpegSize(jpeg(0xc0, 0, 100))).toBeNull();
  });

  it("refuses one whose picture begins before its size is given", () => {
    expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x00, 0x00]))).toBeNull();
  });
});

describe("how the label is worn", () => {
  it("a straightened label whole, in its own proportions, the right way up", () => {
    const fit = labelFit({ width: 900, height: 600, textured: true });
    expect(fit.aspect).toBeCloseTo(1.5);
    expect(fit).toMatchObject({ repeat: [1, -1], offset: [0, 1] });
  });

  it("a straightened label of an odd shape whole too, squeezed into the most a label can be, as on the website", () => {
    for (const [width, height] of [
      [100, 1000],
      [1000, 100],
    ] as const) {
      const fit = labelFit({ width, height, textured: true });
      expect(fit).toMatchObject({ repeat: [1, -1], offset: [0, 1] });
    }
    expect(labelFit({ width: 100, height: 1000, textured: true }).aspect).toBe(0.45);
    expect(labelFit({ width: 1000, height: 100, textured: true }).aspect).toBe(2.4);
  });

  it("a photo by its middle, in the drawn label's shape, the right way up", () => {
    const fit = labelFit({ width: 1200, height: 1600, textured: false });
    expect(fit.aspect).toBe(rack3d.LABEL_ASPECT);
    // taller than the label: its top and foot are cropped
    expect(fit.repeat[0]).toBe(1);
    expect(fit.repeat[1]).toBeLessThan(0);
    expect(fit.offset[1] + fit.repeat[1]).toBeGreaterThan(0);
    expect(fit.offset[1]).toBeLessThan(1);
  });
});
