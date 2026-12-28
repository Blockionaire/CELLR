import { purchaseForm, todayLocal, UpdatePurchaseSchema, type VintageDetail } from "@cellr/domain";
import { useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { currencySymbol } from "../add/copy";
import { parseDate } from "../add/details";
import type { CellarWrites } from "./actions";
import { checkText } from "./errors";
import { useWrite } from "./hooks";
import { useErrorText, wordError } from "./parts";

/**
 * WHAT YOU PAID, as the purchase part of the web's edit sheet (`PATCH /cellar/:vintageId/purchase`): price per bottle,
 * the day and the shop, for every bottle of this vintage in the cellar at once. Only what changed is sent, by the
 * domain's own rule (`purchaseForm`): against the bottles the sheet was opened with, so that a price another member saved
 * meanwhile is not overwritten by one nobody touched. Apart from the wine's facts, because it is the household's own for a catalogue
 * wine too. The shop is written, not read back: the API does not return it.
 */
export function PurchaseSheet({
  detail,
  currency,
  writes,
  onClose,
  onSaved,
}: {
  detail: VintageDetail;
  /** The household's, for a wine without a price yet. */
  currency: string;
  writes: CellarWrites;
  onClose: () => void;
  /** A real save, or "note" for an outcome that changed nothing (a Notice in the page, not the banner). */
  onSaved: (message: string, kind?: "note") => void;
}) {
  const t = useTranslations("editWine");
  const tAdd = useTranslations("addBottle");
  const tErrors = useTranslations("errors");
  const tFields = useTranslations("mobile.add.fields");
  const tCellar = useTranslations("mobile.cellar");
  const locale = useLocale();
  const errorMessage = useErrorText();
  const { bottles } = detail;
  // A shared price is offered only in the household's currency, the one an edited price is saved in (money.ts).
  const [form] = useState(() => purchaseForm(bottles, detail.currency ?? currency));
  const [draft, setDraft] = useState(form.draft);
  const [problem, setProblem] = useState<{ field: "price" | "date" | null; text: string } | null>(
    null,
  );
  const save = useWrite<{ updated: number }>();
  const busy = save.state.status === "pending";
  const today = todayLocal();

  const submit = async () => {
    if (busy) return;
    const date = parseDate(draft.date, today);
    if (date === undefined) {
      setProblem({ field: "date", text: tFields("dateError", { example: today }) });
      return;
    }
    const changes = form.changes({ ...draft, date: date ?? "" });
    if (changes === "price") {
      setProblem({ field: "price", text: tAdd("priceError") });
      return;
    }
    if (changes === null) {
      onSaved(tCellar("edit.nothing"), "note");
      return;
    }
    const parsed = UpdatePurchaseSchema.safeParse(changes);
    if (!parsed.success) {
      setProblem({
        field: null,
        text: wordError(checkText(parsed.error.issues[0]?.message), tErrors),
      });
      return;
    }
    setProblem(null);
    const outcome = await save.run(() => writes.updatePurchase(detail.vintageId, parsed.data));
    if (outcome.status === "done") onSaved(t("saved"));
  };

  return (
    <Sheet
      footer={
        <Button needsConnection busy={busy} label={t("save")} onPress={() => void submit()} />
      }
      locked={busy}
      onClose={onClose}
      open
      subtitle={detail.wine.name}
      title={t("purchaseSection")}
    >
      <Text tone="ink2">{t("applyAll", { count: bottles.length })}</Text>
      <Field
        autoComplete="off"
        error={problem?.field === "price" ? problem.text : null}
        hint={
          form.otherCurrency !== null
            ? t("priceOtherCurrency", {
                currency: form.otherCurrency,
                household: detail.currency ?? currency,
              })
            : form.pricesDiffer
              ? t("pricesDiffer")
              : null
        }
        inputMode="decimal"
        keyboardType="decimal-pad"
        label={t("priceLabel", { symbol: currencySymbol(detail.currency ?? currency, locale) })}
        onChange={(price) => setDraft((d) => ({ ...d, price }))}
        value={draft.price}
      />
      <Field
        autoComplete="off"
        autoCorrect={false}
        error={problem?.field === "date" ? problem.text : null}
        hint={tFields("dateHint", { example: today })}
        inputMode="numeric"
        keyboardType="numbers-and-punctuation"
        label={t("dateLabel")}
        maxLength={10}
        onChange={(date) => setDraft((d) => ({ ...d, date }))}
        value={draft.date}
      />
      <Field
        autoCapitalize="words"
        autoComplete="off"
        label={t("shopLabel")}
        maxLength={120}
        onChange={(shop) => setDraft((d) => ({ ...d, shop }))}
        placeholder={t("shopPlaceholder")}
        value={draft.shop}
      />
      {problem && problem.field === null ? <Notice message={problem.text} /> : null}
      {save.state.status === "failed" ? (
        <Notice
          message={errorMessage(save.state.error)}
          note={save.state.uncertain ? tCellar("save.uncertain") : null}
        />
      ) : null}
    </Sheet>
  );
}
