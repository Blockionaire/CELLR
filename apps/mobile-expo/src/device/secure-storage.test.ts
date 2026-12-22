import { describe, expect, it, vi } from "vitest";
import * as SecureStore from "expo-secure-store";
import { keychainStorage } from "./secure-storage";

vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "when-unlocked-this-device-only",
  getItemAsync: vi.fn(async () => "value"),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {}),
}));

describe("the Keychain adapter", () => {
  const options = { keychainAccessible: "when-unlocked-this-device-only" };

  it("reads, writes and deletes with 'when unlocked, this device only'", async () => {
    expect(await keychainStorage.getItem("k")).toBe("value");
    await keychainStorage.setItem("k", "v");
    await keychainStorage.deleteItem("k");
    expect(SecureStore.getItemAsync).toHaveBeenCalledWith("k", options);
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith("k", "v", options);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith("k", options);
  });
});
