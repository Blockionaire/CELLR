import type { WineType } from "@cellr/domain";
import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, View } from "react-native";
import { BottleTile } from "./bottle";
import { useDurations } from "./motion";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { radii, space } from "./tokens";

const RACK: readonly { type: WineType; lift: boolean }[] = [
  { type: "red", lift: false },
  { type: "white", lift: true },
  { type: "rose", lift: false },
];

/**
 * An invitation, never "No records" (the web's EmptyState, apps/web/src/ui/empty-state.tsx): a little rack of three
 * bottles that rise into place (still under Reduce Motion), a title, one line, and one clear next step: the
 * `action`, a primary Button, with at most a quiet second way beside it. `illustration={false}` for an empty result
 * inside a list (no match for a search).
 */
export function EmptyState({
  title,
  body,
  action,
  illustration = true,
}: {
  title: string;
  body?: string;
  /** The next step: one primary Button, and at most one secondary or quiet one after it. */
  action?: ReactNode;
  illustration?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      {illustration ? <Rack /> : null}
      <View accessible style={styles.words}>
        <Text style={styles.center} variant="headline">
          {title}
        </Text>
        {body ? (
          <Text style={[styles.center, styles.body]} tone="ink2">
            {body}
          </Text>
        ) : null}
      </View>
      {action ? <View style={styles.actions}>{action}</View> : null}
    </View>
  );
}

function Rack() {
  const styles = useStyles();
  const { slow } = useDurations();
  // One value per bottle, made once (an Animated.Value is mutable: it is never read during render).
  const [rise] = useState(() => RACK.map(() => new Animated.Value(0)));
  useEffect(() => {
    if (slow === 0) {
      rise.forEach((value) => value.setValue(1));
      return;
    }
    Animated.stagger(
      90,
      rise.map((value) =>
        Animated.timing(value, {
          toValue: 1,
          duration: slow,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ),
    ).start();
  }, [rise, slow]);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.rack}
    >
      {RACK.map((bottle, i) => (
        <Animated.View
          key={bottle.type}
          style={{
            opacity: rise[i]!,
            transform: [
              {
                translateY: rise[i]!.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }),
              },
            ],
          }}
        >
          <BottleTile
            // the web's w-8 bottle (32 points wide), standing 8 points up and cut off by the tile's top
            bottle={102}
            style={[styles.tile, bottle.lift ? styles.lift : null]}
            type={bottle.type}
          />
        </Animated.View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  empty: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    // the web's mb-8 under the rack and mt-8 above the action; px-6 py-12
    gap: space.xxl,
    paddingHorizontal: space.xl,
    paddingVertical: 48,
  },
  rack: { flexDirection: "row", alignItems: "flex-end", gap: space.md },
  // the web's size-20 tile with the card's radius
  tile: { width: 80, height: 80, borderRadius: radii.card, paddingBottom: space.sm },
  lift: { marginBottom: space.md },
  words: { alignItems: "center", gap: space.sm, maxWidth: 360 },
  center: { textAlign: "center" },
  // the web's max-w-xs
  body: { maxWidth: 320 },
  // one pill, centred, as on the web
  actions: { alignItems: "center", gap: space.sm },
}));
