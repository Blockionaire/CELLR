"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { noEndorsement, safeHttpUrl, type CatalogRecordPage } from "@cellr/domain";
import { buttonStyles } from "@/ui/button";
import { PageHeader } from "@/ui/page-header";
import { RatingsPanel } from "./ratings-panel";

/** A provider record's catalogue page: identity, ratings, reviews, and a way into the cellar. */
export function RecordScreen({
  record,
  community,
}: {
  record: CatalogRecordPage;
  community: boolean;
}) {
  const t = useTranslations("catalogRecord");
  const tTypes = useTranslations("wineTypes");
  const place = [record.region, record.countryCode].filter(Boolean).join(" · ");
  const vintages = [...record.vintages].sort((a, b) => b - a);
  return (
    <div className="mx-auto max-w-2xl px-4 pb-24">
      <PageHeader
        eyebrow={t("from")}
        title={`${record.producer} ${record.name}`}
        {...(place ? { subtitle: place } : {})}
      />
      <div className="flex flex-wrap items-center gap-2 pb-6 text-small text-ink-2">
        {record.wineType && (
          <span className="rounded-full bg-raised px-3 py-1">
            {tTypes(record.wineType as "red")}
          </span>
        )}
        {record.appellation && (
          <span className="rounded-full bg-raised px-3 py-1">{record.appellation}</span>
        )}
        {record.modified && <span className="text-[0.75rem] text-ink-3">{t("modified")}</span>}
      </div>
      {vintages.length > 0 && (
        <p className="pb-6 text-small text-ink-2">
          <span className="font-medium text-ink">{t("vintages")}:</span>{" "}
          {vintages.slice(0, 24).join(", ")}
          {vintages.length > 24 ? " …" : ""}
          {record.nonVintage ? ` · ${t("nv")}` : ""}
        </p>
      )}
      {/* whose record this is, verbatim, whether or not it has ratings (ACTIVATION.md B4 and R3) */}
      <RecordPageCredit record={record} />
      <Link
        href={`/cellar/add?record=${record.recordId}`}
        className={buttonStyles({ block: true })}
        data-testid="add-from-record"
      >
        {t("addToCellar")}
      </Link>
      <RatingsPanel
        subject={{ kind: "record", id: record.recordId }}
        enabled
        communityEnabled={community}
      />
    </div>
  );
}

/**
 * The credit of the record's source: its name, its own attribution and licence verbatim, the licence link, whether
 * CELLR changed the record, that CELLR did not verify it and that the source does not endorse CELLR. The same text
 * and test ids as the search's `RecordCredit` (features/wine-search/record-credit.tsx); drawn here so this page keeps
 * to its own feature's imports.
 */
function RecordPageCredit({ record }: { record: CatalogRecordPage }) {
  const t = useTranslations("sources");
  const locale = useLocale();
  const { name, attribution, license } = record.provider;
  const licenseUrl = safeHttpUrl(record.provider.licenseUrl);
  return (
    <div
      className="flex flex-col gap-0.5 break-words pb-6 text-caption text-ink-2"
      data-testid="record-credit"
      data-provider-name={name}
    >
      <p className="font-medium text-ink">{name}</p>
      <p data-testid="record-credit-line">
        {t("recordCredit", {
          provider: attribution || name,
          license: license || "—",
          modified: record.modified ? "yes" : "no",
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
            {t("recordLicense", { license })}
          </a>
        </p>
      )}
      <p>{noEndorsement(name, locale === "nl" ? "nl" : "en")}</p>
    </div>
  );
}
