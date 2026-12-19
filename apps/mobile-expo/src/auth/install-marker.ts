import type { TokenStore } from "./token-store";

/**
 * Keychain items can survive deleting the app. A marker in the app's own sandbox does not: when it is missing, this
 * is the first launch after an install, and every Keychain item the app owns is deleted BEFORE any is read
 * (contract §3.2, protocol T12). The marker holds nothing: its existence is the fact.
 */
export interface InstallMarker {
  exists(): Promise<boolean>;
  write(): Promise<void>;
}

/**
 * Runs once per launch, before the token store is read. If the wipe fails, the marker is not written and the error
 * is thrown: the caller must not read the Keychain, and the next launch tries again.
 */
export async function wipeKeychainOnFreshInstall(
  marker: InstallMarker,
  store: Pick<TokenStore, "clearAll">,
): Promise<void> {
  if (await marker.exists()) return;
  await store.clearAll();
  await marker.write();
}
