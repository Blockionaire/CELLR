import * as SecureStore from "expo-secure-store";
import type { SecureStorage } from "../auth/token-store";

/**
 * The iOS Keychain, through expo-secure-store. The ONLY file that imports it (enforced by eslint.config.js), so
 * every item is written with the same protection: readable only while the phone is unlocked, and never carried
 * over to another device, also not through a backup. The phone's own backup does hold it, and restoring that same
 * phone brings it back (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.2).
 *
 * Nothing here falls back to another store. AsyncStorage, files and logs are not places for tokens.
 */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const keychainStorage: SecureStorage = {
  getItem: (key) => SecureStore.getItemAsync(key, OPTIONS),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
  deleteItem: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
};
