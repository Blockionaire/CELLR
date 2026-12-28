import { useSyncExternalStore } from "react";
import { copyProgress } from "../../offline/progress";
import { Text } from "../../ui/text";
import { useReadOnly } from "../../ui/use-connection";
import { offlineWords } from "./offline-words";
import { useText } from "./hooks";

/**
 * How much of the cellar can be opened without internet (offline/progress.ts): one quiet line in Profile. Nothing while
 * that is not known, and VoiceOver reads it like any other text: it does not call out while it counts.
 */
export function OfflineLine() {
  const t = useText();
  const readOnly = useReadOnly();
  const words = offlineWords(
    t,
    useSyncExternalStore(copyProgress.subscribe, copyProgress.get),
    readOnly,
  );
  return words === null ? null : (
    <Text tone="ink2" variant="small">
      {words}
    </Text>
  );
}
