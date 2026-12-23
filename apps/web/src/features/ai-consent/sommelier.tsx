"use client";

import { useTranslations } from "next-intl";
import { AiConsentCard, type AiConsentCardProps, type ConsentText } from "./consent-card";

/** The consent text for the Sommelier (messages `aiConsent.sommelier`). */
export function useSommelierConsentText(): ConsentText {
  const t = useTranslations("aiConsent.sommelier");
  return {
    version: t("version"),
    name: t("name"),
    title: t("title"),
    intro: t("intro"),
    sent: [t("sent1"), t("sent2"), t("sent3")],
    outro: t("outro"),
  };
}

/** Asks for the consent for the Sommelier; see `AiConsentCard`. */
export function SommelierConsentCard(props: AiConsentCardProps) {
  return <AiConsentCard purpose="sommelier" text={useSommelierConsentText()} {...props} />;
}
