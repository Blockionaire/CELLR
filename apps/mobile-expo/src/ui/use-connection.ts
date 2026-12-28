import { useSyncExternalStore } from "react";
import { useTranslations } from "use-intl";
import { connection } from "../offline/connection";

/**
 * Whether nothing may be changed now (offline/connection.ts): the iPhone has no connection, or a saved copy is on screen
 * that was not fetched again since. Buttons that change something read it through `needsConnection` (ui/button.tsx).
 */
export const useReadOnly = (): boolean =>
  useSyncExternalStore(connection.subscribe, connection.readOnly);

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
