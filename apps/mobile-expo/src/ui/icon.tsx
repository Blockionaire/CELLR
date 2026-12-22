import { SymbolView, type SFSymbol } from "expo-symbols";
import { useTheme } from "./theme";
import type { Palette } from "./tokens";

export interface IconProps {
  /** An SF Symbol (https://developer.apple.com/sf-symbols/). */
  name: SFSymbol;
  size?: number;
  /** A colour of the palette; the accent by default. */
  color?: keyof Palette;
  weight?: "regular" | "medium" | "semibold";
}

/** An SF Symbol in a palette colour. Decorative: VoiceOver reads the label next to it, never the icon. */
export function Icon({ name, size = 22, color = "accentFg", weight = "regular" }: IconProps) {
  const { colors } = useTheme();
  return (
    <SymbolView
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      name={name}
      size={size}
      tintColor={colors[color]}
      weight={weight}
    />
  );
}
