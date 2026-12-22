import { describe, expect, it, vi } from "vitest";
import { wipeKeychainOnFreshInstall, type InstallMarker } from "./install-marker";

function fakeMarker(present: boolean): InstallMarker & { present: boolean } {
  return {
    present,
    async exists() {
      return this.present;
    },
    async write() {
      this.present = true;
    },
    async remove() {
      this.present = false;
    },
  };
}

describe("the first launch after an install", () => {
  it("deletes every Keychain item before anything is read, then leaves the marker", async () => {
    const marker = fakeMarker(false);
    const order: string[] = [];
    await wipeKeychainOnFreshInstall(marker, {
      clearAll: async () => {
        order.push(`clearAll (marker ${marker.present ? "present" : "absent"})`);
      },
    });
    expect(order).toEqual(["clearAll (marker absent)"]);
    expect(marker.present).toBe(true);
  });

  it("touches nothing on a later launch", async () => {
    const clearAll = vi.fn();
    await wipeKeychainOnFreshInstall(fakeMarker(true), { clearAll });
    expect(clearAll).not.toHaveBeenCalled();
  });

  it("does not leave the marker when the wipe failed, so the next launch wipes again", async () => {
    const marker = fakeMarker(false);
    const wipe = wipeKeychainOnFreshInstall(marker, {
      clearAll: async () => {
        throw new Error("keychain delete failed");
      },
    });
    await expect(wipe).rejects.toThrow("keychain delete failed");
    expect(marker.present).toBe(false);
  });
});
