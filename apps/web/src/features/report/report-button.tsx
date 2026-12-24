"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ERROR_MESSAGES } from "@cellr/domain";
import { useSendFeedback } from "@/features/feedback/hooks";
import { ApiError, errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { Sheet } from "@/ui/sheet";
import { canReport, reportFeedback, reportKey, type ReportTarget } from "./report";

interface ReportButtonProps {
  /** The signed-in person. */
  userId: string;
  target: ReportTarget;
  className?: string;
}

/**
 * "Report" beside what another member of the household added (report.ts): asks once, sends which item it is, and says
 * that it was received and what the person can do themselves. Nothing is drawn for one's own content, or when it is not
 * known who added it. It is keyed by the item, so "Reported" is not carried over to another one in its place.
 */
export function ReportButton(props: ReportButtonProps) {
  if (!canReport(props.target, props.userId)) return null;
  return <ReportAction key={reportKey(props.target)} {...props} />;
}

function ReportAction({ target, className }: ReportButtonProps) {
  const t = useTranslations("report");
  const [open, setOpen] = useState(false);
  const send = useSendFeedback();
  const sent = send.isSuccess;
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className={cn("self-start", className)}
        title={t("hint")}
        disabled={sent}
        onClick={() => {
          // what went wrong the last time is not shown again
          if (send.isError) send.reset();
          setOpen(true);
        }}
        data-testid={`report-${target.kind}`}
      >
        {sent ? t("reported") : t("action")}
      </Button>
      {open && (
        <ReportSheet
          kind={target.kind}
          sent={sent}
          sending={send.isPending}
          error={send.error}
          onSend={() => send.mutate(reportFeedback(target))}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * The question, and then what came of it. It stays open while the report is on its way, so that a failure is always
 * seen. Drawn from its props only, so every state can be drawn in a test. */
export function ReportSheet({
  kind,
  sent,
  sending,
  error,
  onSend,
  onClose,
}: {
  kind: ReportTarget["kind"];
  sent: boolean;
  sending: boolean;
  error: Error | null;
  onSend: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("report");
  const tc = useTranslations("common");
  const te = useTranslations();
  if (sent)
    return (
      <Sheet open onClose={onClose} title={t("sentTitle")}>
        <div role="status" className="flex flex-col gap-3 text-body text-ink-2">
          <p>{t("sentBody")}</p>
          <p>{t("household")}</p>
        </div>
        <Button className="mt-5" block variant="secondary" onClick={onClose}>
          {tc("close")}
        </Button>
      </Sheet>
    );
  return (
    <Sheet
      open
      onClose={onClose}
      title={t(`confirmTitle.${kind}`)}
      description={t("confirmBody")}
      locked={sending}
    >
      {error && (
        <div role="alert" className="mb-4 rounded-[16px] bg-raised p-3 text-small text-ink">
          <p className="font-medium">{t("failedTitle")}</p>
          <p className="mt-1 text-ink-2">
            {/* the hourly limit is a definite no with a sentence of its own; anything else may have arrived */}
            {error instanceof ApiError && error.code === "RATE_LIMITED"
              ? errorMessage(error, (k) => te(k), ERROR_MESSAGES)
              : t("failedBody")}
          </p>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Button block loading={sending} onClick={onSend} data-testid="report-send">
          {t("send")}
        </Button>
        <Button block variant="ghost" disabled={sending} onClick={onClose}>
          {tc("cancel")}
        </Button>
      </div>
    </Sheet>
  );
}
