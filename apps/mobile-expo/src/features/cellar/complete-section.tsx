import { View } from "react-native";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Fold } from "../../ui/fold";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { LabelPhotoActions, type LabelPhotoProps } from "./label-photos";

/**
 * COMPLETE THIS WINE, as the web's folded part at the end of the page: the label photos it does not have yet, and the
 * merge with another wine. Merging is for a wine the household added itself (the server refuses a catalogue wine).
 * Nothing left to offer: nothing is shown.
 */
export function CompleteSection({ onMerge, ...photos }: LabelPhotoProps & { onMerge: () => void }) {
  const styles = useStyles();
  const t = useTranslations("vintage");
  const tPhoto = useTranslations("photo");
  const tCellar = useTranslations("mobile.cellar");
  const { detail } = photos;
  const front = detail.image === null;
  const back = detail.backImage === null;
  const own = !detail.wine.catalog;
  if (!front && !back && !own) return null;
  return (
    <Fold
      description={tCellar("labels.completeHint")}
      initiallyOpen={front}
      title={t("completeTitle")}
    >
      {front ? (
        <View style={styles.part}>
          <Text>{tPhoto("frontTitle")}</Text>
          <Text tone="ink2" variant="small">
            {tCellar("labels.frontBody")}
          </Text>
          <LabelPhotoActions {...photos} image={null} side="front" />
        </View>
      ) : null}
      {back ? (
        <View style={styles.part}>
          <Text>{tPhoto("backTitle")}</Text>
          <Text tone="ink2" variant="small">
            {tPhoto("backBody")}
          </Text>
          <LabelPhotoActions {...photos} image={null} side="back" />
        </View>
      ) : null}
      {own ? (
        <View style={styles.part}>
          <Text>{t("mergeTitle")}</Text>
          <Text tone="ink2" variant="small">
            {t("mergeBody")}
          </Text>
          <Button needsConnection kind="secondary" label={t("merge")} onPress={onMerge} />
        </View>
      ) : null}
    </Fold>
  );
}

const useStyles = makeStyles(() => ({ part: { gap: space.sm } }));
