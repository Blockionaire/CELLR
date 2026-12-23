import { IMAGE_LIMITS } from "@cellr/domain";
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
 * The only file that imports either module (eslint.config.js), so every photo file passes the registry.
 */

const PHOTO_QUALITY = 0.8;
const THUMB_QUALITY = 0.7;

async function jpegCopy(uri: string, width: number, height: number, edge: number, quality: number) {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > edge)
    context.resize(width >= height ? { width: edge } : { height: edge });
  const image = await context.renderAsync();
  return image.saveAsync({ format: SaveFormat.JPEG, compress: quality });
}

export function createCamera(registry: PhotoFileRegistry): Camera {
  return {
    async take(source: PhotoSource): Promise<LocalPhoto | null> {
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
      };
      const picked =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      const asset = picked.canceled ? null : picked.assets[0];
      if (!asset) return null;

      const wipes = registry.wipes();
      const made: string[] = [];
      const keep = (uri: string) => {
        registry.add(uri);
        made.push(uri);
      };
      keep(asset.uri);
      try {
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
        if (registry.wipes() !== wipes) {
          // Signed out while the copies were being made: they are nobody's.
          await registry.forget(made);
          return null;
        }
        await registry.forget([asset.uri]);
        return { uri: photo.uri, width: photo.width, height: photo.height, thumbUri: thumb.uri };
      } catch (error) {
        await registry.forget(made);
        throw error;
      }
    },
  };
}
