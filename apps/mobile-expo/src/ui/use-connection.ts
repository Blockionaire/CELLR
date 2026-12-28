import { createContext, useContext, useSyncExternalStore } from "react";
import { useTranslations } from "use-intl";
import { connection } from "../offline/connection";

/**
 * Given by a wine's page to everything on it, its sheets too: it shows its saved page while the server is still being
 * asked (offline/saved-copy.ts, rule 6), so nothing on it may change anything yet. The rest of the app is not read only.
 */
export const PageAhead = createContext(false);
export const usePageAhead = (vintageId: string): boolean =>
  useSyncExternalStore(connection.subscribe, () => connection.get().ahead.includes(vintageId));

/**
 * Whether nothing may be changed now (offline/connection.ts): the iPhone has no connection, or a saved copy is on screen
 * that was not fetched again since; on a wine's page also while that page is one. Buttons that change something read it
 * through `needsConnection` (ui/button.tsx).
 */
export const useReadOnly = (): boolean => {
  const all = useSyncExternalStore(connection.subscribe, connection.readOnly);
  return useContext(PageAhead) || all;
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
