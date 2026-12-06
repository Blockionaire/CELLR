import { describe, expect, it } from "vitest";
import { BOTTLE_PHOTO_MAX } from "@cellr/domain";
import {
  bySlot,
  canFill,
  duplicateOf,
  fingerprint,
  inRoleOrder,
  nextRole,
  PHOTO_ROLES,
  place,
  sendable,
  weakFingerprint,
  withRoles,
  type PhotoRole,
} from "./photo-slots";

type P = { id: string; role?: PhotoRole; hash?: string };
const p = (id: string, role?: PhotoRole, hash?: string): P => ({
  id,
  ...(role ? { role } : {}),
  ...(hash ? { hash } : {}),
});
const ids = (photos: readonly P[]) => photos.map((x) => `${x.id}:${x.role}`);

describe("the three places", () => {
  it("has exactly as many places as the server takes photos", () => {
    expect(PHOTO_ROLES).toHaveLength(BOTTLE_PHOTO_MAX);
    expect(PHOTO_ROLES[0]).toBe("front");
  });

  it("sends front, back, extra, whatever order they were chosen in", () => {
    expect(ids(inRoleOrder([p("c", "extra"), p("a", "front"), p("b", "back")]))).toEqual([
      "a:front",
      "b:back",
      "c:extra",
    ]);
    expect(ids(inRoleOrder([p("c", "extra"), p("a", "front")]))).toEqual(["a:front", "c:extra"]);
  });

  it("gives photos without a role the first free places, in their order", () => {
    expect(ids(withRoles([p("a"), p("b"), p("c")]))).toEqual(["a:front", "b:back", "c:extra"]);
    expect(ids(withRoles([p("x"), p("b", "back")]))).toEqual(["x:front", "b:back"]);
  });

  it("never holds two photos in one place, or more than three", () => {
    expect(ids(withRoles([p("a", "front"), p("b", "front")]))).toEqual(["a:front", "b:back"]);
    expect(withRoles([p("a"), p("b"), p("c"), p("d")])).toHaveLength(3);
  });

  it("does not change the photos it is given", () => {
    const given = [p("b", "back"), p("a", "front")];
    withRoles(given);
    expect(given.map((x) => x.id)).toEqual(["b", "a"]);
  });

  it("hands back the very same objects for photos that have their place (kept or dropped is told by identity)", () => {
    const a = p("a", "front");
    const c = p("c", "extra");
    const ordered = inRoleOrder([c, a]);
    expect(ordered[0]).toBe(a);
    expect(ordered[1]).toBe(c);
    const more = place<P>(ordered, p("b"), "back")!;
    expect(more[0]).toBe(a);
    expect(more[2]).toBe(c);
    expect(more[1]).toEqual({ id: "b", role: "back" });
  });

  it("shows what is in each place", () => {
    const slots = bySlot([p("a", "front"), p("c", "extra")]);
    expect(slots.front?.id).toBe("a");
    expect(slots.back).toBeNull();
    expect(slots.extra?.id).toBe("c");
  });
});

describe("front first", () => {
  it("opens only the front while there is none", () => {
    expect(canFill([], "front")).toBe(true);
    expect(canFill([], "back")).toBe(false);
    expect(canFill([], "extra")).toBe(false);
    expect(nextRole([])).toBe("front");
  });

  it("opens the back and the extra view once there is a front", () => {
    const front = [p("a", "front")];
    expect(canFill(front, "front")).toBe(false);
    expect(canFill(front, "back")).toBe(true);
    expect(canFill(front, "extra")).toBe(true);
    expect(nextRole(front)).toBe("back");
    expect(nextRole([p("a", "front"), p("b", "back")])).toBe("extra");
    expect(nextRole([p("a", "front"), p("c", "extra")])).toBe("back");
    expect(nextRole([p("a", "front"), p("b", "back"), p("c", "extra")])).toBeNull();
  });

  it("goes back to the front when the front is removed", () => {
    const left = [p("b", "back")];
    expect(nextRole(left)).toBe("front");
    expect(canFill(left, "extra")).toBe(false);
    expect(sendable(left)).toBe(false);
  });

  it("places a photo, in sending order, and refuses a taken or closed place", () => {
    const one = place<P>([], p("a"), "front");
    expect(ids(one!)).toEqual(["a:front"]);
    const two = place<P>(one!, p("c"), "extra");
    expect(ids(two!)).toEqual(["a:front", "c:extra"]);
    const three = place<P>(two!, p("b"), "back");
    expect(ids(three!)).toEqual(["a:front", "b:back", "c:extra"]);
    expect(place<P>(three!, p("d"), "back")).toBeNull();
    expect(place<P>([], p("b"), "back")).toBeNull();
  });

  it("can send one front photo alone, and never a contribution without a front", () => {
    expect(sendable([])).toBe(false);
    expect(sendable([p("a", "front")])).toBe(true);
    expect(sendable([p("a")])).toBe(true);
    expect(sendable([p("a", "front"), p("b", "back"), p("c", "extra")])).toBe(true);
    expect(sendable([p("b", "back"), p("c", "extra")])).toBe(false);
    expect(sendable([p("a"), p("b"), p("c"), p("d")])).toBe(false);
  });
});

describe("the same file twice", () => {
  const bytes = (...values: number[]) => new Uint8Array(values).buffer;

  it("finds the place that holds the same bytes", () => {
    const photos = [p("a", "front", "h1"), p("b", "back", "h2")];
    expect(duplicateOf(photos, "h2")).toBe("back");
    expect(duplicateOf(photos, "h3")).toBeNull();
    // a photo without a fingerprint is never taken for a duplicate
    expect(duplicateOf([p("a", "front")], "h1")).toBeNull();
  });

  it("gives equal bytes the same fingerprint and different bytes another", async () => {
    const a = await fingerprint(bytes(1, 2, 3, 4));
    expect(a).toBe(await fingerprint(bytes(1, 2, 3, 4)));
    expect(a).not.toBe(await fingerprint(bytes(1, 2, 3, 5)));
    expect(a).not.toBe(await fingerprint(bytes(1, 2, 3)));
    expect(a).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("matches a known SHA-256", async () => {
    expect(await fingerprint(new TextEncoder().encode("abc").buffer as ArrayBuffer)).toBe(
      "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("has a weaker fingerprint for where SHA-256 is missing: length and content both count", () => {
    const a = weakFingerprint(new Uint8Array([1, 2, 3]));
    expect(a).toBe(weakFingerprint(new Uint8Array([1, 2, 3])));
    expect(a).not.toBe(weakFingerprint(new Uint8Array([3, 2, 1])));
    expect(a).not.toBe(weakFingerprint(new Uint8Array([1, 2, 3, 0])));
    expect(a).toMatch(/^fnv:3:[0-9a-f]{8}$/);
    expect(weakFingerprint(new Uint8Array())).toBe("fnv:0:811c9dc5");
  });
});
