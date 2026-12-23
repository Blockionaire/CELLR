import { useId } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";

/**
 * A soft radial light, the web's `radial-gradient(…)` backgrounds (the hero's candlelight, the pool of colour under a
 * bottle, the stage behind a bottle picture), drawn with react-native-svg over the whole of its parent unless
 * `style` places it. Always decoration.
 *
 * `cx`, `cy` are the centre and `rx`, `ry` the radii, as fractions of the box; `stops` go from the centre outwards.
 */
export function Glow({
  stops,
  cx = 0.5,
  cy = 0.5,
  rx = 0.5,
  ry = 0.5,
  style,
}: {
  stops: readonly { offset: number; color: string; opacity?: number }[];
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const id = `glow${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, style]}
    >
      <Svg height="100%" width="100%">
        <Defs>
          <RadialGradient
            cx={`${cx * 100}%`}
            cy={`${cy * 100}%`}
            id={id}
            rx={`${rx * 100}%`}
            ry={`${ry * 100}%`}
          >
            {stops.map((stop) => (
              <Stop
                key={stop.offset}
                offset={stop.offset}
                stopColor={stop.color}
                stopOpacity={stop.opacity ?? 1}
              />
            ))}
          </RadialGradient>
        </Defs>
        <Rect fill={`url(#${id})`} height="100%" width="100%" />
      </Svg>
    </View>
  );
}
