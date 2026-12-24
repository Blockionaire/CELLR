import { useSyncExternalStore } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { useTranslations } from "use-intl";
import { mayLoad, robotCheckUrl, type RobotCheck } from "../auth/robot-check";
import { useLocaleChoice } from "../i18n/provider";
import { Button } from "./button";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { space } from "./tokens";

/**
 * The robot check on the screen, only while one is under way (auth/robot-check.ts): a line that says so, and CELLR's
 * own page with Cloudflare's check in a web view. The only file that shows a web page inside the app (eslint.config.js).
 *
 * The page is empty and see-through until Cloudflare wants something of the person. Then its box gets its place, the
 * line says what to do, VoiceOver reads it, and the person can stop.
 *
 * The web view loads that one page and Cloudflare's box in it, nothing else (`mayLoad`); a link in the box opens
 * nothing. It gets no session, no token of CELLR's and no address. `originWhitelist` lets everything through to
 * `mayLoad` on purpose: what that list refuses, the library hands to iOS to open in another app.
 */
export function RobotCheckView({ check, baseUrl }: { check: RobotCheck; baseUrl: string }) {
  const run = useSyncExternalStore(check.subscribe, check.getSnapshot);
  const styles = useStyles();
  const { scheme } = useTheme();
  const { locale } = useLocaleChoice();
  const t = useTranslations();
  if (!run) return null;
  const url = robotCheckUrl(baseUrl, { locale, scheme });
  const failed = () => check.failed(run.id);
  return (
    <View style={styles.check}>
      <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
        {t(run.asks ? "pin.checkAsks" : "pin.checkBusy")}
      </Text>
      <View
        accessibilityElementsHidden={!run.asks}
        pointerEvents={run.asks ? "auto" : "none"}
        style={[styles.box, run.asks ? null : styles.waiting]}
      >
        <WebView
          key={run.id}
          allowsLinkPreview={false}
          bounces={false}
          domStorageEnabled
          javaScriptEnabled
          onContentProcessDidTerminate={failed}
          onError={failed}
          onHttpError={failed}
          onMessage={({ nativeEvent }) => check.hear(run.id, nativeEvent.data, nativeEvent.url)}
          onOpenWindow={openNothing}
          onShouldStartLoadWithRequest={(request) => mayLoad(request, url)}
          originWhitelist={["*"]}
          renderError={() => <View />}
          scrollEnabled={false}
          source={{ uri: url }}
          style={styles.page}
          webviewDebuggingEnabled={false}
        />
      </View>
      {run.asks ? <Button kind="quiet" label={t("common.cancel")} onPress={check.stop} /> : null}
    </View>
  );
}

/** The page asked for a second window: there is none. */
const openNothing = (): void => undefined;

const useStyles = makeStyles(() => ({
  check: { gap: space.sm },
  // Turnstile's box is 65 points high and at least 300 wide.
  box: { height: 75, minWidth: 300 },
  // Its real size already, but out of the layout: there is nothing in it to see yet.
  waiting: { position: "absolute", top: 0, left: 0, right: 0 },
  page: { backgroundColor: "transparent" },
}));
