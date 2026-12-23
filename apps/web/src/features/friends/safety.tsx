"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  CONTENT_REPORT_DETAIL_MAX,
  CONTENT_REPORT_REASONS,
  type ContentReport,
  type ContentReportReason,
  type PersonCard,
} from "@cellr/domain";
import { Button } from "@/ui/button";
import { Chip } from "@/ui/chip";
import { Sheet } from "@/ui/sheet";
import { Textarea } from "@/ui/textarea";
import { useBlocks, useReport, useSetBlock } from "./hooks";
import { Card, PersonRow, usePersonName } from "./person";

/**
 * "Report or block" beside a person or something they wrote. Nothing is shown before the database step for it (or
 * while that is not known): an action that could not be kept is not offered.
 */
export function SafetyButton(props: {
  person: PersonCard;
  /** What a report here is about: the person, or the text this button stands beside. */
  report: Pick<ContentReport, "kind" | "id">;
  /** After blocking them: this screen may be about someone who is no longer there. */
  onBlocked?: () => void;
}) {
  const t = useTranslations("friends.safety");
  const ready = useBlocks().data?.ready === true;
  const [open, setOpen] = useState(false);
  if (!ready) return null;
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {t("open")}
      </Button>
      {open && <SafetySheet {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/** One sheet, two separate things to do: report (with a reason), or block. */
function SafetySheet({
  person,
  report,
  onBlocked,
  onClose,
}: Parameters<typeof SafetyButton>[0] & { onClose: () => void }) {
  const t = useTranslations("friends.safety");
  const name = usePersonName()(person);
  const [reason, setReason] = useState<ContentReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const send = useReport();
  const block = useSetBlock();

  return (
    <Sheet open onClose={onClose} title={t("title", { name })}>
      <section aria-label={t("reportTitle")} className="flex flex-col gap-3">
        <h3 className="text-body font-medium text-ink">{t("reportTitle")}</h3>
        <p className="text-small text-ink-2">{t(`reportBody.${report.kind}`)}</p>
        <div role="radiogroup" aria-label={t("reasonLabel")} className="flex flex-wrap gap-2">
          {CONTENT_REPORT_REASONS.map((r) => (
            <Chip
              key={r}
              role="radio"
              aria-checked={reason === r}
              aria-pressed={undefined}
              selected={reason === r}
              onClick={() => setReason(r)}
            >
              {t(`reason.${r}`)}
            </Chip>
          ))}
        </div>
        <Textarea
          label={t("detailLabel")}
          value={detail}
          maxLength={CONTENT_REPORT_DETAIL_MAX}
          onChange={(e) => setDetail(e.target.value)}
        />
        <Button
          block
          disabled={reason === null}
          loading={send.isPending}
          onClick={() =>
            reason &&
            send.mutate({ ...report, reason, detail: detail.trim() }, { onSuccess: onClose })
          }
        >
          {t("send")}
        </Button>
      </section>
      <section
        aria-label={t("blockTitle", { name })}
        className="mt-6 flex flex-col gap-3 border-t border-hairline pt-6"
      >
        <h3 className="text-body font-medium text-ink">{t("blockTitle", { name })}</h3>
        <p className="text-small text-ink-2">{t("blockBody")}</p>
        <Button
          variant="danger"
          block
          loading={block.isPending}
          onClick={() =>
            block.mutate(
              { userId: person.userId, block: true },
              {
                onSuccess: () => {
                  onClose();
                  onBlocked?.();
                },
              },
            )
          }
        >
          {t("block")}
        </Button>
      </section>
    </Sheet>
  );
}

/** Whom I block, with the way back. Not there while there is nobody. */
export function BlockedCard() {
  const t = useTranslations("friends.safety");
  const people = useBlocks().data?.people ?? [];
  const block = useSetBlock();
  if (people.length === 0) return null;
  return (
    <Card title={t("listTitle")} testId="blocked">
      <ul className="flex flex-col gap-4">
        {people.map((p) => (
          <li key={p.userId}>
            <PersonRow
              person={p}
              actions={
                <Button
                  size="sm"
                  variant="ghost"
                  loading={block.isPending && block.variables?.userId === p.userId}
                  onClick={() => block.mutate({ userId: p.userId, block: false })}
                >
                  {t("unblock")}
                </Button>
              }
            />
          </li>
        ))}
      </ul>
      <p className="mt-4 text-small text-ink-3">{t("listNote")}</p>
    </Card>
  );
}
