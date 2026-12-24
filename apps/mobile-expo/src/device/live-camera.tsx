import { CameraView } from "expo-camera";
import { useImperativeHandle, useRef, type Ref } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import type { TakenFile } from "../scan/flow";

/** What the viewfinder asks of the live camera. */
export interface LiveCameraRef {
  /** One picture, now, as a file. Rejects when it could not be taken. */
  shoot(): Promise<TakenFile>;
}

/**
 * The live picture of the back camera, for the scanner's viewfinder (features/add/viewfinder.tsx). `running` false
 * stops the camera itself, not only the picture, and iOS's green dot goes out; unmounting stops it for good.
 *
 * Pictures only. expo-camera adds the microphone only to a video that is not muted (CameraSessionManager.swift,
 * `updateSessionAudioIsMuted`): the mode is a picture and it is muted, and app.config.ts keeps the microphone's text
 * out of the build. The permission is asked by device/camera.ts, never here.
 *
 * A picture is what the viewfinder shows (expo-camera cuts it to the view's shape), without its location or anything
 * else of its metadata, and upright also when the iPhone is held on its side for a bottle lying down. The file goes to
 * whoever asked: device/camera.ts registers it, makes the app's own copies and deletes it. The only file that imports
 * expo-camera (eslint.config.js).
 */
export function LiveCamera({
  ref,
  running,
  torch,
  onReady,
  onBroken,
  style,
}: {
  ref: Ref<LiveCameraRef>;
  running: boolean;
  torch: boolean;
  onReady: () => void;
  onBroken: () => void;
  style?: StyleProp<ViewStyle>;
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
      active={running}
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
      style={style}
    />
  );
}
