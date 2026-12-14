"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { SommelierConversationSummary } from "@cellr/domain";
import { Greeting } from "@/features/account/greeting";
import { buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { ChevronRightIcon } from "@/ui/icons";

/** A wine of the cellar the start screen may point at: one that is at the end of its drinking window. */
export interface StartSuggestion {
  producer: string;
  wineName: string;
  year: number | null;
}

interface StartScreenProps {
  /** The person's own name, for the greeting; null greets without one. */
  name: string | null;
  hasBottles: boolean;
  /** Their own taste is in use: the card that asks by taste is offered. */
  personal: boolean;
  suggestion: StartSuggestion | null;
  /** The conversations asked in last (the history's own list; nothing is read for this). */
  recent: readonly SommelierConversationSummary[];
  /** A question is on its way (here or in another conversation): the cards wait, as the question box does. */
  busy: boolean;
  /** Asks a question at once. */
  onAsk: (text: string) => void;
  /** Puts the start of a question in the question box, for the person to finish. */
  onDraft: (text: string) => void;
  onOpen: (id: string) => void;
  /** The way into the purchase check, as the screen of before shows it. */
  purchaseCheck: ReactNode;
}

/**
 * CELLR Sommelier's start screen (Sommelier Premium): a greeting by the person's own clock, a few ways to begin,
 * and the conversations to pick up again. Every card asks a question the sommelier already answers today, in the
 * words the example questions use; nothing here promises a part of the app that is switched off. What it shows of
 * the cellar is what Home already knows (a wine at the end of its window): no request of its own, no model.
 */
export function StartScreen({
  name,
  hasBottles,
  personal,
  suggestion,
  recent,
  busy,
  onAsk,
  onDraft,
  onOpen,
  purchaseCheck,
}: StartScreenProps) {
  const t = useTranslations("sommelier");
  const wine = suggestion
    ? [suggestion.producer, suggestion.wineName, suggestion.year].filter(Boolean).join(" ")
    : null;
  return (
    <div className="flex flex-col gap-8 pt-2 lg:pt-6" data-testid="sommelier-start">
      <div className="reveal">
        <p className="font-display text-[2rem] leading-[2.375rem] tracking-[-0.01em] text-ink text-balance lg:text-[2.5rem] lg:leading-[2.875rem]">
          <Greeting name={name} />
        </p>
        <p className="mt-2 max-w-prose text-body text-ink-2">
          {t(hasBottles ? "premium.lead" : "premium.leadEmpty")}
        </p>
      </div>

      {!hasBottles ? (
        <div className="reveal" style={{ "--i": 1 } as React.CSSProperties}>
          <Link href="/cellar/add" className={buttonStyles({ variant: "primary", size: "lg" })}>
            {t("emptyAction")}
          </Link>
          <div className="mt-6 flex flex-wrap gap-2" data-testid="example-questions">
            {(["bottles", "space"] as const).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onAsk(t(`emptyChips.${id}`))}
                disabled={busy}
                className={buttonStyles({ variant: "secondary", size: "sm" })}
              >
                {t(`emptyChips.${id}`)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <section aria-labelledby="start-ideas" data-testid="example-questions">
          <h2
            id="start-ideas"
            className="mb-3 text-caption font-medium uppercase tracking-[0.14em] text-bronze"
          >
            {t("premium.start.ideas")}
          </h2>
          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {wine && (
              <PromptCard
                disabled={busy}
                i={1}
                wide
                eyebrow={t("premium.start.soon.eyebrow")}
                title={wine}
                body={t("premium.start.soon.body")}
                onClick={() => onAsk(t("premium.start.soon.ask", { wine }))}
                testId="start-soon"
              />
            )}
            <PromptCard
              disabled={busy}
              i={2}
              title={t("premium.start.tonight.title")}
              body={t("premium.start.tonight.body")}
              onClick={() => onAsk(t("chips.tonight"))}
            />
            <PromptCard
              disabled={busy}
              i={3}
              title={t("premium.start.pairing.title")}
              body={t("premium.start.pairing.body")}
              onClick={() => onDraft(t("premium.start.pairing.draft"))}
              testId="start-pairing"
            />
            <PromptCard
              disabled={busy}
              i={4}
              title={t("premium.start.ready.title")}
              body={t("premium.start.ready.body")}
              onClick={() => onAsk(t("chips.peak"))}
            />
            {personal ? (
              <PromptCard
                disabled={busy}
                i={5}
                title={t("premium.start.taste.title")}
                body={t("premium.start.taste.body")}
                onClick={() => onAsk(t("personalChips.match"))}
              />
            ) : (
              <PromptCard
                disabled={busy}
                i={5}
                title={t("premium.start.guests.title")}
                body={t("premium.start.guests.body")}
                onClick={() => onAsk(t("chips.guests"))}
              />
            )}
          </ul>
        </section>
      )}

      {recent.length > 0 && (
        <section aria-labelledby="start-recent" data-testid="start-recent">
          <h2
            id="start-recent"
            className="mb-1 text-caption font-medium uppercase tracking-[0.14em] text-bronze"
          >
            {t("premium.start.recent")}
          </h2>
          <ul className="divide-y divide-hairline">
            {recent.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onOpen(c.id)}
                  className="group flex min-h-12 w-full items-center gap-3 py-2 text-left"
                >
                  <span className="min-w-0 flex-1 truncate text-body text-ink-2 transition-colors duration-quick group-hover:text-ink">
                    {c.title}
                  </span>
                  <ChevronRightIcon
                    size={16}
                    className="shrink-0 text-ink-3 transition-transform duration-quick ease-cellr group-hover:translate-x-0.5 motion-reduce:transform-none"
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {hasBottles && purchaseCheck}
    </div>
  );
}

/** One way to begin: a title, a line of what it gives, the whole card the button. */
function PromptCard({
  title,
  body,
  eyebrow,
  onClick,
  i,
  wide = false,
  testId,
  disabled,
}: {
  title: string;
  body: string;
  eyebrow?: string;
  onClick: () => void;
  /** Its place in the arrival, one after the other. */
  i: number;
  wide?: boolean;
  testId?: string;
  disabled: boolean;
}) {
  return (
    <li
      className={cn("reveal", wide && "sm:col-span-2")}
      style={{ "--i": i } as React.CSSProperties}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        data-testid={testId}
        className={cn(
          "group flex h-full w-full flex-col rounded-card bg-surface p-4 text-left ring-1 ring-hairline disabled:opacity-55",
          "transition-[box-shadow,transform] duration-quick ease-cellr hover:shadow-raised active:scale-[0.99] motion-reduce:transform-none",
        )}
      >
        {eyebrow && (
          <span className="mb-1 text-caption font-medium uppercase tracking-[0.14em] text-bronze">
            {eyebrow}
          </span>
        )}
        <span className="font-display text-title leading-snug text-ink">{title}</span>
        <span className="mt-1 text-small text-ink-2">{body}</span>
      </button>
    </li>
  );
}
