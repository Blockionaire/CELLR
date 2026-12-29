"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  currentValueCents,
  currentValueCurrency,
  ERROR_MESSAGES,
  valueSizeUnsure,
} from "@cellr/domain";
import { isConsentRequired } from "@/features/ai-consent/hooks";
import { WineConsentCard } from "@/features/ai-consent/wine";
import { errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { useGenerateInsight, useInsight, useServerWriting } from "@/features/insights/hooks";
import { useMoney } from "./bottle-bits";

/**
 * The last step after adding or scanning: the AI's profile of the wine, written by itself while the person
 * reads "added". Shows that it is working, then the short version; a button when it did not happen.
 *
 * Without the person's consent for wine information the background attempt is refused quietly (it is a bonus); the
 * button then asks for it, as on the page of a wine: "Allow" asks for the profile again, "Not now" leaves the card
 * with its way to allow it later, and adding is done either way.
 */
export function AddedProfile({ vintageId }: { vintageId: string }) {
  const t = useTranslations("addBottle");
  const ti = useTranslations("insights");
  const te = useTranslations();
  const [needsConsent, setNeedsConsent] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const { data } = useInsight(vintageId);
  const generate = useGenerateInsight(vintageId);
  // set by the add itself while the profile is being written in the background
  const { data: automatic } = useQuery({
    queryKey: ["insight-pending", vintageId],
    queryFn: () => false,
    enabled: false,
    initialData: false,
    staleTime: Infinity,
  });
  // The value in the currency it was made in, never relabelled (money.ts).
  const money = useMoney(data ? currentValueCurrency(data) : "EUR");
  const busy = generate.isPending || automatic === true;
  const out = data?.insight?.output ?? null;
  // the server writes it itself (CELLR_AUTO_PROFILE): said calmly, and read again until it lands or the wait is over
  const serverWriting = useServerWriting(vintageId, out !== null);
  const worth = data ? currentValueCents(data) : null;

  async function ask() {
    setFailure(null);
    try {
      await generate.mutateAsync();
      setNeedsConsent(false);
    } catch (e) {
      if (isConsentRequired(e)) setNeedsConsent(true);
      else setFailure(errorMessage(e, (k) => te(k), ERROR_MESSAGES));
    }
  }

  // The AI is switched off (database step not taken yet): say nothing rather than offer what cannot work.
  if (data && !data.ready) return null;

  return (
    <section
      data-testid="added-profile"
      aria-live="polite"
      className="w-full max-w-sm rounded-card bg-surface p-4 text-left shadow-raised ring-1 ring-hairline"
    >
      <p className="text-caption font-medium uppercase tracking-[0.12em] text-bronze">
        {t("profileTitle")}
      </p>
      {out ? (
        <div className="mt-2 flex flex-col gap-3">
          <p className="font-display text-title italic text-balance text-ink">{out.summary}</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2 tnum">
            {out.abvPercent !== null && <li>{ti("abvValue", { abv: out.abvPercent })}</li>}
            {out.drinkWindow && (
              <li>
                {t("profileWindow", { from: out.drinkWindow.from, until: out.drinkWindow.until })}
              </li>
            )}
            {worth !== null ? (
              <li>
                {t("profileValue", { value: money(worth) })}
                {valueSizeUnsure(data!) && ` (${ti("valueSizeUnknown")})`}
              </li>
            ) : (
              busy &&
              data?.valuationsReady && (
                <li className="motion-safe:animate-pulse">{ti("valueLooking")}</li>
              )
            )}
          </ul>
          {data?.insight?.kept === false && (
            <p className="text-small text-ink-2">{ti("notKept")}</p>
          )}
          <p className="text-caption text-ink-2">
            {ti("estimateNote", { level: ti(`confidence.${out.confidence}`) })}
          </p>
          <Link href={`/cellar/${vintageId}`} className="text-small font-semibold text-accent-fg">
            {t("profileOpen")}
          </Link>
        </div>
      ) : busy ? (
        <p className="mt-2 text-body text-ink-2">{ti("thinking")}</p>
      ) : serverWriting ? (
        <p className="mt-2 text-body text-ink-2" data-testid="added-profile-server">
          {ti("serverWriting")}
        </p>
      ) : (
        <div className="mt-2 flex flex-col items-start gap-3">
          <p className="text-body text-ink-2">{t("profileMissing")}</p>
          <Button
            size="sm"
            variant="secondary"
            data-testid="added-profile-ask"
            onClick={() => void ask()}
          >
            {ti("ask")}
          </Button>
        </div>
      )}
      {failure && (
        <p role="alert" className="mt-2 text-small text-danger">
          {failure}
        </p>
      )}
      {needsConsent && (
        <WineConsentCard
          refused
          className="mt-3 p-0 shadow-none ring-0"
          onAnswer={(given) => {
            if (given) void ask();
          }}
        />
      )}
    </section>
  );
}
