import "server-only";
import { DomainError } from "@cellr/domain";
import type { RequestContext } from "@/server/context";
import { mapDbError } from "@/server/db/errors";
import { createServiceClient } from "./client";

const id = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const photo = new RegExp("^(" + id + ")/" + id + "/(?:photo|thumb|texture-" + id + ")\\.jpg$");
const avatar = new RegExp("^(" + id + ")/" + id + "\\.jpg$");

/** Only fresh JPEGs produced by the image and avatar services. Texture paths
 * include a folder from an existing image, so check the entire path again. */
export async function uploadProcessedImage(
  ctx: RequestContext,
  bucket: "bottle-images" | "user-avatars",
  path: string,
  bytes: Uint8Array,
) {
  if (bucket === "user-avatars") {
    if (avatar.exec(path)?.[1] !== ctx.userId) throw new DomainError("FORBIDDEN");
  } else {
    const household = photo.exec(path)?.[1];
    if (!household) throw new DomainError("FORBIDDEN");
    const { data, error } = await ctx.db
      .from("household_members")
      .select("user_id")
      .eq("household_id", household)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (error) throw mapDbError(error);
    if (!data) throw new DomainError("FORBIDDEN");
  }
  const db = createServiceClient();
  if (!db) throw new DomainError("INTERNAL");
  const { error } = await db.storage.from(bucket).upload(path, bytes, {
    contentType: "image/jpeg",
    upsert: false,
  });
  if (!error) return;
  const status = Number(error.statusCode ?? error.status);
  if (status === 403 || status === 401)
    throw new DomainError("FORBIDDEN", undefined, { cause: error });
  if (status === 409) throw new DomainError("CONFLICT");
  throw new DomainError("INTERNAL", undefined, { cause: error, retryable: true });
}
