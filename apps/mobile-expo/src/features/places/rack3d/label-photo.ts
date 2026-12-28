import { clampLabelAspect, rack3d, type ImageRef } from "@cellr/domain";
import { pictureHeaders, type PictureToken } from "../../cellar/image-source";

/**
 * THE REAL LABEL ON THE BOTTLE ON DISPLAY, as the website's (three/label-texture.ts): the household's own photo of the
 * label, straightened to just the label when there is such a picture (`image.texture`), and then worn whole in its
 * own proportions; otherwise the middle of the photo, in the drawn label's shape. Fetched like every picture, with the
 * token in the request's header (image-source.ts).
 *
 * expo-gl reads a picture for a texture from a file, and decodes it itself (stb_image), without saying when it
 * cannot: a picture it cannot read leaves the texture empty. So the download is first decoded, turned upright and made
 * smaller by expo-image-manipulator, which does say so (label-file.ts); only its JPEG, of a size expo-gl reads, is
 * handed on, and the texture is checked once it is on the GPU (three-scene.ts). Anything else keeps the drawn label.
 */

/** The longest side of a label's texture: sharp on a phone's screen, and at most about 5.6 MB on the GPU. */
export const LABEL_EDGE = 1024;

/**
 * Which label a bottle wears: the bottle, its picture and which of its pictures, and for a straightened one which
 * straightening (`textureRev`). A new photo, a removed one, a straightened one or one straightened again is another
 * key, so the old texture and an old download are never taken for it. (A photo itself never changes under its id.)
 */
export function labelKey(bottleId: string, image: ImageRef | null): string | null {
  if (!image) return null;
  const which =
    image.texture === true ? `texture${image.textureRev ? `@${image.textureRev}` : ""}` : "photo";
  return `${bottleId}|${image.id}|${which}`;
}

export interface LabelSource {
  uri: string;
  headers: Record<string, string>;
  /** The straightened picture of just the label: worn whole. */
  textured: boolean;
  /** The start of its file's name: the picture's id and which picture it is (label-file.ts makes it unique). */
  name: string;
}

export function labelSource(
  image: ImageRef | null,
  base: string,
  token: PictureToken | null,
): LabelSource | null {
  // without a connection the cellar draws its own label: the large picture is not kept on the phone
  if (!image || !token || token.saved) return null;
  const textured = image.texture === true;
  const size = textured ? "texture" : "photo";
  return {
    uri: `${base}/api/v1/images/${encodeURIComponent(image.id)}?size=${size}`,
    headers: pictureHeaders(token),
    textured,
    name: `${image.id.replace(/[^0-9a-zA-Z-]/g, "")}-${size}`,
  };
}

/** The label each bottle of a place wears now, by bottle: the bottles with a photo (three-scene.ts, setLabels). */
export function wornLabels(
  bottles: readonly { bottleId: string; image: ImageRef | null }[],
): Map<string, string> {
  const worn = new Map<string, string>();
  for (const b of bottles) {
    const key = labelKey(b.bottleId, b.image);
    if (key) worn.set(b.bottleId, key);
  }
  return worn;
}

/** Larger than this on a side, a picture is not made into a texture (a phone's limit is at least 4096). */
export const MAX_LABEL_SIDE = 4096;

/**
 * The width and height of a JPEG that expo-gl's decoder can read (8 bits, baseline or progressive, grey or colour),
 * from the file's first bytes; null for anything else (another kind of file, an error page, an unusual JPEG).
 */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    let marker = bytes[i + 1]!;
    // fill bytes before a marker
    while (marker === 0xff && i + 2 < bytes.length) {
      i += 1;
      marker = bytes[i + 1]!;
    }
    // markers without a length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // the picture began (or ended) before its size was given
    const length = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (length < 2) return null;
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      // only baseline (C0), extended (C1) and progressive (C2) Huffman frames
      if (marker > 0xc2 || i + 9 >= bytes.length) return null;
      const precision = bytes[i + 4];
      const height = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      const width = (bytes[i + 7]! << 8) | bytes[i + 8]!;
      const components = bytes[i + 9];
      if (precision !== 8 || (components !== 1 && components !== 3)) return null;
      if (width < 1 || height < 1 || width > MAX_LABEL_SIDE || height > MAX_LABEL_SIDE) return null;
      return { width, height };
    }
    i += 2 + length;
  }
  return null;
}

/** A label photo ready for the GPU: its file and size. */
export interface LabelPhoto {
  uri: string;
  width: number;
  height: number;
  textured: boolean;
}

/**
 * How the picture sits on the bottle: the label's proportions, and the part of the picture that shows as a texture's
 * repeat and offset. The straightened label is worn whole, as the website draws it (three/label-texture.ts): in its
 * own proportions, or squeezed into the most a label can be when it is an odd shape, never cut. A photo shows its
 * middle, in the drawn label's shape. The file goes to the GPU as it is, its first row first, so the picture is
 * turned the right way up here.
 */
export function labelFit(photo: { width: number; height: number; textured: boolean }): {
  aspect: number;
  repeat: [number, number];
  offset: [number, number];
} {
  if (photo.textured)
    return { aspect: clampLabelAspect(photo.width, photo.height), repeat: [1, -1], offset: [0, 1] };
  const own = photo.width / Math.max(1, photo.height);
  return { aspect: rack3d.LABEL_ASPECT, ...rack3d.coverCrop(own, rack3d.LABEL_ASPECT, true) };
}
