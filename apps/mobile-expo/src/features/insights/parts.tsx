import type { ReactNode } from "react";
import { View } from "react-native";
import { Card } from "../../ui/card";
import { RollingNumber } from "../../ui/rolling-number";
import { Eyebrow, Text, type Tone } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";

/** A titled part within a card of Insights. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.part}>
      <Eyebrow accessibilityRole="header">{title}</Eyebrow>
      {children}
    </View>
  );
}

/** One figure on a card of its own, read as one sentence. */
export function Tile({
  label,
  value,
  note,
  noteTone = "ink2",
  big = false,
}: {
  label: string;
  value: string;
  note?: string | undefined;
  noteTone?: Tone;
  big?: boolean;
}) {
  const styles = useStyles();
  return (
    <Card style={styles.tile}>
      <View
        accessibilityLabel={[`${label}: ${value}`, note].filter(Boolean).join(", ")}
        accessible
        style={styles.tileText}
      >
        <RollingNumber text={value} variant={big ? "display" : "headline"} />
        <Text tone="ink2" variant="small">
          {label}
        </Text>
        {note ? (
          <Text tone={noteTone} variant="caption">
            {note}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  part: { gap: space.md, paddingTop: space.xl },
  // two to a row; one a row when the type is large
  tile: { flexGrow: 1, flexBasis: 140, padding: space.lg },
  tileText: { gap: space.xs },
}));
