import { DESCRIPTORS, MAX_NOTE_LENGTH, type TastingView, type WineType } from "@cellr/domain";
import { useState } from "react";
import { Alert, View } from "react-native";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { CellarWrites } from "./actions";
import { checkText } from "./errors";
import { tastingFormOf, tastingInput, type TastingForm } from "./forms";
import { useWrite } from "./hooks";
import { toggle } from "./list";
import { StarsInput, useErrorText, wordError } from "./parts";
import { Chip, ChipGroup } from "../../ui/chip";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";

/**
 * "HOW WAS IT?", as the web's sheet (apps/web/src/features/cellar/rate-sheet.tsx): stars, a few words, a note; saved
 * only with "Save review". A failure keeps everything as it was typed, to try again: the note is a `PUT` that
 * replaces the person's own, so a second try after a lost answer saves it once. "Remove what I said" asks once more
 * before it takes everything back. Mounted afresh for each bottle (the caller keys it), so what was typed for one
 * never reaches the next.
 */
export function TastingSheet({
  bottleId,
  title,
  existing,
  writes,
  onClose,
  onSaved,
  type,
}: {
  bottleId: string;
  title: string;
  existing: TastingView | null;
  writes: CellarWrites;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** The wine's kind: the stars come with a bottle that fills in its colour. */
  type?: WineType | undefined;
}) {
  const styles = useStyles();
  const t = useTranslations("tasting");
  const tErrors = useTranslations("errors");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const [form, setForm] = useState<TastingForm>(() => tastingFormOf(existing));
  const [problem, setProblem] = useState<string | null>(null);
  const tCommon = useTranslations("common");
  const save = useWrite<TastingView>();
  const remove = useWrite<{ deleted: boolean }>();
  const busy = save.state.status === "pending" || remove.state.status === "pending";

  const submit = async () => {
    if (busy) return;
    const input = tastingInput(form);
    if (!input.ok) {
      setProblem(input.empty ? t("needSomething") : wordError(checkText(input.message), tErrors));
      return;
    }
    setProblem(null);
    const outcome = await save.run(() => writes.saveTasting(bottleId, input.tasting));
    if (outcome.status === "done") onSaved(t("saved"));
  };

  const takeBack = async () => {
    if (busy) return;
    const outcome = await remove.run(() => writes.deleteTasting(bottleId));
    if (outcome.status === "done") onSaved(t("removed"));
  };

  // Asked as every other step that cannot be undone is (a place, a member, a scan): iOS's own alert.
  const confirmRemove = () =>
    Alert.alert(t("remove"), undefined, [
      { text: tCommon("cancel"), style: "cancel" },
      { text: t("removeConfirm"), style: "destructive", onPress: () => void takeBack() },
    ]);

  const failed =
    save.state.status === "failed"
      ? save.state
      : remove.state.status === "failed"
        ? remove.state
        : null;

  return (
    <Sheet
      footer={
        <Button
          needsConnection
          busy={save.state.status === "pending"}
          disabled={busy}
          label={t("saveReview")}
          onPress={() => void submit()}
        />
      }
      locked={busy}
      onClose={onClose}
      open
      subtitle={title}
      title={t("title")}
    >
      <StarsInput
        disabled={busy}
        onChange={(score) => setForm((f) => ({ ...f, score }))}
        score={form.score}
        type={type}
      />

      <ChipGroup title={t("wordsTitle")}>
        {DESCRIPTORS.map((d) => (
          <Chip
            key={d}
            label={t(`descriptors.${d}`)}
            onPress={() => setForm((f) => ({ ...f, words: toggle(f.words, d) }))}
            selected={form.words.includes(d)}
          />
        ))}
      </ChipGroup>

      <Field
        accessibilityHint={tCellar("words", { count: form.words.length })}
        label={t("noteLabel")}
        maxLength={MAX_NOTE_LENGTH}
        multiline
        onChange={(note) => setForm((f) => ({ ...f, note }))}
        placeholder={t("notePlaceholder")}
        value={form.note}
      />

      {problem ? <Notice message={problem} /> : null}
      {failed ? (
        <Notice
          message={errorMessage(failed.error)}
          note={failed.uncertain ? tCellar("save.uncertain") : null}
        />
      ) : null}

      {existing ? (
        <View style={styles.remove}>
          <Button
            needsConnection
            busy={remove.state.status === "pending"}
            disabled={busy}
            kind="danger"
            label={t("remove")}
            onPress={confirmRemove}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  remove: { alignItems: "center", gap: space.sm },
}));
