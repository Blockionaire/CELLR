import { useRouter, useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { Keyboard } from "react-native";
import type { KeptAnswer } from "../../scan/batch-kept";
import { Button } from "../../ui/button";
import { aSheetIsOpen } from "../../ui/open-sheets";
import { Sheet } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { useAccountScope, type AccountScope } from "../account/hooks";
import { useText } from "../places/hooks";
import { useOffline } from "../places/states";
import { confirmDelete, elsewhereText, useKeptBatch } from "./kept-batch";

/**
 * THE QUESTION AT THE START: "Continue your batch of 87 bottles?" (docs/mobile/KEPT-BATCH.md), in a sheet over the tabs,
 * once per start and per household. It says the same as Bulk Scan does (kept-batch.tsx), which asks it again: that one is
 * gone and why, or that it is of another household, too. "Not now", the cross and a swipe leave everything as it is.
 *
 * - Nothing is sent by it: "Continue" opens the batch's list, where reading waits for a tap.
 * - Only over the tabs: on another page it waits until they are back. Whoever opened the scanner is asked there, and not
 *   here again; nor over another sheet or the keyboard: then the scanner asks, or the next start.
 * - One of a newer app is not asked about here: there is nothing to do with it but update, and Bulk Scan says so.
 */
export function KeptQuestion() {
  const scope = useAccountScope();
  if (!scope?.me.data) return null;
  return <Question key={scope.key} scope={scope} />;
}

type Asked = Exclude<KeptAnswer, { status: "none" } | { status: "newer" }>;
const askedOf = (answer: KeptAnswer | null): Asked | null =>
  answer === null || answer.status === "none" || answer.status === "newer" ? null : answer;

function Question({ scope }: { scope: AccountScope }) {
  const t = useText();
  const router = useRouter();
  const [page] = useSegments();
  const onTabs = page === "(tabs)";
  const scanning = page === "scan" || page === "scan-batch";
  const kept = useKeptBatch(scope.runtime, true, useOffline());
  /** What the sheet says, also while it goes; null before it asked. */
  const [asked, setAsked] = useState<Asked | null>(null);
  const [open, setOpen] = useState(false);
  /** Asked here, or by the scanner. */
  const [over, setOver] = useState(false);
  const [going, setGoing] = useState(false);
  const found = askedOf(kept.answer);
  useEffect(() => {
    if (over || !(scanning || (onTabs && found))) return;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      setOver(true);
      if (scanning || aSheetIsOpen() || Keyboard.isVisible()) return;
      setAsked(found);
      setOpen(true);
    });
    return () => void (live = false);
  }, [found, onTabs, over, scanning]);

  if (!asked) return null;
  const close = () => setOpen(false);
  const read = () => {
    kept.dismiss();
    close();
  };
  const remove = () =>
    confirmDelete(t, () => void kept.remove().then((gone) => (gone ? close() : undefined)));
  return (
    <Sheet
      footer={
        asked.status === "gone" ? (
          <Button label={t("mobile.batch.kept.read")} onPress={read} />
        ) : (
          <>
            {asked.status === "kept" ? (
              <Button
                label={t("mobile.batch.kept.open")}
                onPress={() => {
                  setGoing(true);
                  close();
                }}
              />
            ) : null}
            <Button kind="danger" label={t("mobile.batch.kept.delete")} onPress={remove} />
            <Button kind="quiet" label={t("mobile.batch.kept.notNow")} onPress={close} />
          </>
        )
      }
      onClose={close}
      onGone={() => {
        // the scanner is a sheet itself: iOS shows it once this one has gone
        if (going) router.push({ pathname: "/scan-batch", params: { goOn: "1" } });
        setGoing(false);
      }}
      open={open}
      title={
        asked.status === "kept"
          ? t("mobile.batch.kept.title", { count: asked.bottles })
          : asked.status === "household"
            ? t("mobile.batch.kept.elsewhereTitle")
            : t("mobile.batch.kept.goneTitle")
      }
    >
      <Text tone="ink2">
        {asked.status === "kept"
          ? t("mobile.batch.kept.body", { count: asked.photos })
          : asked.status === "household"
            ? elsewhereText(t, asked)
            : t(`mobile.batch.kept.gone.${asked.why}`)}
      </Text>
    </Sheet>
  );
}
