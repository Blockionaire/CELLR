import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { cn } from "@/ui/cn";
import { LEGAL_PATHS, type LegalDoc } from "./body";

/**
 * Links to the privacy policy, terms, support and data sources pages: under the sign-in form, on the profile and on the welcome
 * page. `lang` when the page was asked for in a language (`?lang=`): the links keep it.
 */
export async function LegalLinks({
  className,
  lang,
}: {
  className?: string;
  lang?: Locale | undefined;
}) {
  const t = await (lang
    ? getTranslations({ locale: lang, namespace: "legal.links" })
    : getTranslations("legal.links"));
  return (
    <nav
      aria-label={t("label")}
      className={cn(
        "flex flex-wrap justify-center gap-x-5 gap-y-2 text-small text-ink-3",
        className,
      )}
    >
      {(Object.keys(LEGAL_PATHS) as LegalDoc[]).map((doc) => (
        <Link
          key={doc}
          href={LEGAL_PATHS[doc] + (lang ? `?lang=${lang}` : "")}
          className="underline underline-offset-4"
        >
          {t(doc)}
        </Link>
      ))}
    </nav>
  );
}
