import "server-only";
import { DomainError } from "@cellr/domain";
import { createServiceClient } from "./client";
import { mapDbError } from "@/server/db/errors";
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

const AVATAR_BUCKET = "user-avatars";

/**
 * The person's profile photo, for their account deletion (migration 20270108000089_account_avatar_and_wish_merge.sql):
 * the database takes the photo off the profile and lists its file, waiting for a new photo being put on it from another
 * device (from then on a new one is refused while the deletion runs). This removes the listed files and crosses them
 * off; the last check counts every file still listed.
 */
export interface AccountAvatarStore {
  /** Every profile-photo file listed for this person, the photo taken off their profile first; null when the
   * database does not have this step yet (0089 not applied). */
  take(userId: string): Promise<string[] | null>;
  /** Removes files from storage; throws when storage refuses. A file that is already gone is no error. */
  remove(paths: string[]): Promise<void>;
  /** Crosses off files that are removed. */
  done(userId: string, paths: string[]): Promise<void>;
}

/** The store, with the service role; null when this deployment has none. */
export function createAccountAvatarStore(): AccountAvatarStore | null {
  const db = createServiceClient();
  if (!db) return null;
  return {
    async take(userId) {
      const { data, error } = await db.rpc("account_avatar_take", { p_user: userId });
      if (error) {
        if (isMissingStep(error, "account_avatar_take")) return null;
        throw error;
      }
      return Array.isArray(data) ? data.map(String) : [];
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await db.storage.from(AVATAR_BUCKET).remove(paths);
      if (error) throw new Error(`storage remove failed: ${error.message}`);
    },
    async done(userId, paths) {
      if (paths.length === 0) return;
      const { error } = await db.rpc("account_avatar_done", { p_user: userId, p_paths: paths });
      if (error) throw error;
    },
  };
}

const AVATAR_REMOVE_CHUNK = 100;

/**
 * After a change of profile photo (0089): the database listed the photo that is gone when the profile changed, so this
 * removes every file listed for the person that their profile does not name, and crosses them off. That is the photo
 * just replaced or taken off, and also what an older server or a failed removal left listed; a file that is already
 * gone counts as removed. False when this cannot be done here (0089 not applied, or no service role): the caller then
 * removes the old file itself, as before. Never throws: what is not removed stays listed, for the next change of photo
 * or for the account's deletion.
 */
export async function settleListedAvatars(userId: string): Promise<boolean> {
  const db = createServiceClient();
  if (!db) return false;
  try {
    const { data, error } = await db.rpc("avatar_files_listed", { p_user: userId });
    if (error) return !isMissingStep(error, "avatar_files_listed");
    const paths = Array.isArray(data) ? data.map(String) : [];
    for (let i = 0; i < paths.length; i += AVATAR_REMOVE_CHUNK) {
      const chunk = paths.slice(i, i + AVATAR_REMOVE_CHUNK);
      if ((await db.storage.from(AVATAR_BUCKET).remove(chunk)).error) return true;
      if ((await db.rpc("account_avatar_done", { p_user: userId, p_paths: chunk })).error)
        return true;
    }
  } catch {
    // left listed
  }
  return true;
}

/**
 * Reserves a fresh profile photo of this person's before it is stored (0089): its path is listed for them until it goes
 * on their profile or is removed and crossed off, for 10 minutes at most, so that their account deletion waits for an
 * upload under way. Refused while their deletion runs (CONFLICT, from mapDbError). False when this cannot be done
 * here (0089 not applied, or no service role): the caller then uploads as before.
 */
export async function reserveAvatarFile(userId: string, path: string): Promise<boolean> {
  const db = createServiceClient();
  if (!db) return false;
  const { error } = await db.rpc("avatar_file_reserve", { p_user: userId, p_path: path });
  if (!error) return true;
  if (isMissingStep(error, "avatar_file_reserve")) return false;
  throw mapDbError(error);
}

/** Crosses off profile-photo files of this person's that are removed (0089). Never throws: what is not crossed off
 * stays listed, for the next change of photo or the account's deletion. */
export async function crossOffAvatarFiles(userId: string, paths: string[]): Promise<void> {
  const db = createServiceClient();
  if (!db || paths.length === 0) return;
  await db.rpc("account_avatar_done", { p_user: userId, p_paths: paths }).then(
    () => undefined,
    () => undefined,
  );
}
