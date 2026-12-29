import { Stack, useRouter } from "expo-router";
import { useNavigationState } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { Pressable } from "react-native";
import { useTranslations } from "use-intl";
import { Icon } from "./icon";
import { inSheet, mayClose } from "./sheet-page-model";
import { makeStyles } from "./theme";
import { MIN_TOUCH } from "./tokens";

/**
 * Round every page of the root stack (`screenLayout`): one that stands in a sheet gets a Close button in its bar.
 * Swiping the sheet down is then not the only way out, which VoiceOver and Switch Control could not take. A page
 * without a bar has its own button (the scanner's Close, a wine's round one). While the page hides its back button
 * (`options` are the page's own, as they are now), Close is hidden too.
 */
export function SheetPage({
  routeKey,
  options,
  children,
}: {
  routeKey: string;
  options: { headerBackVisible?: boolean | undefined };
  children: ReactNode;
}) {
  const sheet = useNavigationState((state) => inSheet(state.routes, routeKey));
  return (
    <>
      {sheet ? <Stack.Screen options={mayClose(options) ? IN_SHEET : BUSY} /> : null}
      {children}
    </>
  );
}

/** One object each: options that are new at every render would be set again at every render. */
const IN_SHEET = { headerLeft: () => <CloseSheet /> };
const BUSY = { headerLeft: () => null };

function CloseSheet() {
  const styles = useStyles();
  const router = useRouter();
  const t = useTranslations("common");
  return (
    <Pressable
      accessibilityLabel={t("close")}
      accessibilityRole="button"
      hitSlop={8}
      onPress={() => {
        if (router.canGoBack()) router.back();
      }}
      style={({ pressed }) => [styles.close, pressed ? styles.pressed : null]}
    >
      <Icon color="ink" name="xmark" size={18} weight="medium" />
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  close: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.6 },
}));
