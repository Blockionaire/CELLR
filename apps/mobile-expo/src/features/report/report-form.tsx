import {
  CONTENT_REPORT_DETAIL_MAX,
  CONTENT_REPORT_REASONS,
  type ContentReportReason,
} from "@cellr/domain";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ApiClient } from "../../api/client";
import { reportedKey } from "../../api/keys";
import { Button } from "../../ui/button";
import { Choice, ChoiceGroup } from "../../ui/choice";
import { Field } from "../../ui/field";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { useText } from "../account/hooks";
import { useFriendWrite } from "../friends/hooks";
import {
  reportAndRemember,
  reportKey,
  safetyErrorText,
  type ReportSubject,
  type ReportWords,
} from "./report";

/** What I reported in this session (report.ts). Never fetched: a report that went through adds to it. */
export function useReported(userId: string): readonly string[] {
  const { data } = useQuery<readonly string[]>({
    queryKey: reportedKey(userId),
    queryFn: skipToken,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? [];
}

const nothingToRefresh = async () => undefined;

/**
 * The one report form of the app, in a sheet: what happens with it, a reason, optional words, and what came of it.
 * `after` is what else the person can do, said once it was sent. Give it `key={reportKey(subject)}`.
 */
export function ReportForm({
  api,
  userId,
  subject,
  body,
  after,
  disabled = false,
  onBusy,
}: {
  api: ApiClient;
  userId: string;
  subject: ReportSubject;
  /** Who gets it, and that the other person is not told. */
  body: string;
  after?: string;
  disabled?: boolean;
  /** While it is being sent the sheet stays open, so that a failure is always told. */
  onBusy: (busy: boolean) => void;
}) {
  const t = useText();
  const client = useQueryClient();
  const already = useReported(userId).includes(reportKey(subject));
  const [before] = useState(already);
  const [reason, setReason] = useState<ContentReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const write = useFriendWrite<{ ok: true }>(nothingToRefresh);

  if (already)
    return (
      <Notice
        message={before ? t("mobile.report.already") : t("safety.reported")}
        note={after ?? null}
        tone={before ? "info" : "ok"}
      />
    );

  const send = async (words: ReportWords) => {
    onBusy(true);
    await write.run(reportKey(subject), () =>
      reportAndRemember(api, client, userId, subject, words),
    );
    onBusy(false);
  };
  const failed = write.state.status === "failed" ? write.state : null;
  return (
    <>
      <Text tone="ink2">{body}</Text>
      <ChoiceGroup label={t("safety.reasonLabel")}>
        {CONTENT_REPORT_REASONS.map((r) => (
          <Choice
            disabled={write.busy}
            key={r}
            label={t(`safety.reason.${r}`)}
            onPress={() => setReason(r)}
            selected={reason === r}
          />
        ))}
      </ChoiceGroup>
      <Field
        disabled={write.busy}
        hint={t("feedback.sensitive")}
        label={t("safety.detailLabel")}
        maxLength={CONTENT_REPORT_DETAIL_MAX}
        multiline
        onChange={setDetail}
        value={detail}
      />
      {failed ? (
        <Notice
          message={safetyErrorText(t, failed.error)}
          note={failed.uncertain ? t("mobile.report.uncertain") : null}
        />
      ) : null}
      <Button
        needsConnection
        busy={write.busy}
        disabled={disabled || reason === null}
        label={t("safety.send")}
        onPress={() => {
          if (reason) void send({ reason, detail });
        }}
        {...(reason === null ? { accessibilityHint: t("mobile.report.pickReason") } : {})}
      />
    </>
  );
}
