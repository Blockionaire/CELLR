import { SymbolView, type SFSymbol } from "expo-symbols";
import { useTheme } from "./theme";
import type { Palette } from "./tokens";

export interface IconProps {
  /** An SF Symbol, by the name Apple's SF Symbols app shows. */
  name: SFSymbol;
  size?: number;
  /** A colour of the palette; the accent by default. */
  color?: keyof Palette;
  /** A colour outside the palette, for a surface that is the same in both appearances (the hero card). */
  tint?: string;
  weight?: "regular" | "medium" | "semibold";
}

/** An SF Symbol in a palette colour. Decorative: VoiceOver reads the label next to it, never the icon. */
export function Icon({ name, size = 22, color = "accentFg", tint, weight = "regular" }: IconProps) {
  const { colors } = useTheme();
  return (
    <SymbolView
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      name={name}
      size={size}
      tintColor={tint ?? colors[color]}
      weight={weight}
    />
  );
}
