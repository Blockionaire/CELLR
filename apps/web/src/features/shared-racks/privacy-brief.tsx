"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { PRIVACY_NOTICE_PATH } from "./privacy-notice";

/**
 * The short layer of the privacy notice, shown before someone makes a rack and before they accept an invitation
 * (ADR-010 §15). It is information, not consent: nothing to tick, and taking part never waits on it.
 */
export function SharedRackPrivacyBrief() {
  const t = useTranslations("sharedRacks.privacy");
  return (
    <aside
      className="flex flex-col gap-1.5 rounded-card bg-surface p-3 text-small text-ink-2 ring-1 ring-hairline"
      aria-label={t("briefTitle")}
      data-testid="shared-rack-privacy-brief"
    >
      <p className="font-medium text-ink">{t("briefTitle")}</p>
      <p>{t("brief")}</p>
      <p>
        {t("briefNote")}{" "}
        <Link
          href={PRIVACY_NOTICE_PATH}
          className="text-accent-fg underline underline-offset-4"
          data-testid="shared-rack-privacy-link"
        >
          {t("readAll")}
        </Link>
      </p>
    </aside>
  );
}
