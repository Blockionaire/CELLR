import { useRouter, useSegments } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import { Keyboard } from "react-native";
import type { KeptAnswer } from "../../scan/batch-kept";
import type { Asked } from "../../scan/batch-start";
import { Button } from "../../ui/button";
import { aSheetIsOpen } from "../../ui/open-sheets";
import { Sheet } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { useAccountScope, type AccountScope } from "../account/hooks";
import type { Translate } from "../places/copy";
import { useText } from "../places/hooks";
import { useOffline } from "../places/states";
import { goneText } from "../../scan/kept-scan";
import { confirmDelete, confirmThrowAway, elsewhereText, useKept } from "./kept-batch";

/**
 * THE QUESTION AT THE START: "Continue your batch of 87 bottles?" (docs/mobile/KEPT-BATCH.md), in a sheet over the tabs,
 * once per start for each person, whatever household becomes active (scan/batch-start.ts). It says the same as Bulk Scan
 * does (kept-batch.tsx), which asks it again: that one is gone and why, or that it is of another household, too. "Not now", the cross and a swipe leave everything as it is.
 *
 * - Nothing is sent by it: "Continue" opens the batch's list, where reading waits for a tap.
 * - Only over the tabs: on another page it waits until they are back. Whoever opened the scanner is asked there, and not
 *   here again; nor over another sheet or the keyboard: then the scanner asks, or the next start.
 * - One of a newer app is not asked about here: there is nothing to do with it but update, and Bulk Scan says so.
 *
 * The one scan that was not saved is offered the same way, "You were adding a bottle", after the batch: one question at a
 * time. Whoever goes on with the batch finds it in the single scanner. One of another household is not spoken of: it
 * waits there.
 */
type What = "batch" | "scan";

export function KeptQuestion() {
  const scope = useAccountScope();
  if (!scope?.me.data) return null;
  return <Questions key={scope.key} scope={scope} />;
}

function Questions({ scope }: { scope: AccountScope }) {
  const [batchDone, setBatchDone] = useState(false);
  return (
    <>
      <Question onDone={() => setBatchDone(true)} scope={scope} what="batch" />
      {batchDone ? <Question scope={scope} what="scan" /> : null}
    </>
  );
}

function Question({
  scope,
  what,
  onDone,
}: {
  scope: AccountScope;
  what: What;
  /** There was nothing to ask, or it was answered with anything but going on. */
  onDone?: () => void;
}) {
  const t = useText();
  const router = useRouter();
  const [page] = useSegments();
  const where =
    page === "(tabs)" ? "tabs" : page === "scan" || page === "scan-batch" ? "scanner" : "elsewhere";
  const { userId, runtime } = scope;
  const ofScan = what === "scan";
  const start = ofScan ? runtime.scanStart : runtime.batchStart;
  const kept = useKept(ofScan ? runtime.scan : runtime.batch, true, useOffline());
  /** What the sheet says, also while it goes; null before it asked. */
  const [asked, setAsked] = useState<Asked | null>(null);
  // one that did ask is only done when its sheet has gone: the next question would be asked under it, and be lost
  const nothingToAsk = useEffectEvent(() => (asked === null ? onDone?.() : undefined));
  const [open, setOpen] = useState(false);
  const [going, setGoing] = useState(false);
  const { answer } = kept;
  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      const covered = aSheetIsOpen() || Keyboard.isVisible();
      const known = ofScan && answer?.status === "household" ? NOTHING : answer;
      const found = start.ask({ userId, answer: known, where, covered });
      if (!found) return void (answer !== null && where !== "elsewhere" && nothingToAsk());
      setAsked(found);
      setOpen(true);
    });
    return () => void (live = false);
  }, [answer, ofScan, start, userId, where]);

  if (!asked) return null;
  const close = () => setOpen(false);
  const read = () => {
    kept.dismiss();
    close();
  };
  const remove = () =>
    (ofScan ? confirmThrowAway : confirmDelete)(
      t,
      () => void kept.remove().then((gone) => (gone ? close() : undefined)),
    );
  const words = ofScan ? scanWords(t, asked) : batchWords(t, asked);
  return (
    <Sheet
      footer={
        asked.status === "gone" ? (
          <Button label={t("mobile.batch.kept.read")} onPress={read} />
        ) : (
          <>
            {asked.status === "kept" ? (
              <Button
                label={t(ofScan ? "mobile.add.kept.open" : "mobile.batch.kept.open")}
                onPress={() => {
                  start.goAhead(userId, asked);
                  setGoing(true);
                  close();
                }}
              />
            ) : null}
            <Button
              kind="danger"
              label={t(ofScan ? "mobile.add.kept.delete" : "mobile.batch.kept.delete")}
              onPress={remove}
            />
            <Button kind="quiet" label={t("mobile.batch.kept.notNow")} onPress={close} />
          </>
        )
      }
      onClose={close}
      onGone={() => {
        // the scanner is a sheet itself: iOS shows it once this one has gone
        if (going) router.push(ofScan ? "/scan" : "/scan-batch");
        else onDone?.();
        setGoing(false);
      }}
      open={open}
      title={words.title}
    >
      <Text tone="ink2">{words.body}</Text>
    </Sheet>
  );
}

const NOTHING: KeptAnswer = { status: "none" };

const batchWords = (t: Translate, asked: Asked) =>
  asked.status === "kept"
    ? {
        title: t("mobile.batch.kept.title", { count: asked.bottles }),
        body: t("mobile.batch.kept.body", { count: asked.photos }),
      }
    : asked.status === "household"
      ? { title: t("mobile.batch.kept.elsewhereTitle"), body: elsewhereText(t, asked) }
      : {
          title: t("mobile.batch.kept.goneTitle"),
          body: t(`mobile.batch.kept.gone.${asked.why}`),
        };

const scanWords = (t: Translate, asked: Asked) =>
  asked.status === "gone"
    ? {
        title: t("mobile.add.kept.goneTitle"),
        body: t(`mobile.add.kept.gone.${goneText(asked.why)}`),
      }
    : { title: t("mobile.add.kept.title"), body: t("mobile.add.kept.body") };
