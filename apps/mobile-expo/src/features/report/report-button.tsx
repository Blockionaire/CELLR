import { useState } from "react";
import type { ApiClient } from "../../api/client";
import { Button } from "../../ui/button";
import { Sheet } from "../../ui/sheet";
import { useText } from "../account/hooks";
import { canReport, reportKey, type HouseholdItem } from "./report";
import { ReportForm, useReported } from "./report-form";

/**
 * "Report", on what another member added to the household (report.ts): opens the app's report form, and says once it was
 * received what the person can do themselves: an owner can remove a member, and a member can leave (the only owner of a
 * household others are still in only after removing them, or by deleting it: household-screen.tsx). Nothing is shown for
 * one's own content, or when the author is not known. It does not depend on the friends switch. It is keyed by the item
 * (reportKey): when the screen shows another item in its place, nothing typed or sent is carried over to it.
 */
export function ReportButton(props: ReportButtonProps) {
  return <ReportAction key={reportKey(props.target)} {...props} />;
}

interface ReportButtonProps {
  api: ApiClient;
  userId: string;
  target: HouseholdItem;
}

function ReportAction({ api, userId, target }: ReportButtonProps) {
  const t = useText();
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const reported = useReported(userId).includes(reportKey(target));
  if (!canReport(target, userId)) return null;
  const close = () => setOpen(false);
  // A written note goes to the reports queue with its text (safety.reportBody.note); the rest as ids only.
  const body =
    target.kind === "tasting" && target.written
      ? t("safety.reportBody.note")
      : t(`mobile.report.body.${target.kind}`);
  return (
    <>
      <Button
        needsConnection
        accessibilityHint={t(`mobile.report.title.${target.kind}`)}
        kind="quiet"
        label={reported ? t("mobile.report.reported") : t("mobile.report.action")}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <Sheet
          locked={sending}
          onClose={close}
          open
          subtitle={t(`mobile.report.title.${target.kind}`)}
          title={t("safety.reportTitle")}
          {...(reported ? { footer: <Button label={t("feedback.done")} onPress={close} /> } : {})}
        >
          <ReportForm
            after={t("mobile.report.household")}
            api={api}
            body={body}
            onBusy={setSending}
            subject={target}
            userId={userId}
          />
        </Sheet>
      ) : null}
    </>
  );
}
