import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createPinOffer, offerFor } from "./pin-offer";

/** The marker file, as device/install-marker-file.ts keeps it: it outlives a launch. */
function file(there = false) {
  const disk = { there };
  return {
    disk,
    exists: vi.fn(async () => disk.there),
    write: vi.fn(async () => void (disk.there = true)),
  };
}

describe("the offer to set a PIN", () => {
  it("is made once, and is remembered before it shows", async () => {
    const marker = file();
    const offer = createPinOffer(marker);
    expect(await offer.made()).toBe(false);
    expect(await offer.take()).toBe(true);
    expect(marker.disk.there).toBe(true);
    expect(await offer.take()).toBe(false);
    expect(await offer.made()).toBe(true);
  });

  it("is not made again in a later launch, or to the next person who signs in", async () => {
    const marker = file();
    await createPinOffer(marker).take();
    const later = createPinOffer(marker);
    expect(await later.made()).toBe(true);
    expect(await later.take()).toBe(false);
  });

  it("goes to one of two that ask at the same moment", async () => {
    const offer = createPinOffer(file());
    expect((await Promise.all([offer.take(), offer.take()])).filter(Boolean)).toHaveLength(1);
  });

  it("is not made when it could not be remembered, or when that is not known", async () => {
    const full = createPinOffer({
      exists: async () => false,
      write: async () => Promise.reject(new Error("full")),
    });
    expect(await full.take()).toBe(false);
    expect(await full.take()).toBe(false);
    const broken = file();
    broken.exists.mockRejectedValue(new Error("unreadable"));
    expect(await createPinOffer(broken).take()).toBe(false);
    expect(broken.write).not.toHaveBeenCalled();
  });

  it("waits for the next launch when the person is busy, and remembers nothing", async () => {
    const marker = file();
    const offer = createPinOffer(marker);
    offer.notNow();
    expect(await offer.made()).toBe(true);
    expect(await offer.take()).toBe(false);
    expect(marker.write).not.toHaveBeenCalled();
    expect(await createPinOffer(marker).take()).toBe(true); // the next launch
  });

  it("is for someone without a PIN, where PINs work, and needless for someone who has one", () => {
    expect(offerFor({ ready: true, enabled: false })).toBe("offer");
    expect(offerFor({ ready: true, enabled: false, locked: false })).toBe("offer");
    expect(offerFor({ ready: true, enabled: true })).toBe("needless");
    expect(offerFor({ ready: true, enabled: false, locked: true })).toBe("needless");
    expect(offerFor({ ready: false, enabled: false })).toBe("wait");
    expect(offerFor(undefined)).toBe("wait");
  });

  // Read from the source, as the other wiring tests do: a sheet cannot run under Node.
  it("shows over the tabs, to someone signed in with a household, and leads back to Profile", () => {
    const read = (path: string) => readFileSync(join(__dirname, "..", "..", path), "utf8");
    // a known household: GET /me answered, never only "it did not say there is none"
    expect(read("app/_layout.tsx")).toContain("inHousehold: householdId !== null,");
    expect(read("app/_layout.tsx")).toContain(
      "{inHousehold && !covered ? <PinOfferSheet /> : null}",
    );
    const sheet = read("features/security/pin-offer-sheet.tsx");
    expect(sheet).toContain('useSegments()[0] === "(tabs)"');
    expect(sheet).toContain("if (aSheetIsOpen() || Keyboard.isVisible()) {");
    expect(read("ui/sheet.tsx")).toContain("(open ? sheetOpened() : undefined)");
    expect(sheet).toContain('router.push("/profile/security", { withAnchor: true })');
    expect(read("app/(tabs)/profile/_layout.tsx")).toContain(
      'export const unstable_settings = { anchor: "index" };',
    );
  });
});
