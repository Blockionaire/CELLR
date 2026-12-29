import "server-only";
import { randomUUID } from "node:crypto";
import {
  BottlePhotoDetailSchema,
  BottlePhotoListSchema,
  BottlePhotoQueueSchema,
  WineVisualRowSchema,
  WineVisualSchema,
  type BottleArtType,
  type BottlePhotoDetail,
  type BottlePhotoList,
  type BottlePhotoQueue,
  type PhotoStage,
  type BottlePhotoStatus,
  type WineVisual,
  type WineVisualFilter,
  type WineVisualRow,
  type WineVisualScope,
} from "@cellr/domain";
import { assertAdmin, type AdminSession } from "@/server/admin/access";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";
import { MissingDependencyError, isMissingStep, missingDependency } from "./db-errors";

/**
 * The bottle library's privileged side. The raw photos people send live in a bucket no signed-in person can touch,
 * so storing, reading and removing them is the service role's job: for the sender (after the server's own checks,
 * always under the sender's own folder) and for the admin (every admin function takes the session only verifyAdmin
 * issues and checks it again). The pictures go to their own private bucket (bottle-art), written only from here; a
 * signed-in person can read one there only while the database says it is the published picture of a wine they can see.
 * "missing" = the database step (20261105000028_bottle_library.sql) is not taken yet; null = no service role.
 */
const PHOTOS = "bottle-submissions";
const ART = "bottle-art";

type Result<T> = Promise<T | "missing" | null>;

type Rpc = (
  f: string,
  a: Record<string, unknown>,
) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;

async function rpc<T>(
  fn: string,
  args: Record<string, unknown>,
  parse: (d: unknown) => T,
): Result<T> {
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await (db.rpc as unknown as Rpc)(fn, args);
  if (error) {
    // the function itself is not there: its migration is still to be run
    if (isMissingStep(error, fn)) return "missing";
    // it is there, but something it uses is not (another migration's object): say which, never "run this migration"
    const object = missingDependency(error, fn);
    if (object) {
      logError("db_dependency_missing", error, { fn, object, code: error.code ?? null });
      throw new MissingDependencyError(fn, object, error.code ?? "");
    }
    throw error;
  }
  return parse(data);
}

// ---- For the person sending a photo ----------------------------------------------------------------------------

/** Keeps a checked photo under the sender's own folder; its path, or null when this deployment cannot. */
export async function storeBottlePhoto(userId: string, bytes: Uint8Array): Promise<string | null> {
  const db = createServiceClient();
  if (!db) return null;
  const path = `${userId}/${randomUUID()}.jpg`;
  const { error } = await db.storage
    .from(PHOTOS)
    .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (error) {
    logError("bottle_photo_store_failed", error);
    return null;
  }
  return path;
}

/** Removes photo files (a failed send, or the sender's account going). Only ever paths under that person's folder. */
export async function removeBottlePhotos(userId: string, paths: string[]): Promise<void> {
  const own = paths.filter((p) => p.startsWith(`${userId}/`));
  if (own.length === 0) return;
  const db = createServiceClient();
  if (!db) return;
  const { error } = await db.storage.from(PHOTOS).remove(own);
  if (error) throw new Error(`bottle photo remove failed: ${error.message}`);
}

/** The part of the storage API the folder sweep uses (so it can be tested with a stand-in). */
export interface PhotoFolderStore {
  list(
    path: string,
    options: { limit: number; offset: number },
  ): Promise<{
    data: { name: string; id: string | null }[] | null;
    error: { message: string } | null;
  }>;
  remove(paths: string[]): Promise<{ error: { message: string } | null }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SWEEP_PAGE = 100;
/** A person can send 20 contributions of 3 photos a day; this is far past any real folder, and it ends the loop. */
const SWEEP_ROUNDS = 200;

/**
 * Removes every file directly in one person's own folder of the raw-photo bucket: `<userId>/`, exactly where
 * `storeBottlePhoto` puts them (`<userId>/<uuid>.jpg`, never deeper). This also takes files no row names: ones
 * stored just before a request died, which `bottle_photo_paths_of` cannot know about.
 *
 * It can only ever touch that one folder: the id must be a UUID (an empty or odd id would list the bucket's root, so
 * nothing is done for one), the listing is of that folder alone, and each path removed is built here from the id and
 * a plain file name. Folders inside it (there should be none) are left alone.
 *
 * Best effort: a listing or removal that fails is logged and the sweep stops; it never throws. Each round lists the
 * first page again, since the files of the last round are gone. Returns how many files were removed.
 */
export async function sweepPhotoFolder(store: PhotoFolderStore, userId: string): Promise<number> {
  if (!UUID.test(userId)) return 0;
  let removed = 0;
  for (let round = 0; round < SWEEP_ROUNDS; round++) {
    const { data, error } = await store.list(userId, { limit: SWEEP_PAGE, offset: 0 });
    if (error) {
      logError("bottle_photo_sweep_list_failed", error);
      return removed;
    }
    const paths = (data ?? [])
      .filter((f) => f.id !== null && f.name !== "" && !f.name.includes("/") && f.name !== "..")
      .map((f) => `${userId}/${f.name}`);
    if (paths.length === 0) return removed;
    const gone = await store.remove(paths);
    if (gone.error) {
      logError("bottle_photo_sweep_remove_failed", gone.error);
      return removed;
    }
    removed += paths.length;
  }
  return removed;
}

/**
 * Before an account is deleted: every photo file that person sent (the rows go with the account). First the files
 * the rows name, as before; then whatever is still in the person's own folder (files without a row).
 */
export async function purgeBottlePhotos(userId: string): Promise<void> {
  const paths = await rpc("bottle_photo_paths_of", { p_user: userId }, (d) =>
    Array.isArray(d) ? d.map(String) : [],
  );
  if (Array.isArray(paths)) await removeBottlePhotos(userId, paths);
  const db = createServiceClient();
  if (!db) return;
  try {
    await sweepPhotoFolder(db.storage.from(PHOTOS), userId);
  } catch (error) {
    // an extra on top of the removal above: it never stops an account from being deleted
    logError("bottle_photo_sweep_failed", error);
  }
}

// ---- For the admin -----------------------------------------------------------------------------------------------

export function readBottlePhotos(
  session: AdminSession,
  status: BottlePhotoStatus | "all",
  limit: number,
  offset: number,
): Result<BottlePhotoList> {
  assertAdmin(session);
  return rpc("admin_bottle_photos", { p_status: status, p_limit: limit, p_offset: offset }, (d) =>
    BottlePhotoListSchema.parse(d),
  );
}

/** The photos with their workflow stage (Sprint U, 20261111000034): by review status or by stage, searched, paged. */
export function readBottlePhotoQueue(
  session: AdminSession,
  filter: {
    status: BottlePhotoStatus | "all" | null;
    stage: PhotoStage | "all" | null;
    query: string;
  },
  limit: number,
  offset: number,
): Result<BottlePhotoQueue> {
  assertAdmin(session);
  return rpc(
    "admin_bottle_photo_queue",
    {
      p_status: filter.status,
      p_stage: filter.stage,
      p_query: filter.query,
      p_limit: limit,
      p_offset: offset,
    },
    (d) => BottlePhotoQueueSchema.parse(d),
  );
}

export function readBottlePhoto(
  session: AdminSession,
  id: string,
): Result<BottlePhotoDetail | "none"> {
  assertAdmin(session);
  return rpc("admin_bottle_photo", { p_id: id }, (d) =>
    d === null ? "none" : BottlePhotoDetailSchema.parse(d),
  );
}

export function reviewBottlePhoto(
  session: AdminSession,
  id: string,
  review: { status: BottlePhotoStatus; canonicalWineId: string | null; note: string },
): Result<boolean> {
  assertAdmin(session);
  return rpc(
    "admin_review_bottle_photo",
    {
      p_id: id,
      p_status: review.status,
      p_canonical: review.canonicalWineId,
      p_note: review.note,
      p_actor: session.userId,
    },
    (d) => d === true,
  );
}

/** One photo of a contribution (1 to 3), for the admin's eyes only. */
export async function readBottlePhotoFile(
  session: AdminSession,
  id: string,
  position = 1,
): Promise<Uint8Array | null> {
  assertAdmin(session);
  const path = await rpc("admin_bottle_photo_path", { p_id: id, p_position: position }, (d) =>
    typeof d === "string" ? d : null,
  );
  if (!path || path === "missing") return null;
  const db = createServiceClient();
  if (!db) return null;
  const { data, error } = await db.storage.from(PHOTOS).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

export function readWineVisuals(
  session: AdminSession,
  scope: WineVisualScope,
  filter: WineVisualFilter,
  query: string,
  limit = 100,
): Result<WineVisualRow[]> {
  assertAdmin(session);
  return rpc(
    "admin_wine_visuals",
    { p_scope: scope, p_filter: filter, p_query: query, p_limit: limit },
    (d) => WineVisualRowSchema.array().parse(d),
  );
}

export function readWineVisual(session: AdminSession, wineId: string): Result<WineVisual | "none"> {
  assertAdmin(session);
  return rpc("admin_wine_visual", { p_wine: wineId }, (d) =>
    d === null ? "none" : WineVisualSchema.parse(d),
  );
}

/**
 * Stores a checked picture for a wine (a catalogue one or a household's own) as a draft. Its id; "gone" when the wine
 * is not there (the file is removed again); null/"missing" as usual.
 */
export async function addBottleArt(
  session: AdminSession,
  wineId: string,
  picture: { bytes: Uint8Array; type: BottleArtType; width: number; height: number },
  note: string,
  /** Its small version; without one the picture itself is served everywhere. */
  small: Uint8Array | null = null,
): Promise<string | "gone" | "missing" | null> {
  assertAdmin(session);
  const db = createServiceClient();
  if (!db) return null;
  const path = `${wineId}/${randomUUID()}.${picture.type === "image/png" ? "png" : "jpg"}`;
  const { error } = await db.storage
    .from(ART)
    .upload(path, picture.bytes, { contentType: picture.type, upsert: false });
  if (error) throw new Error(`bottle art upload failed: ${error.message}`);
  try {
    const id = await rpc(
      "admin_add_bottle_art",
      {
        p_wine: wineId,
        p_path: path,
        p_type: picture.type,
        p_width: picture.width,
        p_height: picture.height,
        p_note: note,
        p_actor: session.userId,
      },
      (d) => (typeof d === "string" ? d : null),
    );
    if (typeof id === "string" && id !== "missing") {
      if (small) await keepSmallArt(db, { id, wineId }, small);
      return id;
    }
    await db.storage.from(ART).remove([path]);
    return id === "missing" ? "missing" : "gone";
  } catch (e) {
    await db.storage
      .from(ART)
      .remove([path])
      .catch(() => {});
    throw e;
  }
}

/**
 * Stores a picture's small version and records it, once: "failed" when it could not be, "not-needed" when another admin
 * was first or the picture is gone by now. It never throws, and leaves the picture itself as it is.
 *
 * The file has one name, after the picture's id (the database allows no other): one that was stored and never recorded
 * is written over by the next try, and two admins at once write the same file. So it is only removed when its picture
 * is gone, never because recording it failed: then it may be in use.
 */
async function keepSmallArt(
  db: NonNullable<ReturnType<typeof createServiceClient>>,
  art: { id: string; wineId: string },
  bytes: Uint8Array,
): Promise<"kept" | "not-needed" | "failed"> {
  const path = `${art.wineId}/${art.id}-small.webp`;
  try {
    const { error } = await db.storage
      .from(ART)
      .upload(path, bytes, { contentType: "image/webp", upsert: true });
    if (error) throw new Error(`small bottle art upload failed: ${error.message}`);
    const { data, error: refused } = await db
      .from("wine_bottle_art")
      .update({ small_path: path })
      .eq("id", art.id)
      .is("small_path", null)
      .select("id");
    if (refused) throw refused;
    if (data.length > 0) return "kept";
    const { data: there, error: unread } = await db
      .from("wine_bottle_art")
      .select("id")
      .eq("id", art.id)
      .maybeSingle();
    if (unread) throw unread;
    if (!there) await db.storage.from(ART).remove([path]);
    return "not-needed";
  } catch (error) {
    logError("bottle_art_small_not_kept", error);
    return "failed";
  }
}

export interface SmallArtRun {
  made: number;
  failed: number;
  /** How many still have none after the last one looked at. */
  left: number;
  /** Where the next run goes on; null when it was the end of the list. */
  next: string | null;
}

/**
 * Makes the small version of pictures that have none, a few at a time and one after another, until `deadline`. It only
 * adds files. One that cannot be made is counted and passed by: `next` goes on after it. One that another admin made in
 * the meantime counts for neither.
 */
export async function makeMissingSmallArt(
  session: AdminSession,
  make: (picture: Uint8Array) => Promise<Uint8Array | null>,
  { after, limit = 20, deadline }: { after: string | null; limit?: number; deadline: number },
): Promise<SmallArtRun | "missing" | null> {
  assertAdmin(session);
  const db = createServiceClient();
  if (!db) return null;
  let query = db
    .from("wine_bottle_art")
    .select("id, wine_id, path", { count: "exact" })
    .is("small_path", null)
    .order("id")
    .limit(limit);
  if (after) query = query.gt("id", after);
  const { data, count, error } = await query;
  // 42703: the column is not there yet (20270118000099)
  if (error?.code === "42703" || (error && isMissingStep(error))) return "missing";
  if (error) throw error;
  const run: SmallArtRun = { made: 0, failed: 0, left: count ?? data.length, next: null };
  for (const art of data) {
    if (Date.now() >= deadline) break;
    const file = await db.storage.from(ART).download(art.path);
    const small = file.data ? await make(new Uint8Array(await file.data.arrayBuffer())) : null;
    const kept = small
      ? await keepSmallArt(db, { id: art.id, wineId: art.wine_id }, small)
      : "failed";
    if (kept === "kept") run.made += 1;
    if (kept === "failed") run.failed += 1;
    run.left -= 1;
    run.next = art.id;
  }
  if (run.left <= 0) run.next = null;
  else run.next ??= after;
  return run;
}

/**
 * Publishes a picture as its wine's default. "bad-source" when a ticked photo is not of this wine (nothing changed).
 */
export async function publishBottleArt(
  session: AdminSession,
  artId: string,
  sources: string[],
): Promise<boolean | "bad-source" | "missing" | null> {
  assertAdmin(session);
  try {
    return await rpc(
      "admin_publish_bottle_art",
      { p_art: artId, p_sources: sources, p_actor: session.userId },
      (d) => d === true,
    );
  } catch (e) {
    if ((e as { message?: string }).message === "bad_source") return "bad-source";
    throw e;
  }
}

export function unpublishBottleArt(session: AdminSession, artId: string): Result<boolean> {
  assertAdmin(session);
  return rpc("admin_unpublish_bottle_art", { p_art: artId }, (d) => d === true);
}

/** Removes a picture, then its file (queued by the database, so nothing is left behind if this step fails). */
export async function removeBottleArt(session: AdminSession, artId: string): Result<boolean> {
  assertAdmin(session);
  const path = await rpc("admin_remove_bottle_art", { p_art: artId }, (d) =>
    typeof d === "string" ? d : null,
  );
  if (path === "missing" || path === null) return path === "missing" ? "missing" : false;
  await purgeBottleArtFiles().catch((e) => logError("bottle_art_purge_failed", e));
  return true;
}

/**
 * Deletes the files of pictures that are gone (removed by the admin, or with their wine or household). The database
 * queues each one; a file is unreadable from the moment its picture is gone, this only frees the storage.
 */
export async function purgeBottleArtFiles(): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  const { data, error } = await db.from("bottle_art_orphans").select("path").limit(200);
  if (error) {
    // a tidy-up only: nothing to do while its table is not there
    if (isMissingStep(error) || error.code === "42P01") return;
    throw error;
  }
  const paths = (data ?? []).map((r) => r.path);
  if (paths.length === 0) return;
  const removed = await db.storage.from(ART).remove(paths);
  if (removed.error) throw new Error(`bottle art remove failed: ${removed.error.message}`);
  await db.from("bottle_art_orphans").delete().in("path", paths);
}

/** Any picture of a wine (a draft too), for the admin's preview. */
export async function readBottleArtFile(
  session: AdminSession,
  artId: string,
): Promise<{ bytes: Uint8Array; type: string } | null> {
  assertAdmin(session);
  const db = createServiceClient();
  if (!db) return null;
  const { data: row } = await db
    .from("wine_bottle_art")
    .select("path, content_type")
    .eq("id", artId)
    .maybeSingle();
  if (!row) return null;
  const { data, error } = await db.storage.from(ART).download(row.path);
  if (error || !data) return null;
  return { bytes: new Uint8Array(await data.arrayBuffer()), type: row.content_type };
}
