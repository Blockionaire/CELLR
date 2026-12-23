import type { ReactNode } from "react";
import { View, type DimensionValue } from "react-native";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { radii, space } from "./tokens";

/** A bar for a share of 0 to 1, as the web's lists draw them: decoration, the figure is always written beside it. */
export function Meter({
  share,
  colour,
  height = 8,
}: {
  share: number;
  /** Default: the accent. */
  colour?: string | undefined;
  height?: number;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const width: DimensionValue = `${Math.max(0, Math.min(1, share)) * 100}%`;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.track, { height }]}
    >
      <View
        style={[
          styles.bar,
          { width, minWidth: share > 0 ? height : 0, backgroundColor: colour ?? colors.accent },
        ]}
      />
    </View>
  );
}

/**
 * A row of such a list: its name, the bar and the figure on one line, one VoiceOver element. With large type the name
 * takes its own line above the bar (the row wraps), so neither is cut off.
 */
export function MeterRow({
  label,
  share,
  figure,
  colour,
  spoken,
}: {
  label: string;
  share: number;
  figure: ReactNode;
  colour?: string | undefined;
  /** What VoiceOver reads for the row. */
  spoken: string;
}) {
  const styles = useStyles();
  return (
    <View accessibilityLabel={spoken} accessible style={styles.row}>
      <Text style={styles.name} variant="small">
        {label}
      </Text>
      <View style={styles.meter}>
        <Meter colour={colour} share={share} />
      </View>
      {typeof figure === "string" || typeof figure === "number" ? (
        <Text style={styles.figure} variant="small" weight="medium">
          {figure}
        </Text>
      ) : (
        figure
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  track: { flex: 1, borderRadius: radii.pill, overflow: "hidden", backgroundColor: colors.raised },
  bar: { height: "100%", borderRadius: radii.pill },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md },
  name: { flexGrow: 1, flexShrink: 1, flexBasis: 110 },
  meter: { flexGrow: 1, flexShrink: 1, flexBasis: 110, flexDirection: "row" },
  figure: { minWidth: 28, textAlign: "right" },
}));
