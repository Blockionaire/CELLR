import "server-only";
import type { RequestContext } from "@/server/context";
import { mapDbError } from "@/server/db/errors";
import { allRows } from "@/server/db/paging";
import { BUCKET } from "@/server/images/repository";

/**
 * What a person added to a household they share, and that is theirs rather than the household's: the label photos
 * they took (with every file made from them: the thumbnail and the cut-out texture) and the free text they wrote on
 * bottles and wishes they added. The bottles, wishes, places and wines themselves stay: they are the household's
 * inventory, and keep no name once the account is gone.
 */
export interface OwnContentRepository {
  /** My label photos in this household, each with every file it has. */
  myImages(householdId: string): Promise<Array<{ id: string; paths: string[] }>>;
  /** Bottles that wear one of these photos (front or back) go back to wearing none: the normal fallback. */
  unlinkImages(householdId: string, ids: string[]): Promise<void>;
  /** Takes files out of storage; throws when storage refuses. A file that is already gone is no error. */
  removeFiles(paths: string[]): Promise<void>;
  deleteImages(householdId: string, ids: string[]): Promise<void>;
  /** Empties the notes on the bottles I added, and on the wishes I added. */
  clearNotes(householdId: string): Promise<void>;
}

const CHUNK = 100;
const chunks = <T>(items: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
};

/**
 * Before leaving a shared household because the account is deleted: removes what is mine from it (see above).
 * Safe to run again after any failure. The bottles let go of my photos first, so nothing ever shows a photo whose
 * file is gone; the files go next, and only then the photo rows, so a photo whose files could not be removed is
 * still found on the next try (storage refusing stops the deletion, as for a household that goes, before the
 * sign-in is deleted). Leaving or being removed without deleting the account does none of this.
 */
export async function removeOwnContent(
  repo: OwnContentRepository,
  householdId: string,
): Promise<void> {
  const images = await repo.myImages(householdId);
  const ids = images.map((i) => i.id);
  for (const part of chunks(ids)) await repo.unlinkImages(householdId, part);
  for (const part of chunks(images.flatMap((i) => i.paths))) await repo.removeFiles(part);
  for (const part of chunks(ids)) await repo.deleteImages(householdId, part);
  await repo.clearNotes(householdId);
}

/** As the person, under row-level security: what a member may change in their household, and nothing more. */
export function createOwnContentRepository(ctx: RequestContext): OwnContentRepository {
  const { db, userId } = ctx;
  return {
    async myImages(householdId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("bottle_images")
          .select("id, original_path, web_path, texture_path")
          .eq("household_id", householdId)
          .eq("created_by", userId)
          .order("id")
          .range(from, to),
      );
      if (error) throw mapDbError(error);
      return data.map((r) => ({
        id: r.id,
        paths: [r.original_path, r.web_path, r.texture_path].filter((p) => p !== null),
      }));
    },

    async unlinkImages(householdId, ids) {
      const front = await db
        .from("bottles")
        .update({ front_image_id: null })
        .eq("household_id", householdId)
        .in("front_image_id", ids);
      if (front.error) throw mapDbError(front.error);
      const back = await db
        .from("bottles")
        .update({ back_image_id: null })
        .eq("household_id", householdId)
        .in("back_image_id", ids);
      if (back.error) throw mapDbError(back.error);
    },

    async removeFiles(paths) {
      if (paths.length === 0) return;
      const { error } = await db.storage.from(BUCKET).remove(paths);
      if (error) throw new Error(`storage remove failed: ${error.message}`);
    },

    async deleteImages(householdId, ids) {
      const { error } = await db
        .from("bottle_images")
        .delete()
        .eq("household_id", householdId)
        .eq("created_by", userId)
        .in("id", ids);
      if (error) throw mapDbError(error);
    },

    async clearNotes(householdId) {
      const bottles = await db
        .from("bottles")
        .update({ notes: null })
        .eq("household_id", householdId)
        .eq("added_by", userId)
        .not("notes", "is", null);
      if (bottles.error) throw mapDbError(bottles.error);
      const wishes = await db
        .from("wishlist_items")
        .update({ note: null })
        .eq("household_id", householdId)
        .eq("added_by", userId)
        .not("note", "is", null);
      if (wishes.error) throw mapDbError(wishes.error);
    },
  };
}
