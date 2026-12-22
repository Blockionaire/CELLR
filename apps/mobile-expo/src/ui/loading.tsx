import { ActivityIndicator, View } from "react-native";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { space } from "./tokens";

/** Waiting for something whose length is unknown: a spinner and, for VoiceOver and for everyone, what it is. */
export function Loading({ label, cover = false }: { label: string; cover?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      accessible
      style={[styles.centered, cover ? styles.cover : null]}
    >
      <ActivityIndicator color={colors.accentFg} />
      <Text tone="ink2" variant="small">
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md },
  cover: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.canvas,
  },
}));
