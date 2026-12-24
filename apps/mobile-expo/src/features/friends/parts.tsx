import { formatVintage, type PersonCard, type WineType } from "@cellr/domain";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { BottleTile, labelMark } from "../../ui/bottle";
import { Card } from "../../ui/card";
import { Icon } from "../../ui/icon";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { nameOf, underName } from "./copy";
import { avatarColours, initialOf, type Bar } from "./model";

/** The small pieces only the friends area uses, after the web's apps/web/src/features/friends/person.tsx. */

/** A round monogram in a colour of its own, so a list of friends is not a list of identical dots. Decoration. */
export function PersonAvatar({ person, size = 44 }: { person: PersonCard; size?: number }) {
  const { scheme } = useTheme();
  const colour = avatarColours(person.userId, scheme);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colour.background,
      }}
    >
      <Text
        maxFontSizeMultiplier={1}
        serif
        style={{ color: colour.ink }}
        variant={size > 60 ? "display" : "title"}
      >
        {initialOf(person)}
      </Text>
    </View>
  );
}

/** One person in a list: avatar, name, @handle and a detail. What can be done with them goes under it (`children`). */
export function PersonRow({
  person,
  detail,
  t,
  children,
  onPress,
  hint,
}: {
  person: PersonCard;
  detail?: string | null;
  t: Translate;
  children?: ReactNode;
  /** The whole row leads somewhere. */
  onPress?: () => void;
  hint?: string;
}) {
  const styles = useStyles();
  const name = nameOf(t, person);
  const under = underName(t, person, detail);
  const label = [name, under].filter(Boolean).join(", ");
  const content = (
    <>
      <PersonAvatar person={person} />
      <View style={styles.fill}>
        <Text weight="medium">{name}</Text>
        {under ? (
          <Text tone="ink3" variant="small">
            {under}
          </Text>
        ) : null}
      </View>
    </>
  );
  return (
    <View style={styles.person}>
      {onPress ? (
        <Pressable
          accessibilityHint={hint}
          accessibilityLabel={label}
          accessibilityRole="button"
          onPress={onPress}
          style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
        >
          {content}
          <Icon color="ink3" name="chevron.right" size={14} weight="semibold" />
        </Pressable>
      ) : (
        <View accessibilityLabel={label} accessible style={styles.row}>
          {content}
        </View>
      )}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  );
}

/** A friend to tick: avatar, name, and a round check on the right. A checkbox for VoiceOver. */
export function FriendCheck({
  friend,
  checked,
  onChange,
  disabled = false,
  t,
}: {
  friend: PersonCard;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  t: Translate;
}) {
  const styles = useStyles();
  const name = nameOf(t, friend);
  return (
    <Pressable
      accessibilityLabel={name}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onChange}
      style={({ pressed }) => [
        styles.row,
        styles.check,
        checked ? styles.checkOn : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <PersonAvatar person={friend} />
      <Text style={styles.fill}>{name}</Text>
      {/* An empty ring is the control itself: a firmer line than the thin symbols, to be seen at 3:1 or more. */}
      <Icon
        color={checked ? "accentFg" : "ink2"}
        name={checked ? "checkmark.circle.fill" : "circle"}
        size={24}
        weight="regular"
      />
    </Pressable>
  );
}

/** A friend's wine: a name and a year, on CELLR's drawn bottle (what friends share carries no picture). */
export function WineRow({
  wine,
  under,
  end,
  label,
  children,
}: {
  wine: { producer: string; wine: string; year: number | null; type: WineType };
  /** A quiet line under the name: where it is from, when it was drunk. */
  under?: string | null;
  /** At the far end: stars, a number of bottles. */
  end?: ReactNode;
  /** What VoiceOver adds after the wine's name (the stars, the number of bottles). */
  label?: string | null;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const vintage = formatVintage(wine.year);
  return (
    <View
      accessibilityLabel={[`${wine.producer} ${wine.wine} ${vintage}`, label, under]
        .filter(Boolean)
        .join(", ")}
      accessible
      style={styles.wine}
    >
      <BottleTile
        bottle={56}
        mark={labelMark(wine.producer, wine.wine)}
        style={styles.tile}
        type={wine.type}
        year={vintage}
      />
      <View style={styles.fill}>
        <Eyebrow numberOfLines={1} style={styles.producer}>
          {wine.producer}
        </Eyebrow>
        <Text serif variant="title">
          {wine.wine} <Text tone="ink2">{vintage}</Text>
        </Text>
        {under ? (
          <Text tone="ink3" variant="caption">
            {under}
          </Text>
        ) : null}
        {children}
      </View>
      {end}
    </View>
  );
}

/** One quiet line where a part of a friend's page has nothing to show, and why. */
export function Quiet({ text }: { text: string }) {
  return (
    <Card>
      <Text tone="ink2">{text}</Text>
    </Card>
  );
}

/** A few bars with their names and numbers; each is one line for VoiceOver ("Red, 7"). */
export function Bars({ rows, colour }: { rows: readonly Bar[]; colour?: (key: string) => string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.bars}>
      {rows.map((row) => (
        <View accessibilityLabel={`${row.label}, ${row.value}`} accessible key={row.key}>
          <View style={styles.barWords}>
            <Text style={styles.fill} variant="small">
              {row.label}
            </Text>
            <Text tone="ink2" variant="small" weight="medium">
              {row.value}
            </Text>
          </View>
          <View style={styles.track}>
            <View
              style={[
                styles.bar,
                {
                  width: `${Math.round(row.share * 100)}%`,
                  backgroundColor: colour?.(row.key) ?? colors.accent,
                },
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Words as quiet pills (a rating's words, how they describe wine). */
export function Words({ words }: { words: readonly { word: string; count?: number }[] }) {
  const styles = useStyles();
  return (
    <View style={styles.words}>
      {words.map(({ word, count }) => (
        <View
          accessibilityLabel={count === undefined ? word : `${word}, ${count}`}
          accessible
          key={word}
          style={styles.word}
        >
          <Text tone="ink2" variant="small">
            {word}
            {count === undefined ? "" : `  ${count}`}
          </Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  person: { gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: MIN_TOUCH + 8 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  pressed: { opacity: 0.7 },
  check: {
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radii.tile,
    borderCurve: "continuous",
  },
  checkOn: { backgroundColor: colors.raised },
  wine: { flexDirection: "row", alignItems: "center", gap: space.md },
  tile: { width: 52, height: 72, borderRadius: radii.control },
  producer: { letterSpacing: 1.2 },
  bars: { gap: space.md },
  barWords: { flexDirection: "row", gap: space.md, paddingBottom: space.xs },
  track: {
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
    overflow: "hidden",
  },
  bar: { height: 8, borderRadius: radii.pill },
  words: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  word: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
}));
