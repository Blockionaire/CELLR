import type { ReactNode } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { Card } from "./card";
import { Icon, type IconProps } from "./icon";
import { Eyebrow, Text } from "./text";
import { makeStyles } from "./theme";
import { space } from "./tokens";

export interface ComingSoonProps {
  icon: IconProps["name"];
  title: string;
  body: string;
  /** What the person can do meanwhile (buttons, rows). */
  children?: ReactNode;
}

/**
 * A part of the app that a later work package fills in: what will be here, in the person's language, and what they
 * can do meanwhile. The package replaces the whole screen; this component goes when the last one has.
 */
export function ComingSoon({ icon, title, body, children }: ComingSoonProps) {
  const styles = useStyles();
  const t = useTranslations("mobile.shell");
  return (
    <Card>
      <View style={styles.badge}>
        <Icon name={icon} size={26} />
      </View>
      <Eyebrow>{t("comingSoon")}</Eyebrow>
      <Text variant="headline">{title}</Text>
      <Text tone="ink2">{body}</Text>
      {children ? <View style={styles.actions}>{children}</View> : null}
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  badge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.raised,
  },
  actions: { gap: space.sm, marginTop: space.sm },
}));
