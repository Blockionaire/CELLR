import "server-only";
import type { AccountAvatarStore, AccountContentStore } from "@/server/privileged/account-content";

/** Rows per database step, files per batch, files per storage call. */
export const STEP_LIMIT = 200;
export const FILE_BATCH = 500;
const REMOVE_CHUNK = 100;

/**
 * Takes a person's own content out of every household, for their account deletion, within a time budget: the files
 * the database listed first (removed from storage, then crossed off), then one more database step, until a step says
 * it is done and no file is listed. Every call can stop anywhere and the next one carries on: the database keeps what
 * is left and lists each freed file in the same transaction, so nothing is forgotten. "unfinished": the budget ran out
 * with work left (the account is certainly still there; trying again makes progress).
 */
export async function removeAccountContent(
  store: AccountContentStore,
  userId: string,
  options: { budgetMs: number; now?: () => number },
): Promise<"done" | "unfinished"> {
  const now = options.now ?? Date.now;
  const until = now() + options.budgetMs;
  for (;;) {
    if (now() >= until) return "unfinished";
    const paths = await store.takeFiles(userId, FILE_BATCH);
    if (paths.length > 0) {
      // chunk by chunk, each crossed off at once: the budget is looked at between chunks, so one pass never runs far
      // past it, and what was removed before it ran out is not removed again
      for (let i = 0; i < paths.length; i += REMOVE_CHUNK) {
        if (i > 0 && now() >= until) return "unfinished";
        const chunk = paths.slice(i, i + REMOVE_CHUNK);
        await store.removeFiles(chunk);
        await store.filesDone(userId, chunk);
      }
      continue;
    }
    const { done } = await store.step(userId, STEP_LIMIT);
    if (done) return "done";
  }
}

/**
 * The person's profile photo, for their account deletion: the database takes it off the profile and lists its file
 * (0089), then the files listed are removed and crossed off. `before0089`: the way it was done before that migration
 * (remove the file the profile names), while the database does not have the step yet or this deployment has no
 * service role.
 */
export async function removeAccountAvatar(
  store: AccountAvatarStore | null,
  userId: string,
  before0089: () => Promise<void>,
): Promise<void> {
  const paths = store ? await store.take(userId) : null;
  if (!store || paths === null) return before0089();
  for (let i = 0; i < paths.length; i += REMOVE_CHUNK) {
    const chunk = paths.slice(i, i + REMOVE_CHUNK);
    await store.remove(chunk);
    await store.done(userId, chunk);
  }
}
