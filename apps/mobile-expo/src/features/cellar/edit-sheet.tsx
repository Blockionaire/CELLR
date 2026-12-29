import {
  countryName,
  knownMessage,
  WINE_COUNTRIES,
  type VintageDetail,
  type WineDetail,
  type WineSummary,
} from "@cellr/domain";
import { useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import { ApiError } from "../../api/client";
import { Button } from "../../ui/button";
import type { Translate } from "../add/copy";
import { GrapesField, PlaceCheck } from "../add/fields";
import type { CellarWrites } from "./actions";
import { checkText } from "./errors";
import { grapesToTell, winePatch, wineFormOf, type WineForm } from "./forms";
import { useWrite, type CellarContext } from "./hooks";
import { MakerField } from "./maker-field";
import { Chip, ChipGroup } from "../../ui/chip";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { useErrorText, wordError } from "./parts";

/**
 * EDIT THE WINE: its name, region, country, appellation and grapes, as the web's sheet has them (`PATCH /wines/:id`,
 * for a wine the household added itself; the page offers it only for those), and who made it once the server can
 * (maker-field.tsx). Only what changed is sent, checked with the domain's schema first. What was paid has a sheet of its own (purchase-sheet.tsx); one bottle's year too
 * (vintage-sheet.tsx).
 */
export function EditSheet({
  context,
  detail,
  writes,
  onClose,
  onMove,
  onSaved,
}: {
  context: CellarContext;
  detail: VintageDetail;
  writes: CellarWrites;
  onClose: () => void;
  /** To the sheet that moves the bottles to another wine: that one, or null to choose it there. */
  onMove: (to: WineSummary | null) => void;
  /** A real save, or "note" for an outcome that changed nothing (a Notice in the page, not the banner). */
  onSaved: (message: string, kind?: "note") => void;
}) {
  const tAll = useTranslations() as unknown as Translate;
  const t = useTranslations("editWine");
  const tAdd = useTranslations("addBottle");
  const tVintage = useTranslations("vintage");
  const tErrors = useTranslations("errors");
  const tCellar = useTranslations("mobile.cellar");
  const locale = useLocale();
  const errorMessage = useErrorText();
  // The wine as the form opened with it: what another member changes meanwhile is not put back by an untouched field.
  const [wine] = useState<WineDetail>(detail.wine);
  const [form, setForm] = useState<WineForm>(() => wineFormOf(wine));
  const [problem, setProblem] = useState<string | null>(null);
  /** The grapes as they were when the form said that not all of them can be saved: saved again like that, they go. */
  const [toldGrapes, setToldGrapes] = useState<string | null>(null);
  /** The producer the server said this wine is there under already. */
  const [taken, setTaken] = useState<string | null>(null);
  const save = useWrite<WineDetail>();
  const busy = save.state.status === "pending";
  const countries = [
    ...new Set([...(wine.countryCode ? [wine.countryCode] : []), ...WINE_COUNTRIES]),
  ];

  const submit = async () => {
    if (busy) return;
    if (toldGrapes !== form.grapes && grapesToTell(wine, form)) {
      setToldGrapes(form.grapes);
      setProblem(tAdd("grapesLook"));
      return;
    }
    const checked = winePatch(wine, form);
    if (!checked.ok) {
      setProblem(wordError(checkText(checked.message), tErrors));
      return;
    }
    setProblem(null);
    if (checked.patch === null) {
      onSaved(tCellar("edit.nothing"), "note");
      return;
    }
    const { patch } = checked;
    const outcome = await save.run(() => writes.updateWine(wine.id, patch));
    if (outcome.status === "done") onSaved(t("saved"));
    if (
      outcome.status === "failed" &&
      outcome.error instanceof ApiError &&
      knownMessage(outcome.error.serverMessage) === "makerWine"
    )
      setTaken(form.producer);
  };

  return (
    <Sheet
      footer={
        <Button needsConnection busy={busy} label={t("save")} onPress={() => void submit()} />
      }
      locked={busy}
      onClose={onClose}
      open
      subtitle={wine.name}
      title={t("title")}
    >
      {form.producer === null ? null : (
        <MakerField
          context={context}
          disabled={busy}
          fields={{
            producer: form.producer,
            name: form.name,
            type: wine.type,
            countryCode: form.countryCode,
            region: form.region,
            appellation: form.appellation,
            grapes: form.grapes ?? "",
          }}
          onChange={({ producer, region, grapes }) =>
            setForm((f) => ({
              ...f,
              ...(producer === undefined ? {} : { producer }),
              ...(region === undefined ? {} : { region }),
              // no field for the grapes: nothing is put where the person cannot see it
              ...(grapes === undefined || f.grapes === null ? {} : { grapes }),
            }))
          }
          onMove={onMove}
          t={tAll}
          taken={taken === form.producer}
          wine={wine}
        />
      )}
      <Field
        autoCapitalize="words"
        autoComplete="off"
        label={tAdd("nameLabel")}
        onChange={(name) => setForm((f) => ({ ...f, name }))}
        value={form.name}
      />
      <Field
        autoCapitalize="words"
        autoComplete="off"
        label={tAdd("regionLabel")}
        onChange={(region) => setForm((f) => ({ ...f, region }))}
        placeholder={tAdd("regionPlaceholder")}
        value={form.region}
      />
      <ChipGroup title={tAdd("countryLabel")}>
        <Chip
          label={tAdd("countryNone")}
          onPress={() => setForm((f) => ({ ...f, countryCode: "" }))}
          selected={form.countryCode === ""}
        />
        {countries.map((code) => (
          <Chip
            key={code}
            label={countryName(code, locale) ?? code}
            onPress={() => setForm((f) => ({ ...f, countryCode: code }))}
            selected={form.countryCode === code}
          />
        ))}
      </ChipGroup>
      <Field
        autoComplete="off"
        label={tVintage("appellation")}
        onChange={(appellation) => setForm((f) => ({ ...f, appellation }))}
        value={form.appellation}
      />
      <PlaceCheck
        onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
        t={tAll}
        value={form}
      />
      {form.grapes === null ? null : (
        <GrapesField
          kept={wine.grapes}
          onChange={(grapes) => setForm((f) => ({ ...f, grapes }))}
          t={tAll}
          told={toldGrapes === form.grapes}
          value={form.grapes}
        />
      )}

      {problem ? <Notice message={problem} /> : null}
      {save.state.status === "failed" ? (
        <Notice
          message={errorMessage(save.state.error)}
          note={save.state.uncertain ? tCellar("save.uncertain") : null}
        />
      ) : null}
    </Sheet>
  );
}
