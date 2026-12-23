import type { ImageRef, ImageSide, VintageDetail } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { useTranslations } from "use-intl";
import { PermissionDeniedError } from "../../scan/flow";
import { scopeOf } from "../../scan/scope";
import { Button } from "../../ui/button";
import { Section } from "../../ui/section";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { useWrite, type CellarContext } from "./hooks";
import { pictureSource } from "./image-source";
import { useErrorText } from "./parts";
import { createLabelPhoto, type LabelPhoto, type LabelPhotoState } from "./photo";

/**
 * THE WINE'S OWN LABEL PHOTOS, front and back, as the web's Labels section and its LabelPhotoActions
 * (apps/web/src/features/cellar/label-photo-actions.tsx): see them, add or replace one with the camera or from the
 * library, take one off. The photo's way to the wine is photo.ts's. The web's step that marks where the label is, for
 * its 3D bottle, is not here: the app has no 3D bottle.
 */
export interface LabelPhotoProps {
  context: CellarContext;
  detail: VintageDetail;
  /** Said on the page, which stays when the photo moves to another part of it. */
  onSaid: (message: string) => void;
}

function useLabelPhoto(
  context: CellarContext,
  vintageId: string,
  side: ImageSide,
  onSaved: () => void,
): { state: LabelPhotoState; flow: LabelPhoto } {
  const client = useQueryClient();
  const [state, setState] = useState<LabelPhotoState>({ step: "idle" });
  const [flow] = useState(() => {
    const { runtime, userId, householdId, writes } = context;
    return createLabelPhoto({
      api: runtime.api,
      camera: runtime.camera,
      files: runtime.files,
      vintageId,
      side,
      stillHere: () => {
        const now = scopeOf(runtime.session.getSnapshot().userId, client);
        return now.userId === userId && now.householdId === householdId;
      },
      refresh: writes.refresh,
      onChange: setState,
      onSaved,
    });
  });
  useEffect(() => {
    flow.enter();
    return () => void flow.leave();
  }, [flow]);
  return { state, flow };
}

/** Add, change and remove the photo of one side. */
export function LabelPhotoActions({
  context,
  detail,
  side,
  image,
  onSaid,
}: LabelPhotoProps & { side: ImageSide; image: ImageRef | null }) {
  const styles = useStyles();
  const t = useTranslations("photo");
  const tScan = useTranslations("scan");
  const tCommon = useTranslations("common");
  const tCamera = useTranslations("mobile.add.camera");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const back = side === "back";
  const { state, flow } = useLabelPhoto(context, detail.vintageId, side, () =>
    onSaid(back ? t("backSaved") : t("saved")),
  );
  const [choosing, setChoosing] = useState(false);
  const remove = useWrite<void>();
  const removing = remove.state.status === "pending";
  const saving = state.step === "saving";
  const busy = saving || removing || state.step === "taking";

  const take = (source: "camera" | "library") => {
    setChoosing(false);
    void flow.take(source);
  };
  const takeOff = async () => {
    const outcome = await remove.run(() => context.writes.removePhoto(detail.vintageId, side));
    if (outcome.status === "done") onSaid(t("removed"));
  };
  const denied = state.step === "notTaken" && state.error instanceof PermissionDeniedError;

  return (
    <View style={styles.actions}>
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
            action={{ label: tCommon("retry"), onPress: () => void flow.retry() }}
            message={errorMessage(state.error)}
            note={state.uncertain ? tCellar("labels.uncertain") : tCellar("labels.kept")}
          />
          <Button
            kind="quiet"
            label={tCellar("labels.discard")}
            onPress={() => void flow.discard()}
          />
        </>
      ) : null}
      {remove.state.status === "failed" ? (
        <Notice
          message={errorMessage(remove.state.error)}
          note={remove.state.uncertain ? tCellar("save.uncertain") : null}
        />
      ) : null}
      {state.step === "failed" ? null : choosing ? (
        <View style={styles.choices}>
          <Button
            icon="camera"
            kind="secondary"
            label={tScan("takePhoto")}
            onPress={() => take("camera")}
          />
          <Button
            icon="photo.on.rectangle"
            kind="secondary"
            label={tScan("choosePhoto")}
            onPress={() => take("library")}
          />
          <Button kind="quiet" label={tCommon("cancel")} onPress={() => setChoosing(false)} />
        </View>
      ) : (
        <View style={styles.row}>
          <Button
            busy={busy && !removing}
            disabled={busy}
            icon="camera"
            kind="secondary"
            label={
              saving
                ? back
                  ? t("backSaving")
                  : t("saving")
                : back
                  ? image
                    ? t("changeBack")
                    : t("addBack")
                  : image
                    ? t("change")
                    : t("add")
            }
            onPress={() => setChoosing(true)}
          />
          {image && !saving ? (
            <Button
              busy={removing}
              disabled={busy}
              kind="quiet"
              label={back ? t("removeBack") : t("remove")}
              onPress={() => void takeOff()}
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

/** The photos the wine has, each with its actions. Nothing when it has none (then "Complete this wine" offers them). */
export function LabelsSection({
  accessToken,
  ...props
}: LabelPhotoProps & { accessToken: string | null }) {
  const styles = useStyles();
  const t = useTranslations("photo");
  const tCellar = useTranslations("mobile.cellar");
  const { detail, context } = props;
  if (!detail.image && !detail.backImage) return null;
  const wine = `${detail.wine.producer} ${detail.wine.name}`;
  const base = context.runtime.config.apiBaseUrl;
  return (
    <Section title={t("labelsTitle")}>
      {detail.image ? (
        <View style={styles.label}>
          <LabelPicture
            accessToken={accessToken}
            alt={t("alt", { wine })}
            base={base}
            image={detail.image}
          />
          <Text tone="ink2">{tCellar("labels.frontHave")}</Text>
          <LabelPhotoActions {...props} image={detail.image} side="front" />
        </View>
      ) : null}
      {detail.backImage ? (
        <View style={styles.label}>
          <LabelPicture
            accessToken={accessToken}
            alt={t("backAlt", { wine })}
            base={base}
            image={detail.backImage}
          />
          <Text tone="ink2">{t("backHave")}</Text>
          <LabelPhotoActions {...props} image={detail.backImage} side="back" />
        </View>
      ) : null}
    </Section>
  );
}

/** The photo itself, whole, with the bearer token in the request's header as every picture (image-source.ts). */
function LabelPicture({
  image,
  alt,
  base,
  accessToken,
}: {
  image: ImageRef;
  alt: string;
  base: string;
  accessToken: string | null;
}) {
  const styles = useStyles();
  const source = pictureSource({ image }, "thumb", base, accessToken);
  return (
    <View style={styles.frame}>
      {source ? (
        <Image
          accessibilityLabel={alt}
          accessibilityRole="image"
          accessible
          cachePolicy="memory-disk"
          contentFit="contain"
          source={{ uri: source.uri, headers: source.headers, cacheKey: source.cacheKey }}
          style={styles.picture}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  actions: { gap: space.sm },
  choices: { gap: space.sm },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  label: { gap: space.md },
  frame: {
    height: 176,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: colors.raised,
  },
  picture: { flex: 1 },
}));
