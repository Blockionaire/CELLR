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
 * deleted and nothing is handed over. Copies are made one photo at a time, so no more than one full photo is ever in
 * memory.
 *
 * `takeSquare` is for a profile photo: a copy of at most PLACING_EDGE pixels is made to place it in its circle (the
 * original is deleted before that), the page is asked for the square (`place`), and that square is made one JPEG of at
 * most AVATAR_EDGE (512) pixels; the copy it was placed with goes too. As for a label, both are drawn anew: no location
 * and nothing else of the original's metadata is in them. Going back without a square leaves nothing. Only the two
 * copies take their turn; the person does not: placing takes as long as they like, and the scanner's photos go on.
 *
 * The only file that imports either module (eslint.config.js), so every photo file passes the registry.
 */

const PHOTO_QUALITY = 0.8;
const THUMB_QUALITY = 0.7;
const SQUARE_QUALITY = 0.85;
/** Large enough that a 4:3 photo zoomed in three times still has AVATAR_EDGE pixels in the circle. */
const PLACING_EDGE = 2048;
const PLACING_QUALITY = 0.9;

/** A square of a photo, in its own pixels. */
export interface SquareCrop {
  x: number;
  y: number;
  size: number;
}

/** Which square of this photo; null: none, leave it. */
export type PlaceSquare = (photo: {
  uri: string;
  width: number;
  height: number;
}) => Promise<SquareCrop | null>;

/** The camera of the app: a label photo for the scanner and a wine, or a small square for a profile photo. */
export interface DeviceCamera extends Camera {
  takeSquare(source: PhotoSource, place: PlaceSquare): Promise<LocalPhoto | null>;
}

async function jpegCopy(uri: string, width: number, height: number, edge: number, quality: number) {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > edge)
    context.resize(width >= height ? { width: edge } : { height: edge });
  const image = await context.renderAsync();
  return image.saveAsync({ format: SaveFormat.JPEG, compress: quality });
}

async function squareCopy(uri: string, { x, y, size }: SquareCrop) {
  const context = ImageManipulator.manipulate(uri);
  context.crop({ originX: x, originY: y, width: size, height: size });
  if (size > AVATAR_EDGE) context.resize({ width: AVATAR_EDGE, height: AVATAR_EDGE });
  const image = await context.renderAsync();
  return image.saveAsync({ format: SaveFormat.JPEG, compress: SQUARE_QUALITY });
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

type Keep = (uri: string) => void;
/** Makes copies when it is their turn; null when the person signed out before they were ready. */
type InTurn = <T>(work: () => Promise<T>) => Promise<T | null>;

export function createCamera(registry: PhotoFileRegistry): DeviceCamera {
  /** The copies on their way: the next photo's wait for them. */
  let making: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = making.then(work);
    making = mine.catch(() => undefined);
    return mine;
  };

  /**
   * The copies of one picked photo: every file registered, all but the ones handed over deleted, and nothing left when
   * it fails or comes to nothing. Only what `make` gives to `turn` holds up the photos behind it.
   */
  async function copies(
    asset: ImagePicker.ImagePickerAsset,
    make: (keep: Keep, turn: InTurn) => Promise<LocalPhoto | null>,
  ): Promise<LocalPhoto | null> {
    const wipes = registry.wipes();
    const mine = () => registry.wipes() === wipes;
    const turn: InTurn = async (work) => {
      const done = await inTurn(async () => (mine() ? work() : null));
      return mine() ? done : null;
    };
    const made: string[] = [];
    const keep = (uri: string) => {
      registry.add(uri);
      made.push(uri);
    };
    keep(asset.uri);
    try {
      const photo = await make(keep, turn);
      if (!mine()) {
        // Signed out while the copies were being made (or waited for their turn): they are nobody's.
        await registry.forget(made);
        return null;
      }
      await registry.forget(made.filter((uri) => uri !== photo?.uri && uri !== photo?.thumbUri));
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
      return copies(asset, (keep, turn) =>
        turn(async () => {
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
        }),
      );
    },
    async takeSquare(source, place) {
      const asset = await pick(source, { cameraType: ImagePicker.CameraType.front });
      if (!asset) return null;
      return copies(asset, async (keep, turn) => {
        const copy = await turn(async () => {
          const made = await jpegCopy(
            asset.uri,
            asset.width,
            asset.height,
            PLACING_EDGE,
            PLACING_QUALITY,
          );
          keep(made.uri);
          await registry.forget([asset.uri]); // placing takes as long as the person likes
          return { uri: made.uri, width: made.width, height: made.height };
        });
        const square = copy && (await place(copy));
        if (!square) return null;
        return turn(async () => {
          const photo = await squareCopy(copy.uri, square);
          keep(photo.uri);
          return { uri: photo.uri, width: photo.width, height: photo.height, thumbUri: null };
        });
      });
    },
  };
}
