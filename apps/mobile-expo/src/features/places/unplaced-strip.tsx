import type { PlacedBottle } from "@cellr/domain";
import { useEffect, useRef } from "react";
import { Pressable, ScrollView, View, type HostInstance } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useStage } from "../../ui/bottle";
import { useLargeText } from "../../ui/large-text";
import { PRESSED, PRESSED_STILL, useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { HOLD, useLifted, type RackDrag } from "./drag";
import { wineLine } from "./model";
import { FlatBottle } from "./spot-map";

/** A household can have hundreds of bottles without a place: these many are at hand here, the list has them all. */
const SHOWN = 20;

/**
 * NOT PLACED YET, above a place's rack: hold one and drag it to a free spot, or tap it to choose a spot in any place
 * (the list's own way, and VoiceOver's).
 */
export function UnplacedStrip({
  bottles,
  drag,
  onTap,
  room,
  t,
}: {
  bottles: readonly PlacedBottle[];
  drag: RackDrag;
  /** Whether this place has a free spot at all. */
  room: boolean;
  onTap: (bottle: PlacedBottle) => void;
  t: Translate;
}) {
  const styles = useStyles();
  const lifted = useLifted(drag);
  // Stays until a bottle dragged from here has landed: without it the rack would move up under that bottle.
  const landing = lifted !== null && lifted.from === null;
  if (!landing && (bottles.length === 0 || !room)) return null;
  const more = bottles.length - SHOWN;
  return (
    <View style={styles.strip}>
      <Text accessibilityRole="header" variant="title">
        {t("racks.unplacedTitle")}{" "}
        <Text tone="ink2" variant="title">
          · {bottles.length}
        </Text>
      </Text>
      <Text tone="ink2" variant="small">
        {t("mobile.places.drag.unplacedHint")}
      </Text>
      <ScrollView
        contentContainerStyle={styles.bottles}
        horizontal
        scrollEnabled={!lifted?.held}
        showsHorizontalScrollIndicator={false}
      >
        {bottles.slice(0, SHOWN).map((bottle) => (
          <UnplacedBottle
            bottle={bottle}
            drag={drag}
            hint={t("mobile.places.unplacedRowHint")}
            key={bottle.bottleId}
            lifted={lifted?.bottle.bottleId === bottle.bottleId}
            onTap={onTap}
          />
        ))}
        {more > 0 ? (
          <Text style={styles.more} tone="ink2" variant="small">
            {t("mobile.places.edit.wontFitMore", { count: more })}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

function UnplacedBottle({
  bottle,
  drag,
  hint,
  lifted,
  onTap,
}: {
  bottle: PlacedBottle;
  drag: RackDrag;
  hint: string;
  lifted: boolean;
  onTap: (bottle: PlacedBottle) => void;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const reduced = useReducedMotion();
  const stage = useStage(bottle.type);
  const source = useRef<HostInstance>(null);
  const hold = usePanGesture({
    runOnJS: true,
    maxPointers: 1,
    activateAfterLongPress: HOLD,
    onActivate: (event) => drag.holdUnplaced(bottle, event, source.current),
    onUpdate: (event) => drag.move(event),
    onDeactivate: (event) => drag.release(event.canceled),
    onFinalize: () => drag.release(true),
  });
  const { bottleId } = bottle;
  useEffect(() => () => drag.gone(bottleId), [drag, bottleId]);
  return (
    <GestureDetector gesture={hold}>
      <View collapsable={false} ref={source}>
        <Pressable
          accessibilityHint={hint}
          accessibilityRole="button"
          onPress={() => onTap(bottle)}
          style={({ pressed }) => [
            styles.bottle,
            large ? styles.wide : null,
            pressed ? (reduced ? PRESSED_STILL : PRESSED) : null,
            lifted ? styles.gone : null,
          ]}
        >
          <View style={[styles.slot, { backgroundColor: stage }]}>
            <FlatBottle height={26} type={bottle.type} />
          </View>
          <Text numberOfLines={large ? 0 : 2} style={styles.name} variant="caption">
            {wineLine(bottle)}
          </Text>
        </Pressable>
      </View>
    </GestureDetector>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  strip: { gap: space.sm },
  bottles: { gap: space.sm, paddingVertical: space.xs, alignItems: "center" },
  bottle: {
    minHeight: MIN_TOUCH,
    maxWidth: 220,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingVertical: space.xs,
    paddingLeft: space.xs,
    paddingRight: space.md,
    borderRadius: radii.control,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  wide: { maxWidth: 320 },
  gone: { opacity: 0.35 },
  slot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { flexShrink: 1 },
  more: { paddingHorizontal: space.sm },
}));
