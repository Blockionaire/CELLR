import { View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { ApiError } from "../api/client";
import { savedWhen } from "../offline/when";
import { useAnnounce } from "./announce";
import { Button } from "./button";
import { Card } from "./card";
import { Icon, type IconProps } from "./icon";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { radii, space } from "./tokens";
import { useCopyFrom, useCopyTooLarge, useReadOnly } from "./use-connection";

/**
 * THE STATES every screen shares besides loading (ui/loading.tsx) and empty (ui/empty-state.tsx): a read that failed
 * with nothing to show, a refresh that failed over what is shown, and a notice (a failed write, an outcome). Each
 * takes the message already in the person's words (each area words its errors: features/places/copy.ts and
 * features/cellar/errors.ts) and says nothing for null: the session ended and the screen is going away. Each is
 * announced to VoiceOver when it appears.
 */

/** Whether nothing can be changed now: no connection, or a saved copy on screen (offline/connection.ts, one rule). */
export const useOffline = useReadOnly;

/** The server was not reached while the phone says it is offline: the web's "You're offline" says it best. */
const notReached = (offline: boolean, error: unknown) =>
  offline && error instanceof ApiError && error.code === "NETWORK";

/**
 * A read that failed with nothing to show: the web's "You're offline" when the phone has no connection, else the
 * area's title ("Your cellar could not be loaded") and what went wrong; and "Try again".
 */
export function LoadFailed({
  title,
  error,
  message,
  onRetry,
  retrying = false,
  notSaved,
  other,
}: {
  title: string;
  error: unknown;
  /** What went wrong, in words; null says nothing (the session ended). */
  message: string | null;
  onRetry: () => void;
  retrying?: boolean;
  /** Without a connection: that this page is not in the saved copy, for one that could have been. */
  notSaved?: string;
  /** Another way on: from a page the saved copy does not have, to the cellar it has. */
  other?: { label: string; onPress: () => void } | null;
}) {
  const styles = useStyles();
  const t = useTranslations("offline");
  const tShell = useTranslations("mobile.shell");
  const offline = notReached(useOffline(), error);
  const heading = offline ? t("title") : title;
  // with a cellar that does not fit in a saved copy, why there is nothing to look at now: not that it is not saved "yet"
  const tooLarge = useCopyTooLarge() ? tShell("copyTooLarge") : null;
  const body = [offline ? (!tooLarge && notSaved) || t("body") : message, tooLarge]
    .filter(Boolean)
    .join(" ");
  useAnnounce(message === null ? null : `${heading} ${body}`);
  if (message === null) return null;
  return (
    <Card>
      <View accessible style={styles.text}>
        <Icon
          color={offline ? "ink2" : "danger"}
          name={offline ? "wifi.slash" : "exclamationmark.triangle"}
        />
        <Text variant="title" serif>
          {heading}
        </Text>
        <Text tone={offline ? "ink2" : "danger"}>{body}</Text>
      </View>
      <Button busy={retrying} kind="secondary" label={t("retry")} onPress={onRetry} />
      {other ? <Button kind="quiet" label={other.label} onPress={other.onPress} /> : null}
    </Card>
  );
}

/**
 * A refresh that failed while an older answer is on screen: it stays, with a line that it may be out of date (the
 * web's offline notice when the phone has no connection). While the saved copy is on screen the banner says that and
 * from when, so this says nothing more; except on a page with a time of its own (`from`), which says that time.
 */
export function StaleNote({
  message,
  stale,
  from,
}: {
  /** What went wrong, in words; null says nothing. */
  message: string | null;
  /** The area's sentence that what is shown may be old. */
  stale: string;
  /** When this page was fetched, where that can be another moment than the rest of the saved copy (a wine's page). */
  from?: number;
}) {
  const t = useTranslations("offline");
  const tShell = useTranslations("mobile.shell");
  const locale = useLocale();
  const offline = useOffline();
  const copy = useCopyFrom() !== null;
  if (offline && from !== undefined)
    return <Notice message={tShell("savedPage", { when: savedWhen(from, locale) })} tone="info" />;
  if (message === null || copy) return null;
  return <Notice message={offline ? t("notice") : `${message} ${stale}`} tone="info" />;
}

const NOTICE_ICON: Record<"danger" | "ok" | "info", IconProps["name"]> = {
  danger: "exclamationmark.circle",
  ok: "checkmark.circle",
  info: "info.circle",
};

/**
 * A failure, or an outcome to know about, with its way forward: an icon and the words (more than colour tells the
 * kind), a second line when it helps (why trying again is safe), and an optional button. Announced when it appears.
 */
export function Notice({
  tone = "danger",
  message,
  note,
  action,
}: {
  tone?: "danger" | "ok" | "info";
  /** Null shows nothing. */
  message: string | null;
  note?: string | null;
  action?:
    | {
        label: string;
        onPress: () => void;
        busy?: boolean;
        /** It sends a change again (ui/button.tsx). */
        needsConnection?: boolean;
      }
    | undefined;
}) {
  const styles = useStyles();
  useAnnounce(message ? [message, note].filter(Boolean).join(" ") : null);
  if (!message) return null;
  const ink = tone === "danger" ? "danger" : tone === "ok" ? "readyInk" : "peakInk";
  return (
    <View
      style={[
        styles.notice,
        tone === "ok" ? styles.ok : tone === "info" ? styles.info : styles.danger,
      ]}
    >
      <View accessible style={styles.line}>
        <Icon color={ink} name={NOTICE_ICON[tone]} size={18} weight="medium" />
        <View style={styles.words}>
          <Text style={styles[`${tone}Ink`]} variant="small" weight="medium">
            {message}
          </Text>
          {note ? (
            <Text tone="ink2" variant="small">
              {note}
            </Text>
          ) : null}
        </View>
      </View>
      {action ? (
        <Button
          busy={action.busy ?? false}
          needsConnection={action.needsConnection ?? false}
          kind="secondary"
          label={action.label}
          onPress={action.onPress}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  text: { gap: space.sm },
  notice: { gap: space.md, padding: space.lg, borderRadius: radii.tile, borderCurve: "continuous" },
  danger: { backgroundColor: colors.raised },
  ok: { backgroundColor: colors.readyBg },
  info: { backgroundColor: colors.peakBg },
  line: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  words: { flex: 1, gap: space.xs },
  dangerInk: { color: colors.danger },
  okInk: { color: colors.readyInk },
  infoInk: { color: colors.peakInk },
}));
