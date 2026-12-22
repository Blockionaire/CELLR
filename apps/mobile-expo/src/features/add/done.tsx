import type { AddBottlesResult } from "@cellr/domain";
import { useEffect } from "react";
import { AccessibilityInfo, View } from "react-native";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { replayText, savedLines, type Translate } from "./copy";

/**
 * THE LAST STEP of an add, by scan or by hand (the web's `AddedDone`): what went in, from the server's answer (after
 * a replay: the first add's), where it went, and the ways on: another bottle, the cellar, or done. Said to VoiceOver
 * once when it appears.
 */
export function AddedDone({
  saved,
  where,
  t,
  anotherLabel,
  onAnother,
  onCellar,
  onClose,
}: {
  saved: AddBottlesResult;
  /** Where it went, when the screen knows better than the answer (the scanner places in a second step). */
  where?: string | null;
  t: Translate;
  anotherLabel: string;
  onAnother: () => void;
  onCellar: () => void;
  onClose?: () => void;
}) {
  const styles = useStyles();
  const lines = savedLines(t, saved);
  const place = where ?? lines.where;
  const replay = replayText(t, saved);
  const title = t("addBottle.savedTitle");
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${title} ${lines.bottles} ${place}`);
  }, [title, lines.bottles, place]);
  return (
    <Card>
      <View accessible style={styles.head}>
        <Icon name="checkmark.circle.fill" size={30} />
        <View style={styles.text}>
          <Text variant="headline">{title}</Text>
          <Text>{lines.bottles}</Text>
          <Text tone="ink2">{place}</Text>
          {replay ? (
            <Text tone="ink2" variant="small">
              {replay}
            </Text>
          ) : null}
        </View>
      </View>
      <Button label={anotherLabel} onPress={onAnother} />
      <Button kind="secondary" label={t("addBottle.seeCellar")} onPress={onCellar} />
      {onClose ? (
        <Button kind="quiet" label={t("mobile.add.leave.done")} onPress={onClose} />
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  head: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  text: { flex: 1, gap: space.xs },
}));
