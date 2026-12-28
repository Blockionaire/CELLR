import { useEffect, useState, type ReactNode } from "react";
import { Linking, View } from "react-native";
import { useTranslations } from "use-intl";
import { PermissionDeniedError } from "../../scan/flow";
import { Button } from "../../ui/button";
import { Notice } from "../../ui/states";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { PhotoSave, PhotoSaveState } from "./photo-save";

/** The photo flow of a page: made once, its state shown, and left with the page. */
export function usePhotoSave(create: (onChange: (state: PhotoSaveState) => void) => PhotoSave): {
  state: PhotoSaveState;
  flow: PhotoSave;
} {
  const [state, setState] = useState<PhotoSaveState>({ step: "idle" });
  const [flow] = useState(() => create(setState));
  useEffect(() => {
    flow.enter();
    return () => void flow.leave();
  }, [flow]);
  return { state, flow };
}

/**
 * What the pages with a photo of their own share: what went wrong (the camera refused, with the way to Settings; the
 * photo not saved, with "Try again" and dropping it), and the choice between the camera and the library. `children`
 * are the page's own buttons, given what opens that choice.
 */
export function PhotoSteps({
  state,
  flow,
  errorMessage,
  words,
  children,
}: {
  state: PhotoSaveState;
  flow: PhotoSave;
  errorMessage: (error: unknown) => string | null;
  words: { uncertain: string; kept: string; discard: string };
  children: (choose: () => void) => ReactNode;
}) {
  const styles = useStyles();
  const tScan = useTranslations("scan");
  const tCommon = useTranslations("common");
  const tCamera = useTranslations("mobile.add.camera");
  const [choosing, setChoosing] = useState(false);
  const take = (source: "camera" | "library") => {
    setChoosing(false);
    void flow.take(source);
  };
  const denied = state.step === "notTaken" && state.error instanceof PermissionDeniedError;
  return (
    <>
      {state.step === "notTaken" ? (
        <Notice
          action={
            denied
              ? { label: tCamera("settings"), onPress: () => void Linking.openSettings() }
              : undefined
          }
          message={denied ? tCamera("denied") : tCamera("failed")}
        />
      ) : null}
      {state.step === "failed" ? (
        <>
          <Notice
            action={{
              label: tCommon("retry"),
              onPress: () => void flow.retry(),
              needsConnection: true,
            }}
            message={errorMessage(state.error)}
            note={state.uncertain ? words.uncertain : words.kept}
          />
          <Button kind="quiet" label={words.discard} onPress={() => void flow.discard()} />
        </>
      ) : choosing ? (
        <View style={styles.choices}>
          <Button
            needsConnection
            icon="camera"
            kind="secondary"
            label={tScan("takePhoto")}
            onPress={() => take("camera")}
          />
          <Button
            needsConnection
            icon="photo.on.rectangle"
            kind="secondary"
            label={tScan("choosePhoto")}
            onPress={() => take("library")}
          />
          <Button kind="quiet" label={tCommon("cancel")} onPress={() => setChoosing(false)} />
        </View>
      ) : (
        children(() => setChoosing(true))
      )}
    </>
  );
}

const useStyles = makeStyles(() => ({ choices: { gap: space.sm } }));
