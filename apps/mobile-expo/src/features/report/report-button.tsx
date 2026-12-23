import { useState } from "react";
import { Alert } from "react-native";
import { useTranslations } from "use-intl";
import type { ApiClient } from "../../api/client";
import { Button } from "../../ui/button";
import { canReport, reportKey, sendReport, type ReportTarget } from "./report";

/**
 * "Report", on someone else's content (report.ts): asks once, sends the item's kind and ids through the feedback
 * endpoint, and says that it was received. In a household it also says what the person can do themselves: an owner
 * can remove a member, and a member can leave (the only owner of a household others are still in only after removing
 * them, or by deleting it: household-screen.tsx). Nothing is shown for one's own content, or when the author is not known.
 * Any screen can use it (friends' screens too): give it the API, the signed-in person and the item. It is keyed by
 * the item (reportKey): when the screen shows another item in its place, "Reported" is not carried over to it.
 */
export function ReportButton(props: ReportButtonProps) {
  return <ReportAction key={reportKey(props.target)} {...props} />;
}

interface ReportButtonProps {
  api: ApiClient;
  userId: string;
  target: ReportTarget;
  /** What the item belongs to: decides the line about what the person can do themselves. */
  where?: "household" | "other";
}

function ReportAction({ api, userId, target, where = "household" }: ReportButtonProps) {
  const t = useTranslations("mobile.report");
  const tc = useTranslations("common");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  if (!canReport(target, userId)) return null;

  async function send() {
    setState("sending");
    const outcome = await sendReport(api, target);
    setState(outcome === "sent" ? "sent" : "idle");
    if (outcome === "sent")
      Alert.alert(
        t("sentTitle"),
        where === "household" ? `${t("sentBody")}\n\n${t("household")}` : t("sentBody"),
      );
    else Alert.alert(t("failedTitle"), t("failedBody"));
  }

  function ask() {
    Alert.alert(t(`confirmTitle.${target.kind}`), t("confirmBody"), [
      { text: tc("cancel"), style: "cancel" },
      { text: t("send"), style: "destructive", onPress: () => void send() },
    ]);
  }

  return (
    <Button
      accessibilityHint={t("hint")}
      busy={state === "sending"}
      disabled={state === "sent"}
      kind="quiet"
      label={state === "sent" ? t("reported") : t("action")}
      onPress={ask}
    />
  );
}
