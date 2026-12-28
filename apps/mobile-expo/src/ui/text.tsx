import { Children, isValidElement, type ComponentRef, type ReactNode, type Ref } from "react";
import { Text as NativeText, type TextProps as NativeTextProps } from "react-native";
import { useAnnounce } from "./announce";
import { useTheme } from "./theme";
import { fonts, typeScale, type TypeVariant } from "./tokens";

export type Tone = "ink" | "ink2" | "ink3" | "accent" | "bronze" | "danger" | "ok" | "onAccent";
export type Weight = "regular" | "medium" | "semibold";

export interface TextProps extends NativeTextProps {
  /** A step of the web's type scale. `headline`, `display` and `hero` are set in the serif and read as headings. */
  variant?: TypeVariant;
  tone?: Tone;
  weight?: Weight;
  /** The serif (Instrument Serif) for any step; the large steps use it by default. */
  serif?: boolean;
  /** The native text, for moving VoiceOver's focus to it (AccessibilityInfo.sendAccessibilityEvent). */
  ref?: Ref<ComponentRef<typeof NativeText>> | undefined;
}

const SERIF: ReadonlySet<TypeVariant> = new Set(["headline", "display", "hero"]);
/**
 * Large type grows with Dynamic Type too, but less, so that a title still fits on the screen at the largest sizes.
 * Body text grows without a limit.
 */
const MAX_SCALE: Partial<Record<TypeVariant, number>> = { hero: 1.3, display: 1.4, headline: 1.6 };

/** The words of a Text's children (nested Texts included), for VoiceOver. */
export function wordsOf(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) =>
      typeof child === "string" || typeof child === "number"
        ? String(child)
        : isValidElement<{ children?: ReactNode }>(child)
          ? wordsOf(child.props.children)
          : "",
    )
    .join("");
}

/**
 * Text in CELLR's type: the right family, size, line height and colour for both appearances. With
 * `accessibilityLiveRegion` (which iOS ignores: it is Android's) its words are also announced to VoiceOver when they
 * appear or change, so a line that says what happened is heard on the iPhone too.
 */
export function Text({
  variant = "body",
  tone = "ink",
  weight = "regular",
  serif,
  style,
  ...rest
}: TextProps) {
  const { colors } = useTheme();
  const live =
    rest.accessibilityLiveRegion !== undefined && rest.accessibilityLiveRegion !== "none";
  useAnnounce(live ? wordsOf(rest.children) : null);
  const display = serif ?? SERIF.has(variant);
  const fontFamily = display
    ? fonts.display
    : weight === "semibold"
      ? fonts.sansSemiBold
      : weight === "medium"
        ? fonts.sansMedium
        : fonts.sans;
  const color =
    tone === "accent" ? colors.accentFg : tone === "onAccent" ? colors.accentInk : colors[tone];
  return (
    <NativeText
      accessibilityRole={SERIF.has(variant) ? "header" : undefined}
      maxFontSizeMultiplier={MAX_SCALE[variant]}
      style={[{ color, fontFamily, ...typeScale[variant] }, style]}
      {...rest}
    />
  );
}

/** The small bronze line above a title ("COMING SOON"): the web's `eyebrow`. */
export function Eyebrow({ style, ...rest }: Omit<TextProps, "variant" | "tone">) {
  return (
    <Text
      style={[{ letterSpacing: 1.7, textTransform: "uppercase" }, style]}
      tone="bronze"
      variant="caption"
      weight="medium"
      {...rest}
    />
  );
}
