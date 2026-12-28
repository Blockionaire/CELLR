import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LOCALES } from "@/i18n/config";
import { DocumentLanguage } from "@/i18n/document-language";
import { pageLocale } from "@/i18n/page-locale";
import { publicPageMetadata } from "@/lib/public-metadata";
import type { PublicSite } from "@/lib/public-site";
import type { SignupTexts } from "@/lib/signup-texts";
import { PageHeader } from "@/ui/page-header";
import {
  LEGAL_DOCS,
  LEGAL_PATHS,
  legalTextDate,
  parseLegalBody,
  SOURCE_LINKS,
  type LegalDoc,
} from "./body";

/**
 * Who runs CELLR, as the page (app/) reads it from the server's environment: only the name and the contact e-mail
 * are shown publicly (and a registration number once there is one); never a postal address or a phone number.
 */
export interface LegalWho {
  name: string | null;
  email: string | null;
  registration: string | null;
  /** True while a required detail (the name or the e-mail address) is missing. */
  draft: boolean;
}

/**
 * The page's title, description and addresses. Not to be indexed unless the public pages are open to search engines
 * (lib/public-site.ts), and never while who runs CELLR is not filled in (the pages are a draft).
 */
export async function legalMetadata(
  doc: LegalDoc,
  lang: string | undefined,
  draft: boolean,
  site: PublicSite,
): Promise<Metadata> {
  const locale = await pageLocale(lang);
  const t = await getTranslations({ locale, namespace: "legal" });
  return publicPageMetadata({
    page: LEGAL_PATHS[doc],
    locale,
    title: t(`${doc}.title` as never) as string,
    description: t(`descriptions.${doc}`),
    site,
    indexable: site.indexing && !draft,
  });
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

/** One legal page (privacy, terms, support, data sources): public, server-rendered, in Dutch or English. */
export async function LegalPage({
  doc,
  lang,
  who,
  signup,
}: {
  doc: LegalDoc;
  lang: string | undefined;
  who: LegalWho;
  /** What to say about creating an account: a section with a `bodyOpen` shows that one once sign-up is open. */
  signup: SignupTexts;
}) {
  const locale = await pageLocale(lang);
  const t = await getTranslations({ locale, namespace: "legal" });
  // the texts are plain strings (no placeholders): read as written
  const raw = (key: string) => t.raw(key as never) as string;
  const bodyOf = (section: string) => {
    const open = `${doc}.${section}.bodyOpen`;
    return raw(signup.say === "open" && t.has(open as never) ? open : `${doc}.${section}.body`);
  };
  const linksOf = (section: string): [string, string][] =>
    doc === "sources" ? Object.entries(SOURCE_LINKS[section as keyof typeof SOURCE_LINKS]) : [];
  const missing = <span className="italic text-ink-3">{t("common.missing")}</span>;
  const date = new Intl.DateTimeFormat(locale === "nl" ? "nl-NL" : "en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(legalTextDate(doc, signup) + "T00:00:00Z"));

  return (
    <article lang={locale} className="mx-auto max-w-2xl px-4 pb-24">
      <DocumentLanguage lang={locale} />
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
          <Body text={bodyOf(section)} />
          {linksOf(section).map(([link, href]) => (
            <p key={link} className="mt-3 text-body">
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="text-accent-fg underline underline-offset-4"
              >
                {raw(`${doc}.${section}.${link}`)}
              </a>
            </p>
          ))}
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
