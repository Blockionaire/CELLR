import { formatVintage, type AddBottlesResult } from "@cellr/domain";
import { useEffect } from "react";
import { AccessibilityInfo, View } from "react-native";
import { BottleTile, labelMark } from "../../ui/bottle";
import { Button } from "../../ui/button";
import { landed } from "../../ui/feel";
import { Icon } from "../../ui/icon";
import { Reveal } from "../../ui/reveal";
import { LANDS_AFTER, PopIn } from "../../ui/settle";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, shadows, space } from "../../ui/tokens";
import { replayText, savedLines, type Translate } from "./copy";

const CHECK = 48;

/**
 * THE LAST STEP of an add, by scan or by hand (the web's `AddedDone`): the bottle comes down onto its stage and
 * settles, with how many went in and a check, then what went in, from the server's answer (after a replay: the first
 * add's), where it went, and the ways on: another bottle, the cellar, or done. When this request added nothing new
 * (it had gone in earlier, and differently), nothing comes down and nothing is counted. Said to VoiceOver once when
 * it appears; the drawing is decoration.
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
  const added = saved.replayedDifferent !== true;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${title} ${lines.bottles} ${place}`);
  }, [title, lines.bottles, place]);
  useEffect(() => {
    if (!added) return;
    const felt = setTimeout(landed, LANDS_AFTER);
    return () => clearTimeout(felt);
  }, [added]);
  return (
    <View style={styles.done}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.stage}
      >
        <BottleTile
          bottle={250}
          mark={labelMark(saved.wine.producer, saved.wine.name)}
          settle={added}
          style={styles.tile}
          type={saved.wine.type}
          year={formatVintage(saved.year)}
        />
        {added ? (
          <PopIn style={styles.count}>
            <Text maxFontSizeMultiplier={1.4} variant="small" weight="semibold">
              ×{saved.bottleIds.length}
            </Text>
          </PopIn>
        ) : null}
        <PopIn delay={added ? 380 : 0} still={!added} style={styles.check}>
          <Icon color="accentInk" name="checkmark" size={22} weight="semibold" />
        </PopIn>
      </View>
      <View accessible style={styles.text}>
        <Text style={styles.centred} tone="ink2" variant="small" weight="medium">
          {title}
        </Text>
        <Text accessibilityRole="none" style={styles.centred} variant="headline">
          {lines.bottles}
        </Text>
        <Text style={styles.centred} tone="ink2">
          {place}
        </Text>
        {replay ? (
          <Text style={styles.centred} tone="ink2" variant="small">
            {replay}
          </Text>
        ) : null}
      </View>
      <Reveal index={4} style={styles.next}>
        <Button label={anotherLabel} onPress={onAnother} />
        <Button kind="secondary" label={t("addBottle.seeCellar")} onPress={onCellar} />
        {onClose ? (
          <Button kind="quiet" label={t("mobile.add.leave.done")} onPress={onClose} />
        ) : null}
      </Reveal>
    </View>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  done: { alignItems: "center", gap: space.xl, paddingVertical: space.md },
  stage: { width: 224 },
  tile: { width: 224, height: 280, borderRadius: radii.card },
  count: {
    position: "absolute",
    left: space.md,
    top: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    boxShadow: scheme === "dark" ? undefined : shadows.raised,
  },
  // the canvas shows round it, as if it were cut out of the stage
  check: {
    position: "absolute",
    right: -space.md,
    top: -space.md,
    width: CHECK + 8,
    height: CHECK + 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    borderWidth: 4,
    borderColor: colors.canvas,
    backgroundColor: colors.accent,
  },
  text: { alignSelf: "stretch", gap: space.sm },
  centred: { textAlign: "center" },
  next: { alignSelf: "stretch", gap: space.md },
}));
