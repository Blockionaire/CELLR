"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import {
  BottleYearSchema,
  countryName,
  ERROR_MESSAGES,
  knownMessage,
  purchaseForm,
  todayLocal,
  UpdatePurchaseSchema,
  UpdateWineSchema,
  vintageCheck,
  WINE_COUNTRIES,
  type VintageDetail,
  type WineSummary,
} from "@cellr/domain";
import { ApiError, checkMessage, errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { FieldNote, FieldNotes } from "./field-checks";
import { GrapesField } from "./grapes-field";
import { useSetBottleYear, useUpdatePurchase, useUpdateWine } from "./hooks";
import { MakerField } from "./maker-field";
import { PlaceCheck } from "./place-check";
import { grapesToTell, winePatch } from "./wine-patch";

interface EditSheetProps {
  open: boolean;
  onClose: () => void;
  detail: VintageDetail;
  /** To the sheet that moves the bottles to another wine: that one, or null to choose it there. */
  onMove: (to: WineSummary | null) => void;
}

export function EditSheet({ open, onClose, detail, onMove }: EditSheetProps) {
  const t = useTranslations("editWine");
  return (
    <Sheet open={open} onClose={onClose} title={t("title")} description={detail.wine.name}>
      {/* Remounted on every open, so the fields always start from what is saved. */}
      {open && <EditForm detail={detail} onClose={onClose} onMove={onMove} />}
    </Sheet>
  );
}

export function EditForm({ detail, onClose, onMove }: Omit<EditSheetProps, "open">) {
  const t = useTranslations("editWine");
  const te = useTranslations();
  const tCheck = useTranslations("addBottle.fieldCheck");
  const locale = useLocale();
  const toast = useToast();
  const updateWine = useUpdateWine();
  const updatePurchase = useUpdatePurchase();
  const setBottleYear = useSetBottleYear();
  const router = useRouter();
  const countryId = useId();
  const whichId = useId();

  // The wine as the form opened with it: a field nobody touched never puts back what another member changed meanwhile.
  const [wine] = useState(detail.wine);
  const { bottles } = detail;
  // Against the bottles the form opened with: an untouched price never overwrites another member's new one.
  // A shared price is offered only in the household's currency, the one an edited price is saved in (money.ts).
  const [purchase] = useState(() => purchaseForm(bottles, detail.currency));
  const { draft: paid, pricesDiffer, otherCurrency } = purchase;
  const symbol = (() => {
    try {
      return (
        new Intl.NumberFormat(locale, { style: "currency", currency: detail.currency ?? "EUR" })
          .formatToParts(0)
          .find((p) => p.type === "currency")?.value ?? "€"
      );
    } catch {
      return "€";
    }
  })();

  const [producer, setProducer] = useState(wine.producer);
  /** The producer the server said this wine is there under already. */
  const [taken, setTaken] = useState<string | null>(null);
  const [name, setName] = useState(wine.name);
  const [region, setRegion] = useState(wine.region ?? "");
  const [country, setCountry] = useState(wine.countryCode ?? "");
  const [appellation, setAppellation] = useState(wine.appellation ?? "");
  const [grapes, setGrapes] = useState(wine.grapes?.join(", ") ?? "");
  /** The grapes as they were when the form said that not all of them can be saved: saved again like that, they go. */
  const [toldGrapes, setToldGrapes] = useState<string | null>(null);
  const [price, setPrice] = useState(paid.price);
  const [date, setDate] = useState(paid.date);
  const [shop, setShop] = useState(paid.shop);
  // The vintage of ONE bottle (the others keep theirs): which bottle, and its year or non-vintage.
  const [which, setWhich] = useState(bottles[0]?.id ?? "");
  const [year, setYear] = useState(detail.year === null ? "" : String(detail.year));
  const [nonVintage, setNonVintage] = useState(detail.year === null);
  const [error, setError] = useState<string | null>(null);
  const busy = updateWine.isPending || updatePurchase.isPending || setBottleYear.isPending;
  // only of a year that was changed: what a bottle has already is not asked about again
  const yearLook =
    !nonVintage && /^\d{4}$/.test(year.trim()) && Number(year) !== detail.year
      ? vintageCheck(Number(year))
      : null;
  const spotOf = (b: (typeof bottles)[number]) =>
    b.locationLabel === null || b.row === null || b.col === null
      ? te("vintage.notPlaced")
      : `${b.locationLabel} · ${te("vintage.spot", { row: b.row, col: b.col })}`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (toldGrapes !== grapes && grapesToTell(wine, grapes)) {
      setToldGrapes(grapes);
      return setError(te("addBottle.grapesLook"));
    }

    const changed = winePatch(wine, { producer, name, region, country, appellation, grapes });

    const purchasePatch = purchase.changes({ price, date, shop });
    if (purchasePatch === "price") return setError(te("addBottle.priceError"));

    const nextYear = nonVintage ? null : Number(year.trim());
    // the year it has is not judged again: a bottle stored with one that is still to come can have its note changed
    const yearOk =
      nextYear === detail.year ||
      nextYear === null ||
      (/^\d{4}$/.test(year.trim()) && BottleYearSchema.safeParse(nextYear).success);
    if (!yearOk) return setError(t("yearError"));
    const yearChange = which !== "" && nextYear !== detail.year ? nextYear : undefined;

    const wineParsed = Object.keys(changed).length > 0 ? UpdateWineSchema.safeParse(changed) : null;
    if (wineParsed && !wineParsed.success)
      return setError(checkMessage(wineParsed.error.issues, te));
    const purchaseParsed = purchasePatch ? UpdatePurchaseSchema.safeParse(purchasePatch) : null;
    if (purchaseParsed && !purchaseParsed.success)
      return setError(checkMessage(purchaseParsed.error.issues, te));

    let makerSaved = false;
    try {
      if (wineParsed?.success) {
        await updateWine.mutateAsync({ wineId: wine.id, patch: wineParsed.data });
        makerSaved = wineParsed.data.producer !== undefined;
      }
      if (purchaseParsed?.success)
        await updatePurchase.mutateAsync({
          vintageId: detail.vintageId,
          patch: purchaseParsed.data,
        });
      let movedTo: string | undefined;
      if (yearChange !== undefined)
        movedTo = (await setBottleYear.mutateAsync({ bottleId: which, year: yearChange }))
          .vintageId;
      onClose();
      toast.show(t("saved"));
      // The bottle now lives on its new year's page: show it there (Back still leads to the cellar).
      if (movedTo && movedTo !== detail.vintageId) router.replace(`/cellar/${movedTo}`);
    } catch (e) {
      if (e instanceof ApiError && knownMessage(e.serverMessage) === "makerWine")
        setTaken(producer);
      const message = errorMessage(e, (k) => te(k), ERROR_MESSAGES);
      // what was paid or the year was refused after the producer was saved: never as if nothing was
      setError(makerSaved ? `${te("errors.known.makerSaved")} ${message}` : message);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-8">
      <section className="flex flex-col gap-5">
        <h3 className="text-small font-medium uppercase tracking-[0.14em] text-ink-2">
          {t("wineSection")}
        </h3>
        {wine.producerEditable && (
          <MakerField
            wine={wine}
            fields={{
              producer,
              name,
              type: wine.type,
              countryCode: country,
              region,
              appellation,
              grapes,
            }}
            onChange={(patch) => {
              if (patch.producer !== undefined) setProducer(patch.producer);
              if (patch.region !== undefined) setRegion(patch.region);
              if (patch.grapes !== undefined) setGrapes(patch.grapes);
            }}
            taken={taken === producer}
            onMove={onMove}
          />
        )}
        <Field
          label={te("addBottle.nameLabel")}
          autoComplete="off"
          autoCapitalize="words"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          label={te("addBottle.regionLabel")}
          autoComplete="off"
          autoCapitalize="words"
          value={region}
          onChange={(e) => setRegion(e.target.value)}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={countryId} className="text-small font-medium text-ink-2">
            {te("addBottle.countryLabel")}
          </label>
          <select
            id={countryId}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="h-12 w-full rounded-control border border-hairline bg-surface px-3 text-body text-ink focus-visible:border-accent-fg focus-visible:outline-none"
          >
            <option value="">{te("addBottle.countryNone")}</option>
            {[...new Set([...(wine.countryCode ? [wine.countryCode] : []), ...WINE_COUNTRIES])].map(
              (code) => (
                <option key={code} value={code}>
                  {countryName(code, locale)}
                </option>
              ),
            )}
          </select>
        </div>
        <Field
          label={te("vintage.appellation")}
          autoComplete="off"
          value={appellation}
          onChange={(e) => setAppellation(e.target.value)}
        />
        <PlaceCheck
          value={{ countryCode: country, region, appellation }}
          onChange={(patch) => {
            if (patch.countryCode !== undefined) setCountry(patch.countryCode);
            if (patch.region !== undefined) setRegion(patch.region);
          }}
        />
        <GrapesField
          value={grapes}
          onChange={setGrapes}
          kept={wine.grapes}
          told={toldGrapes === grapes}
        />
      </section>

      {bottles.length > 0 && (
        <section className="flex flex-col gap-5">
          <div>
            <h3 className="text-small font-medium uppercase tracking-[0.14em] text-ink-2">
              {t("purchaseSection")}
            </h3>
            <p className="mt-1 text-small text-ink-2">{t("applyAll", { count: bottles.length })}</p>
          </div>
          <Field
            label={t("priceLabel", { symbol })}
            inputMode="decimal"
            autoComplete="off"
            hint={
              otherCurrency !== null
                ? t("priceOtherCurrency", {
                    currency: otherCurrency,
                    household: detail.currency ?? "EUR",
                  })
                : pricesDiffer
                  ? t("pricesDiffer")
                  : undefined
            }
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
          <Field
            label={t("dateLabel")}
            type="date"
            max={todayLocal()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <Field
            label={t("shopLabel")}
            placeholder={t("shopPlaceholder")}
            autoComplete="off"
            value={shop}
            onChange={(e) => setShop(e.target.value)}
          />
        </section>
      )}

      {bottles.length > 0 && (
        <section className="flex flex-col gap-5">
          <div>
            <h3 className="text-small font-medium uppercase tracking-[0.14em] text-ink-2">
              {t("yearSection")}
            </h3>
            <p className="mt-1 text-small text-ink-2">{t("yearOne")}</p>
          </div>
          {bottles.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={whichId} className="text-small font-medium text-ink-2">
                {t("whichBottle")}
              </label>
              <select
                id={whichId}
                value={which}
                onChange={(e) => setWhich(e.target.value)}
                className="h-12 w-full rounded-control border border-hairline bg-surface px-3 text-body text-ink focus-visible:border-accent-fg focus-visible:outline-none"
              >
                {bottles.map((b, i) => (
                  <option key={b.id} value={b.id}>
                    {`${i + 1}. ${spotOf(b)}`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <Field
            label={t("yearLabel")}
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            disabled={nonVintage}
            value={nonVintage ? "" : year}
            onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))}
          />
          <FieldNotes>
            {yearLook && (
              <FieldNote
                text={tCheck(yearLook.kind === "future" ? "yearFuture" : "yearOld", {
                  year: String(yearLook.year),
                })}
              />
            )}
          </FieldNotes>
          <label className="flex items-center gap-3 text-body text-ink">
            <input
              type="checkbox"
              checked={nonVintage}
              onChange={(e) => setNonVintage(e.target.checked)}
              className="size-5 accent-[var(--accent)]"
            />
            {t("nonVintage")}
          </label>
        </section>
      )}

      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" block loading={busy}>
        {t("save")}
      </Button>
    </form>
  );
}
