import { useEffect } from "react";
import { getLocales } from "expo-localization";
import type { ErrorBoundaryProps } from "expo-router";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { createTranslator } from "use-intl/core";
import { catalog } from "../i18n/catalog";
import { pickLocale } from "../i18n/locale";
import { getRuntime } from "../runtime";
import { Button } from "./button";
import { Icon } from "./icon";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { space, spacing } from "./tokens";

/**
 * What a screen shows when it crashed (Expo Router's `ErrorBoundary` export): the web's own words, "Something went
 * wrong on our side. Your bottles are safe.", and a way to try again. Never the error itself: it may name data.
 * It renders outside the root layout's providers, so it finds the language itself. When the saved copy of the cellar
 * was on screen it may be the reason, so it is thrown away (offline/saved-copy.ts): trying again starts without it.
 */
export function AppErrorBoundary({ retry }: ErrorBoundaryProps) {
  const styles = useStyles();
  useEffect(() => {
    const result = getRuntime();
    if (!result.ok) return;
    result.runtime.savedCopies.crashed();
    result.runtime.review.trouble();
  }, []);
  const locale = pickLocale(getLocales().map((l) => l.languageTag));
  const t = createTranslator({ locale, messages: catalog[locale], namespace: "errorPage" });
  return (
    <SafeAreaView style={styles.screen}>
      <View accessibilityLiveRegion="assertive" style={styles.content}>
        <Icon name="exclamationmark.triangle" size={30} />
        <Text variant="headline">{t("title")}</Text>
        <Text tone="ink2">{t("body")}</Text>
        <Button label={t("retry")} onPress={() => void retry()} />
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { flex: 1, justifyContent: "center", padding: spacing.gutter, gap: space.lg },
}));
