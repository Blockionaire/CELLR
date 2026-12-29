import { useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import type { Batch, BatchFlow } from "../../scan/batch";
import type { KeptAnswer } from "../../scan/batch-kept";
import type { ScanFlow } from "../../scan/flow";
import { goneText } from "../../scan/kept-scan";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { useMounted } from "./hooks";

/**
 * A BATCH THIS IPHONE STILL HAS (docs/mobile/KEPT-BATCH.md), asked about at the start of the app (kept-question.tsx) and
 * in Bulk Scan before a new one is begun: go on with it, delete it, or not now. And what is said, until it was read, when
 * there is none to go on with any more: it was too old, it is of another household, or a newer app made it.
 */
export interface Kept {
  /** Null while it is being looked for. */
  answer: KeptAnswer | null;
  /** Photos of the batch just opened that could not be read. */
  damaged: number;
  opening: boolean;
  open(): Promise<boolean>;
  /** Answers whether it is gone. */
  remove(): Promise<boolean>;
  /** Read: nothing more is asked while this screen is open. That a batch had to go is not said anywhere again. */
  dismiss(): void;
}

/** Where something is kept: the batch (scan/batch.ts), or the one scan that was not saved (scan/flow.ts). */
export type KeptSource = Pick<BatchFlow & ScanFlow, "kept" | "open" | "discardKept" | "told">;

/** `ready`: the active household is known. `offline` in it, as then only a saved copy says so. */
export function useKept(source: KeptSource, ready: boolean, offline: boolean): Kept {
  const mounted = useMounted();
  const [answer, setAnswer] = useState<KeptAnswer | null>(null);
  const [damaged, setDamaged] = useState(0);
  const [opening, setOpening] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    if (!ready) return;
    let asked = true;
    // the iPhone not answering says nothing: a new batch then says itself whether it is kept
    const nothing = (): KeptAnswer => ({ status: "none" });
    void source
      .kept()
      .catch(nothing)
      .then((found) => asked && setAnswer(found));
    return () => void (asked = false);
  }, [source, ready, offline]);
  return {
    answer,
    damaged,
    opening,
    async open() {
      if (busy.current) return false; // the first tap opens it
      busy.current = true;
      setOpening(true);
      const opened = await source.open().catch(() => null);
      busy.current = false;
      // not there after all, or it could not be read: what there is now is said
      const next: KeptAnswer = opened
        ? { status: "none" }
        : await source.kept().catch((): KeptAnswer => ({ status: "none" }));
      if (!mounted()) return false;
      setOpening(false);
      setDamaged(opened?.damaged ?? 0);
      setAnswer(next);
      return opened !== null;
    },
    async remove() {
      const failed = await source.discardKept().then(
        () => false,
        () => true,
      );
      const next: KeptAnswer = failed
        ? await source.kept().catch((): KeptAnswer => ({ status: "none" }))
        : { status: "none" };
      if (mounted()) setAnswer(next);
      return !failed;
    },
    dismiss() {
      // a note that would not go is said again the next time
      if (answer?.status === "gone") void source.told().catch(() => undefined);
      setAnswer({ status: "none" });
    },
  };
}

export function confirmDelete(t: Translate, remove: () => void) {
  Alert.alert(t("mobile.batch.kept.deleteTitle"), t("mobile.batch.kept.deleteBody"), [
    { text: t("mobile.batch.kept.keep"), style: "cancel" },
    { text: t("mobile.batch.kept.delete"), style: "destructive", onPress: remove },
  ]);
}

export function confirmThrowAway(t: Translate, remove: () => void) {
  Alert.alert(t("mobile.add.kept.deleteTitle"), t("mobile.add.kept.deleteBody"), [
    { text: t("mobile.add.kept.keep"), style: "cancel" },
    { text: t("mobile.add.kept.delete"), style: "destructive", onPress: remove },
  ]);
}

/**
 * The one scan that was not saved, in the single scanner before a new one is begun: go on with it or throw it away. Or
 * that there was one and it had to go. One of another household, or of a newer app, is not said here.
 */
export function KeptScanCard({
  kept,
  onOpen,
  t,
}: {
  kept: Kept;
  onOpen: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const { answer, opening } = kept;
  if (answer?.status === "kept")
    return (
      <Card>
        <Text accessibilityRole="header" variant="title" weight="semibold">
          {t("mobile.add.kept.title")}
        </Text>
        <Text tone="ink2">{t("mobile.add.kept.body")}</Text>
        <View style={styles.actions}>
          <Button busy={opening} label={t("mobile.add.kept.open")} onPress={onOpen} />
          <Button
            disabled={opening}
            kind="danger"
            label={t("mobile.add.kept.delete")}
            onPress={() => confirmThrowAway(t, () => void kept.remove())}
          />
        </View>
      </Card>
    );
  if (answer?.status === "gone")
    return (
      <Card>
        <Text accessibilityLiveRegion="polite">
          {t(`mobile.add.kept.gone.${goneText(answer.why)}`)}
        </Text>
        <Button kind="secondary" label={t("mobile.batch.kept.read")} onPress={kept.dismiss} />
      </Card>
    );
  return null;
}

/** Of another household: how much is left in it, where that is known, and what can be done. */
export function elsewhereText(
  t: Translate,
  { photos, bottles }: Extract<KeptAnswer, { status: "household" }>,
): string {
  const body = t("mobile.batch.kept.elsewhereBody");
  return photos === null || bottles === null
    ? body
    : `${t("mobile.batch.kept.elsewhereCount", { photos, bottles })} ${body}`;
}

/** That closing the app would lose this batch: a line of its own, whatever else is said of the batch. */
export function NotKept({ batch, t }: { batch: Batch | null; t: Translate }) {
  const text = batch?.kept === false ? t("mobile.batch.notKept") : null;
  return text ? (
    <Text accessibilityLiveRegion="polite" tone="danger" variant="small">
      {text}
    </Text>
  ) : null;
}

/** Stands where the viewfinder would, until it is answered. */
export function KeptBatchCard({
  answer,
  opening,
  onOpen,
  onRemove,
  onDismiss,
  onNotNow,
  t,
}: {
  answer: Exclude<KeptAnswer, { status: "none" }>;
  opening: boolean;
  onOpen: () => void;
  onRemove: () => void;
  onDismiss: () => void;
  /** To the single scan: the batch stays as it is. */
  onNotNow: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const notNow = (
    <Button
      disabled={opening}
      kind="quiet"
      label={t("mobile.batch.kept.notNow")}
      onPress={onNotNow}
    />
  );
  if (answer.status === "kept")
    return (
      <Card>
        <Text accessibilityRole="header" variant="title" weight="semibold">
          {t("mobile.batch.kept.title", { count: answer.bottles })}
        </Text>
        <Text tone="ink2">{t("mobile.batch.kept.body", { count: answer.photos })}</Text>
        <View style={styles.actions}>
          <Button busy={opening} label={t("mobile.batch.kept.open")} onPress={onOpen} />
          <Button
            disabled={opening}
            kind="danger"
            label={t("mobile.batch.kept.delete")}
            onPress={() => confirmDelete(t, onRemove)}
          />
          {notNow}
        </View>
      </Card>
    );
  if (answer.status === "household")
    return (
      <Card>
        <Text accessibilityRole="header" variant="title" weight="semibold">
          {t("mobile.batch.kept.elsewhereTitle")}
        </Text>
        <Text tone="ink2">{elsewhereText(t, answer)}</Text>
        <View style={styles.actions}>
          {/* not kept, and that is said with it (NotKept): the one of the other household stays as it is */}
          <Button kind="secondary" label={t("mobile.batch.kept.startNew")} onPress={onDismiss} />
          <Button
            kind="danger"
            label={t("mobile.batch.kept.delete")}
            onPress={() => confirmDelete(t, onRemove)}
          />
          {notNow}
        </View>
      </Card>
    );
  return (
    <Card>
      <Text accessibilityLiveRegion="polite">
        {answer.status === "newer"
          ? t("mobile.batch.kept.newer")
          : t(`mobile.batch.kept.gone.${answer.why}`)}
      </Text>
      <Button kind="secondary" label={t("mobile.batch.kept.read")} onPress={onDismiss} />
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  actions: { gap: space.sm },
}));
