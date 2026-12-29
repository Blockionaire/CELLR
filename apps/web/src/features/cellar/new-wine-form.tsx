"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import {
  checkFields,
  checkListOf,
  countryName,
  CreateWineSchema,
  ERROR_MESSAGES,
  grapesInput,
  placeLine,
  WINE_COUNTRIES,
  WINE_TYPES,
  type CatalogRecordPage,
  type CatalogSearchHit,
  type CreateWine,
  type DraftFields,
  type NewWineField,
  type NotAMaker,
  type RecordDifference,
  type WineField,
  type WineSummary,
  type WineType,
} from "@cellr/domain";
import { checkMessage, errorMessage } from "@/lib/api";
import { BottleGlyph } from "@/ui/bottle-glyph";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { Field } from "@/ui/field";
import { CheckIcon } from "@/ui/icons";
import { CheckList, RecordDiffers, useInCellar } from "./check-list";
import { FieldCheckNotes, FieldNote, FieldNotes, useCheckText } from "./field-checks";
import { useCreateWine, useWines } from "./hooks";
import { GrapesField } from "./grapes-field";
import { PlaceCheck } from "./place-check";
import { STAGE } from "./wine-card";
import { WineStage } from "./wine-stage";
import { shapeFor } from "./wine-visuals";

/** What a scan read off the label, to start the form with. A null type means "not clear: choose". */
export interface NewWineDraft {
  producer: string;
  name: string;
  type: WineType | null;
  countryCode: string | null;
  region: string | null;
  appellation?: string | null;
  grapes?: readonly string[];
  /** R-27: the external record this draft came from; sent along so the server can keep where the data came from. */
  recordId?: string | null;
}

/**
 * What a record of an external source says, as the start of the "new wine" form. Only what the form can show: a
 * country it has no option for is left open, and a type the source did not state is left for the person to choose.
 */
export function draftOfRecord(hit: CatalogSearchHit): NewWineDraft {
  return {
    producer: hit.producer,
    name: hit.name,
    type: hit.type,
    countryCode: (WINE_COUNTRIES as readonly string[]).includes(hit.countryCode ?? "")
      ? hit.countryCode
      : null,
    region: hit.region,
    recordId: hit.recordId,
  };
}

/** The same, from a record's catalogue page ("Add to my cellar" there). */
export function draftOfRecordPage(r: CatalogRecordPage): NewWineDraft {
  return {
    producer: r.producer,
    name: r.name,
    type: (WINE_TYPES as readonly string[]).includes(r.wineType ?? "")
      ? (r.wineType as WineType)
      : null,
    countryCode: (WINE_COUNTRIES as readonly string[]).includes(r.countryCode ?? "")
      ? r.countryCode
      : null,
    region: r.region,
    appellation: r.appellation,
    recordId: r.recordId,
  };
}

/** What the person has in the wine fields: everything as typed, a type that may still be open. */
export interface WineFieldsValue {
  producer: string;
  name: string;
  type: WineType | null;
  /** "" = not sure */
  countryCode: string;
  region: string;
  appellation: string;
  /** As read or typed, with commas between them. */
  grapes: string;
}

/** Fields as the shared rules give them back, with nothing left open that the form shows as text. */
export const fieldsOf = (fields: DraftFields): WineFieldsValue => ({
  ...fields,
  appellation: fields.appellation ?? "",
  grapes: fields.grapes ?? "",
});

export const fieldsOfDraft = (
  draft: NewWineDraft | undefined,
  initialName = "",
): WineFieldsValue => ({
  producer: draft?.producer ?? "",
  name: draft?.name ?? initialName,
  // nobody said which kind it is: nothing is chosen for them, and a record used later can still say it
  type: draft?.type ?? null,
  countryCode: draft?.countryCode ?? "",
  region: draft?.region ?? "",
  appellation: draft?.appellation ?? "",
  grapes: draft?.grapes?.join(", ") ?? "",
});

/**
 * The wine as the server takes it, or what is still missing in the person's words (a translation key's text): a
 * kind of wine to choose, a producer, a name. Shared by the add flow and the scan's review.
 */
export function checkWineFields(
  value: WineFieldsValue,
  recordId: string | null | undefined,
  t: (key: "typeRequired") => string,
  te: Parameters<typeof checkMessage>[1],
): { ok: true; input: CreateWine } | { ok: false; error: string } {
  if (value.type === null) return { ok: false, error: t("typeRequired") };
  const parsed = CreateWineSchema.safeParse({
    producer: value.producer,
    name: value.name,
    type: value.type,
    ...(value.countryCode ? { countryCode: value.countryCode } : {}),
    region: value.region,
    appellation: value.appellation,
    ...grapesInput(value.grapes),
    ...(recordId ? { sourceRecordId: recordId } : {}),
  });
  return parsed.success
    ? { ok: true, input: parsed.data }
    : { ok: false, error: checkMessage(parsed.error.issues, te) };
}

interface NewWineFormProps {
  initialName: string;
  /** Starts the form from what a label scan read; the person checks and corrects it. */
  draft?: NewWineDraft | undefined;
  /** Producers already in the household's list, offered as suggestions so spellings stay consistent. */
  producers: string[];
  /** Where the starting details came from, when not from the person or their own label (an external source). */
  notice?: string | undefined;
  /** With `notice`: the external source's credit, shown with it. */
  credit?: ReactNode | undefined;
  onCreated: (wine: WineSummary) => void;
}

/** Step 1b: only what identifies the wine. Three required answers; the rest is optional. */
export function NewWineForm({
  initialName,
  draft,
  producers,
  notice,
  credit,
  onCreated,
}: NewWineFormProps) {
  const t = useTranslations("addBottle");
  const te = useTranslations();
  const create = useCreateWine();
  const [value, setValue] = useState<WineFieldsValue>(() => fieldsOfDraft(draft, initialName));
  const [error, setError] = useState<string | null>(null);
  const wines = useWines();
  const { inCellar, near } = useInCellar(value, wines.data);
  // from the first name on: an empty form has nothing to check
  const started = value.producer.trim() !== "" || value.name.trim() !== "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const checked = checkWineFields(value, draft?.recordId, t, te);
    if (!checked.ok) return setError(checked.error);
    try {
      onCreated(await create.mutateAsync(checked.input));
    } catch (e) {
      setError(errorMessage(e, (k) => te(k), ERROR_MESSAGES));
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      {notice && (
        <div className="flex flex-col gap-2 rounded-card bg-accent/10 px-4 py-3 ring-1 ring-accent-fg/30">
          <p role="status" data-testid="new-wine-notice" className="text-small text-ink">
            {notice}
          </p>
          {credit}
        </div>
      )}
      <WineFields value={value} onChange={setValue} producers={producers} autoFocus />

      {started && (
        <CheckList
          fields={value}
          lines={checkListOf({
            fields: value,
            label: null,
            year: undefined,
            yearLater: true,
            inCellar,
          })}
          near={near}
          onPick={onCreated}
        />
      )}

      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" block loading={create.isPending}>
        {t("continue")}
      </Button>
    </form>
  );
}

/**
 * The fields that say which wine it is (producer, name, kind, country, region, appellation, grapes), under a live
 * preview of the bottle, controlled by the caller: the add flow's "new wine" step and the scan's review share them.
 */
export function WineFields({
  value,
  onChange,
  producers,
  autoFocus = false,
  preview = true,
  sources,
  producerDoubt = null,
  record = null,
}: {
  value: WineFieldsValue;
  onChange: (next: WineFieldsValue) => void;
  /** Producers already in the household's list, offered as suggestions so spellings stay consistent. */
  producers: string[];
  autoFocus?: boolean;
  /** The typeset bottle above the fields (the scan's review shows the label photo instead). */
  preview?: boolean;
  /** Per field, a quiet line saying where its value comes from (the scan's review: the label, a record, unknown). */
  sources?: Partial<Record<NewWineField, ReactNode>> | undefined;
  /** Why the producer is empty: a name on the label that is no producer's. One tap puts it there after all. */
  producerDoubt?: { value: string; what: NotAMaker } | null | undefined;
  /** The external source a record of is used, and where that record says something else than the fields. */
  record?:
    | {
        provider: string;
        differs: readonly RecordDifference[];
        onTake: (field: WineField) => void;
      }
    | null
    | undefined;
}) {
  const t = useTranslations("addBottle");
  const tVintage = useTranslations("vintage");
  const tTypes = useTranslations("wineTypes");
  const locale = useLocale();
  const listId = useId();
  const countryId = useId();
  const { producer, name, type, countryCode: country, region } = value;
  const set = (patch: Partial<DraftFields>) => onChange(fieldsOf({ ...value, ...patch }));
  const setProducer = (producer: string) => set({ producer });
  const setName = (name: string) => set({ name });
  const setType = (type: WineType) => set({ type });
  const setCountry = (countryCode: string) => set({ countryCode });
  const setRegion = (region: string) => set({ region });
  const say = useCheckText();
  /** Nothing is said about a name that is still being typed ("Rioja" on the way to "Rioja Alta"). */
  const [naming, setNaming] = useState(false);
  const checks = checkFields(value);
  const differs = (field: WineField) => {
    const other = record?.differs.find((d) => d.field === field);
    return other && record ? (
      <RecordDiffers
        difference={other}
        provider={record.provider}
        onTake={() => record.onTake(field)}
      />
    ) : null;
  };
  return (
    <>
      {/* A live preview: the bottle on its stage, typeset from what is typed. Decorative, the fields say it all. */}
      {preview && (
        <div
          aria-hidden="true"
          className="flex items-center gap-4 rounded-card bg-surface p-3 shadow-raised ring-1 ring-hairline"
        >
          <WineStage
            type={type ?? "red"}
            muted={type === null}
            producer={producer}
            name={name}
            size="card"
          />
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                "truncate text-caption font-medium uppercase tracking-[0.14em]",
                producer.trim() ? "text-bronze" : "text-ink-3",
              )}
            >
              {producer.trim() || t("producerPlaceholder")}
            </p>
            <p
              className={cn(
                "mt-0.5 line-clamp-2 font-display text-title",
                name.trim() ? "text-ink" : "text-ink-3",
              )}
            >
              {name.trim() || t("namePlaceholder")}
            </p>
            <p className="mt-1 text-small text-ink-2">
              {[
                type ? tTypes(type) : null,
                placeLine(region.trim() || null, country || null, locale),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Field
          label={t("producerLabel")}
          data-check="producer"
          placeholder={t("producerPlaceholder")}
          autoFocus={autoFocus}
          hint={sources?.producer}
          autoComplete="off"
          autoCapitalize="words"
          list={listId}
          value={producer}
          onChange={(e) => setProducer(e.target.value)}
          onFocus={() => setNaming(true)}
          onBlur={() => setNaming(false)}
        />
        <datalist id={listId}>
          {producers.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <FieldCheckNotes
          checks={naming ? [] : checks}
          field="producer"
          fields={value}
          onChange={set}
        />
        <FieldNotes>
          {producerDoubt && !producer.trim() && (
            <FieldNote
              text={say.maker(producerDoubt.value, producerDoubt.what)}
              action={t("fieldCheck.makerKeep")}
              onAction={() => setProducer(producerDoubt.value)}
            />
          )}
        </FieldNotes>
        {differs("producer")}
      </div>

      <div className="flex flex-col gap-2">
        <Field
          label={t("nameLabel")}
          data-check="name"
          placeholder={t("namePlaceholder")}
          hint={sources?.name}
          autoComplete="off"
          autoCapitalize="words"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {differs("name")}
      </div>

      <div>
        <p className="mb-2 text-small font-medium text-ink-2">{t("typeLabel")}</p>
        <div
          className="flex flex-wrap gap-2 outline-none"
          role="group"
          aria-label={t("typeLabel")}
          data-check="type"
          tabIndex={-1}
        >
          {WINE_TYPES.map((value) => {
            const on = type === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                onClick={() => setType(value)}
                className={cn(
                  "inline-flex h-12 items-center gap-2 rounded-full pl-3.5 pr-4 text-small text-ink transition-transform duration-150 ease-cellr active:scale-[0.97]",
                  STAGE[value],
                  on ? "font-semibold ring-2 ring-accent-fg" : "font-medium ring-1 ring-hairline",
                )}
              >
                <BottleGlyph shape={shapeFor(value)} tint={value} className="w-[0.7rem] shrink-0" />
                {tTypes(value)}
                {on && <CheckIcon size={16} className="-mr-1 text-accent-fg" />}
              </button>
            );
          })}
        </div>
        {sources?.type && <p className="mt-1.5 text-caption text-ink-3">{sources.type}</p>}
        <div className="mt-2 flex flex-col gap-2">
          <FieldCheckNotes checks={checks} field="type" fields={value} onChange={set} />
          {differs("type")}
        </div>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={countryId} className="text-small font-medium text-ink-2">
            {t("countryLabel")}
          </label>
          <select
            id={countryId}
            data-check="countryCode"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="h-12 w-full rounded-control border border-hairline bg-surface px-3 text-body text-ink focus-visible:border-accent-fg focus-visible:outline-none"
          >
            <option value="">{t("countryNone")}</option>
            {WINE_COUNTRIES.map((code) => (
              <option key={code} value={code}>
                {countryName(code, locale)}
              </option>
            ))}
          </select>
          <p className="text-caption text-ink-3">{sources?.countryCode ?? t("countryHint")}</p>
          {differs("countryCode")}
        </div>
        <div className="flex flex-col gap-2">
          <Field
            label={t("regionLabel")}
            data-check="region"
            placeholder={t("regionPlaceholder")}
            hint={sources?.region ?? t("regionHint")}
            autoComplete="off"
            autoCapitalize="words"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
          />
          {differs("region")}
        </div>
        <Field
          label={tVintage("appellation")}
          data-check="appellation"
          hint={sources?.appellation ?? t("regionHint")}
          autoComplete="off"
          autoCapitalize="words"
          value={value.appellation}
          onChange={(e) => set({ appellation: e.target.value })}
        />
      </div>
      <PlaceCheck value={value} onChange={set} />
      <GrapesField
        value={value.grapes}
        onChange={(grapes) => set({ grapes })}
        hint={sources?.grapes}
      />
    </>
  );
}
