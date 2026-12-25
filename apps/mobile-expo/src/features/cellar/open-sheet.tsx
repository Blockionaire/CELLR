import {
  formatVintage,
  MAX_NOTE_LENGTH,
  type BottleActionResult,
  type TastingView,
  type VintageDetail,
  type WineType,
} from "@cellr/domain";
import { useState } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { Text } from "../../ui/text";
import type { Place } from "../../api/cellar";
import { unsettled } from "../../api/write-runner";
import { bottlesToOpen, bottleToOpen, settledOpen, type CellarWrites } from "./actions";
import { BottlePicker } from "./bottle-picker";
import { Stepper } from "./count-row";
import { checkText } from "./errors";
import { tastingInput, type TastingForm } from "./forms";
import { useWrite, type Write } from "./hooks";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { StarsInput, useErrorText, wordError } from "./parts";
import { failureShown } from "./take-out";
import { useTakeOutView, type TakeOut, type TakenOut } from "./take-out-sheet";

export interface Opened {
  bottleId: string;
  /** Where it was, for Undo. */
  previous: Place;
  /** Bottles of this vintage left after it. */
  remaining: number;
  /** The first try had gone through; this one only confirmed it. */
  repeated: boolean;
}

/**
 * OPEN A BOTTLE, as the web's sheet (apps/web/src/features/cellar/open-bottle-sheet.tsx): which one (the easiest to
 * reach is chosen already), then "Open it". A failure stays on the sheet with its reason; trying again sends the
 * same bottle, and once an attempt may have gone through the choice is held to that bottle, so nothing is opened
 * twice. Closing after such an attempt fetches the cellar again, so the page shows what really happened.
 *
 * As the old Wijnkelder app had it, in the same sheet: how many (the chosen one first, then the easiest to reach), and
 * how it was, stars and a note, saved with the first bottle once they are open. Several are opened one by one, each
 * its own request, so a failure halfway stops there: trying again goes on with the same bottles, never new ones, and
 * closing keeps what was opened, with its Undo. A rating that could not be saved is tried again on its own.
 * The day and the occasion of the old app need a migration first (docs/mobile/V1-GAPS.md).
 *
 * Under it, as on the web, "Remove it from the cellar instead", for a mistake, a gift or a broken bottle: the same sheet
 * then asks why (take-out-sheet.tsx). Not while an open is on its way or may have gone through.
 */
export function OpenSheet({
  onClose,
  detail,
  writes,
  write,
  onOpened,
  out,
  undo,
  onTaken,
  startOut = false,
  type,
}: {
  onClose: () => void;
  detail: VintageDetail;
  writes: CellarWrites;
  /**
   * The page's own write, so that it outlives the sheet: an open still on its way when the sheet is closed is not
   * forgotten, and opening the sheet again sends nothing until it has its answer (write.ts). The page resets it
   * when it opens the sheet.
   */
  write: Write<BottleActionResult | true>;
  /** All that were opened, in order; `rated` when the stars or the note were saved with the first. */
  onOpened: (opened: readonly Opened[], rated: boolean) => void;
  /** Taking it out instead, and its Undo, held by the page for the same reason. */
  out: TakeOut;
  undo: Pick<Write<BottleActionResult>, "state" | "run">;
  onTaken: (done: TakenOut) => void;
  /** Opened on its second half, taking a bottle out (the wine page's minus). */
  startOut?: boolean;
  /** The wine's kind, for the rating bottle by the stars. */
  type?: WineType | undefined;
}) {
  const styles = useStyles();
  const tTasting = useTranslations("tasting");
  const tErrors = useTranslations("errors");
  const t = useTranslations("openBottle");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const [chosen, setChosen] = useState<string | null>(null);
  // Opened again with a result or an unsettled try in the page's hands: on with that half.
  const [takingOut, setTakingOut] = useState(
    () => startOut || out.done !== null || unsettled(out.write.state),
  );
  const takeOut = useTakeOutView({
    detail,
    chosen,
    onChoose: setChosen,
    out,
    undo,
    writes,
    onClose,
    onBack: () => setTakingOut(false),
    onTaken,
  });

  // The bottle the last attempt was for. Once that attempt may have gone through, a retry is for this very bottle,
  // also when the list was fetched again meanwhile and no longer has it: never for the next one in the list.
  const [attempted, setAttempted] = useState<VintageDetail["bottles"][number] | null>(null);
  // How many, and how it was. Once one of them is open, the bottles asked for are held: a retry goes on with them.
  const [count, setCount] = useState(1);
  const [form, setForm] = useState<TastingForm>({ score: null, words: [], note: "" });
  const [problem, setProblem] = useState<string | null>(null);
  const [batch, setBatch] = useState<VintageDetail["bottles"] | null>(null);
  const [opened, setOpened] = useState<readonly Opened[]>([]);
  const tasting = useWrite<TastingView>();

  const bottles = detail.bottles;
  const locked = write.state.status === "failed" && write.state.uncertain;
  const held = locked || (write.state.status === "pending" && write.state.uncertain);
  const selected = bottleToOpen(bottles, chosen, held ? attempted : null);
  const busy = write.state.status === "pending";
  const rating = tasting.state.status === "pending";
  const going = opened.length > 0 || held; // the bottles asked for are on their way: no other choice now
  const allOpen = batch !== null && opened.length === batch.length;

  const close = () => {
    if (locked) void writes.refresh(); // it may have been opened: show what the server holds
    // what was opened keeps its Undo
    if (opened.length > 0) onOpened(opened, false);
    else onClose();
  };

  const submit = async () => {
    if (!selected) return;
    const rated = tastingInput(form);
    if (!rated.ok && !rated.empty) {
      setProblem(wordError(checkText(rated.message), tErrors));
      return;
    }
    setProblem(null);
    const these = going && batch ? batch : bottlesToOpen(bottles, selected, count);
    setBatch(these);
    const left = bottles.filter((b) => !these.some((x) => x.id === b.id)).length;
    const done = [...opened];
    for (const [i, bottle] of these.entries()) {
      if (done.some((o) => o.bottleId === bottle.id)) continue;
      setAttempted(bottle);
      const outcome = await write.run(() => writes.open(bottle.id), settledOpen);
      if (outcome.status !== "done") return setOpened(done);
      done.push({
        bottleId: bottle.id,
        previous:
          outcome.result === true
            ? { locationId: bottle.locationId, row: bottle.row, col: bottle.col }
            : outcome.result.previous,
        remaining: left + these.length - i - 1,
        repeated: outcome.repeated,
      });
    }
    setOpened(done);
    const first = done[0];
    if (rated.ok && first) {
      const saved = await tasting.run(() => writes.saveTasting(first.bottleId, rated.tasting));
      if (saved.status !== "done") return; // the bottles are open: the rating is tried again on its own
    }
    onOpened(done, rated.ok);
  };

  // One Sheet for both halves: a second one could not slide up while the first is still on its way down.
  if (takingOut) return <Sheet open {...takeOut} />;

  return (
    <Sheet
      footer={
        <>
          <Button
            busy={busy || rating}
            disabled={!selected}
            label={allOpen ? tCellar("open.saveRating") : t("submit")}
            onPress={() => void submit()}
          />
          {going || busy || rating ? null : (
            <>
              <Button
                disabled={!selected && !unsettled(out.write.state)} // back to a held try, also of the last bottle
                kind="quiet"
                label={t("remove")}
                onPress={() => setTakingOut(true)}
              />
              <Text style={{ textAlign: "center" }} tone="ink2" variant="caption">
                {t("removeHint")}
              </Text>
            </>
          )}
        </>
      }
      locked={rating || (busy && (batch?.length ?? 1) > 1)}
      onClose={close}
      open
      subtitle={`${detail.wine.name} ${formatVintage(detail.year)}`}
      title={t("title")}
    >
      <BottlePicker
        bottles={bottles}
        busy={busy}
        locked={locked || opened.length > 0}
        lockedHint={tCellar("open.locked")}
        onChoose={setChosen}
        selected={selected}
      />

      {bottles.length > 1 ? (
        <View style={styles.part}>
          <Text tone="ink2" variant="small">
            {tCellar("open.howMany")}
          </Text>
          <Stepper
            disabled={going || busy}
            label={tCellar("open.count", { count })}
            max={bottles.length}
            min={1}
            onChange={setCount}
            value={count}
          />
        </View>
      ) : null}

      <View style={styles.part}>
        <Text tone="ink2" variant="small">
          {tCellar("open.howWasIt")}
        </Text>
        <StarsInput
          disabled={rating}
          onChange={(score) => setForm((f) => ({ ...f, score }))}
          score={form.score}
          type={type}
        />
        <Field
          label={tTasting("noteLabel")}
          maxLength={MAX_NOTE_LENGTH}
          multiline
          onChange={(note) => setForm((f) => ({ ...f, note }))}
          placeholder={tTasting("notePlaceholder")}
          value={form.note}
        />
      </View>

      {problem ? <Notice message={problem} /> : null}
      {tasting.state.status === "failed" ? (
        <Notice
          message={errorMessage(tasting.state.error)}
          note={tCellar("open.ratingFailed", { count: opened.length })}
        />
      ) : null}

      {write.state.status === "failed" &&
      failureShown(write.state, attempted?.id ?? null, chosen, selected?.id ?? null) ? (
        <Notice
          message={errorMessage(write.state.error)}
          note={write.state.uncertain ? tCellar("open.uncertain") : null}
        />
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  part: { gap: space.sm },
}));
