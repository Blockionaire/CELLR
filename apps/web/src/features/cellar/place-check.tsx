"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  countryName,
  namesToChoose,
  placeIssue,
  placeSentence,
  type PlaceFields,
} from "@cellr/domain";
import { Button } from "@/ui/button";
import { goOnFrom } from "./go-on";

/**
 * Under a wine's country, region and appellation: what does not fit together ("Alsace is in France"), with one tap to
 * put it right. Only ever a suggestion (packages/domain wine-places): what was read or typed stays until the person
 * changes it, a wine can be saved as it is, and a name we do not know says nothing.
 */
export function PlaceCheck({
  value,
  onChange,
}: {
  value: PlaceFields;
  onChange: (patch: { countryCode?: string; region?: string }) => void;
}) {
  const t = useTranslations("addBottle.placeCheck");
  const locale = useLocale();
  const issue = placeIssue(value);
  const names = issue?.options.map((o) =>
    issue.field === "countryCode" ? (countryName(o, locale) ?? o) : o,
  );
  return (
    // always there, so that a screen reader hears the message when it comes
    <div role="status" data-testid="place-check" className="empty:hidden">
      {issue && names && (
        <div
          data-open-point
          tabIndex={-1}
          className="flex flex-col gap-3 rounded-card bg-accent/10 px-4 py-3 outline-none ring-1 ring-accent-fg/30 focus-visible:ring-2 focus-visible:ring-accent-fg"
        >
          <p className="text-small text-ink">
            {t(placeSentence(issue), {
              name: issue.because,
              place: namesToChoose(names, locale),
              count: names.length,
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            {issue.options.map((option, i) => (
              <Button
                key={option}
                type="button"
                variant="secondary"
                onClick={(e) => {
                  goOnFrom(e.currentTarget);
                  onChange({ [issue.field]: option });
                }}
              >
                {t("use", { value: names[i]! })}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
