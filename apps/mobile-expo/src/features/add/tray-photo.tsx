import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { stateOf, type Batch, type BatchItem } from "../../scan/batch";
import { Button } from "../../ui/button";
import { Sheet } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { radii } from "../../ui/tokens";
import type { Translate } from "./copy";

/** Whether a photo may be left out now: the rule of its card in the list, and of scan/batch.ts (`drop`). */
export const mayLeaveOut = (batch: Batch, item: BatchItem): boolean =>
  !batch.saving &&
  !item.dropped &&
  !item.saved &&
  !item.saving &&
  !item.mayHaveSaved &&
  item.read !== "reading";

/**
 * A photo of the viewfinder's tray, looked at: how far it is, and the way to check it, to take it out, or to take it
 * again (out, and back to the viewfinder). While it is being read it stays: that reading is on its way.
 */
export function TrayPhoto({
  batch,
  item,
  onClose,
  onReview,
  onTakeOut,
  t,
}: {
  batch: Batch | null;
  item: BatchItem | null;
  onClose: () => void;
  onReview: () => void;
  onTakeOut: (key: string) => void;
  t: Translate;
}) {
  // The last photo stays in the sheet while it slides away.
  const [last, setLast] = useState(item);
  if (item && item !== last) setLast(item);
  const shown = item ?? last;
  if (!batch || !shown) return null;
  const state = stateOf(batch, shown);
  const out = mayLeaveOut(batch, shown);
  return (
    <Sheet
      onClose={onClose}
      open={item !== null}
      subtitle={state === "counted" ? t("scan.bulk.dot.ready") : t(`mobile.batch.state.${state}`)}
      title={t("mobile.batch.photo", { n: shown.n })}
    >
      {shown.thumbUri ? (
        <Image
          accessibilityLabel={t("mobile.batch.photoAlt", { n: shown.n })}
          accessible
          cachePolicy="none"
          contentFit="contain"
          source={{ uri: shown.thumbUri }}
          style={styles.photo}
        />
      ) : null}
      <Button label={t("scan.bulk.review")} onPress={onReview} />
      <Button
        disabled={!out}
        kind="secondary"
        label={t("scan.bulk.retake")}
        onPress={() => onTakeOut(shown.key)}
      />
      <Button
        disabled={!out}
        kind="danger"
        label={t("scan.bulk.removePhoto")}
        onPress={() => onTakeOut(shown.key)}
      />
      {!out && state === "reading" ? (
        <Text tone="ink2" variant="small">
          {t("mobile.batch.waitReading")}
        </Text>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  photo: { width: "100%", height: 320, borderRadius: radii.tile },
});
