import { useRef, type ComponentRef } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useTranslations } from "use-intl";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { PIN_LENGTH, pinDigits } from "./pin-choice";

export interface PinFieldProps {
  value: string;
  onChange: (pin: string) => void;
  /** Called once all six digits are in. */
  onComplete?: (pin: string) => void;
  /** What the field is for, read by VoiceOver ("Enter your PIN"). */
  label: string;
  editable?: boolean;
  autoFocus?: boolean;
}

/**
 * Six digits, shown as dots. The digits are typed into a number pad whose own text is invisible, and the field is
 * not a password field on purpose: iOS then offers neither to save the PIN in the iCloud Keychain nor to fill one in,
 * so the PIN is never kept on the device. It lives in the screen's state until it is sent, and goes then.
 */
export function PinField({
  value,
  onChange,
  onComplete,
  label,
  editable = true,
  autoFocus = false,
}: PinFieldProps) {
  const styles = useStyles();
  const t = useTranslations("pin");
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const change = (text: string) => {
    const pin = pinDigits(text);
    onChange(pin);
    if (pin.length === PIN_LENGTH && pin !== value) onComplete?.(pin);
  };
  return (
    <Pressable
      accessibilityHint={t("progress", { count: value.length, total: PIN_LENGTH })}
      accessibilityLabel={label}
      onPress={() => input.current?.focus()}
      style={styles.wrap}
    >
      <View importantForAccessibility="no-hide-descendants" style={styles.dots}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <View key={i} style={[styles.dot, i < value.length ? styles.filled : null]} />
        ))}
      </View>
      <TextInput
        accessibilityLabel={label}
        autoComplete="off"
        autoCorrect={false}
        autoFocus={autoFocus}
        caretHidden
        contextMenuHidden
        editable={editable}
        importantForAutofill="no"
        inputMode="numeric"
        keyboardType="number-pad"
        maxLength={PIN_LENGTH}
        onChangeText={change}
        ref={input}
        spellCheck={false}
        style={styles.input}
        textContentType="none"
        value={value}
      />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { minHeight: MIN_TOUCH + 12, justifyContent: "center" },
  dots: { flexDirection: "row", justifyContent: "center", gap: space.md },
  dot: {
    width: 16,
    height: 16,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.accentFg,
  },
  filled: { backgroundColor: colors.accentFg },
  // Over the dots, the full size of the field, so a tap anywhere focuses it; its own text is never seen.
  input: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    color: "transparent",
    opacity: 0.02,
    fontSize: 1,
  },
}));
