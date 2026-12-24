import "server-only";
import { DomainError } from "@cellr/domain";
import { createServiceClient } from "./client";
import { isMissingStep, type DbError } from "./db-errors";

/**
 * Deleting a person's own content when their account is deleted, through the database's service-role functions
 * (migration 20270104000085_account_content_deletion.sql): by their verified user id, so also in households they left
 * or were removed from. The database decides what is theirs and lists each file it frees in the same transaction; this
 * removes those files from storage and crosses them off. The loop that drives it is server/account/content.ts.
 */
const BUCKET = "bottle-images";

export interface AccountContentStore {
  /** One bounded step of the database's work; `done` when nothing is left to do. */
  step(userId: string, limit: number): Promise<{ done: boolean }>;
  /** The next files the database listed for this deletion, at most `limit`. */
  takeFiles(userId: string, limit: number): Promise<string[]>;
  /** Removes files from storage; throws when storage refuses. A file that is already gone is no error. */
  removeFiles(paths: string[]): Promise<void>;
  /** Crosses off files that are removed. */
  filesDone(userId: string, paths: string[]): Promise<void>;
  /** The last check: nothing of theirs left (`ready`), and the households that would be left without an owner. */
  ready(userId: string): Promise<{ ready: boolean; stuck: string[] }>;
}

/** The functions are not there yet (the migration is still to be run): nothing was done, so certain. */
const notYet = () => new DomainError("ACCOUNT_NOT_DELETED", undefined, { retryable: true });

/** The store, with the service role; null when this deployment has none (it then cannot delete accounts at all). */
export function createAccountContentStore(): AccountContentStore | null {
  const db = createServiceClient();
  if (!db) return null;
  /** The answer of one call; a missing function is the certain refusal, any other error is thrown as it is. */
  const answer = <T>(
    fn: string,
    { data, error }: { data: T | null; error: DbError | null },
  ): T | null => {
    if (error) {
      if (isMissingStep(error, fn)) throw notYet();
      throw error;
    }
    return data;
  };
  return {
    async step(userId, limit) {
      const data = answer(
        "account_deletion_step",
        await db.rpc("account_deletion_step", { p_user: userId, p_limit: limit }),
      ) as { done?: unknown } | null;
      return { done: data?.done === true };
    },
    async takeFiles(userId, limit) {
      const data = answer(
        "account_files_take",
        await db.rpc("account_files_take", { p_user: userId, p_limit: limit }),
      );
      return Array.isArray(data) ? data.map(String) : [];
    },
    async removeFiles(paths) {
      if (paths.length === 0) return;
      const { error } = await db.storage.from(BUCKET).remove(paths);
      if (error) throw new Error(`storage remove failed: ${error.message}`);
    },
    async filesDone(userId, paths) {
      if (paths.length === 0) return;
      answer(
        "account_files_done",
        await db.rpc("account_files_done", { p_user: userId, p_paths: paths }),
      );
    },
    async ready(userId) {
      const data = answer(
        "account_deletion_ready",
        await db.rpc("account_deletion_ready", { p_user: userId }),
      ) as { ready?: unknown; stuck?: unknown } | null;
      return {
        ready: data?.ready === true,
        stuck: Array.isArray(data?.stuck) ? data.stuck.map(String) : [],
      };
    },
  };
}
