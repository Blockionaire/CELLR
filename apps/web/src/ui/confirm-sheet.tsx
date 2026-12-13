"use client";

import { useTranslations } from "next-intl";
import { Button } from "./button";
import { Sheet } from "./sheet";

interface ConfirmSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  loading?: boolean;
  /** "danger" for what cannot be undone (remove, leave); "default" for a plain yes or no. */
  tone?: "danger" | "default";
  cancelLabel?: string;
}

/**
 * Design System 2.0: the shared form of `features/account/confirm-sheet.tsx` (which stays where it is until the
 * account screens move over). Calm confirmation: Cancel is the easy path and comes first; the action that cannot be
 * undone is second and says exactly what it does.
 */
export function ConfirmSheet({
  open,
  onClose,
  title,
  body,
  confirmLabel,
  onConfirm,
  loading,
  tone = "danger",
  cancelLabel,
}: ConfirmSheetProps) {
  const t = useTranslations("common");
  return (
    <Sheet open={open} onClose={onClose} title={title} closeLabel={t("close")}>
      <p className="text-body text-ink-2">{body}</p>
      <div className="mt-6 flex flex-col gap-2">
        <Button variant="secondary" size="lg" block onClick={onClose}>
          {cancelLabel ?? t("cancel")}
        </Button>
        <Button
          variant={tone === "danger" ? "danger" : "primary"}
          size="lg"
          block
          onClick={onConfirm}
          loading={loading}
        >
          {confirmLabel}
        </Button>
      </div>
    </Sheet>
  );
}
