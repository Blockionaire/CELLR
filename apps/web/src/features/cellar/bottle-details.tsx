"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  AddBottlesSchema,
  BottleExtrasSchema,
  EMPTY_EXTRAS_DRAFT,
  ERROR_MESSAGES,
  extrasInputOf,
  formatVintage,
  hasExtrasDraft,
  latestVintage,
  MAX_BOTTLES_PER_ADD,
  parseMoneyToCents,
  placeLine,
  todayLocal,
  type AddBottlesResult,
  type ExtrasDraft,
  type RackView,
  type StorageUnitView,
  type VintageDetail,
  type WineSummary,
  vintageCheck,
} from "@cellr/domain";
import { ApiError, checkMessage, errorMessage } from "@/lib/api";
import { Skeleton } from "@/ui/skeleton";
import { Button, buttonStyles } from "@/ui/button";
import Link from "next/link";
import { Chip } from "@/ui/chip";
import { Field } from "@/ui/field";
import { ExtrasFields } from "@/features/insights/extras-fields";
import { api } from "@/lib/api";
import { CheckIcon, PlusIcon } from "@/ui/icons";
import { Stepper } from "@/ui/stepper";
import { cn } from "@/ui/cn";
import type { PreferredSpot } from "./add-spot";
import { FieldNote, FieldNotes } from "./field-checks";
import { useAddBottles, useRefreshCellar, useStorage } from "./hooks";
import { NewPlaceSheet } from "./new-place-sheet";
import { SpotPickerSheet } from "./spot-picker-sheet";
import { WineStage } from "./wine-stage";
import { uncertain as uncertainOutcome } from "./placement/placement-hooks";

interface BottleDetailsProps {
  /** The wine the bottles are of. Null while the caller still decides it (the scan's review, see `resolveWine`). */
  wine: WineSummary | null;
  currency: string;
  /** Last place used, so adding a second bottle is two taps shorter. */
  preferredPlaceId: string | null | undefined;
  /** Pre-filled vintage (e.g. "Add more" from the detail screen): a year, null for NV, undefined for none. */
  initialYear?: number | null | undefined;
  /** A label photo already kept (from a scan): the new bottles are given it. */
  imageId?: string | undefined;
  /** How many to start with (a photo of a batch that stands for several bottles starts at that number). */
  initialQuantity?: number | undefined;
  /** The fewest that can be chosen (default one). */
  minQuantity?: number | undefined;
  /** Hears the quantity as it is changed (a batch keeps it with its photo). */
  onQuantityChange?: ((quantity: number) => void) | undefined;
  /** What the "Add" button says instead of "Add N bottles" (a batch says "Confirm & next"). */
  submitLabel?: ((quantity: number) => string) | undefined;
  /**
   * The "Add" button stays in reach at the bottom of the screen while the form is scrolled (the scan's review is a
   * long screen on a phone); what went wrong is said right above it.
   */
  stickySubmit?: boolean | undefined;
  /**
   * One key for this add, sent with every try: a save whose answer was lost, sent again, gives the first result
   * instead of the bottles twice (Scanner 2.0; the server ignores it until its database step is taken).
   */
  idempotencyKey?: string | undefined;
  /** False: the wine's AI profile is not written by itself after the add (a wine of a batch; see `useAddBottles`). */
  autoProfile?: boolean | undefined;
  /** A line beside the quantity, saying what it means here. */
  quantityHint?: string | undefined;
  /** Something to offer under the "Add" button (a scan offers "save to wishlist instead"). */
  footer?: ReactNode;
  /** Shown above the "Add" button (a scan's optional invitation to send bottle photos). */
  beforeSubmit?: ReactNode;
  /** Where to go when a save whose answer was lost turns out to have happened (sprint 7). Default: the cellar. */
  savedHref?: string | undefined;
  savedLabel?: string | undefined;
  /** Shown under the wine (a scan shows its front label and offers the back). */
  labels?: ReactNode;
  /**
   * The exact spot for the first bottle (an empty spot tapped in a rack), owned by the flow so it survives
   * choosing another wine. Choosing another place, or "not placed yet", lets it go.
   */
  spot?: PreferredSpot | null | undefined;
  onSpotChange?: ((spot: PreferredSpot | null) => void) | undefined;
  /**
   * An exact spot can be chosen here even when the flow did not start from one (the scan's review, also for a photo
   * of a batch): "Choose an exact spot" under the place opens the same picker. Without it, a spot is only shown and
   * changed when the flow brought one.
   */
  spotChoice?: boolean | undefined;
  /** Without it, no wine card is shown here: the caller shows (and lets the person change) the wine itself. */
  onChangeWine?: (() => void) | undefined;
  /**
   * The wine to add the bottles to, decided only when "Add" is tapped (the scan's review: a wine chosen, or a new
   * one created from the fields beside it). Null: not ready, the caller has said why; nothing is saved.
   */
  resolveWine?: (() => Promise<WineSummary | null>) | undefined;
  /**
   * The vintage as it stands (a year, null for NV, undefined while not given), for the caller to show; and as typed
   * (`typed`: also one that is still to come), with whether one that was hard to read is confirmed (`sure`).
   */
  onYearChange?:
    | ((
        year: number | null | undefined,
        look: { typed: number | null | undefined; sure: boolean },
      ) => void)
    | undefined;
  /** The vintage it starts with was hard to read: asked about until the person confirms or changes it. */
  yearUnsure?: boolean | undefined;
  /** What was checked of the bottle (check-list.tsx), above the vintage. */
  checks?: ReactNode;
  /** Where the vintage it starts with comes from (the scan's review), shown under it until it is changed. */
  yearSource?: ReactNode;
  /** The vintage field takes the cursor (the add flow); the scan's review leaves the keyboard closed. */
  autoFocusYear?: boolean | undefined;
  onDone: (result: AddBottlesResult, placeId: string | null) => void;
}

/** A clean section of the form: one thing to answer, on its own card. */
const SECTION = "rounded-card bg-surface p-4 shadow-raised ring-1 ring-hairline";

const currencySymbol = (currency: string, locale: string) => {
  try {
    return (
      new Intl.NumberFormat(locale, { style: "currency", currency })
        .formatToParts(0)
        .find((p) => p.type === "currency")?.value ?? currency
    );
  } catch {
    return currency;
  }
};

/** Step 2: everything about THESE bottles on one screen — vintage, how many, where, what they cost. */
export function BottleDetails({
  wine,
  currency,
  preferredPlaceId,
  initialYear,
  imageId,
  initialQuantity = 1,
  minQuantity = 1,
  quantityHint,
  onQuantityChange,
  submitLabel,
  stickySubmit = false,
  idempotencyKey,
  autoProfile = true,
  footer,
  beforeSubmit,
  savedHref = "/cellar",
  savedLabel,
  labels,
  spot = null,
  onSpotChange,
  spotChoice = false,
  onChangeWine,
  resolveWine,
  onYearChange,
  autoFocusYear = true,
  yearSource,
  yearUnsure = false,
  checks,
  onDone,
}: BottleDetailsProps) {
  const t = useTranslations("addBottle");
  const tKinds = useTranslations("storageKinds");
  const tv = useTranslations("vintage");
  const te = useTranslations();
  const locale = useLocale();
  const storage = useStorage();
  const add = useAddBottles({ profile: autoProfile });

  const [yearText, setYearText] = useState(
    typeof initialYear === "number" ? String(initialYear) : "",
  );
  const [nv, setNv] = useState(initialYear === null);
  const [yearSure, setYearSure] = useState(!yearUnsure);
  const [quantity, setQuantityState] = useState(initialQuantity);
  const setQuantity = (next: number) => {
    setQuantityState(next);
    onQuantityChange?.(next);
  };
  // One save at a time: a double tap (or Enter twice) never adds the bottles twice.
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  /** undefined = "not chosen yet": the first place with room is preselected. */
  const [chosenPlace, setChosenPlace] = useState<string | null | undefined>(preferredPlaceId);
  const [priceText, setPriceText] = useState("");
  const [date, setDate] = useState("");
  const [shop, setShop] = useState("");
  const [extras, setExtras] = useState<ExtrasDraft>(EMPTY_EXTRAS_DRAFT);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** The server said the chosen spot is taken: it stays chosen (never silently swapped) until another is picked. */
  const [spotTaken, setSpotTaken] = useState(false);
  /**
   * A save to an exact spot whose answer was lost (sprint 7): it may or may not have happened. Saving again could add
   * the bottles twice, so it is not offered until the spot has been checked (one fresh read: who is on it now).
   */
  const [unsure, setUnsure] = useState<{
    locationId: string;
    row: number;
    col: number;
    wineId: string;
    year: number | null;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  /** The check found the bottles saved: nothing more to do here. */
  const [savedAfterAll, setSavedAfterAll] = useState(false);
  const refreshCellar = useRefreshCellar();
  const tq = useTranslations("quickAdd");

  const units: StorageUnitView[] = storage.data ?? [];
  /** The place bottles go: the one chosen, else the first with room for all of them, else any with room. */
  const placeIn = (list: StorageUnitView[]): string | null =>
    chosenPlace !== undefined && (chosenPlace === null || list.some((u) => u.id === chosenPlace))
      ? chosenPlace
      : (list.find((u) => u.free >= quantity)?.id ?? list.find((u) => u.free > 0)?.id ?? null);
  const placeId = placeIn(units);
  const unit = units.find((u) => u.id === placeId) ?? null;
  /** The chosen spot, while its place is the one chosen (and still exists). */
  const activeSpot = spot && unit && unit.id === spot.locationId ? spot : null;
  const spotText = activeSpot ? tv("spot", { row: activeSpot.row, col: activeSpot.col }) : null;

  /** Another place (or none): the spot was in the old one, so it goes. */
  function choosePlace(id: string | null) {
    setChosenPlace(id);
    if (spot && spot.locationId !== id) {
      setSpotTaken(false);
      onSpotChange?.(null);
    }
  }

  const thisYear = new Date().getFullYear();
  const recentYears = Array.from({ length: 6 }, (_, i) => thisYear - 1 - i);
  const year: number | null | undefined = nv
    ? null
    : /^\d{4}$/.test(yearText) && Number(yearText) >= 1800 && Number(yearText) <= latestVintage()
      ? Number(yearText)
      : undefined;
  const typedYear = !nv && /^\d{4}$/.test(yearText) ? Number(yearText) : year;
  const yearCheck = vintageCheck(typedYear);
  const look = yearCheck?.kind === "future" ? typedYear : year;
  // the caller passes a stable function: it hears each change of the vintage once
  useEffect(
    () => onYearChange?.(year, { typed: look, sure: yearSure }),
    [year, look, yearSure, onYearChange],
  );
  const priceCents = parseMoneyToCents(priceText);
  const symbol = currencySymbol(currency, locale);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current || unsure || savedAfterAll) return;
    setSubmitted(true);
    setError(null);
    if (year === undefined || priceCents === undefined) return;
    saving.current = true;
    setBusy(true);
    try {
      await save();
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function save() {
    // Saved before the places had loaded? Wait for them, so the bottles go where the form would have offered.
    const target = storage.isPending ? placeIn((await storage.refetch()).data ?? []) : placeId;
    const slot = spot && target === spot.locationId ? { row: spot.row, col: spot.col } : undefined;
    let wineId = wine?.id;
    if (resolveWine) {
      try {
        wineId = (await resolveWine())?.id;
      } catch (e) {
        return setError(errorMessage(e, (k) => te(k), ERROR_MESSAGES));
      }
    }
    if (!wineId) return;
    const parsed = AddBottlesSchema.safeParse({
      wineId,
      year,
      quantity,
      locationId: target,
      priceCents,
      purchasedAt: date || null,
      purchasedFrom: extras.acquiredHow === "gift" ? null : shop,
      ...(imageId ? { imageId } : {}),
      ...(slot ? { slot } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    if (!parsed.success) return setError(checkMessage(parsed.error.issues, te));
    const extrasParsed = BottleExtrasSchema.safeParse(extrasInputOf(extras));
    if (!extrasParsed.success) return setError(checkMessage(extrasParsed.error.issues, te));
    try {
      const result = await add.mutateAsync(parsed.data);
      // What you know about these bottles (a gift? kept for a day?) is saved right after; the bottles are
      // already in the cellar, so a failure here can't undo them: it can be set again from the wine's page.
      if (hasExtrasDraft(extras))
        await Promise.allSettled(
          result.bottleIds.map((id) => api.put(`/bottles/${id}/extras`, extrasParsed.data)),
        );
      onDone(result, target);
    } catch (e) {
      // No answer to a save to an exact spot: it may have been saved. Never repeated blindly; checked first.
      if (slot && target && uncertainOutcome(e)) {
        setUnsure({
          locationId: target,
          row: slot.row,
          col: slot.col,
          wineId,
          year: parsed.data.year,
        });
        setError(tq("uncertainSave"));
        return;
      }
      // The spot went in the meantime: say so where the spot is shown, and offer another one.
      if (slot && e instanceof ApiError && e.code === "CONFLICT") setSpotTaken(true);
      setError(errorMessage(e, (k) => te(k), ERROR_MESSAGES));
    }
  }

  /**
   * Who is on the spot now, read fresh from the server: a bottle of this wine and vintage means the lost save did
   * happen (said, and the cellar refreshed; nothing is saved again); an empty spot means it did not (saving is offered
   * again); another bottle means the spot went to someone else meanwhile (another spot must be chosen).
   */
  async function checkSpot() {
    if (!unsure || checking) return;
    setChecking(true);
    try {
      const racks = await api.get<RackView>("/racks");
      const there = racks.units
        .find((u) => u.id === unsure.locationId)
        ?.bottles.find((b) => b.row === unsure.row && b.col === unsure.col);
      if (!there) {
        setUnsure(null);
        setError(tq("checkedNot"));
        return;
      }
      const detail = await api.get<VintageDetail>(`/cellar/${there.vintageId}`);
      if (detail.wine.id === unsure.wineId && detail.year === unsure.year) {
        setUnsure(null);
        setError(null);
        setSavedAfterAll(true);
        await refreshCellar();
        return;
      }
      setUnsure(null);
      setSpotTaken(true);
      setError(tq("checkedOther"));
    } catch {
      setError(tq("checkFailed"));
    } finally {
      setChecking(false);
    }
  }

  const where = wine ? placeLine(wine.region, wine.countryCode, locale) : null;
  return (
    <>
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {wine && onChangeWine && (
          <div className="flex items-center gap-4 rounded-card bg-surface p-3 shadow-raised ring-1 ring-hairline">
            <WineStage
              type={wine.type}
              producer={wine.producer}
              name={wine.name}
              year={year === undefined ? undefined : formatVintage(year)}
              size="card"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-caption font-medium uppercase tracking-[0.14em] text-bronze">
                {wine.producer}
              </p>
              <p className="mt-0.5 line-clamp-2 font-display text-title text-ink">{wine.name}</p>
              <p className="mt-1 text-small text-ink-2 tnum">
                {[year === undefined ? null : formatVintage(year), where]
                  .filter(Boolean)
                  .join(" · ") || " "}
              </p>
            </div>
            <button
              type="button"
              onClick={onChangeWine}
              className="shrink-0 self-start rounded-full px-3.5 py-2 text-small font-medium text-accent-fg ring-1 ring-hairline transition-colors duration-150 ease-cellr hover:bg-raised"
            >
              {t("change")}
            </button>
          </div>
        )}

        {labels}

        {checks}

        <section className={cn(SECTION, "flex flex-col gap-3")}>
          <Field
            label={t("yearLabel")}
            data-check="year"
            inputMode="numeric"
            maxLength={4}
            autoFocus={autoFocusYear}
            autoComplete="off"
            placeholder={t("yearPlaceholder")}
            hint={year === initialYear ? yearSource : undefined}
            disabled={nv}
            value={nv ? "" : yearText}
            error={
              yearCheck?.kind === "future"
                ? t("fieldCheck.yearFuture", { year: String(yearCheck.year) })
                : submitted && year === undefined
                  ? t("yearError")
                  : null
            }
            onChange={(e) => {
              setYearSure(true);
              setYearText(e.target.value.replace(/\D/g, ""));
            }}
          />
          <FieldNotes>
            {yearCheck?.kind === "old" && year !== undefined && (
              <FieldNote text={t("fieldCheck.yearOld", { year: String(year) })} />
            )}
            {!yearSure && typeof year === "number" && (
              <FieldNote
                text={t("fieldCheck.yearHard", { year: String(year) })}
                action={t("fieldCheck.yearKeep", { year: String(year) })}
                onAction={() => setYearSure(true)}
              />
            )}
          </FieldNotes>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
            <Chip
              selected={nv}
              onClick={() => {
                setYearSure(true);
                setNv(!nv);
              }}
            >
              {t("nv")}
            </Chip>
            {recentYears.map((y) => (
              <Chip
                key={y}
                selected={!nv && yearText === String(y)}
                onClick={() => {
                  setYearSure(true);
                  setNv(false);
                  setYearText(String(y));
                }}
                className="tnum"
              >
                {y}
              </Chip>
            ))}
          </div>
        </section>

        <section
          className={cn(
            SECTION,
            "flex flex-col items-center gap-3 sm:flex-row sm:justify-between sm:gap-4",
          )}
        >
          <div className="text-center sm:text-left">
            <p className="text-body text-ink">{t("quantityLabel")}</p>
            {quantityHint && <p className="text-small text-ink-2">{quantityHint}</p>}
          </div>
          <Stepper
            label={t("quantityLabel")}
            value={quantity}
            onChange={setQuantity}
            min={minQuantity}
            max={MAX_BOTTLES_PER_ADD}
            className="gap-3"
          />
        </section>

        <section className={SECTION}>
          <h2 className="mb-3 text-small font-medium text-ink-2" id="where-label">
            {t("whereLabel")}
          </h2>
          <div
            role="radiogroup"
            aria-labelledby="where-label"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
          >
            {storage.isPending
              ? // Until the places are known, nothing looks chosen: saving now waits for them (see submit).
                [0, 1].map((i) => <Skeleton key={i} className="min-h-[4.5rem] rounded-[16px]" />)
              : units.map((u) => {
                  const selected = u.id === placeId;
                  return (
                    <PlaceOption
                      key={u.id}
                      selected={selected}
                      title={u.label}
                      detail={[
                        // "Wine fridge" is both the default name and the kind: say it once.
                        u.label === tKinds(u.kind) ? null : tKinds(u.kind),
                        u.free > 0
                          ? t("freeOf", { free: u.free, capacity: u.capacity })
                          : t("full"),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      fill={u.capacity > 0 ? Math.min(1, u.used / u.capacity) : undefined}
                      onSelect={() => choosePlace(u.id)}
                    />
                  );
                })}
            <PlaceOption
              selected={storage.isPending ? chosenPlace === null : placeId === null}
              title={t("notPlaced")}
              detail={t("notPlacedHint")}
              onSelect={() => choosePlace(null)}
            />
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="flex min-h-[4.5rem] flex-col items-start justify-center gap-0.5 rounded-[16px] border border-dashed border-accent-fg/50 p-3 text-left transition-transform duration-150 ease-cellr active:scale-[0.98]"
            >
              <span className="flex items-center gap-2 text-body font-medium text-ink">
                <PlusIcon size={18} className="text-accent-fg" />
                {t("newPlace")}
              </span>
              <span className="text-small text-ink-2">{t("newPlaceHint")}</span>
            </button>
          </div>
          {unit && activeSpot && spotText && (
            <div
              data-testid="add-spot"
              className={cn(
                "mt-3 flex items-center justify-between gap-3 rounded-[16px] p-3",
                spotTaken ? "bg-danger/10 ring-1 ring-danger" : "bg-raised/60",
              )}
            >
              <div className="min-w-0">
                <p className="text-caption font-medium uppercase tracking-[0.14em] text-bronze">
                  {t("spotLabel")}
                </p>
                <p className="text-body font-medium text-ink tnum">{`${unit.label} · ${spotText}`}</p>
                {quantity > 1 && (
                  <p className="mt-0.5 text-small text-ink-2">
                    {t("spotFirst", { count: quantity - 1 })}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="shrink-0 rounded-full px-3.5 py-2 text-small font-medium text-accent-fg ring-1 ring-hairline transition-colors duration-150 ease-cellr hover:bg-raised"
              >
                {t("spotChange")}
              </button>
            </div>
          )}
          {unit && !activeSpot && spotChoice && onSpotChange && unit.free > 0 && (
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              data-testid="add-spot-choose"
              className="mt-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-[16px] bg-raised/60 px-3.5 text-left text-small font-medium text-accent-fg transition-colors duration-150 ease-cellr hover:bg-raised"
            >
              {t("spotChoose")}
              <span aria-hidden="true">›</span>
            </button>
          )}
          {unit && unit.free < quantity && (
            <p role="status" className="mt-3 text-small text-ink-2">
              {t("notEnough", { free: unit.free, rest: quantity - unit.free })}
            </p>
          )}
        </section>

        <section className={cn(SECTION, "flex flex-col gap-4")}>
          <Field
            label={t("priceLabel", { symbol })}
            hint={t("priceHint")}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            value={priceText}
            error={submitted && priceCents === undefined ? t("priceError") : null}
            onChange={(e) => setPriceText(e.target.value)}
          />
          <details className="group">
            <summary className="cursor-pointer select-none py-2 text-small font-medium text-ink-2">
              {t("moreDetails")}
            </summary>
            <div className="flex flex-col gap-5 pt-3">
              <ExtrasFields value={extras} onChange={setExtras} />
              {extras.acquiredHow !== "gift" && (
                <Field
                  label={t("shopLabel")}
                  placeholder={t("shopPlaceholder")}
                  maxLength={120}
                  value={shop}
                  onChange={(e) => setShop(e.target.value)}
                />
              )}
              <Field
                label={t("dateLabel")}
                type="date"
                max={todayLocal()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </details>
        </section>

        {beforeSubmit}
        <div
          className={cn(
            "flex flex-col gap-3",
            // On a phone: fixed above the tab bar (and clear of its raised Scan button), so "Add" is one tap away from
            // the moment the review opens, with a soft fade over what scrolls under it. On a desktop: sticky at the
            // foot of the form.
            stickySubmit &&
              "z-10 bg-gradient-to-t from-canvas from-70% to-transparent pb-2 pt-6 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom)+1.25rem)] max-lg:px-5 lg:sticky lg:bottom-3 lg:-mx-4 lg:px-4",
          )}
          data-testid="add-actions"
        >
          {error && (
            <p role="alert" className="text-small text-danger" data-testid="add-error">
              {error}
            </p>
          )}
          {savedAfterAll ? (
            <div className="flex flex-col gap-3" data-testid="add-saved-after-all">
              <p role="status" className="text-small text-ink">
                {tq("checkedSaved")}
              </p>
              <Link
                href={savedHref}
                className={buttonStyles({ size: "lg", block: true })}
                data-testid="add-saved-after-all-link"
              >
                {savedLabel ?? t("seeCellar")}
              </Link>
            </div>
          ) : unsure ? (
            <Button
              type="button"
              size="lg"
              block
              loading={checking}
              onClick={() => void checkSpot()}
              data-testid="add-check-spot"
            >
              {tq("check")}
            </Button>
          ) : (
            <Button type="submit" size="lg" block loading={busy || add.isPending}>
              {submitLabel ? submitLabel(quantity) : t("submit", { count: quantity })}
            </Button>
          )}
        </div>
        {footer}
      </form>

      {/* Outside the <form>: forms cannot be nested, and the sheet has its own. */}
      <NewPlaceSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onCreated={(created) => choosePlace(created.id)}
      />
      {unit && (activeSpot || spotChoice) && (
        <SpotPickerSheet
          open={pickerOpen}
          placeId={unit.id}
          placeLabel={unit.label}
          onClose={() => setPickerOpen(false)}
          onPick={(row, col) => {
            // A spot is a choice of its place too: a later change of the number must not move the bottles to
            // another place and drop the spot without a word.
            setChosenPlace(unit.id);
            onSpotChange?.({ locationId: unit.id, row, col });
            setSpotTaken(false);
            setError(null);
            setPickerOpen(false);
          }}
          onAuto={() => {
            onSpotChange?.(null);
            setSpotTaken(false);
            setError(null);
            setPickerOpen(false);
          }}
        />
      )}
    </>
  );
}

/** A place as a tile: its name, how much room is left, and a thin meter of how full it is. */
function PlaceOption({
  selected,
  title,
  detail,
  fill,
  onSelect,
}: {
  selected: boolean;
  title: string;
  detail: string;
  /** 0 to 1: how much of the place is taken. Left out for "not placed yet". */
  fill?: number | undefined;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-[4.5rem] flex-col items-start justify-between gap-2 rounded-[16px] p-3 text-left transition-transform duration-150 ease-cellr active:scale-[0.98]",
        selected ? "bg-surface ring-2 ring-accent-fg" : "bg-canvas ring-1 ring-hairline",
      )}
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span className="text-body font-medium text-ink">{title}</span>
        {selected && (
          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
            <CheckIcon size={12} />
          </span>
        )}
      </span>
      <span className="text-small text-ink-2">{detail}</span>
      {fill !== undefined && (
        <span aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
          <span
            className="block h-full rounded-full bg-accent"
            style={{ width: `${Math.round(fill * 100)}%` }}
          />
        </span>
      )}
    </button>
  );
}
