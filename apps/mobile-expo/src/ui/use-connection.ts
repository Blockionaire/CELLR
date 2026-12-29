import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslations } from "use-intl";
import { connection } from "../offline/connection";
import { heldNow, heldPress, type PageStage } from "./held-press";

/**
 * Given by a wine's page to everything on it, its sheets too: whether it shows its saved page while the server is still
 * being asked (offline/saved-copy.ts, rule 6), so that nothing on it may change anything yet. First it says nothing of
 * that and a press waits ("quiet"), then it says so and is read only ("said"). The rest of the app is not read only.
 */
export const PageAhead = createContext<PageStage>("no");
export const usePageAhead = (vintageId: string): PageStage =>
  useSyncExternalStore(connection.subscribe, () => {
    const { ahead, said } = connection.get();
    return said.includes(vintageId) ? "said" : ahead.includes(vintageId) ? "quiet" : "no";
  });
/** Whether this page waits in silence for its answer. */
export const usePageWaits = (): boolean => useContext(PageAhead) === "quiet";

/**
 * Whether nothing may be changed now (offline/connection.ts): the iPhone has no connection, or a saved copy is on screen
 * that was not fetched again since; on a wine's page also once that page says that it is one. Buttons that change something read it
 * through `needsConnection` (ui/button.tsx).
 */
export const useReadOnly = (): boolean => {
  const all = useSyncExternalStore(connection.subscribe, connection.readOnly);
  return useContext(PageAhead) === "said" || all;
};

/** Whether the iPhone itself says it has no connection: not merely that a saved copy is on screen. */
export const usePhoneOffline = (): boolean =>
  useSyncExternalStore(connection.subscribe, () => connection.get().phoneOffline);

/** Whether a saved copy is on screen, or being read. */
export const useCopyState = () =>
  useSyncExternalStore(connection.subscribe, () => connection.get().copy);

/** Whether there is no copy to show because the cellar is too large for one. */
export const useCopyTooLarge = () =>
  useSyncExternalStore(connection.subscribe, () => connection.get().tooLarge);

/** From when the copy on screen is; null when what is on screen is not a copy. */
export const useCopyFrom = () =>
  useSyncExternalStore(connection.subscribe, () => connection.get().from);

/** Why a control that changes something is off now, in the person's words; null when it is not (or changes nothing). */
export function useOffReason(needsConnection: boolean): string | null {
  const t = useTranslations("mobile.shell");
  return useReadOnly() && needsConnection ? t("needsConnection") : null;
}

/**
 * A button that may need a connection: why it is off, and its press. While its page waits for the server's answer the
 * press waits too, once, and goes on by itself when that is there (ui/held-press.ts); `waits` is for the button to show.
 */
export function useConnected({
  needsConnection,
  what,
  off = false,
  onPress,
}: {
  needsConnection: boolean;
  /** What the press does, in words: when the answer makes it another button, the press is not its. */
  what: string;
  /** Off, or busy, for a reason of its own. */
  off?: boolean;
  onPress: () => void;
}): { reason: string | null; waits: boolean; press: () => void } {
  const reason = useOffReason(needsConnection);
  const stage = useContext(PageAhead);
  const [by] = useState(() => ({}));
  const waits = useSyncExternalStore(heldPress.subscribe, () => heldPress.has(by));
  const next = waits ? heldNow({ stage, readOnly: reason !== null, off }) : "waits";
  const go = useEffectEvent(() => {
    if (heldPress.take(by, what)) onPress();
  });
  useEffect(() => {
    if (next === "goes") go();
    else if (next === "stops") heldPress.drop(by);
  }, [next, by]);
  useEffect(() => () => heldPress.drop(by), [by]);
  const held = needsConnection && stage === "quiet";
  return { reason, waits, press: held ? () => heldPress.hold(by, what) : onPress };
}
