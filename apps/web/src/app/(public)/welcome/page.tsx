import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { WelcomePage } from "@/features/welcome/welcome-page";
import { isLocale } from "@/i18n/config";
import { pageLocale } from "@/i18n/page-locale";
import { publicPageMetadata } from "@/lib/public-metadata";
import { getPublicSite, getSignupTexts } from "@/server/env";

type Props = { searchParams: Promise<{ lang?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const locale = await pageLocale((await searchParams).lang);
  const t = await getTranslations({ locale, namespace: "welcome" });
  const site = getPublicSite();
  return publicPageMetadata({
    page: "/",
    locale,
    title: { absolute: t("metaTitle") },
    description: t("metaDescription"),
    site,
    indexable: site.indexing,
  });
}

/** Shown at "/" to a visitor who is signed out (proxy.ts); this path itself leads there. */
export default async function Page({ searchParams }: Props) {
  const { lang } = await searchParams;
  return (
    <WelcomePage
      locale={await pageLocale(lang)}
      asked={isLocale(lang) ? lang : undefined}
      site={getPublicSite()}
      signup={getSignupTexts()}
    />
  );
}
