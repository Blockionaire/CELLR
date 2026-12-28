import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
  type ReactNode,
} from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { cover } from "./covers";
import { Icon } from "./icon";
import { useKeyboardShown } from "./keyboard";
import { useScreenReader } from "./screen-reader";
import { useReducedMotion } from "./motion";
import { sheetOpened } from "./open-sheets";
import { LoadingAs } from "./skeleton";
import { Text } from "./text";
import { SheetHolds } from "./sheet-holds";
import { makeStyles } from "./theme";
import { MIN_TOUCH, radii, space, spacing } from "./tokens";

/**
 * Something inside a sheet that keeps a finger for itself (the stars' slide, the chart's drag or lift) holds the sheet
 * still while it does: the content does not scroll and the sheet does not close by a swipe until it lets go. Each
 * caller holds under its own name (sheet-holds.ts), so one letting go never frees the sheet while another holds it,
 * and its hold goes when it unmounts, even mid-gesture: a sheet can never stay held by something no longer there.
 * The close button always works. Outside a sheet it does nothing.
 */
const HoldContext = createContext<(who: string, held: boolean) => void>(() => undefined);
export function useSheetHold(): (held: boolean) => void {
  const who = useId();
  const holdAs = useContext(HoldContext);
  useEffect(() => () => holdAs(who, false), [holdAs, who]);
  return useCallback((held: boolean) => holdAs(who, held), [holdAs, who]);
}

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
  onGone,
  locked = false,
  children,
  footer,
  pinned,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** The sheet has left the screen: only from then on can iOS show a page that is a sheet itself (the scanner). */
  onGone?: () => void;
  /** Something was sent and its outcome is told here: closing waits for it (the button, the swipe and the gesture). */
  locked?: boolean;
  children: ReactNode;
  /** Pinned under the scrolling content: the sheet's main button. */
  footer?: ReactNode;
  /**
   * Kept in sight at the top while the content under it scrolls (a picture of what the form makes), except while the
   * keyboard is up (it scrolls away with the rest, so the field being typed in has the room) and while VoiceOver is
   * on (a view that stays put while the rest scrolls confuses its reading order and its three-finger scroll).
   */
  pinned?: ReactNode;
}) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  // asked only by a sheet that pins something: no other sheet is drawn again for the keyboard
  const typing = useKeyboardShown(pinned !== undefined);
  const reader = useScreenReader(pinned !== undefined);
  const t = useTranslations("common");
  const [holds] = useState(() => new SheetHolds());
  const [held, setHeld] = useState(false);
  useEffect(() => (open ? sheetOpened() : undefined), [open]);
  useEffect(() => (open ? cover() : undefined), [open]);
  const holdAs = useCallback((who: string, on: boolean) => setHeld(holds.set(who, on)), [holds]);
  // a swipe down (or VoiceOver's escape) waits while a finger is on a slide inside the sheet (useSheetHold)
  const swipe = () => {
    if (held) return;
    if (!locked) onClose();
  };
  // the close button always closes, held or not: only a send in flight (locked) makes it wait
  const close = () => {
    if (!locked) onClose();
  };
  return (
    <Modal
      animationType={reduced ? "none" : "slide"}
      onDismiss={onGone}
      onRequestClose={swipe}
      presentationStyle="pageSheet"
      visible={open}
    >
      <GestureHandlerRootView style={styles.fill}>
        <HoldContext.Provider value={holdAs}>
          <SafeAreaView edges={["bottom"]} style={styles.sheet}>
            <KeyboardAvoidingView behavior="padding" style={styles.fill}>
              <View style={styles.grabber} />
              <View style={styles.header}>
                <View style={styles.fill}>
                  <Text variant="headline">{title}</Text>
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
                stickyHeaderIndices={pinned && !typing && !reader ? [subtitle ? 1 : 0] : undefined}
              >
                {/* what the sheet is about (a wine's name) scrolls with it: at the largest text a long name
                    would otherwise fill the fixed header and leave no room for the body */}
                {subtitle ? (
                  <Text style={styles.subtitle} tone="ink2" variant="small">
                    {subtitle}
                  </Text>
                ) : null}
                {pinned ? <View style={styles.pinned}>{pinned}</View> : null}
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
  // opaque and the sheet's full width, so what scrolls under it does not show through, at its sides either
  pinned: {
    backgroundColor: colors.canvas,
    marginHorizontal: -spacing.gutter,
    paddingHorizontal: spacing.gutter,
    // clear of the title above and the content below
    paddingVertical: space.sm,
  },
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
  // close under the title it belongs to, before the body's own spacing
  subtitle: { marginTop: -spacing.gutter, marginBottom: -space.md },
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
