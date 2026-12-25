import { AVATAR_EDGE, IMAGE_LIMITS } from "@cellr/domain";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import type { LocalPhoto } from "../api/scan";
import {
  PermissionDeniedError,
  type Camera,
  type PhotoSource,
  type TakenFile,
  type Viewfinder,
} from "../scan/flow";
import type { PhotoFileRegistry } from "../scan/photo-files";

/**
 * THE CAMERA. A photo comes from one of three places: the scanner's own viewfinder (`expo-camera`, whose view is
 * device/live-camera.tsx), iOS's own camera, or the photo library (both `expo-image-picker`; nothing else of the
 * library is read). The scanner uses its viewfinder and falls back to iOS's camera when that cannot start; the profile
 * photo and the photo of a wine use iOS's camera. From here on a photo is the same whatever it came from.
 *
 * Then `expo-image-manipulator` makes what the web sends: a JPEG of at most IMAGE_LIMITS.photoEdge (1600) pixels on
 * its long side and a small copy of IMAGE_LIMITS.thumbEdge (480). A phone photo as it comes is 12 megapixels or more
 * and may be HEIC; the server takes JPEG only and at most 4 MB a request. The original is deleted at once; the two
 * copies are registered so that a wipe can delete them (photo-files.ts). When making a copy fails, every file made
 * so far is deleted before the error goes on; when a wipe started while the copies were being made, they are
 * deleted and nothing is handed over. Copies are made one photo at a time: with several taken in a row the originals
 * wait as files, so no more than one full photo is ever in memory, and they come out in the order they were taken.
 *
 * `takeSquare` is for a profile photo: iOS's own "move and scale" step crops a square (it runs in the picker, so the
 * library still needs no permission), and what comes back is cropped to its middle in any case and made one JPEG of at
 * most AVATAR_EDGE (512) pixels. As for a label, the copy is drawn anew: no location and nothing else of the original's
 * metadata is in it.
 *
 * `textureCopy` is for the 3D cellar's label photo: a download made small and upright for the GPU, its file registered.
 *
 * The only file that imports either of those modules (eslint.config.js), so every photo file passes the registry. The
 * permission is iOS's one permission for the camera, asked here for both ways of using it; the microphone never is.
 */

const PHOTO_QUALITY = 0.8;
const THUMB_QUALITY = 0.7;
const SQUARE_QUALITY = 0.85;
/**
 * How long the copies of one photo may take, in seconds that the app runs: a phone needs one or two. Then the photo has
 * failed, so that nothing waits for it for ever.
 */
export const COPY_SECONDS = 15;

/**
 * `work`, or a failure once it took that long. Counted second by second: iOS stops the app's timers and the work alike
 * while the app is away, and that time is not held against a photo.
 */
function inTime<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let left = COPY_SECONDS;
    let timer: ReturnType<typeof setTimeout>;
    const second = () => {
      if (left === 0) return reject(new Error("The photo's copies took too long."));
      left -= 1;
      timer = setTimeout(second, 1_000);
    };
    second();
    void work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** The camera of the app: a label photo for the scanner and a wine, or a small square for a profile photo. */
export interface DeviceCamera extends Camera {
  takeSquare(source: PhotoSource): Promise<LocalPhoto | null>;
  /**
   * Whether the camera may be used. With `ask` iOS asks the person, once in the life of the app on this iPhone; after
   * a refusal only Settings can change it, and nothing is asked again.
   */
  allowed(ask: boolean): Promise<boolean>;
  /** Deletes a viewfinder's file that came too late to be used. Never throws. */
  discard(file: TakenFile): Promise<void>;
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

const allowed = async (ask: boolean): Promise<boolean> =>
  (ask
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.getCameraPermissionsAsync()
  ).granted;

/** Opens the camera or the library for one photo; null when the person cancels. */
async function pick(
  source: PhotoSource,
  more: Partial<ImagePicker.ImagePickerOptions> = {},
): Promise<ImagePicker.ImagePickerAsset | null> {
  // iOS's own picker runs outside the app and needs no permission to pick one photo.
  // Refused (now or before): said as such, so the screen can lead to Settings instead of seeming to do nothing.
  if (source === "camera" && !(await allowed(true))) throw new PermissionDeniedError(source);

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
  /**
   * The copies on their way: the next photo's wait for them, but never longer than `inTime` allows. Only work on images
   * goes in here, never a wait for the person: every other photo of the app would wait too.
   */
  let making: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = making.then(() => inTime(work()));
    making = mine.catch(() => undefined);
    return mine;
  };

  /** The copies of one photo: every file registered, the original deleted, and nothing left when it fails. */
  async function copies(
    asset: TakenFile,
    make: (keep: (uri: string) => void) => Promise<LocalPhoto>,
  ): Promise<LocalPhoto | null> {
    const wipes = registry.wipes();
    const made: string[] = [];
    let over = false;
    const keep = (uri: string) => {
      registry.add(uri);
      if (over) {
        // it came after all, once the photo had failed: deleted, and no more is made of it
        void registry.forget([uri]);
        throw new Error("The photo had already failed.");
      }
      made.push(uri);
    };
    keep(asset.uri);
    try {
      const photo = await inTurn(async () => (registry.wipes() === wipes ? make(keep) : null));
      if (!photo || registry.wipes() !== wipes) {
        // Signed out while the copies were being made (or waited for their turn): they are nobody's.
        await registry.forget(made);
        return null;
      }
      await registry.forget([asset.uri]);
      return photo;
    } catch (error) {
      over = true;
      await registry.forget(made);
      throw error;
    }
  }

  return {
    allowed,
    async discard(file) {
      registry.add(file.uri);
      await registry.forget([file.uri]);
    },
    async take(source: PhotoSource | Viewfinder, taken?: () => void) {
      const asset = await (typeof source === "string" ? pick(source) : source.shoot());
      if (!asset) return null;
      taken?.();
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
