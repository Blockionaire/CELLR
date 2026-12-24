import type { PersonCard } from "@cellr/domain";

/** What friends are waiting on, or have sent, for Home: shared with the iPhone app (packages/domain/src/friends.ts). */
export { buildFriendActivity, type FriendActivity, type FriendActivityItem } from "@cellr/domain";

/** The name to show for a person: what they call themselves, else their @handle, else null (say "someone"). */
export const personName = (p: PersonCard): string | null =>
  p.displayName?.trim() || (p.handle ? `@${p.handle}` : null);
