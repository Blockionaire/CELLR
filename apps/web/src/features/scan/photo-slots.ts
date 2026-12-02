/**
 * The three places of a bottle-photo contribution, and what keeps a contribution tidy before it is sent: every photo
 * has a role, the front comes first, and the same file is never in it twice. Pure: no DOM, no network.
 *
 * The app always sends front, then back, then the extra view, and never sends a contribution without a front, and it
 * sends each photo's role with it (`rolesOf` in features/cellar/bottle-photo.tsx). The server stores that role
 * (`bottle_photo_images.role`, migration 20261211000061) next to the position it always kept (1 to 3, in the order
 * the photos arrive), and refuses roles that do not add up. So a front and an extra view without a back are told
 * apart on the server too. Against a database without that migration only the order is kept, as before: position 1
 * is the front, and position 2 is the back or, when the back was skipped, the extra view.
 *
 * The fingerprint here is taken of the file as it was chosen and never leaves the device. The server takes its own,
 * of the cleaned bytes it stores (docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md, "The same photo twice").
 */

export const PHOTO_ROLES = ["front", "back", "extra"] as const;
export type PhotoRole = (typeof PHOTO_ROLES)[number];

/** What a chosen photo carries for this: its role, and a fingerprint of its bytes. Both may be missing on old data. */
export interface Slotted {
  role?: PhotoRole;
  hash?: string;
}

/**
 * Every photo with a role: the one it has, or (a photo chosen before roles existed, or a second photo claiming a
 * role already taken) the first role still free. More photos than roles: the surplus is left out.
 *
 * A photo that already has its role comes back as the SAME object, not a copy: whoever holds the photos tells kept
 * from dropped by identity (and releases the previews of the dropped ones).
 */
export function withRoles<T extends Slotted>(photos: readonly T[]): (T & { role: PhotoRole })[] {
  const taken = new Set<PhotoRole>();
  const placed: (T & { role: PhotoRole })[] = [];
  const waiting: T[] = [];
  for (const photo of photos) {
    if (photo.role && !taken.has(photo.role)) {
      taken.add(photo.role);
      placed.push(photo as T & { role: PhotoRole });
    } else waiting.push(photo);
  }
  for (const photo of waiting) {
    const free = PHOTO_ROLES.find((r) => !taken.has(r));
    if (!free) break;
    taken.add(free);
    placed.push({ ...photo, role: free });
  }
  return placed.sort((a, b) => PHOTO_ROLES.indexOf(a.role) - PHOTO_ROLES.indexOf(b.role));
}

/** The photos in the order they are sent: front, back, extra. */
export const inRoleOrder = <T extends Slotted>(photos: readonly T[]) => withRoles(photos);

/** The photo in each place, or null. */
export function bySlot<T extends Slotted>(
  photos: readonly T[],
): Record<PhotoRole, (T & { role: PhotoRole }) | null> {
  const slots: Record<PhotoRole, (T & { role: PhotoRole }) | null> = {
    front: null,
    back: null,
    extra: null,
  };
  for (const photo of withRoles(photos)) slots[photo.role] = photo;
  return slots;
}

/** Whether a place can take a photo now: the front always, the others once there is a front. */
export function canFill(photos: readonly Slotted[], role: PhotoRole): boolean {
  const slots = bySlot(photos);
  if (slots[role]) return false;
  return role === "front" || slots.front !== null;
}

/** The place the next photo goes to when the person chose none: the first one free, front first. Null: all taken. */
export function nextRole(photos: readonly Slotted[]): PhotoRole | null {
  return PHOTO_ROLES.find((r) => canFill(photos, r)) ?? null;
}

/**
 * A photo put in a place. Refused (null) when that place is taken, or is not the front while the front is empty.
 * The result is in sending order.
 */
export function place<T extends Slotted>(
  photos: readonly T[],
  photo: T,
  role: PhotoRole,
): (T & { role: PhotoRole })[] | null {
  if (!canFill(photos, role)) return null;
  return withRoles([...withRoles(photos), { ...photo, role }]);
}

/** A contribution can be sent (or kept for sending) with 1 to 3 photos of which one is the front. */
export function sendable(photos: readonly Slotted[]): boolean {
  const placed = withRoles(photos);
  return (
    placed.length >= 1 &&
    photos.length <= PHOTO_ROLES.length &&
    placed.some((p) => p.role === "front")
  );
}

/** The place that already holds a photo with these exact bytes, if any. */
export function duplicateOf(photos: readonly Slotted[], hash: string): PhotoRole | null {
  return withRoles(photos).find((p) => p.hash !== undefined && p.hash === hash)?.role ?? null;
}

/** FNV-1a over the bytes, with the length: only where SHA-256 is not available (see `fingerprint`). */
export function weakFingerprint(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return `fnv:${bytes.length}:${(h >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * A fingerprint of a file's exact bytes: SHA-256 where the browser offers it (every secure page), otherwise a
 * weaker one that still tells two different photos apart in practice. It never leaves the device.
 *
 * It recognises the SAME FILE chosen twice. It does not recognise two photos of the same bottle, nor the same photo
 * saved again by another app (re-encoding changes the bytes): those are different files.
 */
export async function fingerprint(bytes: ArrayBuffer): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
      return `sha256:${[...digest].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    } catch {
      // fall through to the weak one
    }
  }
  return weakFingerprint(new Uint8Array(bytes));
}
