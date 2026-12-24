import type { ReactNode } from "react";
import { View } from "react-native";
import { Card } from "./card";
import { Eyebrow, Text } from "./text";
import { makeStyles } from "./theme";
import { fonts, MIN_TOUCH, space } from "./tokens";

export interface SectionProps {
  title: string;
  /** One quiet line under the title. */
  description?: string;
  /** The small bronze line above the title (the web's `eyebrow`). */
  eyebrow?: string;
  /** How many things the section holds, quietly beside the title (the web's SectionHeader `count`). */
  count?: number;
  /** One link or button at the far end of the title ("See all"). */
  action?: ReactNode;
  /**
   * - `plain`: the title over the content, set off from what is above by a hairline (a wine's page).
   * - `card`: the same title and content in a card, as the web's Insights cards: 16 pt padding, the serif title at
   *   24 pt with 16 pt under it.
   * - `page`: the web Home's sections: a larger serif title (`headline`) standing on the page, no line and no card.
   * - `group`: a small title over a card of rows or controls, as iOS's grouped lists (Profile, a form).
   */
  variant?: "plain" | "card" | "group" | "page";
  /** `danger` for the part that cannot be undone: the title in the danger colour. */
  tone?: "default" | "danger";
  children: ReactNode;
}

/**
 * A titled part of a screen, the web's SectionHeader with its content. One title step everywhere: the serif at
 * `title` (the screen's own title is `display` or `headline`, above it), or for a `group` the small caps line iOS
 * gives a grouped list. The title is a heading for VoiceOver, so the rotor jumps from section to section.
 */
export function Section({
  title,
  description,
  eyebrow,
  count,
  action,
  variant = "plain",
  tone = "default",
  children,
}: SectionProps) {
  const styles = useStyles();
  if (variant === "group")
    return (
      <View style={styles.group}>
        <Eyebrow accessibilityRole="header" style={tone === "danger" ? styles.danger : null}>
          {title}
        </Eyebrow>
        <Card>{children}</Card>
        {description ? (
          <Text tone="ink3" variant="caption">
            {description}
          </Text>
        ) : null}
      </View>
    );
  const header = (
    <View style={[styles.header, variant === "page" ? styles.pageHeader : null]}>
      <View style={styles.fill}>
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <Text
          accessibilityRole="header"
          serif
          style={[
            variant === "card" ? styles.cardTitle : null,
            tone === "danger" ? styles.danger : null,
          ]}
          variant={variant === "page" ? "headline" : "title"}
        >
          {title}
          {count !== undefined ? (
            <Text style={styles.count} tone="ink3" variant="small">
              {`  ${count}`}
            </Text>
          ) : null}
        </Text>
        {description ? (
          <Text tone="ink2" variant="small">
            {description}
          </Text>
        ) : null}
      </View>
      {action}
    </View>
  );
  if (variant === "card")
    return (
      <Card padding="sm" style={styles.card}>
        {header}
        <View>{children}</View>
      </Card>
    );
  return (
    <View style={variant === "page" ? styles.page : styles.plain}>
      {header}
      {children}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1, gap: space.xxs },
  header: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 32 },
  pageHeader: { minHeight: MIN_TOUCH },
  plain: {
    gap: space.md,
    paddingTop: space.xl,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  page: { gap: space.md, paddingTop: space.lg },
  card: { gap: space.lg },
  cardTitle: { fontSize: 24, lineHeight: 28 },
  count: { fontFamily: fonts.sans, fontVariant: ["tabular-nums"] },
  group: { gap: space.sm },
  danger: { color: colors.danger },
}));
