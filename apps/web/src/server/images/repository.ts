import "server-only";
import { type ImageSide } from "@cellr/domain";
import type { RequestContext } from "@/server/context";
import { readHouseholdPhotoUse } from "@/server/privileged/photo-storage";
import { uploadProcessedImage } from "@/server/privileged/processed-images";
import { recordImageMeasurements } from "@/server/privileged/server-calls";
import type { Database } from "@/server/db/database.types";
import { mapDbError } from "@/server/db/errors";
import { allRows } from "@/server/db/paging";
import type { ImageRepository, ImageRow } from "./types";

export const BUCKET = "bottle-images";
const COLUMNS =
  "id, household_id, side, original_path, web_path, texture_path, width, height, blur_color";

export const toImage = (r: {
  id: string;
  household_id: string;
  side: string;
  original_path: string;
  web_path: string | null;
  texture_path: string | null;
  width: number | null;
  height: number | null;
  blur_color: string | null;
}): ImageRow => ({
  id: r.id,
  householdId: r.household_id,
  side: r.side as ImageSide,
  photoPath: r.original_path,
  thumbPath: r.web_path,
  texturePath: r.texture_path,
  width: r.width,
  height: r.height,
  blurColor: r.blur_color,
  texture: r.texture_path !== null,
});

/** Reads, metadata and removal use the session. Sanitized uploads and scan measurements use the service role. */
export function createImageRepository(ctx: RequestContext): ImageRepository {
  const { db } = ctx;
  const files = db.storage.from(BUCKET);
  return {
    upload: (path, bytes) => uploadProcessedImage(ctx, BUCKET, path, bytes),

    async download(path) {
      const { data, error } = await files.download(path);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },

    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await files.remove(paths);
      if (error) throw new Error(`storage remove failed: ${error.message}`);
    },

    async insertImage(row) {
      // The photo row as the person (row-level security: a household of theirs). What the server measured about the
      // scan is written by the server itself, on that same row (0078): people cannot set it.
      const { data, error } = await db
        .from("bottle_images")
        .insert({
          household_id: row.householdId,
          side: row.side,
          original_path: row.photoPath,
          web_path: row.thumbPath,
          width: row.width,
          height: row.height,
          blur_color: row.blurColor,
        })
        .select(COLUMNS)
        .single();
      if (error || !data) throw mapDbError(error!);
      const measured: Database["public"]["Tables"]["bottle_images"]["Update"] = {
        ...(row.fingerprint ? { fingerprint: row.fingerprint } : {}),
        ...(row.cacheResult ? { cache_result: row.cacheResult } : {}),
        ...(row.text
          ? {
              ...(row.text.result ? { text_result: row.text.result } : {}),
              ...(row.text.result === "hit" && row.text.wineId
                ? { text_wine_id: row.text.wineId, text_year: row.text.year ?? null }
                : {}),
              ...(row.text.result === "record_hit" && row.text.recordId
                ? { text_record_id: row.text.recordId, text_year: row.text.year ?? null }
                : {}),
              ...(row.text.ocrMs != null ? { ocr_ms: row.text.ocrMs } : {}),
              ...(row.text.lookupMs != null ? { lookup_ms: row.text.lookupMs } : {}),
            }
          : {}),
      };
      await recordImageMeasurements(ctx.userId, row.householdId, data.id, measured);
      return toImage(data);
    },

    async setTexturePath(id, path) {
      const { data, error } = await db
        .from("bottle_images")
        .update({ texture_path: path })
        .eq("id", id)
        .select("id");
      if (error) throw mapDbError(error);
      return (data?.length ?? 0) > 0;
    },

    async listPaths(householdId) {
      const { data, error } = await allRows((from, to) =>
        db
          .from("bottle_images")
          .select("original_path, web_path, texture_path")
          .eq("household_id", householdId)
          .order("id")
          .range(from, to),
      );
      if (error) throw mapDbError(error);
      return data.flatMap((r) =>
        [r.original_path, r.web_path, r.texture_path].filter((p) => p !== null),
      );
    },

    photoUse: (householdId, signal) => readHouseholdPhotoUse(householdId, signal),

    async fileSize(path) {
      const slash = path.lastIndexOf("/");
      const name = path.slice(slash + 1);
      const { data, error } = await files.list(path.slice(0, slash), { search: name, limit: 10 });
      if (error || !data) return null;
      const size: unknown = data.find((f) => f.name === name)?.metadata?.size;
      return typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : null;
    },

    async getImage(id) {
      const { data, error } = await db
        .from("bottle_images")
        .select(COLUMNS)
        .eq("id", id)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data ? toImage(data) : null;
    },
  };
}
