import {
  BottleExtrasSchema,
  extrasDraftOf,
  extrasInputOf,
  todayLocal,
  type BottleExtrasView,
  type ExtrasDraft,
} from "@cellr/domain";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Segmented } from "../../ui/choice";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { parseDate } from "../add/details";
import type { CellarWrites } from "./actions";
import { checkText } from "./errors";
import { useWrite } from "./hooks";
import { useErrorText, wordError } from "./parts";

/** An occasion may lie as far ahead as a date can be written; only a purchase has to have been. */
const ANY_DAY = "9999-12-31";

/**
 * ABOUT THIS BOTTLE, as the web's sheet (`PUT /bottles/:id/extras`): bought or a gift (and from whom), and whether it is
 * kept for a day. Saving states everything known about this one bottle, so emptying a field takes it away.
 */
export function ExtrasSheet({
  bottleId,
  title,
  existing,
  writes,
  onClose,
  onSaved,
}: {
  bottleId: string;
  /** The wine and its year. */
  title: string;
  existing: BottleExtrasView | undefined;
  writes: CellarWrites;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const t = useTranslations("bottleExtras");
  const tCommon = useTranslations("common");
  const tErrors = useTranslations("errors");
  const tCellar = useTranslations("mobile.cellar");
  const tFields = useTranslations("mobile.add.fields");
  const errorMessage = useErrorText();
  const [draft, setDraft] = useState<ExtrasDraft>(() => extrasDraftOf(existing));
  const [problem, setProblem] = useState<{ field: "date" | null; text: string } | null>(null);
  const save = useWrite<BottleExtrasView>();
  const busy = save.state.status === "pending";
  const set = (patch: Partial<ExtrasDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const example = todayLocal();

  const submit = async () => {
    if (busy) return;
    const occasionOn = parseDate(draft.occasionOn, ANY_DAY);
    if (occasionOn === undefined) {
      setProblem({ field: "date", text: tCellar("extras.dateError", { example }) });
      return;
    }
    const parsed = BottleExtrasSchema.safeParse(
      extrasInputOf({ ...draft, occasionOn: occasionOn ?? "" }),
    );
    if (!parsed.success) {
      setProblem({
        field: null,
        text: wordError(checkText(parsed.error.issues[0]?.message), tErrors),
      });
      return;
    }
    setProblem(null);
    const outcome = await save.run(() => writes.saveExtras(bottleId, parsed.data));
    if (outcome.status === "done") onSaved(tCommon("saved"));
  };

  return (
    <Sheet
      footer={
        <Button needsConnection busy={busy} label={tCommon("save")} onPress={() => void submit()} />
      }
      locked={busy}
      onClose={onClose}
      open
      subtitle={title}
      title={t("title")}
    >
      <Segmented<ExtrasDraft["acquiredHow"]>
        label={t("howLabel")}
        onChange={(acquiredHow) => set({ acquiredHow })}
        options={[
          { value: "", label: t("howUnknown") },
          { value: "bought", label: t("howBought") },
          { value: "gift", label: t("howGift") },
        ]}
        value={draft.acquiredHow}
      />
      {draft.acquiredHow === "gift" ? (
        <Field
          autoCapitalize="words"
          autoComplete="off"
          label={t("giftFromLabel")}
          maxLength={120}
          onChange={(giftFrom) => set({ giftFrom })}
          placeholder={t("giftFromPlaceholder")}
          value={draft.giftFrom}
        />
      ) : null}
      <Field
        autoComplete="off"
        label={t("occasionLabel")}
        maxLength={120}
        // No occasion, no day: the date goes away with the words, so it must not linger unseen.
        onChange={(occasionTitle) =>
          set(occasionTitle.trim() === "" ? { occasionTitle, occasionOn: "" } : { occasionTitle })
        }
        placeholder={t("occasionPlaceholder")}
        value={draft.occasionTitle}
      />
      {draft.occasionTitle.trim() !== "" ? (
        <Field
          autoComplete="off"
          autoCorrect={false}
          error={problem?.field === "date" ? problem.text : null}
          hint={`${tFields("dateHint", { example })} ${t("occasionHint")}`}
          inputMode="numeric"
          keyboardType="numbers-and-punctuation"
          label={t("occasionDateLabel")}
          maxLength={10}
          onChange={(occasionOn) => set({ occasionOn })}
          value={draft.occasionOn}
        />
      ) : null}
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
