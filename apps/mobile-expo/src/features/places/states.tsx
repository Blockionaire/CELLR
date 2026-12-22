import { useNetworkState } from "expo-network";
import { View } from "react-native";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { ApiError } from "../../api/client";
import { errorText, type Translate } from "./copy";

/** Whether the iPhone says it has no connection (unknown is not offline, as in the offline banner). */
export function useOffline(): boolean {
  const network = useNetworkState();
  return network.isConnected === false || network.isInternetReachable === false;
}

/**
 * A read that failed with nothing to show: the web's "You're offline" when the phone has no connection and the
 * server was not reached, else what went wrong, and "Try again". Says nothing when the session ended (the screen is
 * going away).
 */
export function LoadFailed({
  error,
  onRetry,
  t,
  retrying = false,
}: {
  error: unknown;
  onRetry: () => void;
  t: Translate;
  retrying?: boolean;
}) {
  const styles = useStyles();
  const offline = useOffline();
  const text = errorText(t, error);
  if (text === null) return null;
  const notReached = offline && error instanceof ApiError && error.code === "NETWORK";
  return (
    <Card>
      <View accessibilityLiveRegion="polite" accessible style={styles.text}>
        <Text variant="title">{notReached ? t("offline.title") : t("mobile.places.failed")}</Text>
        <Text tone={notReached ? "ink2" : "danger"}>{notReached ? t("offline.body") : text}</Text>
      </View>
      <Button busy={retrying} kind="secondary" label={t("offline.retry")} onPress={onRetry} />
    </Card>
  );
}

/** A line under what is shown, when it could not be brought up to date: what is on screen may be old. */
export function StaleNote({ error, t }: { error: unknown; t: Translate }) {
  const offline = useOffline();
  const text = errorText(t, error);
  if (text === null) return null;
  return (
    <Text accessibilityLiveRegion="polite" tone="danger" variant="small">
      {offline ? t("offline.notice") : `${text} ${t("mobile.places.stale")}`}
    </Text>
  );
}

/** A write that failed: what went wrong and, when it may have gone through, what trying again does. */
export function WriteFailed({
  error,
  note,
  t,
}: {
  error: unknown;
  note?: string | null;
  t: Translate;
}) {
  const styles = useStyles();
  const text = errorText(t, error);
  if (text === null) return null;
  return (
    <View accessibilityLiveRegion="assertive" accessible style={styles.text}>
      <Text tone="danger">{text}</Text>
      {note ? (
        <Text tone="ink2" variant="small">
          {note}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  text: { gap: space.sm },
}));
