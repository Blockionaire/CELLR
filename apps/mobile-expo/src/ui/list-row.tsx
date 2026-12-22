import { Pressable, View } from "react-native";
import { Icon, type IconProps } from "./icon";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { MIN_TOUCH, space } from "./tokens";

export interface ListRowProps {
  title: string;
  subtitle?: string;
  /** A value on the right ("12 bottles"). */
  value?: string;
  icon?: IconProps["name"];
  onPress?: () => void;
  accessibilityHint?: string;
  /** For what cannot be undone: the title in the danger colour. */
  destructive?: boolean;
}

/**
 * A row of a list, as iOS draws it: at least 44 points high, a chevron when it leads somewhere, and one VoiceOver
 * element that reads the title, the subtitle and the value together.
 */
export function ListRow({
  title,
  subtitle,
  value,
  icon,
  onPress,
  accessibilityHint,
  destructive = false,
}: ListRowProps) {
  const styles = useStyles();
  const label = [title, subtitle, value].filter(Boolean).join(", ");
  const content = (
    <>
      {icon ? <Icon name={icon} size={20} color={destructive ? "danger" : "accentFg"} /> : null}
      <View style={styles.text}>
        <Text tone={destructive ? "danger" : "ink"}>{title}</Text>
        {subtitle ? (
          <Text tone="ink2" variant="small">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text tone="ink2" variant="small">
          {value}
        </Text>
      ) : null}
      {onPress ? <Icon color="ink3" name="chevron.right" size={14} weight="semibold" /> : null}
    </>
  );
  if (!onPress)
    return (
      <View accessible accessibilityLabel={label} style={styles.row}>
        {content}
      </View>
    );
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
    >
      {content}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: {
    minHeight: MIN_TOUCH + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
  },
  pressed: { backgroundColor: colors.raised },
  text: { flex: 1, gap: space.xxs },
}));
