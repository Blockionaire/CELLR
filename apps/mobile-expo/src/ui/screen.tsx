import type { ReactNode, Ref } from "react";
import {
  ScrollView,
  View,
  type RefreshControlProps,
  type ScrollViewInstance,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { makeStyles } from "./theme";
import { space, spacing } from "./tokens";

export interface ScreenProps {
  children: ReactNode;
  /** Scrolls, and lets a native large title collapse over it. On by default. */
  scroll?: boolean;
  /**
   * The safe-area edges this screen keeps clear itself. A tab screen keeps the top (the tab bar handles the
   * bottom); a screen under a navigation header keeps none.
   */
  edges?: readonly Edge[];
  refreshControl?: React.ReactElement<RefreshControlProps>;
  contentStyle?: StyleProp<ViewStyle>;
  /** For a screen that follows or drives its own scrolling (dragging a bottle, features/places/drag.tsx). */
  scroller?: Pick<
    ScrollViewProps,
    "onScroll" | "onContentSizeChange" | "scrollEnabled" | "scrollEventThrottle"
  > & { ref: Ref<ScrollViewInstance> };
}

/**
 * A screen on the canvas, clear of the notch, the Dynamic Island and the home indicator, whose fields stay above the
 * keyboard.
 */
export function Screen({
  children,
  scroll = true,
  edges = ["top"],
  refreshControl,
  contentStyle,
  scroller,
}: ScreenProps) {
  const styles = useStyles();
  return (
    <SafeAreaView edges={edges} style={styles.screen}>
      {scroll ? (
        <ScrollView
          // The keyboard never covers the field being typed in: iOS insets the scroll view by the keyboard's
          // height and scrolls the field into view; dragging the content down puts the keyboard away.
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={[styles.content, contentStyle]}
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
          {...scroller}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.fill, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { flexGrow: 1, padding: spacing.gutter, gap: space.lg },
  fill: { flex: 1 },
}));
