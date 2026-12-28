import { useRef } from "react";
import { Alert } from "react-native";
import { useText, type AccountScope } from "./hooks";
import { leavingBatch, type LeavingBatch } from "./leaving-batch";

/**
 * The question before a household is left or another one made active, while a batch of it is unfinished
 * (leaving-batch.ts). Without one it goes on at once. One question at a time.
 */
export function useBatchWarning(scope: AccountScope, current: () => boolean) {
  const t = useText();
  const asking = useRef(false);
  return async (
    householdId: string | null,
    then: (batch: LeavingBatch) => void,
    /** Asked anyway, with or without a batch. */
    own?: { title: string; body: string; confirm: string },
  ): Promise<void> => {
    if (asking.current) return;
    asking.current = true;
    const batch = await leavingBatch(scope.runtime.batch, householdId);
    asking.current = false;
    if (!current()) return;
    if (!batch.left && !own) return then(batch);
    const warning = batch.left
      ? t("mobile.batch.switch.body", { count: batch.left.bottles })
      : null;
    Alert.alert(
      own?.title ?? t("mobile.batch.switch.title"),
      [own?.body, warning].filter(Boolean).join("\n\n"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: own?.confirm ?? t("mobile.batch.switch.confirm"),
          style: "destructive",
          onPress: () => then(batch),
        },
      ],
    );
  };
}
