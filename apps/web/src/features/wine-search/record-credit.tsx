"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  noEndorsement,
  safeHttpUrl,
  type CatalogRecordPage,
  type CatalogSearchHit,
} from "@cellr/domain";
import { cn } from "@/ui/cn";

/**
 * What the credit of an external record needs: whose it is, the source's own attribution and licence (both shown
 * verbatim, docs/sprints/ratings/ACTIVATION.md B4: "wherever a record is shown"), the licence link and whether CELLR
 * changed the record.
 */
export interface RecordCreditSource {
  name: string;
  attribution: string | null;
  license: string;
  licenseUrl: string | null;
  modified: boolean;
}

/** The credit of a search result that is an external record; null for a CELLR wine. */
export function creditOfHit(hit: CatalogSearchHit): RecordCreditSource | null {
  if (hit.kind !== "record" || !hit.provider) return null;
  const { name, attribution, license, licenseUrl, modified } = hit.provider;
  return { name, attribution, license, licenseUrl, modified };
}

/** The credit of a record's catalogue page. */
export function creditOfRecordPage(r: CatalogRecordPage): RecordCreditSource {
  const { name, attribution, license, licenseUrl } = r.provider;
  return { name, attribution, license, licenseUrl, modified: r.modified };
}

/** The distinct sources of the external records among these results, in the order they first appear. */
export function creditsOfHits(hits: readonly CatalogSearchHit[]): RecordCreditSource[] {
  const seen = new Map<string, RecordCreditSource>();
  for (const hit of hits) {
    const credit = creditOfHit(hit);
    if (credit && hit.provider && !seen.has(hit.provider.id)) seen.set(hit.provider.id, credit);
  }
  return [...seen.values()];
}

/**
 * THE CREDIT OF AN EXTERNAL RECORD, wherever one is shown (the search, the "new wine" form it starts, Koopcheck, the
 * record's own page): the source's name, its own attribution and licence verbatim, the licence link, whether CELLR
 * changed the record, that CELLR did not verify it, and that the source does not endorse CELLR. The same wording as
 * the scan's record suggestions. Nothing of the source is loaded; the link opens outside the app without a referrer.
 */
export function RecordCredit({
  source,
  className,
}: {
  source: RecordCreditSource;
  className?: string | undefined;
}) {
  const t = useTranslations("sources");
  const locale = useLocale();
  const licenseUrl = safeHttpUrl(source.licenseUrl);
  return (
    <div
      className={cn("flex flex-col gap-0.5 break-words text-caption text-ink-2", className)}
      data-testid="record-credit"
      data-provider-name={source.name}
    >
      <p className="font-medium text-ink">{source.name}</p>
      <p data-testid="record-credit-line">
        {t("recordCredit", {
          provider: source.attribution || source.name,
          license: source.license || "—",
          modified: source.modified ? "yes" : "no",
        })}
      </p>
      {licenseUrl && (
        <p>
          <a
            href={licenseUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="font-medium text-accent-fg underline underline-offset-4"
            data-testid="record-credit-license"
          >
            {t("recordLicense", { license: source.license })}
          </a>
        </p>
      )}
      <p>{noEndorsement(source.name, locale === "nl" ? "nl" : "en")}</p>
    </div>
  );
}
