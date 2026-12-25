import { AVATAR_EDGE, IMAGE_LIMITS } from "@cellr/domain";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import type { LocalPhoto } from "../api/scan";
import { PermissionDeniedError, type Camera, type PhotoSource } from "../scan/flow";
import type { PhotoFileRegistry } from "../scan/photo-files";

/**
 * THE CAMERA. `expo-image-picker` opens iOS's own camera (or the photo library) and hands back a file; nothing else
 * of the photo library is read. Chosen over `expo-camera` because this proof needs one still photo, not a live
 * viewfinder: the system camera brings focus, exposure and the permission prompt with it, and it works inside Expo
 * Go as it is (Expo Go carries both modules and their permission texts). `expo-camera` is the step for a framed,
 * guided scanner like the web's, or for reading text on the phone (T5's latency); not needed to prove the path.
 *
 * Then `expo-image-manipulator` makes what the web sends: a JPEG of at most IMAGE_LIMITS.photoEdge (1600) pixels on
 * its long side and a small copy of IMAGE_LIMITS.thumbEdge (480). A phone photo as it comes is 12 megapixels or more
 * and may be HEIC; the server takes JPEG only and at most 4 MB a request. The original is deleted at once; the two
 * copies are registered so that a wipe can delete them (photo-files.ts). When making a copy fails, every file made
 * so far is deleted before the error goes on; when a wipe started while the copies were being made, they are
 * deleted and nothing is handed over.
 *
 * `takeSquare` is for a profile photo: iOS's own "move and scale" step crops a square (it runs in the picker, so the
 * library still needs no permission), and what comes back is cropped to its middle in any case and made one JPEG of at
 * most AVATAR_EDGE (512) pixels. As for a label, the copy is drawn anew: no location and nothing else of the original's
 * metadata is in it.
 *
 * `textureCopy` is for the 3D cellar's label photo: a download made small and upright for the GPU, its file registered.
 *
 * The only file that imports either module (eslint.config.js), so every photo file passes the registry.
 */

const PHOTO_QUALITY = 0.8;
const THUMB_QUALITY = 0.7;
const SQUARE_QUALITY = 0.85;

/** The camera of the app: a label photo for the scanner and a wine, or a small square for a profile photo. */
export interface DeviceCamera extends Camera {
  takeSquare: Camera["take"];
}

async function jpegCopy(uri: string, width: number, height: number, edge: number, quality: number) {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > edge)
    context.resize(width >= height ? { width: edge } : { height: edge });
  const image = await context.renderAsync();
  return image.saveAsync({ format: SaveFormat.JPEG, compress: quality });
}

async function squareCopy(uri: string, width: number, height: number) {
  const side = Math.min(width, height);
  const context = ImageManipulator.manipulate(uri);
  if (width !== height)
    context.crop({
      originX: Math.floor((width - side) / 2),
      originY: Math.floor((height - side) / 2),
      width: side,
      height: side,
    });
  if (side > AVATAR_EDGE) context.resize({ width: AVATAR_EDGE, height: AVATAR_EDGE });
  const image = await context.renderAsync();
  return image.saveAsync({ format: SaveFormat.JPEG, compress: SQUARE_QUALITY });
}

/**
 * A picture already on the phone made into a texture's JPEG, for the 3D cellar's label (features/places/rack3d/
 * label-file.ts): decoded at most `edge` pixels on its long side (downsampled while it decodes, so the full-size
 * picture is never in memory), turned upright and written anew. The new file goes to `keep` (the registry) the
 * moment it exists. Throws when the picture cannot be read.
 */
export async function textureCopy(
  uri: string,
  edge: number,
  quality: number,
  keep: (uri: string) => void,
): Promise<{ uri: string; width: number; height: number }> {
  const context = ImageManipulator.manipulate(uri, { maxWidth: edge, maxHeight: edge });
  try {
    const image = await context.renderAsync();
    try {
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality });
      keep(saved.uri);
      return { uri: saved.uri, width: saved.width, height: saved.height };
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

/** Opens the camera or the library for one photo; null when the person cancels. */
async function pick(
  source: PhotoSource,
  more: Partial<ImagePicker.ImagePickerOptions> = {},
): Promise<ImagePicker.ImagePickerAsset | null> {
  // iOS's own picker runs outside the app and needs no permission to pick one photo.
  const permission =
    source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
  // Refused (now or before): said as such, so the screen can lead to Settings instead of seeming to do nothing.
  if (!permission.granted) throw new PermissionDeniedError(source);

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    allowsEditing: false,
    exif: false,
    base64: false,
    quality: 1, // compressed once, below
    ...more,
  };
  const picked =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  return picked.canceled ? null : (picked.assets[0] ?? null);
}

export function createCamera(registry: PhotoFileRegistry): DeviceCamera {
  /** The copies of one picked photo: every file registered, the original deleted, and nothing left when it fails. */
  async function copies(
    asset: ImagePicker.ImagePickerAsset,
    make: (keep: (uri: string) => void) => Promise<LocalPhoto>,
  ): Promise<LocalPhoto | null> {
    const wipes = registry.wipes();
    const made: string[] = [];
    const keep = (uri: string) => {
      registry.add(uri);
      made.push(uri);
    };
    keep(asset.uri);
    try {
      const photo = await make(keep);
      if (registry.wipes() !== wipes) {
        // Signed out while the copies were being made: they are nobody's.
        await registry.forget(made);
        return null;
      }
      await registry.forget([asset.uri]);
      return photo;
    } catch (error) {
      await registry.forget(made);
      throw error;
    }
  }

  return {
    async take(source) {
      const asset = await pick(source);
      if (!asset) return null;
      return copies(asset, async (keep) => {
        const photo = await jpegCopy(
          asset.uri,
          asset.width,
          asset.height,
          IMAGE_LIMITS.photoEdge,
          PHOTO_QUALITY,
        );
        keep(photo.uri);
        const thumb = await jpegCopy(
          photo.uri,
          photo.width,
          photo.height,
          IMAGE_LIMITS.thumbEdge,
          THUMB_QUALITY,
        );
        keep(thumb.uri);
        return { uri: photo.uri, width: photo.width, height: photo.height, thumbUri: thumb.uri };
      });
    },
    async takeSquare(source) {
      const asset = await pick(source, {
        allowsEditing: true,
        cameraType: ImagePicker.CameraType.front,
      });
      if (!asset) return null;
      return copies(asset, async (keep) => {
        const photo = await squareCopy(asset.uri, asset.width, asset.height);
        keep(photo.uri);
        return { uri: photo.uri, width: photo.width, height: photo.height, thumbUri: null };
      });
    },
  };
}
