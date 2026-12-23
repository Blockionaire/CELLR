import {
  PHASE_TONE,
  formatStars,
  type DrinkPhase,
  type PhaseTone,
  type WineType,
} from "@cellr/domain";
import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  View,
  type AccessibilityActionEvent,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space, spacing, wineTints, type Palette } from "../../ui/tokens";
import { errorText, type ErrorText } from "./errors";
import { stepStars, tapStar } from "./forms";

/**
 * The small pieces the cellar's screens share. They are built from the base components (ui/) and the tokens; none
 * is needed outside the cellar yet, so they live here rather than in ui/.
 */

/** An error in the person's language (errors.ts). */
export function useErrorText(): (error: unknown) => string {
  const t = useTranslations("errors");
  return (error) => wordError(errorText(error), t);
}

export function wordError(text: ErrorText, t: (key: never) => string): string {
  return "text" in text ? text.text : t(text.key as never);
}

// ---- Sheet ----------------------------------------------------------------------------------------

/**
 * A sheet over the screen: iOS's own page sheet (swipe down to close, VoiceOver's escape gesture too), with a title
 * and a close button. Without animation under Reduce Motion.
 */
export function Sheet({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  /** Pinned under the scrolling content: the sheet's main button. */
  footer?: ReactNode;
}) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const tCommon = useTranslations("common");
  return (
    <Modal
      animationType={reduced ? "none" : "slide"}
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={open}
    >
      <SafeAreaView edges={["bottom"]} style={styles.sheet}>
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <View style={styles.sheetHeader}>
            <View style={styles.fill}>
              <Text variant="headline">{title}</Text>
              {subtitle ? (
                <Text tone="ink2" variant="small">
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityLabel={tCommon("close")}
              accessibilityRole="button"
              hitSlop={8}
              onPress={onClose}
              style={styles.iconButton}
            >
              <Icon color="ink2" name="xmark" size={18} weight="semibold" />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={styles.sheetContent}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

// ---- Chip ------------------------------------------------------------------------------------------

/** A choice that is on or off: at least 44 points high, its state read by VoiceOver. */
export function Chip({
  label,
  selected,
  onPress,
  count,
  dot,
  accessibilityLabel,
  removable = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  count?: number;
  /** A colour beside the word (a wine's type): decoration only. */
  dot?: string;
  accessibilityLabel?: string;
  /** Shows a × (an active filter that is taken off with a tap). */
  removable?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={
        accessibilityLabel ?? (count === undefined ? label : `${label}, ${count}`)
      }
      accessibilityRole={removable ? "button" : "togglebutton"}
      accessibilityState={removable ? undefined : { checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : null,
        pressed ? styles.pressed : null,
      ]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <Text tone={selected ? "onAccent" : "ink"} variant="small" weight="medium">
        {label}
        {count === undefined ? "" : `  ${count}`}
      </Text>
      {removable ? <Icon color={selected ? "accentInk" : "ink2"} name="xmark" size={12} /> : null}
    </Pressable>
  );
}

/** A row of chips that wraps. */
export function ChipGroup({ title, children }: { title?: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.group}>
      {title ? (
        <Text accessibilityRole="header" tone="ink2" variant="small" weight="medium">
          {title}
        </Text>
      ) : null}
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

// ---- Wine type and drinking phase -------------------------------------------------------------------

const TINT: Record<WineType, string> = {
  red: wineTints.wineRed,
  white: wineTints.wineWhite,
  rose: wineTints.wineRose,
  sparkling: wineTints.wineSparkling,
  orange: wineTints.wineOrange,
  dessert: wineTints.wineDessert,
  fortified: wineTints.wineFortified,
};
export const tintOf = (type: WineType): string => TINT[type];

const TONE_COLOURS: Record<
  PhaseTone,
  { dot: keyof Palette; bg: keyof Palette; ink: keyof Palette }
> = {
  young: { dot: "young", bg: "youngBg", ink: "youngInk" },
  ready: { dot: "ready", bg: "readyBg", ink: "readyInk" },
  peak: { dot: "peak", bg: "peakBg", ink: "peakInk" },
  fading: { dot: "fading", bg: "fadingBg", ink: "fadingInk" },
  danger: { dot: "danger", bg: "raised", ink: "danger" },
  muted: { dot: "ink3", bg: "raised", ink: "ink2" },
};

/** The colour of a drinking phase (the domain's PHASE_TONE): decoration beside the phase's words. */
export function usePhaseColours(phase: DrinkPhase) {
  const { colors } = useTheme();
  const tone = TONE_COLOURS[PHASE_TONE[phase]];
  return { dot: colors[tone.dot], bg: colors[tone.bg], ink: colors[tone.ink] };
}

/** "● At its best", as a pill. */
export function PhasePill({ phase }: { phase: DrinkPhase }) {
  const styles = useStyles();
  const t = useTranslations("drink");
  const colour = usePhaseColours(phase);
  return (
    <View style={[styles.pill, { backgroundColor: colour.bg }]}>
      <View style={[styles.dot, { backgroundColor: colour.dot }]} />
      <Text style={{ color: colour.ink }} variant="caption" weight="semibold">
        {t(`phase.${phase}`)}
      </Text>
    </View>
  );
}

/** "● At its best" in a line of text, quietly. Nothing for a wine without a window. */
export function PhaseLabel({ phase }: { phase: DrinkPhase }) {
  const styles = useStyles();
  const t = useTranslations("drink");
  const colour = usePhaseColours(phase);
  if (phase === "unknown") return null;
  return (
    <View style={styles.inline}>
      <View style={[styles.dot, { backgroundColor: colour.dot }]} />
      <Text tone="ink2" variant="caption">
        {t(`phase.${phase}`)}
      </Text>
    </View>
  );
}

// ---- Stars -----------------------------------------------------------------------------------------

/** Stars for a score (1..10, half stars): full, half or empty. Decorative: the label says the number. */
export function Stars({ score, size = 16 }: { score: number; size?: number }) {
  const styles = useStyles();
  const stars = score / 2;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.inline}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon
          color="accentFg"
          key={n}
          name={stars >= n ? "star.fill" : stars >= n - 0.5 ? "star.leadinghalf.filled" : "star"}
          size={size}
        />
      ))}
    </View>
  );
}

/**
 * Setting stars: five targets of 44 points (tap a star; tap it again for half a star), and for VoiceOver one
 * adjustable element that goes up and down in half stars.
 */
export function StarsInput({
  score,
  onChange,
}: {
  score: number | null;
  onChange: (score: number | null) => void;
}) {
  const styles = useStyles();
  const t = useTranslations("tasting");
  const tCellar = useTranslations("mobile.cellar");
  const stars = score === null ? 0 : score / 2;
  const value = score === null ? tCellar("noStars") : t("rated", { stars: formatStars(score) });
  const onAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === "increment") onChange(stepStars(score, 1));
    if (event.nativeEvent.actionName === "decrement") onChange(stepStars(score, -1));
  };
  return (
    <View style={styles.group}>
      <View
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        accessibilityHint={tCellar("starsHint")}
        accessibilityLabel={t("ratingLabel")}
        accessibilityRole="adjustable"
        accessibilityValue={{ text: value }}
        accessible
        onAccessibilityAction={onAction}
        style={styles.starsRow}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            hitSlop={2}
            key={n}
            onPress={() => onChange(tapStar(score, n))}
            style={styles.starTarget}
          >
            <Icon
              color="accentFg"
              name={
                stars >= n ? "star.fill" : stars >= n - 0.5 ? "star.leadinghalf.filled" : "star"
              }
              size={32}
            />
          </Pressable>
        ))}
      </View>
      <View style={styles.between}>
        <Text tone="ink2" variant="small">
          {value}
        </Text>
        {score !== null ? (
          <Button kind="quiet" label={tCellar("noStars")} onPress={() => onChange(null)} />
        ) : null}
      </View>
    </View>
  );
}

// ---- Sections, facts, notices, fields ---------------------------------------------------------------

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <View style={styles.between}>
        <Text style={styles.fill} variant="title" serif>
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

/** Label and value rows ("Region · Bordeaux"), read as one by VoiceOver. */
export function Facts({ rows }: { rows: readonly (readonly [string, string])[] }) {
  const styles = useStyles();
  return (
    <View>
      {rows.map(([label, value]) => (
        <View accessibilityLabel={`${label}: ${value}`} accessible key={label} style={styles.fact}>
          <Text style={styles.fill} tone="ink2" variant="small">
            {label}
          </Text>
          <Text style={styles.factValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * A failure, or an outcome to know about, with its way forward: the words, then (when given) a button. Polite live
 * region, so VoiceOver reads it when it appears.
 */
export function Notice({
  tone = "danger",
  message,
  note,
  action,
}: {
  tone?: "danger" | "ok" | "info";
  message: string;
  /** A second line: why trying again is safe. */
  note?: string | null;
  action?: { label: string; onPress: () => void; busy?: boolean } | undefined;
}) {
  const styles = useStyles();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        tone === "ok" ? styles.noticeOk : tone === "info" ? styles.noticeInfo : styles.noticeDanger,
      ]}
    >
      <Text accessibilityRole="alert" tone={tone === "danger" ? "danger" : "ink"} variant="small">
        {message}
      </Text>
      {note ? (
        <Text tone="ink2" variant="small">
          {note}
        </Text>
      ) : null}
      {action ? (
        <Button
          busy={action.busy ?? false}
          kind="secondary"
          label={action.label}
          onPress={action.onPress}
        />
      ) : null}
    </View>
  );
}

/** A text field with its label above it, as the web's Field. */
export function Field({
  label,
  ...input
}: { label: string } & Omit<TextInputProps, "style" | "placeholderTextColor">) {
  const { shared, colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Text tone="ink2" variant="small" weight="medium">
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.ink3}
        style={shared.input}
        {...input}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  sheet: { flex: 1, backgroundColor: colors.canvas },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.xl,
    paddingBottom: space.md,
  },
  sheetContent: { padding: spacing.gutter, gap: space.xl, paddingBottom: space.xxl },
  sheetFooter: {
    gap: space.sm,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.md,
    paddingBottom: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    backgroundColor: colors.canvas,
  },
  iconButton: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
  chip: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  pressed: { opacity: 0.75 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  group: { gap: space.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs + 2,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
  },
  inline: { flexDirection: "row", alignItems: "center", gap: space.xs + 2 },
  starsRow: { flexDirection: "row", justifyContent: "center", gap: space.xs },
  starTarget: {
    minWidth: MIN_TOUCH + 8,
    minHeight: MIN_TOUCH + 8,
    alignItems: "center",
    justifyContent: "center",
  },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  section: {
    gap: space.md,
    paddingVertical: space.xl,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  fact: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  factValue: { flexShrink: 1, textAlign: "right" },
  notice: { gap: space.sm, padding: space.lg, borderRadius: radii.tile },
  noticeDanger: { backgroundColor: colors.raised },
  noticeOk: { backgroundColor: colors.readyBg },
  noticeInfo: { backgroundColor: colors.peakBg },
  field: { gap: space.xs + 2 },
}));
