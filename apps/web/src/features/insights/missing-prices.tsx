"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { formatDay, priceCard, type PriceCard, type PriceLine } from "@cellr/domain";
import { WineConsentCard } from "@/features/ai-consent/wine";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { priceRoundsKey, priceRoundsOf } from "./price-rounds";

/**
 * "MISSING PRICES": how many wines in the cellar have no price, and the button that looks them up, one wine at a time
 * (packages/domain/src/price-rounds.ts has the rules and what is said when). Draws nothing where it is not offered, nor
 * when every wine has a price.
 */
export function MissingPrices({
  scope,
  className,
}: {
  /** `<userId>:<householdId>`. */
  scope: string;
  className?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { rounds, found } = priceRoundsOf(scope);
  const view = useSyncExternalStore(rounds.subscribe, rounds.getView, rounds.getView);

  useEffect(() => {
    // What the cellar is worth comes from the server's render; a wine's own page keeps a copy.
    const listener = () => {
      void queryClient.invalidateQueries({ queryKey: ["insight"] });
      router.refresh();
    };
    found.add(listener);
    return () => void found.delete(listener);
  }, [found, queryClient, router]);

  useEffect(() => {
    void rounds.open();
    const online = () => void rounds.wake();
    const stored = (event: StorageEvent) => {
      if (event.key === priceRoundsKey(scope)) rounds.adopt();
    };
    window.addEventListener("online", online);
    window.addEventListener("storage", stored);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("storage", stored);
    };
  }, [rounds, scope]);

  const card = priceCard(view);
  if (!card) return null;
  return (
    <MissingPricesCard
      card={card}
      {...(className ? { className } : {})}
      onAction={(action) => {
        if (action === "start") void rounds.start();
        else if (action === "goOn") void rounds.goOn();
        else if (action === "stop") rounds.stop();
        else void rounds.open();
      }}
    />
  );
}

/** The card itself, from what it says: no data and no round, so it can be drawn in a test. */
export function MissingPricesCard({
  card,
  className,
  onAction,
}: {
  card: PriceCard;
  className?: string;
  onAction: (action: NonNullable<PriceCard["action"]>) => void;
}) {
  const t = useTranslations("prices");
  const locale = useLocale();
  const say = ({ key, values, until }: PriceLine) =>
    t(key, {
      ...values,
      ...(until
        ? {
            day: formatDay(until, locale),
            time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
              new Date(until),
            ),
          }
        : {}),
    });
  const { action } = card;
  return (
    <section
      aria-labelledby="missing-prices-title"
      data-testid="missing-prices"
      data-status={card.status.key}
      className={cn(
        "flex w-full flex-col gap-3 rounded-card bg-surface p-4 text-left shadow-raised ring-1 ring-hairline",
        className,
      )}
    >
      <div>
        <h2 id="missing-prices-title" className="font-display text-title text-ink">
          {t("title")}
        </h2>
        {/* The one live region: where it stands, said once per change. */}
        <p role="status" className="mt-1 text-body text-ink-2 text-pretty tnum">
          {say(card.status)}
        </p>
      </div>
      {card.notes.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-small text-ink-2 text-pretty tnum">
          {card.notes.map((note) => (
            <li key={note.key}>{say(note)}</li>
          ))}
        </ul>
      )}
      {card.consent && (
        <WineConsentCard
          refused
          className="p-0 shadow-none ring-0"
          onAnswer={(given) => {
            if (given) onAction("goOn");
          }}
        />
      )}
      {action && (
        <Button
          className="self-start"
          variant={action === "stop" ? "ghost" : "secondary"}
          data-testid={`missing-prices-${action}`}
          onClick={() => onAction(action)}
        >
          {action === "start" ? t("start", { count: card.next }) : t(action)}
        </Button>
      )}
    </section>
  );
}
