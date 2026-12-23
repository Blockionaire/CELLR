import { useState } from "react";
import { View } from "react-native";
import { sendFeedback } from "../../api/feedback";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { useText } from "../account/hooks";
import { errorText } from "../places/copy";
import { nameOf } from "./copy";
import { useFriendWrite, type FriendScope } from "./hooks";
import {
  reportFeedback,
  reportLines,
  REPORT_WORDS_MAX,
  REPORT_WORDS_MIN,
  type ReportAbout,
} from "./model";

/**
 * REPORTING a person, a request or a recommendation to the CELLR team. The server has no route for a report yet
 * (docs/mobile/STORE-SUBMISSION.md §7), so it goes the way the app can already reach the team: as feedback, in the
 * person's own words, with the lines shown here and nothing else. It blocks nobody and hides nothing; the sheet says
 * so and names what does help. Like feedback, a send whose answer was lost may have arrived.
 */
export function ReportSheet({
  scope,
  about,
  onClose,
}: {
  scope: FriendScope;
  /** What is reported; null closes the sheet. */
  about: ReportAbout | null;
  onClose: () => void;
}) {
  if (!about) return null;
  return <Report about={about} key={about.id} onClose={onClose} scope={scope} />;
}

const nothingToRefresh = async () => undefined;

function Report({
  scope,
  about,
  onClose,
}: {
  scope: FriendScope;
  about: ReportAbout;
  onClose: () => void;
}) {
  const t = useText();
  const styles = useStyles();
  const write = useFriendWrite<{ ok: true }>(nothingToRefresh);
  const [typed, setTyped] = useState("");
  const [short, setShort] = useState(false);
  const lines = reportLines(about, {
    what: t(`mobile.friends.report.kind.${about.kind}`),
    someone: t("friends.someone"),
  });
  const sent = write.state.status === "done";

  const send = () => {
    const feedback = reportFeedback(typed, lines);
    setShort(feedback === null);
    if (feedback) void write.run("report", () => sendFeedback(scope.api, feedback));
  };

  return (
    <Sheet
      footer={
        sent ? (
          <Button label={t("feedback.done")} onPress={onClose} />
        ) : (
          <Button
            busy={write.busy}
            label={
              write.state.status === "failed"
                ? t("feedback.retry")
                : t("mobile.friends.report.send")
            }
            onPress={send}
          />
        )
      }
      onClose={onClose}
      open
      subtitle={t("mobile.friends.report.subtitle", { name: nameOf(t, about.person) })}
      title={t("mobile.friends.report.title")}
    >
      {sent ? (
        <Notice
          message={t("mobile.friends.report.sent")}
          note={t(`mobile.friends.report.next.${about.kind}`)}
          tone="ok"
        />
      ) : (
        <>
          <Field
            disabled={write.busy}
            error={short ? t("feedback.messageError", { min: REPORT_WORDS_MIN }) : null}
            hint={t("feedback.sensitive")}
            label={t("mobile.friends.report.words")}
            maxLength={REPORT_WORDS_MAX}
            multiline
            onChange={setTyped}
            value={typed}
          />
          <View accessible style={styles.lines}>
            <Text tone="ink2" variant="small">
              {t("mobile.friends.report.with")}
            </Text>
            <Text variant="small">{lines.who}</Text>
            <Text variant="small">{lines.location}</Text>
          </View>
          <Text tone="ink2" variant="small">
            {t(`mobile.friends.report.next.${about.kind}`)}
          </Text>
          {write.state.status === "failed" ? (
            <Notice
              message={errorText(t, write.state.error)}
              note={write.state.uncertain ? t("mobile.profile.feedback.uncertain") : null}
            />
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  lines: {
    gap: space.xs,
    padding: space.lg,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
}));
