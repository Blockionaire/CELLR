import type { TokenStore } from "./token-store";

/**
 * Keychain items can survive deleting the app. A marker in the app's own sandbox does not: when it is missing, this
 * is the first launch after an install, and every Keychain item the app owns is deleted BEFORE any is read
 * (contract §3.2, protocol T12). The marker holds nothing: its existence is the fact.
 *
 * The session manager also takes it away when a wipe could not remove the session from the Keychain: the next launch
 * then deletes before it reads, and an ended session is not signed in again (auth/session.ts). When that launch's
 * delete fails as well, the session manager remembers it, and runs this wipe again before it writes a new session.
 */
export interface InstallMarker {
  exists(): Promise<boolean>;
  write(): Promise<void>;
  /** Removes the marker; nothing happens when it is not there. */
  remove(): Promise<void>;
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
