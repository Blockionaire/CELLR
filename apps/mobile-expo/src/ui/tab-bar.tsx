import {
  BottomTabBar,
  type BottomTabBarButtonProps,
  type BottomTabBarProps,
} from "expo-router/js-tabs";
import type { SFSymbol } from "expo-symbols";
import { SymbolView } from "expo-symbols";
import { useContext, type ReactNode } from "react";
import { Animated, Pressable, Text as PlainText, useWindowDimensions, View } from "react-native";
import { useBoldText } from "./bold-text";
import { GlassFill } from "./glass";
import { useGlide } from "./glide";
import { iconWeight } from "./icon-weight";
import { OfflineBanner } from "./offline-banner";
import { useGive } from "./press";
import {
  BAR_HEIGHT,
  DISC,
  DISC_LIFT,
  LABEL_GAP,
  LABEL_LINE,
  PILL,
  PILL_TOP,
  pillLeft,
  RING,
  VEIL,
} from "./tab-bar-model";
import { TabBarSpace } from "./tab-bar-space";
import { makeStyles, useTheme } from "./theme";
import { fonts, shadows } from "./tokens";

/**
 * THE TAB BAR, as on the web (apps/web/src/ui/app-shell/bottom-nav.tsx): frosted glass the page scrolls on under, a soft
 * pill behind the chosen tab that glides to the next one, and Scan raised out of the bar as the one distinct action.
 *
 * Only the look is ours. The tabs themselves stay the router's `BottomTabBar`: its tab list, its press and long-press
 * events, its selected state, and iOS's large preview of a tab held down under the largest type (which is why, as in
 * every iOS tab bar, the labels do not grow in it). `TabButton` is what it draws each tab with.
 *
 * The offline line stands under the tabs, as on the web: the Scan button would stand in front of the words above them.
 * `onHeight` tells how high all of it stands, for the pages under it (ui/tab-bar-space.ts).
 */
export function TabBar({
  onHeight,
  ...props
}: BottomTabBarProps & { onHeight: (height: number) => void }) {
  const styles = useStyles();
  const { scheme } = useTheme();
  const { state, insets } = props;
  return (
    <View onLayout={(e) => onHeight(e.nativeEvent.layout.height)} style={styles.bar}>
      <GlassFill radius={0} tone="canvas" veil={VEIL[scheme]} />
      <Pill count={state.routes.length} index={state.index} />
      <BottomTabBar {...props} insets={NO_INSETS} />
      <View style={{ paddingBottom: insets.bottom }}>
        <OfflineBanner />
      </View>
    </View>
  );
}

/** The bar's own room under the tabs holds the home indicator, below the offline line; the app is portrait only. */
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 } as const;

/** For the navigator's `tabBarStyle`: the router's bar lies clear on the glass, at the web's height. */
export const CLEAR_BAR = {
  height: BAR_HEIGHT,
  backgroundColor: "transparent",
  borderTopWidth: 0,
  elevation: 0,
} as const;

/** How far above the bar a press on Scan still counts: its disc and ring, and iOS's usual room beyond. */
const RAISED_KEEPS = { top: DISC_LIFT + RING - PILL_TOP + 20 } as const;

/** The soft pill behind the chosen tab's symbol. Decoration: the tab itself says that it is selected. */
function Pill({ index, count }: { index: number; count: number }) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const at = useGlide({ x: pillLeft(index, count, width), y: 0 }, index);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[styles.pill, { transform: at.getTranslateTransform() }]}
    />
  );
}

/**
 * One tab: its symbol, filled while it is selected, over its name. The whole tab is the target and what VoiceOver reads
 * (the router's own label, role and state, in `button`); under the finger the symbol gives a little. `raised` is Scan:
 * its symbol on a disc in the accent, gold on dark, lifted out of the bar.
 */
export function TabButton({
  button,
  label,
  icon,
  selectedIcon,
  raised = false,
}: {
  button: BottomTabBarButtonProps;
  label: string;
  icon: SFSymbol;
  selectedIcon: SFSymbol;
  raised?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const give = useGive(raised ? 0.95 : 0.9);
  const selected = button["aria-selected"] === true;
  const size = raised ? 26 : 24;
  const weight = iconWeight(size, useBoldText());
  const symbol = (
    <SymbolView
      accessibilityElementsHidden
      name={selected ? selectedIcon : icon}
      size={size}
      tintColor={raised ? colors.accentInk : selected ? colors.accentFg : colors.ink2}
      weight={weight}
    />
  );
  return (
    <Pressable
      accessibilityLargeContentTitle={button.accessibilityLargeContentTitle}
      accessibilityShowsLargeContentViewer={button.accessibilityShowsLargeContentViewer}
      aria-label={button["aria-label"]}
      aria-selected={selected}
      onLongPress={button.onLongPress}
      onPress={button.onPress}
      onPressIn={give.pressIn}
      onPressOut={give.pressOut}
      // the raised disc takes taps by itself (nothing clips it); this keeps one that shifts a little up there
      pressRetentionOffset={raised ? RAISED_KEEPS : undefined}
      role={button.role}
      style={styles.tab}
      testID={button.testID}
    >
      <View style={styles.symbol}>
        {raised ? (
          <Animated.View style={[styles.ring, give.style]}>
            <View style={styles.disc}>{symbol}</View>
          </Animated.View>
        ) : (
          <Animated.View style={give.style}>{symbol}</Animated.View>
        )}
      </View>
      <PlainText
        allowFontScaling={false}
        numberOfLines={1}
        style={[styles.label, selected ? styles.labelOn : null]}
      >
        {label}
      </PlainText>
    </Pressable>
  );
}

/**
 * For a tab's page that must end above the bar instead of running on under it: one with a list of its own that does
 * not make the room itself, or with something of its own fixed to its foot.
 */
export function AboveTabBar({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const space = useContext(TabBarSpace);
  return (
    <TabBarSpace.Provider value={0}>
      <View style={[styles.above, { paddingBottom: space }]}>{children}</View>
    </TabBarSpace.Provider>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  pill: {
    position: "absolute",
    left: 0,
    top: PILL_TOP,
    ...PILL,
    borderRadius: PILL.height / 2,
    // the web's bg-accent/15
    backgroundColor: `${colors.accent}26`,
  },
  tab: { flex: 1, alignItems: "center", paddingTop: PILL_TOP, gap: LABEL_GAP },
  symbol: { height: PILL.height, alignItems: "center", justifyContent: "center" },
  ring: {
    position: "absolute",
    top: -DISC_LIFT - RING,
    width: DISC + 2 * RING,
    height: DISC + 2 * RING,
    borderRadius: DISC / 2 + RING,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.canvas,
    boxShadow: shadows.floating[scheme],
  },
  disc: {
    width: DISC,
    height: DISC,
    borderRadius: DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
  label: {
    color: colors.ink2,
    fontFamily: fonts.sansMedium,
    fontSize: 12,
    lineHeight: LABEL_LINE,
  },
  labelOn: { color: colors.ink, fontFamily: fonts.sansSemiBold },
  above: { flex: 1, backgroundColor: colors.canvas },
}));
