import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "./icon";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { MIN_TOUCH, space } from "./tokens";

/**
 * A part of a page that stays folded until it is asked for (the web's <details>): its serif title and one quiet line,
 * the whole row the target, with a chevron that points the way. VoiceOver reads it as one button that says whether it is
 * open. Nothing animates.
 *
 * Its content is made at the first opening and then only hidden (from VoiceOver too) while folded: what is under way or
 * waiting in it, a photo that could not be saved, is still there when it is opened again.
 */
export function Fold({
  title,
  description,
  initiallyOpen = false,
  onToggle,
  children,
}: {
  title: string;
  description?: string;
  initiallyOpen?: boolean;
  /** Told each time it is opened or folded. */
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(initiallyOpen);
  const [made, setMade] = useState(initiallyOpen);
  return (
    <View style={styles.fold}>
      <Pressable
        accessibilityLabel={[title, description].filter(Boolean).join(". ")}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen(!open);
          setMade(true);
          onToggle?.(!open);
        }}
        style={({ pressed }) => [styles.header, pressed ? styles.pressed : null]}
      >
        <View style={styles.words}>
          <Text serif variant="title">
            {title}
          </Text>
          {description ? (
            <Text tone="ink2" variant="small">
              {description}
            </Text>
          ) : null}
        </View>
        <Icon
          color="ink3"
          name={open ? "chevron.up" : "chevron.down"}
          size={16}
          weight="semibold"
        />
      </Pressable>
      {made ? (
        <View
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? "auto" : "no-hide-descendants"}
          style={open ? styles.content : styles.folded}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fold: { gap: space.md, paddingTop: space.lg, borderTopWidth: 1, borderTopColor: colors.hairline },
  header: { minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", gap: space.md },
  pressed: { opacity: 0.7 },
  words: { flex: 1, gap: space.xxs },
  content: { gap: space.xl },
  folded: { display: "none" },
}));
