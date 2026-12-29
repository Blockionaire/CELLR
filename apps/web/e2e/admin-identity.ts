// The mock mailbox keeps exactly one outstanding code per address. Give each
// parallel Playwright slot its own account, including when a worker is replaced.
// The local servers start before workers do. Reserve only synthetic IDs up to
// parseAdminAllowlist's limit. Only workers using ensureAdmin create a user.
export const ADMIN_IDS = Array.from(
  { length: 50 },
  (_, slot) => `00000000-0000-4000-8000-00000000ad${String(slot + 1).padStart(2, "0")}`,
);

export function adminForSlot(slot: number) {
  const id = ADMIN_IDS[slot];
  if (!id) throw new Error(`No test admin for Playwright parallel slot ${slot}`);
  // Slot zero also works with an existing local stack seeded by the original fixture.
  return {
    id,
    email: slot === 0 ? "feedback-admin@cellr.invalid" : `feedback-admin-${slot}@cellr.invalid`,
  };
}
