import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { cover } from "./covers";
import { Icon } from "./icon";
import { useReducedMotion } from "./motion";
import { LoadingAs } from "./skeleton";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { MIN_TOUCH, radii, space, spacing } from "./tokens";

/**
 * Something inside a sheet that keeps a finger for itself (the stars' slide) holds the sheet still while it does:
 * the content does not scroll and the sheet does not close by a swipe until it lets go. Outside a sheet it does
 * nothing.
 */
const HoldContext = createContext<(held: boolean) => void>(() => undefined);
export const useSheetHold = () => useContext(HoldContext);

/**
 * A sheet over the screen: iOS's own page sheet (swipe down to close, VoiceOver's escape gesture too), with a title,
 * a close button and, pinned under the content, its one main button. The content scrolls and moves up for the
 * keyboard. Without animation under Reduce Motion. In the canvas colour of the appearance, like every screen. The
 * gesture handler needs a root of its own inside a modal, so the sheet has one.
 */
export function Sheet({
  open,
  title,
  subtitle,
  onClose,
  locked = false,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Something was sent and its outcome is told here: closing waits for it (the button, the swipe and the gesture). */
  locked?: boolean;
  children: ReactNode;
  /** Pinned under the scrolling content: the sheet's main button. */
  footer?: ReactNode;
}) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const t = useTranslations("common");
  const [held, setHeld] = useState(false);
  useEffect(() => (open ? cover() : undefined), [open]);
  const close = () => {
    if (held) return; // a finger is on a slide inside the sheet (useSheetHold)
    if (!locked) onClose();
  };
  return (
    <Modal
      animationType={reduced ? "none" : "slide"}
      onRequestClose={close}
      presentationStyle="pageSheet"
      visible={open}
    >
      <GestureHandlerRootView style={styles.fill}>
        <HoldContext.Provider value={setHeld}>
          <SafeAreaView edges={["bottom"]} style={styles.sheet}>
            <KeyboardAvoidingView behavior="padding" style={styles.fill}>
              <View style={styles.grabber} />
              <View style={styles.header}>
                <View style={styles.fill}>
                  <Text variant="headline">{title}</Text>
                  {subtitle ? (
                    <Text tone="ink2" variant="small">
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityLabel={t("close")}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: locked }}
                  disabled={locked}
                  hitSlop={8}
                  onPress={close}
                  style={({ pressed }) => [styles.close, pressed || locked ? styles.pressed : null]}
                >
                  <Icon color="ink2" name="xmark" size={16} weight="semibold" />
                </Pressable>
              </View>
              <ScrollView
                contentContainerStyle={styles.content}
                keyboardDismissMode="interactive"
                keyboardShouldPersistTaps="handled"
                scrollEnabled={!held}
              >
                <LoadingAs shape="lines">{children}</LoadingAs>
              </ScrollView>
              {footer ? <View style={styles.footer}>{footer}</View> : null}
            </KeyboardAvoidingView>
          </SafeAreaView>
        </HoldContext.Provider>
      </GestureHandlerRootView>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  sheet: { flex: 1, backgroundColor: colors.canvas },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 5,
    marginTop: space.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.hairline,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.lg,
    paddingBottom: space.md,
  },
  content: { padding: spacing.gutter, gap: space.xl, paddingBottom: space.xxl },
  footer: {
    gap: space.sm,
    paddingHorizontal: spacing.gutter,
    paddingVertical: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    backgroundColor: colors.canvas,
  },
  close: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
  pressed: { opacity: 0.7 },
}));
