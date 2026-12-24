import type { RackUnit } from "@cellr/domain";
import { View } from "react-native";
import Svg, { Circle, Text as SvgText } from "react-native-svg";
import { useTheme } from "../../ui/theme";
import { fonts } from "../../ui/tokens";
import { WINE_TINT } from "./kinds";

/**
 * A place's tile as the web draws it (apps/web/src/features/cellar/racks-view.tsx, FillRing and SlotPreview): how full
 * it is as a ring with the number of bottles in the middle, and every spot as a tiny dot, taken ones in their wine's
 * colour. Both are decorative: the tile's own label says the name, the kind and how full it is.
 */

const RING = 56;
const R = 22;
const C = 2 * Math.PI * R;

export function FillRing({ unit }: { unit: RackUnit }) {
  const { colors } = useTheme();
  const share = unit.capacity > 0 ? Math.min(1, unit.used / unit.capacity) : 0;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      <Svg height={RING} viewBox="0 0 56 56" width={RING}>
        <Circle cx={28} cy={28} fill="none" r={R} stroke={colors.hairline} strokeWidth={5} />
        {share > 0 ? (
          <Circle
            cx={28}
            cy={28}
            fill="none"
            r={R}
            rotation={-90}
            origin="28, 28"
            stroke={colors.accentFg}
            strokeDasharray={`${share * C} ${C}`}
            strokeLinecap="round"
            strokeWidth={5}
          />
        ) : null}
        <SvgText
          alignmentBaseline="central"
          fill={colors.ink}
          fontFamily={fonts.display}
          fontSize={20}
          textAnchor="middle"
          x={28}
          y={29}
        >
          {String(unit.used)}
        </SvgText>
      </Svg>
    </View>
  );
}

const STEP = 9;
/** The dot map is never wider than this; a wide place's dots shrink to fit. */
const PREVIEW_MAX = 144;

export function SlotPreview({ unit }: { unit: RackUnit }) {
  const { colors } = useTheme();
  if (unit.rows <= 0 || unit.cols <= 0) return null;
  const filled = new Map<string, RackUnit["bottles"][number]["type"]>();
  for (const b of unit.bottles)
    if (b.row !== null && b.col !== null) filled.set(`${b.row}:${b.col}`, b.type);
  const width = Math.min(unit.cols * STEP, PREVIEW_MAX);
  const height = (width / (unit.cols * STEP)) * unit.rows * STEP;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      <Svg height={height} viewBox={`0 0 ${unit.cols * STEP} ${unit.rows * STEP}`} width={width}>
        {Array.from({ length: unit.rows * unit.cols }, (_, i) => {
          const row = Math.floor(i / unit.cols) + 1;
          const col = (i % unit.cols) + 1;
          const type = filled.get(`${row}:${col}`);
          return (
            <Circle
              cx={(col - 1) * STEP + STEP / 2}
              cy={(row - 1) * STEP + STEP / 2}
              fill={type ? WINE_TINT[type] : "none"}
              key={i}
              r={3}
              stroke={type ? "none" : colors.ink3}
              strokeOpacity={0.55}
              strokeWidth={1}
            />
          );
        })}
      </Svg>
    </View>
  );
}
