import type { ReactNode, Ref } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
  type RefreshControlProps,
  type ScrollViewInstance,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets, type Edge } from "react-native-safe-area-context";
import { usePageLight } from "./page-light";
import { clearOf, useTabBarSpace } from "./tab-bar-space";
import { makeStyles } from "./theme";
import { space, spacing } from "./tokens";

export interface ScreenProps {
  children: ReactNode;
  /** Scrolls, and lets a native large title collapse over it. On by default. */
  scroll?: boolean;
  /**
   * The safe-area edges this screen keeps clear itself. A tab screen keeps the top; a screen under a navigation
   * header keeps none. The room for the tab bar, under which a tab's page scrolls, is made here for every screen.
   */
  edges?: readonly Edge[];
  refreshControl?: React.ReactElement<RefreshControlProps>;
  contentStyle?: StyleProp<ViewStyle>;
  /** Children kept in sight at the top while the rest scrolls under them (ScrollView's own); scrolling screens only. */
  stickyHeaderIndices?: number[] | undefined;
  /** For a screen that follows or drives its own scrolling (dragging a bottle, features/places/drag.tsx). */
  scroller?: Pick<
    ScrollViewProps,
    "onScroll" | "onLayout" | "onContentSizeChange" | "scrollEnabled" | "scrollEventThrottle"
  > & { ref: Ref<ScrollViewInstance> };
}

/**
 * A screen on the canvas, clear of the notch, the Dynamic Island and the home indicator, whose fields stay above the
 * keyboard. On dark the page's light falls behind it (ui/page-light.tsx).
 */
export function Screen({
  children,
  scroll = true,
  edges = ["top"],
  refreshControl,
  contentStyle,
  stickyHeaderIndices,
  scroller,
}: ScreenProps) {
  const styles = useStyles();
  const light = usePageLight(edges.includes("top") ? "top" : "bar");
  const bar = useTabBarSpace();
  // A page that scrolls gets the home indicator's part of the bar from iOS itself (contentInsetAdjustmentBehavior).
  const home = useSafeAreaInsets().bottom;
  const space = scroll ? Math.max(0, bar - home) : bar;
  const inside = [styles.content, scroll ? null : styles.fill, contentStyle];
  const content = space > 0 ? [inside, clearOf(StyleSheet.flatten(inside), space)] : inside;
  return (
    <SafeAreaView edges={edges} style={[styles.screen, light]}>
      {scroll ? (
        <ScrollView
          // The keyboard never covers the field being typed in: iOS insets the scroll view by the keyboard's
          // height and scrolls the field into view; dragging the content down puts the keyboard away.
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={content}
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
          scrollIndicatorInsets={{ bottom: space }}
          stickyHeaderIndices={stickyHeaderIndices}
          {...scroller}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={content}>{children}</View>
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { flexGrow: 1, padding: spacing.gutter, gap: space.lg },
  fill: { flex: 1 },
}));
