import "server-only";
import { randomUUID } from "node:crypto";
import { AVATAR_LIMITS, DomainError, sanitizeJpeg } from "@cellr/domain";
import type { RequestContext } from "@/server/context";
import {
  crossOffAvatarFiles,
  reserveAvatarFile,
  settleListedAvatars,
} from "@/server/privileged/account-content";
import { uploadProcessedImage } from "@/server/privileged/processed-images";
import { mapDbError } from "@/server/db/errors";

/** The private bucket made for profile photos: `{userId}/…`, written by the server for that user, read by them and the people
 * they share a household with (storage policies in 20261010000005_storage.sql). */
export const AVATAR_BUCKET = "user-avatars";

/** How long migration 0089 keeps a fresh upload reserved (avatar_file_reserve). The upload route may run for much less
 * (its maxDuration), so no upload lands after its reservation ran out. */
export const AVATAR_RESERVATION_MS = 10 * 60_000;

/**
 * The answer to a change of my profile's photo was lost (no answer, a gateway's error, a connection dropped): the
 * database may have committed it or not. `answer` is the error to give the person.
 */
export class AvatarAssignmentUnknown extends Error {
  constructor(readonly answer: Error) {
    super("avatar assignment outcome unknown");
    this.name = "AvatarAssignmentUnknown";
  }
}

/**
 * Whether an error answer to the profile update is a refusal that certainly left nothing committed, so the uploaded
 * file may go at once. Only refusals we know: the statement or the request was rejected before or while it ran, and
 * its transaction rolled back. A data, constraint or access error (classes 22, 23, 28, 42), a raised exception (P0),
 * a serialization failure or deadlock (40001, 40P01), a lock not available (55P03), a cancelled statement (57014), or
 * PostgREST refusing the request itself (PGRST1xx to PGRST3xx: the request, the schema cache, the token). Everything
 * else is unknown and keeps the reservation: a lost connection (08xxx), 40003 (completion unknown), a shutdown
 * (57P0x), lack of resources (53xxx), a system or internal error (58xxx, XX), PostgREST's own connection errors
 * (PGRST0xx), a code we have never seen, or an answer without status (status 0: none came).
 */
export function profileUpdateRefused(status: number, code: string | null | undefined): boolean {
  if (!(status > 0) || !code) return false;
  return (
    /^(22|23|28|42|P0)[0-9A-Z]{3}$/.test(code) ||
    ["40001", "40P01", "55P03", "57014"].includes(code) ||
    /^PGRST[123]\d\d$/.test(code)
  );
}

export interface AvatarRepository {
  /** The photo's path on someone's profile (RLS: yourself and your household's members; others read as null). */
  getPath(userId: string): Promise<string | null>;
  /** Points my profile at a photo (or none). False when the profile could not be written. Throws the database's own
   * refusal as it is (nothing was written), and AvatarAssignmentUnknown when the answer was lost. */
  setPath(userId: string, path: string | null): Promise<boolean>;
  upload(path: string, bytes: Uint8Array): Promise<void>;
  download(path: string): Promise<Uint8Array | null>;
  /** Removes files; answers the ones storage says it deleted. A file that is not there is no error and is not named:
   * storage answers 200 with only the rows it deleted. */
  remove(paths: string[]): Promise<string[]>;
  /**
   * Reserves a fresh photo of mine before it is stored (0089): listed for me until it is on my profile or removed and
   * crossed off, 10 minutes at most, so that my account's deletion waits for it. Throws CONFLICT while my deletion runs.
   * False when the database cannot do this yet (before 0089): the photo is then handled as before.
   */
  reserve(path: string): Promise<boolean>;
  /** Crosses off files of mine that are removed (0089). Never throws. */
  crossOff(paths: string[]): Promise<void>;
  /**
   * Since 0089 the database lists the photo that is gone whenever my profile's photo changes: this removes what is
   * listed for me and that my profile does not name, and crosses it off. False when the database cannot do this yet
   * (before 0089): the old file is then removed here. Never throws.
   */
  settleListed(): Promise<boolean>;
}

const refused = (reason: string) =>
  new DomainError(
    "UPLOAD_REJECTED",
    reason === "too-big"
      ? "That photo is too large. Try a smaller one."
      : "We couldn't use that photo. Try another one.",
  );

/**
 * A person's profile photo. The browser makes a small square JPEG (camera originals are never stored); the server
 * checks it is one (and not too big, nor tiny), strips its metadata, keeps it under a fresh name in the person's
 * own folder and points the profile at it. Replacing or removing it deletes the old file. Served only through
 * `/api/v1/avatars/{userId}`, as the viewer, so the storage policies decide who sees it.
 */
export function createAvatarService(repo: AvatarRepository, userId: string) {
  /** A fresh file of mine that did not go on my profile: removed, and its reservation crossed off only when storage
   * names that file as deleted. Storage answers a file that is not there without an error, and may still complete a
   * write after the request was dropped (a 502, a lost connection), so "nothing removed" proves nothing: the
   * reservation then stays, the last check of a deletion waits for it, and after its 10 minutes the next change of
   * photo or the deletion removes whatever landed. When the removal fails it stays listed too. Never throws. */
  const discard = async (path: string, reserved: boolean) => {
    let gone: string[];
    try {
      gone = await repo.remove([path]);
    } catch {
      return;
    }
    if (reserved && gone.includes(path)) await repo.crossOff([path]).catch(() => {});
  };

  /** After a change of photo: the photo that is gone, removed. Since 0089 it is listed by the database in the same
   * transaction, so a stop right here, or a second device replacing it at the same moment, leaves it listed for the
   * next change or my account's deletion; before 0089 it is removed here, as before. */
  const clearReplaced = async (before: string | null) => {
    if (await repo.settleListed().catch(() => true)) return;
    if (before) await repo.remove([before]).catch(() => {});
  };

  return {
    async set(bytes: Uint8Array): Promise<void> {
      const clean = sanitizeJpeg(bytes, AVATAR_LIMITS.bytes);
      if (!clean.ok) throw refused(clean.reason);
      const edge = Math.max(clean.width, clean.height);
      if (
        edge > AVATAR_LIMITS.maxEdge ||
        Math.min(clean.width, clean.height) < AVATAR_LIMITS.minEdge
      )
        throw refused("size");
      const before = await repo.getPath(userId);
      // A fresh name for every photo: its address changes with it, so no cache ever shows the old one.
      const path = `${userId}/${randomUUID()}.jpg`;
      // Listed before it is stored: my account's deletion cannot finish while this upload may still land (0089). While
      // the deletion runs this is refused, and nothing is stored.
      const reserved = await repo.reserve(path);
      try {
        await repo.upload(path, clean.bytes);
      } catch (error) {
        // not stored, or not known to be: the new file goes, and its reservation with it only when storage names it
        // deleted; otherwise it stays listed and goes later (see discard)
        await discard(path, reserved);
        throw error;
      }
      let assigned: boolean;
      try {
        assigned = await repo.setPath(userId, path);
      } catch (error) {
        // The answer was lost: my profile may name this photo now. Nothing is removed here. When the change was
        // committed it resolved the reservation in the same transaction and the photo is simply mine; when it was
        // not, the photo stays reserved, a deletion waits for it, and after its 10 minutes the next change of photo
        // or the deletion removes it. (Before 0089 nothing is reserved, and an unused file may stay behind: never a
        // profile that names a file that is gone.)
        if (error instanceof AvatarAssignmentUnknown) throw error.answer;
        // refused by the database (my account is being deleted, for one): nothing was written, the new file goes
        await discard(path, reserved);
        throw error;
      }
      if (!assigned) {
        await discard(path, reserved);
        throw new DomainError("NOT_FOUND");
      }
      await clearReplaced(before);
    },

    async remove(): Promise<void> {
      const before = await repo.getPath(userId);
      if (!before) return;
      // a lost answer: the photo may be off the profile or not; nothing is removed, and the person is told it failed
      const cleared = await repo.setPath(userId, null).catch((error: unknown) => {
        throw error instanceof AvatarAssignmentUnknown ? error.answer : error;
      });
      if (!cleared) throw new DomainError("NOT_FOUND");
      await clearReplaced(before);
    },

    /** Someone's photo, if the viewer may see it; anything else is "not found". */
    async file(ofUserId: string): Promise<Uint8Array> {
      const path = await repo.getPath(ofUserId);
      if (!path || !path.startsWith(`${ofUserId}/`)) throw new DomainError("NOT_FOUND");
      const bytes = await repo.download(path);
      if (!bytes) throw new DomainError("NOT_FOUND");
      return bytes;
    },

    /**
     * My photo, when my account is deleted, before migration 0089 (since then the database takes it off the profile and
     * lists its file: server/account/content.ts, removeAccountAvatar): the file my profile names (a replaced photo was
     * already removed when it was replaced).
     */
    async purge(): Promise<void> {
      const path = await repo.getPath(userId);
      if (path) await repo.remove([path]);
    },
  };
}

export type AvatarService = ReturnType<typeof createAvatarService>;

/** Profile rows, downloads and removal use the session. Only sanitized uploads use the service role. */
export function createAvatarRepository(ctx: RequestContext): AvatarRepository {
  const { db } = ctx;
  const files = db.storage.from(AVATAR_BUCKET);
  return {
    async getPath(userId) {
      const { data, error } = await db
        .from("profiles")
        .select("avatar_path")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data?.avatar_path ?? null;
    },

    async setPath(userId, path) {
      const { data, error, status } = await db
        .from("profiles")
        .update({ avatar_path: path })
        .eq("id", userId)
        .select("id")
        .maybeSingle()
        .then(
          (answer) => answer,
          (thrown: unknown) => {
            throw new AvatarAssignmentUnknown(
              thrown instanceof Error ? thrown : new Error("profile update failed"),
            );
          },
        );
      if (error) {
        // Only a known refusal means the update was certainly not committed (profileUpdateRefused). Anything else (no
        // answer; a gateway's 5xx; a lost connection, 08xxx; 40003, completion unknown; a shutdown) is unknown.
        if (profileUpdateRefused(status, error.code)) throw mapDbError(error);
        throw new AvatarAssignmentUnknown(mapDbError(error));
      }
      return data !== null;
    },

    upload: (path, bytes) => uploadProcessedImage(ctx, AVATAR_BUCKET, path, bytes),

    async download(path) {
      const { data, error } = await files.download(path);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },

    async remove(paths) {
      if (paths.length === 0) return [];
      const { data, error } = await files.remove(paths);
      if (error) throw new Error(`storage remove failed: ${error.message}`);
      // the objects storage deleted, by their full name in the bucket
      return (data ?? []).map((o) => o.name);
    },

    reserve: (path) => reserveAvatarFile(ctx.userId, path),
    crossOff: (paths) => crossOffAvatarFiles(ctx.userId, paths),
    settleListed: () => settleListedAvatars(ctx.userId),
  };
}
