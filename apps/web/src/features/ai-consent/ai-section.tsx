"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AI_CONSENT_PURPOSES, ERROR_MESSAGES, type AiConsentPurpose } from "@cellr/domain";
import { errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { useToast } from "@/ui/toast";
import { AiConsentText, type ConsentText } from "./consent-card";
import { useAiConsent } from "./hooks";
import { useSommelierConsentText } from "./sommelier";
import { useWineConsentText } from "./wine";

/** Profile: what the person allowed the AI, per purpose, with the text of each, and the way to change it. */
export function AiConsentSection() {
  const ts = useTranslations("aiConsent");
  const texts: Record<AiConsentPurpose, ConsentText> = {
    wine: useWineConsentText(),
    sommelier: useSommelierConsentText(),
  };
  return (
    <section
      data-testid="ai-consent"
      className="rounded-card bg-surface p-5 shadow-raised ring-1 ring-hairline md:p-6"
    >
      <h2 className="mb-2 font-display text-title">{ts("sectionTitle")}</h2>
      <p className="text-body text-ink-2">{ts("sectionBody")}</p>
      <div className="mt-4 flex flex-col gap-5">
        {AI_CONSENT_PURPOSES.map((purpose) => (
          <PurposeRow key={purpose} purpose={purpose} text={texts[purpose]} />
        ))}
      </div>
    </section>
  );
}

function PurposeRow({ purpose, text }: { purpose: AiConsentPurpose; text: ConsentText }) {
  const t = useTranslations("aiConsent");
  const te = useTranslations();
  const format = useFormatter();
  const toast = useToast();
  const consent = useAiConsent(purpose);
  const view = consent.view;
  if (!view) return null;

  const status =
    view.status === "given" && view.givenAt
      ? t("statusGiven", { date: format.dateTime(new Date(view.givenAt), { dateStyle: "long" }) })
      : view.status === "outdated"
        ? t("statusOutdated")
        : view.status === "withdrawn"
          ? t("statusWithdrawn")
          : t("statusNone");

  const change = async (given: boolean) => {
    try {
      if (given) await consent.give(text.version);
      else await consent.decline();
      toast.show(t("saved"));
    } catch (e) {
      toast.show(
        errorMessage(e, (k) => te(k), ERROR_MESSAGES),
        { tone: "error" },
      );
    }
  };

  return (
    <div data-testid={`ai-consent-row-${purpose}`} data-state={view.status}>
      <h3 className="text-body font-medium text-ink">{text.name}</h3>
      <p className="text-small text-ink-2">{status}</p>
      <details className="mt-2 text-small">
        <summary className="cursor-pointer text-accent-fg">{t("details")}</summary>
        <div className="mt-2">
          <AiConsentText text={text} />
        </div>
      </details>
      <div className="mt-3">
        {view.current ? (
          <Button
            variant="secondary"
            size="sm"
            loading={consent.pending}
            onClick={() => void change(false)}
          >
            {t("withdraw")}
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            loading={consent.pending}
            onClick={() => void change(true)}
          >
            {t("allow")}
          </Button>
        )}
      </div>
    </div>
  );
}
