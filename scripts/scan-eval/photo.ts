import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { IMAGE_LIMITS } from "@cellr/domain";

/** What the phone does before sending: upright, longest side 1600 px, on white, JPEG at 85%. */
export async function preparePhoto(file: string): Promise<Uint8Array> {
  const bytes = await sharp(await readFile(file))
    .rotate()
    .resize({
      width: IMAGE_LIMITS.photoEdge,
      height: IMAGE_LIMITS.photoEdge,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return new Uint8Array(bytes);
}
