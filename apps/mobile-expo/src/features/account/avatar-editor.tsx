import type { Me } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import { removeAvatar } from "../../api/me";
import { Button } from "../../ui/button";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useAccessToken } from "../cellar/hooks";
import { PhotoSteps, usePhotoSave } from "../photo/photo-steps";
import { errorText } from "../places/copy";
import { PersonAvatar } from "./avatar";
import { createAvatarPhoto } from "./avatar-photo";
import { refreshAccount } from "./cache";
import { useAccountWrite, useText, type AccountScope } from "./hooks";
import { WriteFailed } from "./parts";
import { PhotoPlacer } from "./photo-placer";
import { createPlacer, type ToPlace } from "./placing";

/**
 * MY PROFILE PHOTO, as the web's AvatarEditor (apps/web/src/features/account/avatar.tsx): see it, take or choose another
 * and place it in the circle (photo-placer.tsx), or take it off.
 */
export function AvatarEditor({ scope, me }: { scope: AccountScope; me: Me }) {
  const t = useText();
  const styles = useStyles();
  const client = useQueryClient();
  const accessToken = useAccessToken(scope.runtime.session, scope.userId);
  const remove = useAccountWrite(scope);
  const [placing, setPlacing] = useState<ToPlace | null>(null);
  const [placer] = useState(() => createPlacer(setPlacing));
  // Another page, another tab or signed out: the photo is left, also one that is still being prepared.
  useFocusEffect(
    useCallback(() => {
      placer.enter();
      return () => placer.leave();
    }, [placer]),
  );
  const { state, flow } = usePhotoSave((onChange) => {
    const { runtime, userId } = scope;
    return createAvatarPhoto({
      api: runtime.api,
      camera: { take: (source) => runtime.camera.takeSquare(source, placer.begin()) },
      files: runtime.files,
      stillHere: () => runtime.session.getSnapshot().userId === userId,
      refresh: () => refreshAccount(client, userId),
      onChange,
      onSaved: () => AccessibilityInfo.announceForAccessibility(t("avatar.saved")),
    });
  });
  const saving = state.step === "taking" || state.step === "saving";

  const takeOff = async () => {
    const result = await remove.run(() => removeAvatar(scope.api));
    if (result.status === "done") AccessibilityInfo.announceForAccessibility(t("avatar.removed"));
  };

  if (placing) return <PhotoPlacer key={placing.uri} onDone={placer.done} photo={placing} />;

  return (
    <View style={styles.editor}>
      <View style={styles.top}>
        <PersonAvatar
          accessToken={accessToken}
          base={scope.runtime.config.apiBaseUrl}
          name={me.displayName ?? t("profile.unnamed")}
          size={80}
          url={me.avatarUrl}
        />
        <Text style={styles.body} tone="ink2" variant="small">
          {t("avatar.body")}
        </Text>
      </View>
      <PhotoSteps
        errorMessage={(error) => errorText(t, error)}
        flow={flow}
        state={state}
        words={{
          uncertain: t("mobile.profile.photo.uncertain"),
          kept: t("mobile.profile.photo.kept"),
          discard: t("mobile.profile.photo.discard"),
        }}
      >
        {(choose) => (
          <View style={styles.actions}>
            <Button
              needsConnection
              busy={saving}
              disabled={saving || remove.busy}
              icon="camera"
              kind="secondary"
              label={me.avatarUrl ? t("avatar.replace") : t("avatar.choose")}
              onPress={choose}
            />
            {me.avatarUrl && !saving ? (
              <Button
                needsConnection
                busy={remove.busy}
                kind="quiet"
                label={t("avatar.remove")}
                onPress={() => void takeOff()}
              />
            ) : null}
          </View>
        )}
      </PhotoSteps>
      {remove.error ? (
        <WriteFailed
          error={remove.error}
          note={remove.uncertain ? t("mobile.profile.sameAgain") : null}
          t={t}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  editor: { gap: space.md },
  top: { flexDirection: "row", alignItems: "center", gap: space.md },
  body: { flex: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
}));
