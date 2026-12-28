import { useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import type { Batch } from "../../scan/batch";
import type { KeptAnswer } from "../../scan/batch-kept";
import { useAnnounce } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { useMounted, type AddScope } from "./hooks";

/**
 * A BATCH THIS IPHONE STILL HAS (docs/mobile/KEPT-BATCH.md), asked about in Bulk Scan before a new one is begun: go on
 * with it, delete it, or not now. And what is said once when there is none to go on with any more: it was too old, it is
 * of another household, or a newer app made it.
 */
export interface Kept {
  /** Null while it is being looked for. */
  answer: KeptAnswer | null;
  /** Photos of the batch just opened that could not be read. */
  damaged: number;
  opening: boolean;
  open(): Promise<boolean>;
  remove(): Promise<void>;
  /** Read: nothing more is asked while this screen is open. */
  dismiss(): void;
}

/** `ready`: the active household is known. `offline` in it, as then only a saved copy says so. */
export function useKeptBatch(scope: AddScope, ready: boolean, offline: boolean): Kept {
  const { batch } = scope.runtime;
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
    void batch
      .kept()
      .catch(nothing)
      .then((found) => {
        // what was said once stays until it was read
        if (asked) setAnswer((now) => (now?.status === "gone" ? now : found));
      });
    return () => void (asked = false);
  }, [batch, ready, offline]);
  return {
    answer,
    damaged,
    opening,
    async open() {
      if (busy.current) return false; // the first tap opens it
      busy.current = true;
      setOpening(true);
      const opened = await batch.open().catch(() => null);
      busy.current = false;
      // not there after all, or it could not be read: what there is now is said
      const next: KeptAnswer = opened
        ? { status: "none" }
        : await batch.kept().catch((): KeptAnswer => ({ status: "none" }));
      if (!mounted()) return false;
      setOpening(false);
      setDamaged(opened?.damaged ?? 0);
      setAnswer(next);
      return opened !== null;
    },
    async remove() {
      const failed = await batch.discardKept().then(
        () => false,
        () => true,
      );
      const next: KeptAnswer = failed
        ? await batch.kept().catch((): KeptAnswer => ({ status: "none" }))
        : { status: "none" };
      if (mounted()) setAnswer(next);
    },
    dismiss: () => setAnswer({ status: "none" }),
  };
}

function confirmDelete(t: Translate, remove: () => void) {
  Alert.alert(t("mobile.batch.kept.deleteTitle"), t("mobile.batch.kept.deleteBody"), [
    { text: t("mobile.batch.kept.keep"), style: "cancel" },
    { text: t("mobile.batch.kept.delete"), style: "destructive", onPress: remove },
  ]);
}

/** That closing the app would lose this batch: a line of its own, whatever else is said of the batch. */
export function NotKept({ batch, t }: { batch: Batch | null; t: Translate }) {
  const text = batch?.kept === false ? t("mobile.batch.notKept") : null;
  useAnnounce(text);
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
        <Text tone="ink2">
          {answer.photos !== null && answer.bottles !== null
            ? t("mobile.batch.kept.elsewhereCount", {
                photos: answer.photos,
                bottles: answer.bottles,
              })
            : null}
          {answer.photos !== null ? " " : null}
          {t("mobile.batch.kept.elsewhereBody")}
        </Text>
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
