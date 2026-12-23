import { Pressable, View } from "react-native";
import { useTranslations } from "use-intl";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { PIN_LENGTH } from "./pin-choice";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"] as const;

export interface PinPadProps {
  value: string;
  onChange: (pin: string) => void;
  /** Called once with all six digits: the caller sends or checks it and clears `value`. */
  onComplete: (pin: string) => void;
  /** What is asked, read by VoiceOver ("Enter your PIN"). */
  label: string;
  disabled?: boolean;
}

/**
 * Six dots and the app's own number pad, like the web's PinPad: no text field, so iOS has nothing to offer to save in
 * the iCloud Keychain or to fill in, no keyboard cache and no text selection to copy from. The digits live in the
 * caller's state until it sends them, and the caller clears them then, when the screen loses focus and when the app
 * leaves the foreground.
 *
 * VoiceOver: the group says what is asked and how many digits are in ("3 of 6 digits"), never which; each key is a
 * button named after its digit, as on the system's own passcode pad, and pressing it announces nothing more.
 */
export function PinPad({ value, onChange, onComplete, label, disabled = false }: PinPadProps) {
  const styles = useStyles();
  const t = useTranslations("pin");
  const press = (key: (typeof KEYS)[number]) => {
    if (disabled || key === "") return;
    if (key === "back") return onChange(value.slice(0, -1));
    if (value.length >= PIN_LENGTH) return;
    const next = value + key;
    onChange(next);
    if (next.length === PIN_LENGTH) onComplete(next);
  };
  const progress = t("progress", { count: value.length, total: PIN_LENGTH });

  return (
    <View style={styles.wrap}>
      <View
        accessibilityLabel={label}
        accessibilityLiveRegion="polite"
        accessibilityValue={{ text: progress }}
        accessible
        style={styles.dots}
      >
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <View key={i} style={[styles.dot, i < value.length ? styles.filled : null]} />
        ))}
      </View>
      <View style={styles.grid}>
        {KEYS.map((key, i) =>
          key === "" ? (
            <View key={`gap-${i}`} style={styles.key} />
          ) : (
            <Pressable
              accessibilityLabel={key === "back" ? t("delete") : key}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              disabled={disabled}
              key={key}
              onPress={() => press(key)}
              style={({ pressed }) => [styles.key, styles.button, pressed ? styles.pressed : null]}
            >
              {key === "back" ? <Icon name="delete.left" /> : <Text variant="title">{key}</Text>}
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

const KEY = Math.max(MIN_TOUCH + 20, 64);

const useStyles = makeStyles(({ colors }) => ({
  wrap: { alignItems: "center", gap: space.xl },
  dots: { flexDirection: "row", justifyContent: "center", gap: space.md, minHeight: MIN_TOUCH },
  dot: {
    width: 16,
    height: 16,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.accentFg,
    alignSelf: "center",
  },
  filled: { backgroundColor: colors.accentFg },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: space.md,
    width: KEY * 3 + space.md * 2,
  },
  key: { width: KEY, height: KEY, alignItems: "center", justifyContent: "center" },
  button: { borderRadius: radii.pill, backgroundColor: colors.surface },
  pressed: { opacity: 0.6 },
}));
