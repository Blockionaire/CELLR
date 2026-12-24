import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { LegalLinks } from "@/features/legal/legal-links";
import { LOCALES, type Locale } from "@/i18n/config";
import { DocumentLanguage } from "@/i18n/document-language";
import type { PublicSite } from "@/lib/public-site";
import { SIGN_IN_PATH } from "@/lib/routes";
import type { SignupTexts } from "@/lib/signup-texts";
import { BootSplash } from "@/ui/boot-splash";
import { buttonStyles } from "@/ui/button";
import { cardStyles } from "@/ui/card";
import { cn } from "@/ui/cn";
import { Logo } from "@/ui/logo";
import { InstalledAppDoor } from "./installed-app-door";
import {
  HouseholdVisual,
  PlacesVisual,
  RackScene,
  ScanVisual,
  TastingVisual,
  WindowVisual,
} from "./visuals";

/** Every language's own name for itself, as on the legal pages. */
const LANGUAGE: Record<Locale, "in_en" | "in_nl"> = { en: "in_en", nl: "in_nl" };

/** One thing CELLR does: a drawing, a heading and two or three sentences. */
function Feature({
  title,
  body,
  className,
  children,
}: {
  title: string;
  body: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li className={cardStyles({ padding: "sm", className: cn("flex flex-col", className) })}>
      {children}
      <h3 className="mt-5 px-1 font-display text-headline text-balance">{title}</h3>
      <p className="mt-2 px-1 pb-2 text-body text-ink-2">{body}</p>
    </li>
  );
}

/**
 * What a visitor without a session sees at "/" (proxy.ts): what CELLR is, what it does, and the way in. Rendered on
 * the server from the translations alone: no database, no session, no data of anyone and no cookie, so it stays up
 * when the rest is down. It says only what CELLR does today (docs/PUBLIC-WEBSITE.md).
 *
 * The ways to sign in and to the other language are plain links that load a page, not `Link`: "/" is the app once
 * someone has signed in, and the browser must not keep this page in memory as its answer for that address.
 */
export async function WelcomePage({
  locale,
  asked,
  site,
  signup,
}: {
  locale: Locale;
  /** The page was asked for in this language (`?lang=`): links to the other public pages keep it. */
  asked: Locale | undefined;
  site: PublicSite;
  signup: SignupTexts;
}) {
  const t = await getTranslations({ locale, namespace: "welcome" });
  const tl = await getTranslations({ locale, namespace: "legal.links" });
  const others = LOCALES.filter((l) => l !== locale).map((l) => (
    <a
      key={l}
      href={`/?lang=${l}`}
      hrefLang={l}
      lang={l}
      className="inline-flex min-h-11 items-center underline underline-offset-4"
    >
      {tl(LANGUAGE[l])}
    </a>
  ));

  return (
    <div lang={locale} className="mx-auto w-full max-w-6xl px-gutter pb-safe pt-safe">
      <DocumentLanguage lang={locale} />
      <InstalledAppDoor>
        <BootSplash />
      </InstalledAppDoor>

      <header className="flex items-center justify-between gap-4 py-5 text-small text-ink-2">
        <Logo className="h-14" />
        {others}
      </header>

      <main>
        <section className="grid items-center gap-10 pb-section pt-4 lg:grid-cols-2 lg:gap-16 lg:pt-10">
          <div>
            <h1 className="font-display text-hero tracking-[-0.01em] text-balance lg:text-[4.5rem] lg:leading-[4.5rem]">
              {t("title")}
            </h1>
            <p className="mt-5 max-w-md text-title text-ink-2">{t("lead")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href={SIGN_IN_PATH} className={buttonStyles({ size: "lg" })}>
                {t("signIn")}
              </a>
              {site.appStoreUrl && (
                <a
                  href={site.appStoreUrl}
                  rel="noopener"
                  className={buttonStyles({ size: "lg", variant: "secondary" })}
                >
                  {t("appStore")}
                </a>
              )}
            </div>
            <p className="mt-5 max-w-md text-small text-ink-2">{t(`status.${signup.say}`)}</p>
          </div>
          <RackScene
            title={t("example.title")}
            wine={t("example.wine")}
            spot={t("example.spot")}
            ready={t("drink.best")}
          />
        </section>

        <section aria-labelledby="welcome-what" className="pb-section">
          <h2 id="welcome-what" className="font-display text-display text-balance">
            {t("whatTitle")}
          </h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <Feature title={t("scan.title")} body={t("scan.body")} className="lg:col-span-3">
              <ScanVisual wine={t("example.wine")} read={t("scan.read")} />
            </Feature>
            <Feature title={t("place.title")} body={t("place.body")} className="lg:col-span-3">
              <PlacesVisual
                names={{
                  rack: t("place.rack"),
                  fridge: t("place.fridge"),
                  shelf: t("place.shelf"),
                }}
              />
            </Feature>
            <Feature title={t("drink.title")} body={t("drink.body")} className="lg:col-span-2">
              <WindowVisual
                young={t("drink.young")}
                best={t("drink.best")}
                past={t("drink.past")}
              />
            </Feature>
            <Feature title={t("taste.title")} body={t("taste.body")} className="lg:col-span-2">
              <TastingVisual note={t("taste.note")} />
            </Feature>
            <Feature
              title={t("share.title")}
              body={t("share.body")}
              className="sm:max-lg:col-span-2 lg:col-span-2"
            >
              <HouseholdVisual name={t("share.name")} />
            </Feature>
          </ul>
        </section>

        <section aria-labelledby="welcome-ai" className="border-t border-hairline py-section">
          <h2 id="welcome-ai" className="font-display text-headline text-balance">
            {t("aiTitle")}
          </h2>
          <p className="mt-3 max-w-prose text-body text-ink-2">{t("aiBody")}</p>
        </section>
      </main>

      <footer className="flex flex-col items-center gap-5 border-t border-hairline py-10 text-center text-small text-ink-2">
        <p>{t("adults")}</p>
        <LegalLinks lang={asked} className="text-ink-2" />
      </footer>
    </div>
  );
}
