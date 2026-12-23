"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ERROR_MESSAGES, type AiConsentPurpose, type Me } from "@cellr/domain";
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
  /**
   * Shown because the server just refused something for lack of consent (a 403 `CONSENT_REQUIRED`). What is cached
   * may be older than that answer, so the consent is read again; and when it says "allowed" after all (given in
   * another tab or on another device meanwhile), the card offers to try again (with `onAnswer`) instead of
   * disappearing.
   */
  refused?: boolean;
  /** After the answer was saved: true when allowed. Also true from "Try again" after a consent given elsewhere. */
  onAnswer?: (given: boolean) => void;
  /** Who is signed in, as the page read it: the card shows at once instead of reading `/me` when it comes. */
  initialMe?: Me | undefined;
  className?: string;
}

/** On the page and not switched off: focus can be put there from code (a `tabIndex={-1}` status line too). */
const focusable = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement && el.isConnected && !el.hasAttribute("disabled");

/**
 * What focus may go back to: something the person reached with Tab or a tap (a button, a link). Never an element
 * taken out of the Tab order (`tabIndex={-1}`: a heading or a region focused from code), nor one that went away.
 */
const tabbable = (el: Element | null): el is HTMLElement => focusable(el) && el.tabIndex >= 0;

/**
 * Asks for the person's consent at the first use of an AI feature (WP3), with "Not now" as an equal choice: two
 * buttons of one kind and size, side by side. Nothing is sent to the AI without it; "Not now" leads on to the
 * feature's own path without the AI, which the screen around this card always offers.
 *
 * - Never asked, or the text changed: the whole text and both choices.
 * - Said no before: one quiet line and "Allow" (no question at every use); nothing at all with `askOnly`.
 * - Allowed: nothing; just after the person allowed it here, "Your choice is saved."; after a refusal (`refused`)
 *   while the record says allowed, "Try again".
 *
 * Focus never falls to the page: after an answer it goes to what the card shows next (the saved line, or "Allow"
 * after "Not now"), or, when the screen takes the card away, back to what the person pressed to get here.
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
  refused = false,
  initialMe,
}: AiConsentCardProps & { purpose: AiConsentPurpose; text: ConsentText }) {
  const t = useTranslations("aiConsent");
  const tc = useTranslations("common");
  const te = useTranslations();
  const consent = useAiConsent(purpose, initialMe);
  const view = consent.view;
  const titleId = useId();
  const [answered, setAnswered] = useState<"given" | "declined" | null>(null);
  // what had focus when the card came (the button that led to the refusal): focus goes back there when the card goes
  const opener = useRef<Element | null>(null);
  const next = useRef<HTMLElement | null>(null);
  const { refresh } = consent;

  useEffect(() => {
    opener.current = document.activeElement === document.body ? null : document.activeElement;
    // a refusal is newer than anything cached: read the consent again (a withdrawal elsewhere, a restored database)
    if (refused) void refresh();
    const restore = () => {
      const now = document.activeElement;
      if (now && now !== document.body && now.isConnected) return;
      if (tabbable(opener.current)) opener.current.focus();
    };
    // the card is taken away: if focus was inside it, it goes back to where it came from
    return () => void requestAnimationFrame(restore);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per card: what led to it, and one read
  }, []);

  useEffect(() => {
    if (answered && focusable(next.current)) next.current.focus();
  }, [answered, view?.status]);

  const name = (label: string) => `${label}: ${text.name}`;
  const failed = consent.error ? errorMessage(consent.error, (k) => te(k), ERROR_MESSAGES) : null;
  const box = cn("rounded-card bg-surface p-5 shadow-raised ring-1 ring-hairline", className);
  const alert = failed && (
    <p role="alert" className="mt-2 text-small text-danger">
      {failed}
    </p>
  );

  if (!view) return null;

  const answer = async (given: boolean) => {
    try {
      if (given) await consent.give(text.version);
      else await consent.decline();
      setAnswered(given ? "given" : "declined");
      onAnswer?.(given);
    } catch {
      // said below the buttons; GET /me is read again
    }
  };

  if (view.current) {
    if (answered === "given")
      return (
        <p
          ref={(el) => void (next.current = el)}
          role="status"
          tabIndex={-1}
          data-testid={`ai-consent-${purpose}`}
          data-state="saved"
          className={cn("text-small text-ink-2 outline-none", className)}
        >
          {t("saved")}
        </p>
      );
    // refused by the server, yet allowed here: given meanwhile elsewhere (or this cache is behind). A screen with
    // nothing to try again (the next photo will simply be read) needs no button.
    if (refused && onAnswer && !consent.fetching)
      return (
        <section data-testid={`ai-consent-${purpose}`} data-state="allowed-now" className={box}>
          <p className="text-body text-ink-2">{t("allowedNow")}</p>
          <div className="mt-4">
            <Button
              variant="secondary"
              size="sm"
              aria-label={name(tc("retry"))}
              onClick={() => onAnswer?.(true)}
            >
              {tc("retry")}
            </Button>
          </div>
        </section>
      );
    return null;
  }
  if (askOnly && view.status === "withdrawn" && answered === null) return null;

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
            ref={(el) => void (next.current = el)}
            variant="secondary"
            size="sm"
            aria-label={name(t("allow"))}
            loading={consent.pending}
            onClick={() => void answer(true)}
          >
            {t("allow")}
          </Button>
        </div>
        {alert}
      </section>
    );

  return (
    <section
      data-testid={`ai-consent-${purpose}`}
      data-state={view.status}
      aria-labelledby={titleId}
      className={box}
    >
      <h2 id={titleId} className="mb-2 font-display text-title">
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
          aria-label={name(t("allow"))}
          disabled={consent.pending}
          onClick={() => void answer(true)}
        >
          {t("allow")}
        </Button>
        <Button
          variant="secondary"
          block
          aria-label={name(t("decline"))}
          disabled={consent.pending}
          onClick={() => void answer(false)}
        >
          {t("decline")}
        </Button>
      </div>
      {alert}
    </section>
  );
}
