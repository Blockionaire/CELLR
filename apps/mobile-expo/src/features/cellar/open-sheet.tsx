import {
  formatVintage,
  MAX_NOTE_LENGTH,
  type BottleActionResult,
  type SaveTasting,
  type TastingView,
  type VintageDetail,
  type WineType,
} from "@cellr/domain";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { Text } from "../../ui/text";
import { unsettled, type WriteState } from "../../api/write-runner";
import { bottlesToOpen, bottleToOpen, settledOpen, type CellarWrites } from "./actions";
import { BottlePicker } from "./bottle-picker";
import { Stepper } from "./count-row";
import { checkText } from "./errors";
import { tastingInput, type TastingForm } from "./forms";
import { useWrite, type Write } from "./hooks";
import { NOTHING_MORE, openEach, ratingTarget, type Opened, type OpenedSaid } from "./open-many";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { StarsInput, useErrorText, wordError } from "./parts";
import { failureShown } from "./take-out";
import { useTakeOutView, type TakeOut, type TakenOut } from "./take-out-sheet";

export type { Opened, OpenedSaid } from "./open-many";

/**
 * OPEN A BOTTLE, as the web's sheet (apps/web/src/features/cellar/open-bottle-sheet.tsx): which one (the easiest to
 * reach is chosen already), then "Open it". A failure stays on the sheet with its reason; trying again sends the
 * same bottle, and once an attempt may have gone through the choice is held to that bottle, so nothing is opened
 * twice. Closing after such an attempt fetches the cellar again, so the page shows what really happened.
 *
 * As the old Wijnkelder app had it, in the same sheet: how many (the chosen one first, then the easiest to reach), and
 * how it was, stars and a note, saved once they are open with the first that has no rating of the person's yet (never
 * replacing one an Undo could not give back). Several are opened one by one, each its own request (open-many.ts), and
 * the cellar is fetched once at the end: one that had left the cellar meanwhile is skipped and said, another failure
 * stops there, and trying again goes on with the same bottles, never new ones. Closing keeps what was opened, with its
 * Undo, which also takes back the rating saved with it. A rating that could not be saved is tried again on its own,
 * for the bottle it was meant for, also when no bottle of this vintage is left to choose.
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
  /** All that were opened, in order, and what else to say: the rating, and bottles that had left meanwhile. */
  onOpened: (opened: readonly Opened[], said: OpenedSaid) => void;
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
  const [refused, setRefused] = useState<readonly string[]>([]);
  // The bottle the rating is for, once chosen: a retry of the rating is for it, whatever the list holds by then.
  const [ratingFor, setRatingFor] = useState<string | null>(null);
  const tasting = useWrite<TastingView>();
  // Closed while a run is on its way: what it comes to still reaches the page, with its pill and Undo.
  const gone = useRef(false);
  useEffect(
    () => () => {
      gone.current = true;
    },
    [],
  );

  const bottles = detail.bottles;
  const locked = write.state.status === "failed" && write.state.uncertain;
  const held = locked || (write.state.status === "pending" && write.state.uncertain);
  const selected = bottleToOpen(bottles, chosen, held ? attempted : null);
  const busy = write.state.status === "pending";
  const rating = tasting.state.status === "pending";
  const going = opened.length > 0 || held; // the bottles asked for are on their way: no other choice now
  const allOpen =
    batch !== null && opened.length > 0 && opened.length + refused.length === batch.length;
  // never more than there are, also when bottles left the list while the sheet is open
  const many = Math.min(count, Math.max(1, bottles.length));
  const said = (more: Partial<OpenedSaid> = {}): OpenedSaid => ({
    ...NOTHING_MORE,
    refused: refused.length,
    ...more,
  });
  // The rating last sent, for the bottle it was meant for: what a lost answer is sent again with.
  const sentRating = useRef<{ bottleId: string; tasting: SaveTasting } | null>(null);

  /** Tells the page, with the rating's outcome: its answer, for Undo, or that it was not (or may not have been) saved. */
  const finish = (all: readonly Opened[], saved: WriteState<TastingView>, base: OpenedSaid) => {
    const target = sentRating.current?.bottleId;
    if (saved.status === "done") {
      const ref = saved.result.updatedAt
        ? { id: saved.result.id, updatedAt: saved.result.updatedAt }
        : undefined;
      return onOpened(
        all.map((o) => (o.bottleId === target && ref ? { ...o, rating: ref } : o)),
        { ...base, rated: true },
      );
    }
    const failed = saved.status === "failed";
    onOpened(all, {
      ...base,
      ratingLost: failed && !saved.uncertain,
      ratingUnsure: failed && saved.uncertain,
    });
  };

  /**
   * Sends the rating. When its answer was lost and nobody is left to try again (the sheet is gone), it is sent once
   * more: a PUT of the same answer, so nothing is saved twice, and Undo learns what was saved.
   */
  const sendRating = async (bottleId: string, input: SaveTasting) => {
    sentRating.current = { bottleId, tasting: input };
    const first = await tasting.run(() => writes.saveTasting(bottleId, input));
    if (first.status === "failed" && first.uncertain && gone.current)
      return tasting.run(() => writes.saveTasting(bottleId, input));
    return first;
  };

  const close = () => {
    gone.current = true;
    if (locked) void writes.refresh(); // it may have been opened: show what the server holds
    if (opened.length === 0) return onClose();
    // what was opened keeps its Undo. A rating whose answer was lost is sent once more first (the sheet waits for
    // it), so that Undo knows it; one that failed for certain is said, so it is not thought kept.
    const sent = sentRating.current;
    if (tasting.state.status === "failed" && tasting.state.uncertain && sent) {
      void sendRating(sent.bottleId, sent.tasting).then((saved) => finish(opened, saved, said()));
      return;
    }
    onOpened(opened, said({ ratingLost: tasting.state.status === "failed" }));
  };

  const submit = async () => {
    const rated = tastingInput(form);
    if (!rated.ok && !rated.empty) {
      setProblem(wordError(checkText(rated.message), tErrors));
      return;
    }
    setProblem(null);
    // the bottles of a run that has begun, else the ones asked for now, as a run of their own: what an earlier run
    // skipped or opened is not carried into it
    const continuing = batch !== null && (going || allOpen);
    const these = continuing ? batch : selected ? bottlesToOpen(bottles, selected, many) : null;
    if (!these) return;
    setBatch(these);
    const run = await openEach({
      these,
      opened: continuing ? opened : [],
      refused: continuing ? refused : [],
      left: bottles.filter((b) => !these.some((x) => x.id === b.id)).length,
      open: (bottle) => {
        setAttempted(bottle);
        return write.run(() => writes.open(bottle.id, true), settledOpen);
      },
    });
    setOpened(run.opened);
    setRefused(run.refused);
    // once for all of them, also when it stopped halfway: the page shows what really happened
    if (run.opened.length > 0 || run.refused.length > 0)
      void writes.refresh().catch(() => undefined);
    if (run.stopped) return; // its failure is on the sheet, to be tried again
    const base = { ...NOTHING_MORE, refused: run.refused.length };
    if (run.opened.length === 0) return setProblem(tCellar("open.allGone"));
    const target = ratingFor ?? (rated.ok ? ratingTarget(run.opened, detail.tastings) : null);
    if (rated.ok && target) {
      setRatingFor(target);
      const saved = await sendRating(target, rated.tasting);
      // a failure is tried again on its own from the sheet; a sheet already closed says it instead
      if (saved.status === "failed" && !gone.current) return;
      if (saved.status !== "done" && saved.status !== "failed") return; // dropped: the session is gone
      return finish(run.opened, saved, base);
    }
    // every bottle opened has a rating of the person's already: that one stays, the new one is not saved
    onOpened(run.opened, { ...base, ratedBefore: rated.ok && target === null });
  };

  // One Sheet for both halves: a second one could not slide up while the first is still on its way down.
  if (takingOut) return <Sheet open {...takeOut} />;

  return (
    <Sheet
      footer={
        <>
          <Button
            needsConnection
            busy={busy || rating}
            disabled={!selected && !allOpen} // the rating's retry needs no bottle left to choose
            label={allOpen ? tCellar("open.saveRating") : t("submit")}
            onPress={() => void submit()}
          />
          {going || busy || rating ? null : (
            <>
              <Button
                needsConnection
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
            label={tCellar("open.howMany")}
            max={bottles.length}
            min={1}
            onChange={setCount}
            value={many}
            valueText={tCellar("open.count", { count: many })}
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
