import {
  formatVintage,
  type BottleActionResult,
  type BottleView,
  type VintageDetail,
} from "@cellr/domain";
import { useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Chip, ChipGroup } from "../../ui/chip";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import type { CellarWrites } from "./actions";
import { BottlePicker } from "./bottle-picker";
import { knownOf } from "./errors";
import { useWrite, type Write } from "./hooks";
import { useErrorText } from "./parts";
import { bottleToTakeOut, failureShown, heldTakeOut, type OutReason, type Taken } from "./take-out";

/** A bottle that was taken out (or had left already), as the sheet shows it afterwards. */
export interface TakenOut {
  taken: Taken;
  bottleId: string;
  /** Nothing of this vintage is left, in the cellar or opened: its page has nothing more to show. */
  empties: boolean;
}

/**
 * What the page holds for taking a bottle out, so that it outlives the sheet: a request still on its way, or one that
 * may have gone through, is not forgotten when the sheet is closed and opened again.
 */
export interface TakeOut {
  write: Write<Taken>;
  /** The bottle and reason of the last try. */
  tried: { bottle: BottleView; reason: OutReason } | null;
  done: TakenOut | null;
  setTried: (tried: { bottle: BottleView; reason: OutReason }) => void;
  setDone: (done: TakenOut | null) => void;
  /** For a sheet that is opened: a result or a try that is not settled stays (`heldTakeOut`), and the sheet shows it. */
  start: (bottles: readonly BottleView[], undo: Write<BottleActionResult>["state"]) => void;
}

/** What happened, in the app's words: on the sheet, and for a page that no longer has it open. */
export function useTakenText(): (taken: Taken) => string {
  const t = useTranslations("openBottle");
  const tBulk = useTranslations("bulk");
  const tCellar = useTranslations("mobile.cellar");
  return (taken) =>
    taken.status === "elsewhere"
      ? tCellar(taken.was === "opened" ? "out.opened" : "out.elsewhere")
      : taken.reason === "gifted"
        ? tBulk("gifted", { count: 1 })
        : t("removed");
}

export function useTakeOut(): TakeOut {
  const write = useWrite<Taken>();
  const [tried, setTried] = useState<TakeOut["tried"]>(null);
  const [done, setDone] = useState<TakenOut | null>(null);
  return {
    write,
    tried,
    done,
    setTried,
    setDone,
    start(bottles, undo) {
      const held = heldTakeOut({ done, undo, write: write.state, bottles });
      if (held === "result") return;
      setDone(null);
      if (held === "try") return;
      write.reset();
      setTried(null);
    },
  };
}

/**
 * TAKE A BOTTLE OUT WITHOUT OPENING IT: the second half of the open sheet, as on the web (open-bottle-sheet.tsx, "Remove
 * it from the cellar instead"), with the web's question and explanation for each reason (bulk-bottles.tsx). The bottle
 * and the reason, then one button that says what it does; afterwards what happened, with Undo, which the server
 * supports for this too (`restore`). It shows in the same sheet, so it is a hook that hands the sheet its parts.
 *
 * After a try that may have gone through, the bottle and the reason are held, and trying again first reads what became
 * of the bottle (take-out.ts).
 */
export function useTakeOutView({
  detail,
  chosen,
  onChoose,
  out,
  undo,
  writes,
  onClose,
  onBack,
  onTaken,
}: {
  detail: VintageDetail;
  chosen: string | null;
  onChoose: (bottleId: string) => void;
  out: TakeOut;
  /** The page's Undo, the same as after an open. */
  undo: Pick<Write<BottleActionResult>, "state" | "run">;
  writes: CellarWrites;
  onClose: () => void;
  /** Back to opening a bottle. A try that may have gone through stays held for when this half is chosen again. */
  onBack: () => void;
  onTaken: (done: TakenOut) => void;
}): {
  title: string;
  subtitle: string;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
} {
  const t = useTranslations("openBottle");
  const tBulk = useTranslations("bulk");
  const tCommon = useTranslations("common");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const takenText = useTakenText();
  const [wanted, setWanted] = useState<OutReason>("removed");

  const { state } = out.write;
  const busy = state.status === "pending";
  const locked = state.status === "failed" && state.uncertain;
  const held = busy || locked ? out.tried : null;
  const selected = bottleToTakeOut(detail.bottles, chosen, out.tried?.bottle ?? null, state);
  const reason = held?.reason ?? wanted;
  const subtitle = `${detail.wine.name} ${formatVintage(detail.year)}`;

  const submit = async () => {
    if (!selected || busy) return;
    out.setTried({ bottle: selected, reason });
    const left = detail.bottles.filter((b) => b.id !== selected.id).length + detail.opened.length;
    const outcome = await out.write.run(() => writes.takeOut(selected, reason, locked));
    // It left some other way since this page was fetched: the page shows what the server holds.
    if (outcome.status === "failed" && knownOf(outcome.error) === "notInCellar")
      void writes.refresh().catch(() => undefined);
    if (outcome.status !== "done") return;
    const taken = outcome.result;
    const opened = taken.status === "elsewhere" && taken.was === "opened";
    onTaken({ taken, bottleId: selected.id, empties: left === 0 && !opened });
  };

  if (out.done) {
    const { taken, bottleId } = out.done;
    const undone = undo.state.status === "done";
    const failed = undo.state.status === "failed" ? undo.state : null;
    return {
      title: tCellar("out.title"),
      subtitle,
      onClose,
      footer: <Button label={tBulk("done")} onPress={onClose} />,
      children: (
        <Notice
          action={
            taken.status === "elsewhere" || undone
              ? undefined
              : {
                  label: failed ? tCommon("retry") : t("undo"),
                  onPress: () => void undo.run(() => writes.restore(bottleId, taken.previous)),
                  busy: undo.state.status === "pending",
                }
          }
          message={undone ? t("restored") : failed ? errorMessage(failed.error) : takenText(taken)}
          note={
            failed?.uncertain
              ? tCellar("open.undoUncertain")
              : taken.status === "out" && taken.repeated && undo.state.status === "idle"
                ? tCellar("out.already")
                : null
          }
          tone={failed ? "danger" : taken.status === "elsewhere" ? "info" : "ok"}
        />
      ),
    };
  }

  const gift = reason === "gifted";
  return {
    title: tBulk(gift ? "gaveAwayTitle" : "removeTitle", { count: 1 }),
    subtitle,
    onClose: () => {
      if (locked) void writes.refresh().catch(() => undefined); // it may be out: show what the server holds
      onClose();
    },
    footer: (
      <>
        <Button
          needsConnection
          busy={busy}
          disabled={!selected}
          label={tBulk(gift ? "gaveAway" : "remove")}
          onPress={() => void submit()}
        />
        <Button disabled={busy} kind="quiet" label={tCommon("back")} onPress={onBack} />
      </>
    ),
    children: (
      <>
        <BottlePicker
          bottles={detail.bottles}
          busy={busy}
          locked={locked}
          lockedHint={tCellar("out.locked")}
          onChoose={onChoose}
          selected={selected}
        />
        <ChipGroup radio title={tCellar("out.why")}>
          <Chip
            disabled={busy || locked}
            label={tCellar("out.mistake")}
            onPress={() => setWanted("removed")}
            role="radio"
            selected={!gift}
          />
          <Chip
            disabled={busy || locked}
            label={tBulk("gaveAway")}
            onPress={() => setWanted("gifted")}
            role="radio"
            selected={gift}
          />
        </ChipGroup>
        <Text tone="ink2">{tCellar(gift ? "out.giftBody" : "out.removeBody")}</Text>
        {state.status === "failed" &&
        failureShown(state, out.tried?.bottle.id ?? null, chosen, selected?.id ?? null) ? (
          <Notice
            message={errorMessage(state.error)}
            note={state.uncertain ? tCellar("out.uncertain") : null}
          />
        ) : null}
      </>
    ),
  };
}
