import { CameraView } from "expo-camera";
import { useImperativeHandle, useRef, type Ref } from "react";
import type { TakenFile } from "../scan/flow";

/** What the viewfinder asks of the live camera. */
export interface LiveCameraRef {
  /** One picture, now, as a file. Rejects when it could not be taken. */
  shoot(): Promise<TakenFile>;
}

/**
 * The live picture of the back camera, for the scanner's viewfinder (features/add/viewfinder.tsx). On the screen it
 * runs; taken off the screen it stops, and iOS's green dot goes out. There is no pausing it: expo-camera says it is
 * ready once per view and not again after a pause, and asks iOS for a photo without looking whether the camera runs,
 * which ends the app when it does not. So `onReady` holds for as long as this view is there.
 *
 * Pictures only. expo-camera adds the microphone only to a video that is not muted (CameraSessionManager.swift,
 * `updateSessionAudioIsMuted`): the mode is a picture and it is muted, and app.config.ts keeps the microphone's text
 * out of the build. The permission is asked by device/camera.ts, never here.
 *
 * expo-camera cuts a picture to its view's shape: `frame` has the picture's own (viewfinder-model.ts, `previewFrame`),
 * so it comes whole. Without its location; what its file still says of itself is not in the app's own copies. Upright also when the iPhone is held on its side for a bottle lying down. The file goes to
 * whoever asked: device/camera.ts registers it, makes the app's own copies and deletes it. The only file that imports
 * expo-camera (eslint.config.js).
 */
export function LiveCamera({
  ref,
  frame,
  torch,
  onReady,
  onBroken,
}: {
  ref: Ref<LiveCameraRef>;
  frame: { width: number; height: number; left: number; top: number };
  torch: boolean;
  onReady: () => void;
  onBroken: () => void;
}) {
  const view = useRef<CameraView>(null);
  useImperativeHandle(
    ref,
    () => ({
      async shoot() {
        const picture = await view.current?.takePictureAsync({
          quality: 1, // compressed once, by device/camera.ts
          exif: false,
          base64: false,
        });
        if (!picture) throw new Error("The camera gave no picture.");
        return { uri: picture.uri, width: picture.width, height: picture.height };
      },
    }),
    [],
  );
  return (
    <CameraView
      animateShutter={false} // the viewfinder flashes itself, and not under Reduce Motion
      enableTorch={torch}
      facing="back"
      flash="off"
      mode="picture"
      mute
      onCameraReady={onReady}
      onMountError={onBroken}
      ref={view}
      responsiveOrientationWhenOrientationLocked
      style={{ position: "absolute", ...frame }}
    />
  );
}
