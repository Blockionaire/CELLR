import { useIsFocused } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useAnnounceLongWait } from "./announce";
import { Skeleton, useComingShape, type SkeletonShape } from "./skeleton";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { space, spacing } from "./tokens";

/**
 * Waiting for something whose length is unknown. A page or a part of one is drawn as soft blocks in the shape of what
 * is coming (ui/skeleton.tsx), named for VoiceOver by `label`; without a `shape` it is the page's own (`LoadingAs`),
 * or a few lines. `working` is for something being done rather than fetched (a label being read, a bottle being
 * moved): there the words matter, so they are shown, with a spinner.
 *
 * One that lasts longer than about a second is said to VoiceOver, once. On a page that is not in view (another tab, a
 * page pushed over it) the blocks stand still and nothing is said.
 */
export function Loading({
  label,
  shape,
  inset = false,
}: {
  label: string;
  shape?: SkeletonShape | "working";
  /** The page gives no margins of its own while it loads. */
  inset?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const coming = useComingShape();
  const drawn = shape ?? coming;
  const inView = useIsFocused();
  useAnnounceLongWait(label, inView);
  return (
    <View
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      accessible
      style={[drawn === "working" ? styles.working : styles.coming, inset ? styles.inset : null]}
    >
      {drawn === "working" ? (
        <>
          <ActivityIndicator color={colors.accentFg} />
          <Text tone="ink2" variant="small">
            {label}
          </Text>
        </>
      ) : (
        <Skeleton breathes={inView} shape={drawn} />
      )}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  working: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md },
  // it may be longer than the screen; what does not fit is simply not seen
  coming: { flexGrow: 1, flexShrink: 1, overflow: "hidden" },
  inset: { paddingHorizontal: spacing.gutter, paddingTop: space.lg },
}));
