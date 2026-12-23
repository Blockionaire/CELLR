import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { isLocale, LOCALES, type Locale } from "@/i18n/config";
import { PageHeader } from "@/ui/page-header";
import { LEGAL_DOCS, LEGAL_PATHS, LEGAL_TEXT_DATE, parseLegalBody, type LegalDoc } from "./body";

/** Who runs CELLR, as the page (app/) reads it from the server's environment. */
export interface LegalWho {
  name: string | null;
  address: string | null;
  email: string | null;
  registration: string | null;
  /** True while a required detail (the name or the e-mail address) is missing. */
  draft: boolean;
}

/** `?lang=en|nl` shows the page in that language whatever the browser asks (a link for each language). */
async function pageLocale(lang: string | undefined): Promise<Locale> {
  if (isLocale(lang)) return lang;
  const current = await getLocale();
  return isLocale(current) ? current : "en";
}

/**
 * The page's title, and while who runs CELLR is not filled in (the pages are a draft): no indexing, no following.
 */
export async function legalMetadata(
  doc: LegalDoc,
  lang: string | undefined,
  draft: boolean,
): Promise<Metadata> {
  const locale = await pageLocale(lang);
  const t = await getTranslations({ locale, namespace: "legal" });
  const title = t(`${doc}.title` as never) as string;
  return draft ? { title, robots: { index: false, follow: false, nocache: true } } : { title };
}

function Body({ text }: { text: string }) {
  return parseLegalBody(text).map((block, i) =>
    block.kind === "p" ? (
      <p key={i} className="mt-3 text-body text-ink-2">
        {block.text}
      </p>
    ) : (
      <ul key={i} className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-body text-ink-2">
        {block.items.map((item, j) => (
          <li key={j}>{item}</li>
        ))}
      </ul>
    ),
  );
}

/** One legal page (privacy, terms, support): public, server-rendered, in Dutch or English. */
export async function LegalPage({
  doc,
  lang,
  who,
}: {
  doc: LegalDoc;
  lang: string | undefined;
  who: LegalWho;
}) {
  const locale = await pageLocale(lang);
  const t = await getTranslations({ locale, namespace: "legal" });
  // the texts are plain strings (no placeholders): read as written
  const raw = (key: string) => t.raw(key as never) as string;
  const missing = <span className="italic text-ink-3">{t("common.missing")}</span>;
  const date = new Intl.DateTimeFormat(locale === "nl" ? "nl-NL" : "en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(LEGAL_TEXT_DATE + "T00:00:00Z"));

  return (
    <article lang={locale} className="mx-auto max-w-2xl px-4 pb-24">
      {who.draft && (
        <div
          role="note"
          className="mt-6 rounded-card bg-surface p-4 ring-2 ring-danger"
          data-testid="legal-draft"
        >
          <p className="font-display text-title text-danger">{t("common.draftTitle")}</p>
          <p className="mt-2 text-small text-ink-2">{t("common.draftBody")}</p>
        </div>
      )}
      <PageHeader title={raw(`${doc}.title`)} subtitle={t("common.updated", { date })} />
      <p className="text-body text-ink-2">{raw(`${doc}.intro`)}</p>

      <section
        aria-labelledby="legal-contact"
        className="mt-6 rounded-card bg-surface p-4 ring-1 ring-hairline"
      >
        <h2 id="legal-contact" className="font-display text-body text-ink">
          {t("common.contactTitle")}
        </h2>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small text-ink-2">
          <dt className="text-ink-3">{t("common.nameLabel")}</dt>
          <dd>{who.name ?? missing}</dd>
          {/* optional: without one there is no address line at all, so nothing suggests that one is shown */}
          {who.address && (
            <>
              <dt className="text-ink-3">{t("common.addressLabel")}</dt>
              <dd className="whitespace-pre-line">{who.address}</dd>
            </>
          )}
          <dt className="text-ink-3">{t("common.emailLabel")}</dt>
          <dd>
            {who.email ? (
              <a
                href={`mailto:${who.email}`}
                className="text-accent-fg underline underline-offset-4"
              >
                {who.email}
              </a>
            ) : (
              missing
            )}
          </dd>
          {who.registration && (
            <>
              <dt className="text-ink-3">{t("common.registrationLabel")}</dt>
              <dd>{who.registration}</dd>
            </>
          )}
        </dl>
      </section>

      {LEGAL_DOCS[doc].map((section) => (
        <section key={section} className="border-t border-hairline py-6 first-of-type:mt-6">
          <h2 className="font-serif text-title text-ink">{raw(`${doc}.${section}.title`)}</h2>
          <Body text={raw(`${doc}.${section}.body`)} />
        </section>
      ))}

      <nav
        aria-label={t("links.label")}
        className="flex flex-wrap gap-x-5 gap-y-2 border-t border-hairline pt-6 text-small"
      >
        {(Object.keys(LEGAL_PATHS) as LegalDoc[])
          .filter((other) => other !== doc)
          .map((other) => (
            <Link
              key={other}
              href={`${LEGAL_PATHS[other]}?lang=${locale}`}
              className="text-accent-fg underline underline-offset-4"
            >
              {t(`links.${other}`)}
            </Link>
          ))}
        {LOCALES.filter((l) => l !== locale).map((l) => (
          <Link
            key={l}
            href={`${LEGAL_PATHS[doc]}?lang=${l}`}
            hrefLang={l}
            lang={l}
            className="text-accent-fg underline underline-offset-4"
          >
            {t(`links.in_${l}`)}
          </Link>
        ))}
      </nav>
    </article>
  );
}
