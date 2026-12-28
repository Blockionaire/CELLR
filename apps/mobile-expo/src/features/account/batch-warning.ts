import { useState } from "react";
import { Alert } from "react-native";
import { useText, type AccountScope } from "./hooks";
import { createBatchWarning, type LeavingBatch } from "./leaving-batch";

/** That question (leaving-batch.ts), as iOS asks it. */
export function useBatchWarning(scope: AccountScope, current: () => boolean) {
  const t = useText();
  const [warn] = useState(createBatchWarning);
  return (
    householdId: string | null,
    then: (batch: LeavingBatch) => void,
    options: {
      /** Asked anyway, with or without a batch. */
      own?: { title: string; body: string; confirm: string };
      /** The household is deleted for everyone, with every bottle in it: those of the batch that were added, too. */
      deletes?: boolean;
    } = {},
  ): Promise<void> => {
    const { own, deletes } = options;
    return warn({
      batch: scope.runtime.batch,
      householdId,
      current,
      always: own !== undefined,
      then,
      ask: (left, yes) => {
        const count = left?.bottles ?? 0;
        const warning = !left
          ? null
          : deletes
            ? t("mobile.batch.switch.deletedBody", { count })
            : t("mobile.batch.switch.body", { count });
        Alert.alert(
          own?.title ?? t("mobile.batch.switch.title"),
          [own?.body, warning].filter(Boolean).join("\n\n"),
          [
            { text: t("common.cancel"), style: "cancel" },
            {
              text: own?.confirm ?? t("mobile.batch.switch.confirm"),
              style: "destructive",
              onPress: yes,
            },
          ],
        );
      },
    });
  };
}
