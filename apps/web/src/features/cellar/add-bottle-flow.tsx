"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkListOf,
  type AddBottlesResult,
  type CatalogRecordPage,
  type CatalogSearchHit,
  type WineSummary,
} from "@cellr/domain";
import { Button } from "@/ui/button";
import { ChevronRightIcon } from "@/ui/icons";
import { PageHeader } from "@/ui/page-header";
import { AddedDone } from "./added-done";
import { addHref, back3dHref, type AddOrigin, type PreferredSpot } from "./add-spot";
import { CatalogNote } from "@/features/account/catalog-note";
import { BottleDetails } from "./bottle-details";
import { CheckList, useInCellar } from "./check-list";
import { ChooseWine } from "./choose-wine";
import { useForgetWish } from "@/features/wishlist/hooks";
import { useWines } from "./hooks";
import {
  creditOfHit,
  creditOfRecordPage,
  RecordCredit,
  type RecordCreditSource,
} from "@/features/wine-search/record-credit";
import { RatingsPanel } from "@/features/wine-ratings/ratings-panel";
import { draftOfRecord, draftOfRecordPage, NewWineForm, type NewWineDraft } from "./new-wine-form";

type Step = "choose" | "new" | "details" | "done";

/**
 * Pick the wine → say how many, which vintage, where → done. Two screens for the common case,
 * a third only when the wine is new. Everything you did is one tap from "Add another".
 */
export function AddBottleFlow({
  currency,
  initialWine,
  initialYear,
  wishId,
  initialSpot,
  catalogSearch = false,
  origin,
  initialRecord,
  catalogRatings = false,
}: {
  currency: string;
  /** Jump straight to "how many and where" for this wine (from "Add more"). */
  initialWine?: WineSummary | undefined;
  initialYear?: number | null | undefined;
  /** The wish this purchase fulfils: it comes off the wishlist once the bottles are in. */
  wishId?: string | undefined;
  /** An empty spot tapped in a rack: the first bottle goes there (the person can still choose otherwise). */
  initialSpot?: PreferredSpot | undefined;
  /** Started from a spot in the 3D cellar (sprint 7): the last screen offers to go back there. */
  origin?: AddOrigin | undefined;
  /** The `wine_search` feature: find the wine through the database search instead of the fetched list. */
  catalogSearch?: boolean | undefined;
  /** From a record's catalogue page: the "new wine" form starts with the record's details to check. */
  initialRecord?: CatalogRecordPage | undefined;
  /** `catalog_ratings`: a record chosen in search links to its catalogue page (ratings, reviews). */
  catalogRatings?: boolean | undefined;
}) {
  const t = useTranslations("addBottle");
  const t3 = useTranslations("quickAdd");
  const wines = useWines();
  const forgetWish = useForgetWish();
  const [step, setStep] = useState<Step>(
    initialWine ? "details" : initialRecord ? "new" : "choose",
  );
  const [query, setQuery] = useState("");
  const [wine, setWine] = useState<WineSummary | null>(initialWine ?? null);
  // A record of an external source that was chosen: its details start the "new wine" form, where the person
  // checks them. It is never used as a CELLR wine, and nothing about the record is kept.
  // Its source's credit goes with it: the form shows it verbatim, as everywhere a record is shown.
  const [fromRecord, setFromRecord] = useState<{
    draft: NewWineDraft;
    credit: RecordCreditSource | null;
  } | null>(
    initialRecord
      ? { draft: draftOfRecordPage(initialRecord), credit: creditOfRecordPage(initialRecord) }
      : null,
  );
  const { inCellar } = useInCellar(wine);
  /** The vintage as typed in the details, for the check list: also one that is still to come. */
  const [typedYear, setTypedYear] = useState<number | null | undefined>(undefined);
  const onYear = useCallback(
    (_: number | null | undefined, look: { typed: number | null | undefined }) =>
      setTypedYear(look.typed),
    [],
  );
  const [result, setResult] = useState<AddBottlesResult | null>(null);
  const [lastPlace, setLastPlace] = useState<string | null | undefined>(initialSpot?.locationId);
  // Kept here, not in the details step, so going back to choose (or create) another wine keeps the spot.
  const [spot, setSpot] = useState<PreferredSpot | null>(initialSpot ?? null);

  // Move focus to the new step's heading so keyboard and screen-reader users land in the right place.
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A step that puts the cursor in its first field (search, producer) keeps it: that is where the keyboard
    // belongs on a phone. Otherwise the heading takes focus.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
    heading.current?.focus();
  }, [step]);

  const title =
    step === "choose"
      ? t("chooseTitle")
      : step === "new"
        ? t("newTitle")
        : step === "details"
          ? t("detailsTitle")
          : t("savedTitle");

  const back =
    step === "new" ? () => setStep("choose") : step === "details" ? () => setStep("choose") : null;

  function pick(next: WineSummary) {
    setWine(next);
    setStep("details");
  }

  function startFromRecord(hit: CatalogSearchHit) {
    setFromRecord({ draft: draftOfRecord(hit), credit: creditOfHit(hit) });
    setStep("new");
  }

  function reset() {
    setFromRecord(null);
    setWine(null);
    setResult(null);
    setQuery("");
    setStep("choose");
  }

  return (
    <>
      <div ref={heading} tabIndex={-1} className="outline-none">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={title}
          actions={
            back && (
              <Button variant="ghost" size="sm" onClick={back}>
                <ChevronRightIcon size={18} className="rotate-180" />
                {t("back")}
              </Button>
            )
          }
        />
      </div>

      <div className="mx-auto w-full max-w-xl">
        {step === "choose" && (
          <ChooseWine
            scanHref={addHref("/scan", spot, origin)}
            wines={wines.data}
            query={query}
            onQuery={setQuery}
            onPick={pick}
            onNew={() => {
              setFromRecord(null);
              setStep("new");
            }}
            selectedId={wine?.id}
            catalog={catalogSearch ? { onRecord: startFromRecord } : undefined}
          />
        )}
        {step === "new" && (
          <NewWineForm
            key={fromRecord ? "record" : "typed"}
            initialName={query.trim()}
            draft={fromRecord?.draft}
            notice={
              fromRecord
                ? t("recordNotice", { provider: fromRecord.credit?.name ?? "" })
                : undefined
            }
            credit={fromRecord?.credit ? <RecordCredit source={fromRecord.credit} /> : undefined}
            producers={[...new Set((wines.data ?? []).map((w) => w.producer))]}
            onCreated={pick}
          />
        )}
        {/* the record's ratings, right here: looking at them never leaves the form */}
        {step === "new" && catalogRatings && fromRecord?.draft.recordId && (
          <RatingsPanel subject={{ kind: "record", id: fromRecord.draft.recordId }} enabled />
        )}
        {step === "details" && wine && (
          <BottleDetails
            wine={wine}
            checks={
              <CheckList
                fields={null}
                lines={checkListOf({ fields: null, label: null, year: typedYear, inCellar })}
              />
            }
            onYearChange={onYear}
            currency={currency}
            preferredPlaceId={lastPlace}
            spot={spot}
            onSpotChange={setSpot}
            savedHref={
              origin === "3d" && initialSpot ? back3dHref(initialSpot.locationId, null) : undefined
            }
            savedLabel={origin === "3d" ? t3("back3d") : undefined}
            initialYear={result === null && wine.id === initialWine?.id ? initialYear : undefined}
            onChangeWine={() => setStep("choose")}
            onDone={(r, placeId) => {
              setResult(r);
              setLastPlace(placeId);
              // that spot is taken now: another bottle goes wherever there is room
              setSpot(null);
              setStep("done");
              if (wishId) forgetWish.mutate(wishId);
            }}
          />
        )}
        {step === "details" && wine && (
          <div className="mt-4">
            <CatalogNote by="hand" />
          </div>
        )}
        {step === "done" && result && (
          <AddedDone
            result={result}
            onAnother={reset}
            back3d={
              origin === "3d" && lastPlace
                ? back3dHref(lastPlace, result.firstSlot ? (result.bottleIds[0] ?? null) : null)
                : undefined
            }
          />
        )}
      </div>
    </>
  );
}
