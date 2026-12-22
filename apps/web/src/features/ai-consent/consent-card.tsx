"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ERROR_MESSAGES, type AiConsentPurpose } from "@cellr/domain";
import { errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { useAiConsent } from "./hooks";

/**
 * The consent text of one purpose (messages `aiConsent.<purpose>`), read by that purpose's own file (wine.tsx,
 * sommelier.tsx): a page then receives only the text it can show, not every purpose's.
 */
export interface ConsentText {
  /** The version of this text, sent with an agreement; the server keeps only the current one (`AI_CONSENT_VERSIONS`). */
  version: string;
  name: string;
  title: string;
  intro: string;
  sent: readonly string[];
  outro: string;
}

/** What is sent for a purpose, and to whom, as its consent text says it. */
export function AiConsentText({ text }: { text: ConsentText }): ReactNode {
  return (
    <div className="flex flex-col gap-2 text-body text-ink-2">
      <p>{text.intro}</p>
      <ul className="list-disc space-y-1 pl-5">
        {text.sent.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p>{text.outro}</p>
    </div>
  );
}

export interface AiConsentCardProps {
  /** Before a feature is used (a capture screen): only the question, never the reminder of an earlier no. */
  askOnly?: boolean;
  /** After the answer was saved: true when allowed. */
  onAnswer?: (given: boolean) => void;
  className?: string;
}

/**
 * Asks for the person's consent at the first use of an AI feature (WP3), with "Not now" as an equal choice: two
 * buttons of one kind and size, side by side. Nothing is sent to the AI without it; "Not now" leads on to the
 * feature's own path without the AI, which the screen around this card always offers.
 *
 * - Never asked, or the text changed: the whole text and both choices.
 * - Said no before: one quiet line and "Allow" (no question at every use); nothing at all with `askOnly`.
 * - Allowed: nothing.
 *
 * The version sent is the one of the text shown here (`aiConsent.<purpose>.version`), never a constant of the code.
 * Use it through `WineConsentCard` or `SommelierConsentCard`, which hand over their purpose's text.
 */
export function AiConsentCard({
  purpose,
  text,
  onAnswer,
  className,
  askOnly = false,
}: AiConsentCardProps & { purpose: AiConsentPurpose; text: ConsentText }) {
  const t = useTranslations("aiConsent");
  const te = useTranslations();
  const consent = useAiConsent(purpose);
  const view = consent.view;
  if (!view || view.current || (askOnly && view.status === "withdrawn")) return null;

  const answer = async (given: boolean) => {
    try {
      if (given) await consent.give(text.version);
      else await consent.decline();
      onAnswer?.(given);
    } catch {
      // said below the buttons; GET /me is read again
    }
  };
  const failed = consent.error ? errorMessage(consent.error, (k) => te(k), ERROR_MESSAGES) : null;
  const box = cn("rounded-card bg-surface p-5 shadow-raised ring-1 ring-hairline", className);

  if (view.status === "withdrawn")
    return (
      <section data-testid={`ai-consent-${purpose}`} data-state="declined" className={box}>
        <p className="text-body text-ink-2">{t("offNote")}</p>
        <details className="mt-2 text-small text-ink-2">
          <summary className="cursor-pointer text-accent-fg">{t("details")}</summary>
          <div className="mt-2">
            <AiConsentText text={text} />
          </div>
        </details>
        <div className="mt-4">
          <Button
            variant="secondary"
            size="sm"
            loading={consent.pending}
            onClick={() => void answer(true)}
          >
            {t("allow")}
          </Button>
        </div>
        {failed && (
          <p role="alert" className="mt-2 text-small text-danger">
            {failed}
          </p>
        )}
      </section>
    );

  return (
    <section
      data-testid={`ai-consent-${purpose}`}
      data-state={view.status}
      aria-labelledby={`ai-consent-${purpose}-title`}
      className={box}
    >
      <h2 id={`ai-consent-${purpose}-title`} className="mb-2 font-display text-title">
        {text.title}
      </h2>
      {view.status === "outdated" && (
        <p className="mb-2 text-small text-ink-2">{t("statusOutdated")}</p>
      )}
      <AiConsentText text={text} />
      {/* Two equal choices: the same kind and size of button, neither the screen's main action. */}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          block
          disabled={consent.pending}
          onClick={() => void answer(true)}
        >
          {t("allow")}
        </Button>
        <Button
          variant="secondary"
          block
          disabled={consent.pending}
          onClick={() => void answer(false)}
        >
          {t("decline")}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-small text-danger">
          {failed}
        </p>
      )}
    </section>
  );
}
