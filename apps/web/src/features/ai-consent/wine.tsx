"use client";

import { useTranslations } from "next-intl";
import { AiConsentCard, type AiConsentCardProps, type ConsentText } from "./consent-card";

/** The consent text for wine recognition and wine information: a label photo, a shop photo, a wine profile and a valuation (messages `aiConsent.wine`). */
export function useWineConsentText(): ConsentText {
  const t = useTranslations("aiConsent.wine");
  return {
    version: t("version"),
    name: t("name"),
    title: t("title"),
    intro: t("intro"),
    sent: [t("sent1"), t("sent2"), t("sent3")],
    outro: t("outro"),
  };
}

/** Asks for the consent for wine recognition and wine information: a label photo, a shop photo, a wine profile and a valuation; see `AiConsentCard`. */
export function WineConsentCard(props: AiConsentCardProps) {
  return <AiConsentCard purpose="wine" text={useWineConsentText()} {...props} />;
}
