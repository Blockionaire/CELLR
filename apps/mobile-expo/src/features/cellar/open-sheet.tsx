import { formatVintage, type BottleActionResult, type VintageDetail } from "@cellr/domain";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Text } from "../../ui/text";
import type { Place } from "../../api/cellar";
import { unsettled } from "../../api/write-runner";
import { bottleToOpen, settledOpen, type CellarWrites } from "./actions";
import { BottlePicker } from "./bottle-picker";
import type { Write } from "./hooks";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { useErrorText } from "./parts";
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
  initial = null,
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
  onOpened: (opened: Opened) => void;
  /** Taking it out instead, and its Undo, held by the page for the same reason. */
  out: TakeOut;
  undo: Write<BottleActionResult>;
  onTaken: (done: TakenOut) => void;
  /** The bottle to open, when the sheet was asked for one (a place's 3D view, "Open"). */
  initial?: string | null;
}) {
  const t = useTranslations("openBottle");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const [chosen, setChosen] = useState<string | null>(initial);
  // Opened again with a result or an unsettled try in the page's hands: on with that half.
  const [takingOut, setTakingOut] = useState(() => out.done !== null || unsettled(out.write.state));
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

  const bottles = detail.bottles;
  const locked = write.state.status === "failed" && write.state.uncertain;
  const held = locked || (write.state.status === "pending" && write.state.uncertain);
  const selected = bottleToOpen(bottles, chosen, held ? attempted : null);
  const busy = write.state.status === "pending";

  const close = () => {
    if (locked) void writes.refresh(); // it may have been opened: show what the server holds
    onClose();
  };

  const submit = async () => {
    if (!selected) return;
    setAttempted(selected);
    const remaining = bottles.filter((b) => b.id !== selected.id).length;
    const outcome = await write.run(() => writes.open(selected.id), settledOpen);
    if (outcome.status !== "done") return;
    onOpened({
      bottleId: selected.id,
      previous:
        outcome.result === true
          ? { locationId: selected.locationId, row: selected.row, col: selected.col }
          : outcome.result.previous,
      remaining,
      repeated: outcome.repeated,
    });
  };

  // One Sheet for both halves: a second one could not slide up while the first is still on its way down.
  if (takingOut) return <Sheet open {...takeOut} />;

  return (
    <Sheet
      footer={
        <>
          <Button
            busy={busy}
            disabled={!selected}
            label={t("submit")}
            onPress={() => void submit()}
          />
          {held || busy ? null : (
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
      onClose={close}
      open
      subtitle={`${detail.wine.name} ${formatVintage(detail.year)}`}
      title={t("title")}
    >
      <BottlePicker
        bottles={bottles}
        busy={busy}
        locked={locked}
        lockedHint={tCellar("open.locked")}
        onChoose={setChosen}
        selected={selected}
      />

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
