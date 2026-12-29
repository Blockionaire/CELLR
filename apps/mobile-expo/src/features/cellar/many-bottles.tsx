import { formatVintage, type BottleView, type VintageDetail } from "@cellr/domain";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import { useTranslations } from "use-intl";
import { fetchRacks } from "../../api/places";
import { sessionGone } from "../../api/write-runner";
import { Button } from "../../ui/button";
import { Chip, ChipGroup } from "../../ui/chip";
import { Icon } from "../../ui/icon";
import { Loading } from "../../ui/loading";
import { useOpenOnce } from "../../ui/open-once";
import { Press } from "../../ui/press";
import { saved, type Said } from "../../ui/said";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, space } from "../../ui/tokens";
import { sizeName, type Translate } from "../places/copy";
import { sizesToName } from "../places/fill-spot";
import { useText } from "../places/hooks";
import { moveEach, planBack, sendStep, type Step } from "../places/move-many";
import { countByPlace, movedNotes, type MovedNote } from "../places/moved";
import { spotOf } from "./detail";
import type { CellarContext } from "./hooks";
import type { Opened } from "./open-many";
import { useErrorText } from "./parts";
import type { OutReason } from "./take-out";
import {
  heldTaking,
  leftToTake,
  NONE_TAKEN,
  notAskedYet,
  takeEach,
  type TakenMany,
} from "./take-many";
import { BarButton, BarMain } from "./wine-bar";

/** Taking several out: which, why, and how far it came. Held by the page, so that it outlives the sheet. */
interface Taking {
  these: readonly BottleView[];
  reason: OutReason;
  run: TakenMany;
  busy: boolean;
  /** Every one was dealt with: the sheet says what became of them. */
  over: boolean;
}

/** Bottles that an Undo could not put back where they were. */
interface NotBack {
  steps: readonly Step[];
  message: string;
  note: string;
  busy: boolean;
}

/**
 * SEVERAL BOTTLES OF A WINE AT ONCE, on its page: "Select bottles" turns its bottles into boxes to tick and the bar at
 * the foot into Move and Take out, for the ticked ones together. The server takes and moves one bottle at a time, so each
 * is a request of its own, one after the other, and the cellar is fetched again once. How far it came is always said, with
 * why for the ones that did not go, and one Undo is for all that did.
 *
 * Move is the Places' own move screen (features/places/move-many-screen.tsx), which leaves word of what it moved
 * (moved.ts); this page then says it. Its Undo reads the places first, and leaves alone a bottle someone moved since.
 * Taking out asks why, as for one bottle (take-out-sheet.tsx), in a sheet that stays until every one was dealt with. When
 * it is closed after an answer that was lost, that one try stays (take-many.ts, `heldTaking`): the page says so, and
 * nothing else is taken out together before it is settled.
 */
export function useManyBottles({
  context,
  detail,
  held,
  setSaid,
  onOut,
  putBack,
  leaveEmpty,
}: {
  context: CellarContext;
  detail: VintageDetail;
  /** A bottle is on its way back: until it is there, nothing else leaves. */
  held: boolean;
  setSaid: (said: Said) => void;
  /** These are out: each gets its Undo in the page. */
  onOut: (out: readonly Opened[]) => void;
  /** The page's Undo for bottles that left; whether all are back. */
  putBack: (...out: Opened[]) => Promise<boolean>;
  /** Nothing of this wine is left, and nothing more is to be said. */
  leaveEmpty: () => void;
}) {
  const t = useTranslations("bulk");
  const tMany = useTranslations("mobile.cellar.many");
  const tOpen = useTranslations("openBottle");
  const tCommon = useTranslations("common");
  const errorMessage = useErrorText();
  const router = useRouter();
  const openOnce = useOpenOnce();
  const { writes, runtime, scope } = context;
  const [selecting, setSelecting] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [taking, setTaking] = useState<Taking | null>(null);
  /** A try that may have gone through, whose sheet was closed. */
  const [unsure, setUnsure] = useState<Taking | null>(null);
  const [notBack, setNotBack] = useState<NotBack | null>(null);
  /** Moved bottles are on their way back: until they are there, none is moved again or taken out. */
  const [movingBack, setMovingBack] = useState(false);
  const goingBack = useRef(false);
  const off = held || movingBack;
  const bottles = detail.bottles;
  // one that left or was merged away meanwhile is no longer ticked
  const chosen = bottles.filter((b) => ticked.has(b.id));
  const count = chosen.length;
  const text = useText();
  const sizes = sizesToName(bottles);
  /** What to say of a bottle's size: only when they are not all ordinary ones. */
  const sizeOf = ({ id }: BottleView): string | null => {
    const ml = sizes.get(id);
    return ml === undefined ? null : sizeName(text, ml);
  };

  const start = () => {
    setTicked(new Set());
    setSelecting(true);
  };
  const stop = () => setSelecting(false);
  const toggle = (bottleId: string) =>
    setTicked((now) => {
      const next = new Set(now);
      if (!next.delete(bottleId)) next.add(bottleId);
      return next;
    });

  // ---- Moving, and moving back ----------------------------------------------------------------------------------
  const move = (these: readonly BottleView[]) =>
    openOnce(() =>
      router.push({
        pathname: "/places/move",
        params: { bottles: these.map((b) => b.id).join(","), tell: "1" },
      }),
    );

  const moveBack = async (steps: readonly Step[]) => {
    if (goingBack.current) return;
    goingBack.current = true;
    setMovingBack(true);
    setNotBack((now) => now && { ...now, busy: true });
    const { api } = runtime;
    const say = (left: readonly Step[], message: string, note: string) =>
      setNotBack({ steps: left, message, note, busy: false });
    try {
      const { steps: back, since } = planBack(await fetchRacks(api), steps);
      const run = await moveEach(back, {
        send: (step) => sendStep(api, step),
        reread: () => fetchRacks(api).catch(() => undefined),
      });
      void writes.refresh().catch(() => undefined);
      const done = run.moved.length;
      if (done === steps.length) {
        setNotBack(null);
        setSaid(saved(tMany("back", { count: done })));
        return;
      }
      const settled = new Set([
        ...since,
        ...run.stayed.map((s) => s.bottleId),
        ...run.moved.map((s) => s.bottleId),
      ]);
      const left = steps.filter((s) => !settled.has(s.bottleId));
      say(
        left,
        tMany("backSome", { back: done, count: steps.length }),
        [
          since.length > 0 ? tMany("since", { count: since.length }) : null,
          ...new Set(run.stayed.map((s) => errorMessage(s.error))),
          run.stopped ? errorMessage(run.stopped.error) : null,
          left.length > 0 ? tMany("goBack", { count: left.length }) : null,
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch (error) {
      if (sessionGone(error)) return setNotBack(null);
      // the places could not be read: nothing was sent
      say(steps, errorMessage(error), tMany("goBack", { count: steps.length }));
    } finally {
      goingBack.current = false;
      setMovingBack(false);
    }
  };

  // What the move screen left word of, once this page is on the screen again.
  const focused = useIsFocused();
  const { vintageId } = detail;
  const tellMoved = useEffectEvent((notes: readonly MovedNote[]) => {
    const steps = notes.flatMap((n) => n.steps);
    setSelecting(false);
    setNotBack(null);
    const texts = countByPlace(notes).map(({ place, count }) =>
      place === null ? tMany("off", { count }) : t("moved", { count, place }),
    );
    setSaid(
      saved(texts.join(" "), {
        action: { label: tOpen("undo"), onPress: () => void moveBack(steps) },
      }),
    );
  });
  useEffect(() => {
    if (focused) return movedNotes.hear(scope, vintageId, (notes) => tellMoved(notes));
  }, [focused, scope, vintageId]);

  // ---- Taking out -----------------------------------------------------------------------------------------------
  const takeOut = () => {
    if (off || count === 0) return;
    // first the one that was not heard of: another try would leave it unknown. The sheet says so, and the chosen ones
    // stay chosen (`doneChoosing`).
    if (unsure) return setTaking(unsure);
    setTaking({ these: chosen, reason: "removed", run: NONE_TAKEN, busy: false, over: false });
  };
  /** Ends the choosing, unless bottles are chosen that this run was not about: those still wait for their own turn. */
  const doneChoosing = (now: Taking) => {
    if (notAskedYet(chosen, now.these).length === 0) setSelecting(false);
  };
  const outOf = (run: TakenMany): Opened[] =>
    run.out.map(({ bottleId, previous }) => ({
      bottleId,
      previous,
      remaining: 0,
      repeated: false,
    }));
  const outText = (reason: OutReason, n: number) =>
    t(reason === "gifted" ? "gifted" : "removed", { count: n });
  /** Whether the page has nothing left to show once these are out. */
  const empties = ({ these, run }: Taking) =>
    detail.opened.length === 0 &&
    bottles.every((b) => these.some((x) => x.id === b.id)) &&
    leftToTake(these, run) === 0 &&
    !run.elsewhere.some((b) => b.was === "opened");

  const close = (now: Taking) => {
    setTaking(null);
    const still = heldTaking(now.these, now.run);
    setUnsure(still && { ...now, ...still });
    const out = outOf(now.run);
    if (out.length === 0) return;
    doneChoosing(now);
    if (empties(now)) return leaveEmpty();
    // said on the page as well, when it was closed before the last one: with the Undo of those that are out
    setSaid(
      saved(outText(now.reason, out.length), {
        action: { label: tOpen("undo"), onPress: () => void putBack(...out) },
      }),
    );
  };

  const send = async (now: Taking) => {
    if (now.busy) return;
    setTaking({ ...now, busy: true });
    const before = new Set(now.run.out.map((b) => b.bottleId));
    let run: TakenMany;
    try {
      run = await takeEach(
        now.these,
        now.run,
        (bottle, uncertain) => writes.takeOut(bottle, now.reason, uncertain, true),
        (so) => setTaking((held) => held && { ...held, run: so }),
      );
    } catch {
      return setTaking(null); // the session ended: the page is going away
    }
    void writes.refresh().catch(() => undefined);
    onOut(outOf(run).filter((o) => !before.has(o.bottleId)));
    const next: Taking = { ...now, run, busy: false, over: run.stopped === null };
    // all out as asked, and the page stays: the sheet goes and the pill says it, with Undo, as for one bottle
    if (next.over && run.elsewhere.length === 0 && !empties(next)) return close(next);
    setTaking(next);
  };

  const undoAll = async (now: Taking) => {
    setTaking({ ...now, busy: true });
    await putBack(...outOf(now.run));
    doneChoosing(now);
    // one that could not be put back is a Notice in the page, with its own way to try again
    setTaking(null);
    setUnsure(null); // there is only an Undo once every one was dealt with
  };

  const sheet = taking ? (
    <TakeManySheet
      errorMessage={errorMessage}
      onClose={() => {
        if (taking.over && empties(taking))
          AccessibilityInfo.announceForAccessibility(outText(taking.reason, taking.run.out.length));
        close(taking);
      }}
      onReason={(reason) => setTaking({ ...taking, reason })}
      onSend={() => void send(taking)}
      onUndo={() => void undoAll(taking)}
      outText={outText}
      subtitle={`${detail.wine.name} ${formatVintage(detail.year)}`}
      taking={taking}
      waiting={selecting ? notAskedYet(chosen, taking.these).length : 0}
    />
  ) : null;

  const [waits] = unsure?.these ?? [];
  const notice = (
    <>
      {notBack ? (
        <Notice
          action={
            notBack.steps.length > 0
              ? {
                  label: tCommon("retry"),
                  onPress: () => void moveBack(notBack.steps),
                  busy: notBack.busy,
                  needsConnection: true,
                }
              : { label: tCommon("close"), onPress: () => setNotBack(null) }
          }
          message={notBack.message}
          note={notBack.note}
          tone={notBack.steps.length > 0 ? "danger" : "info"}
        />
      ) : null}
      {waits && !taking ? (
        <Notice
          action={{
            label: tCommon("retry"),
            onPress: () => !off && setTaking(unsure),
            busy: off,
            needsConnection: true,
          }}
          message={tMany("held", { where: whereText(text, waits) })}
          tone="danger"
        />
      ) : null}
    </>
  );

  /** The bar at the foot while bottles are being chosen: what can be done with them, and out of it again. */
  const bar = (
    <>
      <BarMain>
        <Button
          needsConnection
          disabled={count === 0 || off}
          icon="arrow.up.and.down.and.arrow.left.and.right"
          label={count === 0 ? t("selected", { count }) : t("moveTitle", { count })}
          onPress={() => move(chosen)}
        />
      </BarMain>
      <BarButton
        needsConnection
        disabled={count === 0 || off}
        icon="tray.and.arrow.up"
        label={tMany("takeOut")}
        onPress={takeOut}
      />
      <BarButton icon="xmark" label={t("done")} onPress={stop} />
    </>
  );

  const all = count === bottles.length;
  const selectAll = {
    label: t(all ? "selectNone" : "selectAll"),
    onPress: () => setTicked(all ? new Set() : new Set(bottles.map((b) => b.id))),
  };

  return {
    // with one bottle left there is nothing to choose between
    selecting: selecting && bottles.length > 0,
    movingBack,
    sizeOf,
    ticked,
    start,
    toggle,
    selectAll,
    move,
    bar,
    sheet,
    notice,
  };
}

/** Where a bottle lies: "Rack · shelf 2, spot 5", or that it has no place. */
function whereText(t: Translate, bottle: BottleView): string {
  const spot = spotOf(bottle);
  return spot
    ? `${spot.label} · ${t("vintage.spot", { row: spot.row, col: spot.col })}`
    : t("vintage.notPlaced");
}

/** One bottle to tick: where it lies, how big it is when they differ, and what it cost; the whole row a checkbox. */
export function TickRow({
  bottle,
  text,
  size,
  price,
  ticked,
  onToggle,
}: {
  bottle: BottleView;
  /** Where it lies, as the row says it. */
  text: string;
  /** Its size, when the wine's bottles are not all ordinary ones. */
  size: string | null;
  price: string | null;
  ticked: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("bulk");
  const styles = useStyles();
  const spot = spotOf(bottle);
  return (
    <Press
      accessibilityLabel={[spot ? t("pick", { spot: `${spot.label}, ${text}` }) : text, size, price]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: ticked }}
      onPress={onToggle}
      style={styles.tick}
    >
      <Icon
        color={ticked ? "accentFg" : "ink2"}
        name={ticked ? "checkmark.circle.fill" : "circle"}
        size={22}
        weight="regular"
      />
      <View style={styles.fill}>
        <Text>{text}</Text>
        {size ? (
          <Text tone="ink2" variant="small">
            {size}
          </Text>
        ) : null}
      </View>
      {price ? (
        <Text tone="ink2" variant="small">
          {price}
        </Text>
      ) : null}
    </Press>
  );
}

function TakeManySheet({
  taking,
  waiting,
  subtitle,
  outText,
  errorMessage,
  onReason,
  onSend,
  onUndo,
  onClose,
}: {
  taking: Taking;
  /** So many others are chosen, and wait until this one is settled. */
  waiting: number;
  subtitle: string;
  outText: (reason: OutReason, count: number) => string;
  errorMessage: (error: unknown) => string;
  onReason: (reason: OutReason) => void;
  onSend: () => void;
  onUndo: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("bulk");
  const tMany = useTranslations("mobile.cellar.many");
  const tOut = useTranslations("mobile.cellar.out");
  const tOpen = useTranslations("openBottle");
  const tAll = useText();
  const styles = useStyles();
  const { these, reason, run, busy, over } = taking;
  const gift = reason === "gifted";
  const out = run.out.length;
  const left = leftToTake(these, run);
  // once some are out for one reason, the rest go for the same one
  const begun = busy || out > 0 || run.stopped !== null;
  const uncertain = run.stopped?.uncertain === true;
  // the one that was not heard of is not said to be still there
  const untried = left - (uncertain ? 1 : 0);
  const result =
    out === these.length
      ? outText(reason, out)
      : uncertain && these.length === 1
        ? tOut("uncertain")
        : tMany("some", { out, count: these.length });
  return (
    <Sheet
      footer={
        over ? (
          <>
            <Button disabled={busy} label={t("done")} onPress={onClose} />
            {out > 0 ? (
              <Button
                needsConnection
                busy={busy}
                kind="quiet"
                label={tOpen("undo")}
                onPress={onUndo}
              />
            ) : null}
          </>
        ) : (
          <Button
            needsConnection
            busy={busy}
            label={t(gift ? "gaveAway" : "remove")}
            onPress={onSend}
          />
        )
      }
      locked={busy}
      onClose={onClose}
      open
      subtitle={subtitle}
      title={t(gift ? "gaveAwayTitle" : "removeTitle", { count: these.length })}
    >
      {waiting > 0 ? <Text>{tMany("first", { count: waiting })}</Text> : null}
      {over || run.stopped ? (
        <Notice
          message={result}
          note={[
            run.elsewhere.length > 0 ? tMany("elsewhere", { count: run.elsewhere.length }) : null,
            run.stopped ? errorMessage(run.stopped.error) : null,
            uncertain && these.length > 1 ? tMany("uncertain") : null,
            untried > 0 ? tMany("goOn", { count: untried }) : null,
          ]
            .filter(Boolean)
            .join(" ")}
          tone={run.stopped ? "danger" : run.elsewhere.length > 0 ? "info" : "ok"}
        />
      ) : null}
      {over ? null : (
        <>
          <View style={styles.list}>
            {these.map((bottle) => {
              const gone = run.out.some((b) => b.bottleId === bottle.id);
              return (
                <View accessible key={bottle.id} style={styles.line}>
                  <Icon
                    color={gone ? "accentFg" : "ink3"}
                    name={gone ? "checkmark.circle.fill" : "circle"}
                    size={16}
                  />
                  <Text style={styles.fill} tone={gone ? "ink3" : "ink"}>
                    {whereText(tAll, bottle)}
                  </Text>
                </View>
              );
            })}
          </View>
          <ChipGroup radio title={tOut("why")}>
            <Chip
              disabled={begun}
              label={tOut("mistake")}
              onPress={() => onReason("removed")}
              role="radio"
              selected={!gift}
            />
            <Chip
              disabled={begun}
              label={t("gaveAway")}
              onPress={() => onReason("gifted")}
              role="radio"
              selected={gift}
            />
          </ChipGroup>
          <Text tone="ink2">{t(gift ? "gaveAwayBody" : "removeBody")}</Text>
          {busy ? (
            <Loading
              label={tMany("taking", {
                n: Math.min(these.length - left + 1, these.length),
                count: these.length,
              })}
              shape="working"
            />
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  fill: { flex: 1 },
  list: { gap: space.sm },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm },
  tick: { minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", gap: space.md },
}));
