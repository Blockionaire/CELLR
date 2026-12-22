import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_MESSAGE_MIN,
  SubmitFeedbackSchema,
  type FeedbackCategory,
  type FeedbackPlace,
} from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, Platform, Switch, View } from "react-native";
import { sendFeedback } from "../../api/feedback";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, space } from "../../ui/tokens";
import { useAccountScope, useAccountWrite, useText, type AccountScope } from "./hooks";
import { appDevice } from "./model";
import { Choice, Field, WriteFailed } from "./parts";

/** The parts of the app a person can name as "where it happened" (the web's list, without what the app lacks). */
const PLACES: readonly FeedbackPlace[] = ["home", "cellar", "scan", "wine", "profile", "other"];

/**
 * SHARE FEEDBACK, as the web's feedback sheet: what it is about, what happened in the person's own words, where (if
 * they like), and the coarse device line only when they tick it (`POST /feedback`). Nothing else is sent. A send
 * whose answer was lost may have arrived: the screen says so, keeps the text, and sending again is the person's
 * choice.
 */
export function FeedbackScreen() {
  const scope = useAccountScope();
  if (!scope) return null;
  return <Feedback key={scope.key} scope={scope} />;
}

function Feedback({ scope }: { scope: AccountScope }) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const write = useAccountWrite(scope);
  const [category, setCategory] = useState<FeedbackCategory | null>(null);
  const [message, setMessage] = useState("");
  const [place, setPlace] = useState<FeedbackPlace | null>(null);
  const [withDevice, setWithDevice] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const device = appDevice(Platform.OS === "ios" && Platform.isPad);

  async function send() {
    if (write.busy) return;
    setProblem(null);
    if (!category) return setProblem(t("feedback.categoryError"));
    const parsed = SubmitFeedbackSchema.safeParse({
      category,
      message,
      location: place ? t(`feedback.place.${place}`) : null,
      device: withDevice ? device : null,
    });
    if (!parsed.success)
      return setProblem(t("feedback.messageError", { min: FEEDBACK_MESSAGE_MIN }));
    const result = await write.run(() => sendFeedback(scope.api, parsed.data));
    if (result.status !== "done") return;
    AccessibilityInfo.announceForAccessibility(t("feedback.thanksTitle"));
    setSent(true);
  }

  function another() {
    setCategory(null);
    setMessage("");
    setPlace(null);
    setWithDevice(false);
    setSent(false);
    write.clear();
  }

  if (sent)
    return (
      <Screen edges={[]}>
        <Card>
          <View accessible style={styles.gap}>
            <Text variant="title">{t("feedback.thanksTitle")}</Text>
            <Text tone="ink2">{t("feedback.thanksBody")}</Text>
          </View>
          <Button label={t("feedback.done")} onPress={() => router.back()} />
          <Button kind="secondary" label={t("feedback.another")} onPress={another} />
        </Card>
      </Screen>
    );

  return (
    <Screen edges={[]}>
      <Text tone="ink2">{t("feedback.intro")}</Text>

      <View
        accessibilityLabel={t("feedback.categoryLabel")}
        accessibilityRole="radiogroup"
        style={styles.gap}
      >
        <Text tone="ink2" variant="small" weight="medium">
          {t("feedback.categoryLabel")}
        </Text>
        {FEEDBACK_CATEGORIES.map((c) => (
          <Choice
            disabled={write.busy}
            key={c}
            label={t(`feedback.category.${c}`)}
            onPress={() => setCategory(c)}
            selected={category === c}
          />
        ))}
      </View>

      <Field
        disabled={write.busy}
        hint={t("feedback.sensitive")}
        label={t("feedback.messageLabel")}
        maxLength={FEEDBACK_MESSAGE_MAX}
        multiline
        onChange={setMessage}
        placeholder={t("feedback.messagePlaceholder")}
        style={styles.message}
        textAlignVertical="top"
        value={message}
      />

      <View
        accessibilityLabel={t("feedback.placeLabel")}
        accessibilityRole="radiogroup"
        style={styles.gap}
      >
        <Text tone="ink2" variant="small" weight="medium">
          {t("feedback.placeLabel")}
        </Text>
        <Choice
          disabled={write.busy}
          label={t("feedback.placeNone")}
          onPress={() => setPlace(null)}
          selected={place === null}
        />
        {PLACES.map((p) => (
          <Choice
            disabled={write.busy}
            key={p}
            label={t(`feedback.place.${p}`)}
            onPress={() => setPlace(p)}
            selected={place === p}
          />
        ))}
      </View>

      <View style={styles.device}>
        <View style={styles.grow}>
          <Text tone="ink2" variant="small">
            {t("feedback.deviceLabel")}
          </Text>
          <Text variant="small" weight="medium">
            {device}
          </Text>
        </View>
        <Switch
          accessibilityHint={device}
          accessibilityLabel={t("feedback.deviceLabel")}
          disabled={write.busy}
          onValueChange={setWithDevice}
          trackColor={{ true: colors.accent, false: colors.raised }}
          value={withDevice}
        />
      </View>

      {problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger">
          {problem}
        </Text>
      ) : null}
      {write.error ? (
        <WriteFailed
          error={write.error}
          note={write.uncertain ? t("mobile.profile.feedback.uncertain") : t("feedback.failedKept")}
          t={t}
        />
      ) : null}
      <Button
        busy={write.busy}
        label={write.error ? t("feedback.retry") : t("feedback.submit")}
        onPress={() => void send()}
      />
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  gap: { gap: space.sm },
  message: { minHeight: 140 },
  device: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: MIN_TOUCH },
  grow: { flex: 1, gap: space.xxs },
}));
