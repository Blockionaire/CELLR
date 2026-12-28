import type { SFSymbol } from "expo-symbols";
import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassFill } from "../../ui/glass";
import { Icon } from "../../ui/icon";
import { Press } from "../../ui/press";
import { makeStyles } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import { useOffReason } from "../../ui/use-connection";

/** The web's size-12: a round action in the bar. */
const ROUND = 48;

/**
 * The wine page's actions pinned to the foot of the screen, as on the web: its one main action wide on the left (open
 * a bottle, or add more when none is left), round ones beside it (move, rate, edit), on frosted glass with a hairline
 * above it, so the page scrolls on under it. The page is pushed over the tabs, so the bar sits on the home indicator's
 * edge. `onHeight` tells the page how much room to leave at its end, and the saved banner where to float. VoiceOver
 * reads its buttons one by one, each by its own name: iOS has no group for a bar like this (a role or a label on a
 * plain view says nothing there).
 */
export function WineBar({
  children,
  onHeight,
}: {
  children: ReactNode;
  onHeight: (height: number) => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View
      onLayout={(e) => onHeight(e.nativeEvent.layout.height)}
      style={[styles.bar, { paddingBottom: insets.bottom + space.sm }]}
    >
      <GlassFill radius={0} />
      <View style={styles.row}>{children}</View>
    </View>
  );
}

/** The bar's main action takes the room the round ones leave. */
export function BarMain({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.main}>{children}</View>;
}

/** A round action in the bar, the web's BarButton: its symbol on the raised surface, its name for VoiceOver. */
export function BarButton({
  icon,
  label,
  onPress,
  needsConnection = false,
  disabled = false,
}: {
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  /** Off without a connection (ui/button.tsx): the main action beside it says why in words, this one to VoiceOver. */
  needsConnection?: boolean;
  /** Nothing to do it to yet. */
  disabled?: boolean;
}) {
  const styles = useStyles();
  const reason = useOffReason(needsConnection);
  const off = disabled || reason !== null;
  return (
    <Press
      accessibilityLabel={reason !== null ? `${label}, ${reason}` : label}
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={onPress}
      style={styles.round}
    >
      <Icon color={off ? "ink3" : "ink2"} name={icon} size={20} weight="medium" />
    </Press>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: space.md,
    paddingHorizontal: spacing.gutter,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  main: { flex: 1, minWidth: 0 },
  round: {
    width: ROUND,
    height: ROUND,
    borderRadius: ROUND / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.raised,
  },
}));
