import { SymbolView, type SFSymbol } from "expo-symbols";
import { useBoldText } from "./bold-text";
import { iconWeight, type IconWeight } from "./icon-weight";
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
  /** Only on purpose: by default a symbol is thin, light when small, regular with Bold Text (icon-weight.ts). */
  weight?: IconWeight;
}

/** An SF Symbol in a palette colour. Decorative: VoiceOver reads the label next to it, never the icon. */
export function Icon({ name, size = 22, color = "accentFg", tint, weight }: IconProps) {
  const { colors } = useTheme();
  const boldText = useBoldText();
  return (
    <SymbolView
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      name={name}
      size={size}
      tintColor={tint ?? colors[color]}
      weight={iconWeight(size, boldText, weight)}
    />
  );
}
