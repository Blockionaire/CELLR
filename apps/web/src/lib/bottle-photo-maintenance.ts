/**
 * Maintenance of the raw bottle photos (bucket `bottle-submissions`), run by hand from
 * `scripts/bottle-photo-maintenance.mjs`. Nothing here is scheduled and nothing in the app calls it. Two jobs, each
 * a dry run unless `apply` is given:
 *
 * 1. `sweepOrphanPhotos`: files no row names. A photo is stored before its row is written, so a request that dies in
 *    between leaves a file behind; so does a withdrawal or a retention purge whose file removal failed after the rows
 *    went. Nobody but the service role can read such a file, and this removes it once it is older than a grace period.
 * 2. `purgeExpiredRaws`: the retention PROPOSAL. Does nothing while the database holds no retention period
 *    (`private.bottle_photo_settings`, both NULL as shipped); see docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md.
 *
 * Pure: the bucket and the database come in as two small interfaces, so all of it is tested with stand-ins. It imports
 * nothing, so the script can load this file as it is. It has NOT been run against real Supabase Storage.
 */

/** The part of a Storage bucket this needs. A folder is an entry without an id, as Storage lists it. */
export interface MaintenanceStore {
  list(
    path: string,
    options: { limit: number; offset: number },
  ): Promise<{
    data: { name: string; id: string | null; created_at?: string | null }[] | null;
    error: { message: string } | null;
  }>;
  remove(paths: string[]): Promise<{ error: { message: string } | null }>;
}

export interface RetentionCounts {
  rejected: number;
  published: number;
  photos: number;
}
export interface RetentionReport {
  configured: { rejectedDays: number | null; publishedDays: number | null };
  due: RetentionCounts;
  preview: RetentionCounts;
}

/** The database functions this needs (service role). Each answers null when it cannot be asked. */
export interface MaintenanceDb {
  /** Every photo file a row of this person still stands for (`bottle_photo_paths_of`). */
  namedPaths(userId: string): Promise<string[] | null>;
  /** `bottle_photo_retention_report`: reads only. */
  retentionReport(
    rejectedDays: number | null,
    publishedDays: number | null,
  ): Promise<RetentionReport | null>;
  /** `purge_bottle_photo_raws`: removes the photo ROWS of what is due and returns the files to remove. */
  purgeRaws(limit: number): Promise<{ enabled: boolean; purged: number; paths: string[] } | null>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 100;
/** The loops end even against a store that never runs out: 500 pages of folders, 100 pages of files in one. */
const MAX_FOLDER_PAGES = 500;
const MAX_FILE_PAGES = 100;
export const DEFAULT_GRACE_HOURS = 24;
/** A request stores its photos and writes its row within seconds; under an hour is never a safe grace period. */
export const MIN_GRACE_HOURS = 1;

/** A file exactly where the app puts one: `<user uuid>/<plain file name>`, never deeper, never pointing elsewhere. */
export function isPhotoPath(path: string): boolean {
  const [folder, name, ...rest] = path.split("/");
  return (
    rest.length === 0 &&
    UUID.test(folder ?? "") &&
    !!name &&
    name !== "." &&
    name !== ".." &&
    !name.includes("\\")
  );
}

export interface SweepResult {
  applied: boolean;
  /** Folders looked at (one per person who ever stored a photo). */
  folders: number;
  /** Folders left alone because the database could not say which files it names, or the folder could not be listed. */
  skipped: number;
  files: number;
  /** Files no row names that are older than the grace period. */
  orphans: number;
  /** Files no row names that are still inside the grace period (a request may be writing their row). */
  young: number;
  removed: number;
  errors: string[];
}

/**
 * Finds, and with `apply` removes, the files in the raw-photo bucket that no row names and that are older than the
 * grace period.
 *
 * It fails closed. A folder is skipped when the database cannot say which files it names, when its name is not a
 * person's id, or when it cannot be listed. A file is kept when a row names it, when it has no creation time, when
 * it is younger than the grace period, or when it sits deeper than the app ever stores one. Just before removing, the
 * named files are read once more, and whatever gained a row meanwhile is kept.
 */
export async function sweepOrphanPhotos(
  store: MaintenanceStore,
  db: MaintenanceDb,
  options: { apply?: boolean; graceHours?: number; now?: Date } = {},
): Promise<SweepResult> {
  const graceHours = options.graceHours ?? DEFAULT_GRACE_HOURS;
  if (!Number.isFinite(graceHours) || graceHours < MIN_GRACE_HOURS)
    throw new Error(`the grace period must be at least ${MIN_GRACE_HOURS} hour`);
  const cutoff = (options.now ?? new Date()).getTime() - graceHours * 3_600_000;
  const result: SweepResult = {
    applied: options.apply === true,
    folders: 0,
    skipped: 0,
    files: 0,
    orphans: 0,
    young: 0,
    removed: 0,
    errors: [],
  };

  // every person's folder (listing never changes the root, so paging by offset is stable enough)
  const folders: string[] = [];
  for (let page = 0; page < MAX_FOLDER_PAGES; page++) {
    const { data, error } = await store.list("", { limit: PAGE, offset: page * PAGE });
    if (error) {
      result.errors.push(`listing the bucket failed: ${error.message}`);
      return result;
    }
    for (const entry of data ?? []) if (entry.id === null) folders.push(entry.name);
    if ((data ?? []).length < PAGE) break;
  }

  for (const folder of folders) {
    result.folders++;
    if (!UUID.test(folder)) {
      result.skipped++;
      continue;
    }
    const named = await db.namedPaths(folder).catch(() => null);
    if (!named) {
      result.skipped++;
      result.errors.push("a folder was skipped: the database could not say which files it names");
      continue;
    }
    const keep = new Set(named);
    const orphans: string[] = [];
    let listed = true;
    for (let page = 0; page < MAX_FILE_PAGES; page++) {
      const { data, error } = await store.list(folder, { limit: PAGE, offset: page * PAGE });
      if (error) {
        result.errors.push(`listing a folder failed: ${error.message}`);
        listed = false;
        break;
      }
      for (const entry of data ?? []) {
        if (entry.id === null) continue; // a folder inside: the app never makes one, so it is not ours to judge
        const path = `${folder}/${entry.name}`;
        if (!isPhotoPath(path)) continue;
        result.files++;
        if (keep.has(path)) continue;
        const created = entry.created_at ? Date.parse(entry.created_at) : NaN;
        if (Number.isNaN(created) || created > cutoff) result.young++;
        else orphans.push(path);
      }
      if ((data ?? []).length < PAGE) break;
    }
    if (!listed) {
      result.skipped++;
      continue;
    }
    result.orphans += orphans.length;
    if (!options.apply || orphans.length === 0) continue;

    // once more, right before removing: a file that gained a row meanwhile stays
    const again = await db.namedPaths(folder).catch(() => null);
    if (!again) {
      result.errors.push("a folder was left as it is: the database could not confirm its files");
      continue;
    }
    const now = new Set(again);
    const gone = orphans.filter((p) => !now.has(p));
    for (let i = 0; i < gone.length; i += PAGE) {
      const batch = gone.slice(i, i + PAGE);
      const { error } = await store.remove(batch);
      if (error) {
        result.errors.push(`removing files failed: ${error.message}`);
        break;
      }
      result.removed += batch.length;
    }
  }
  return result;
}

export interface PurgeResult {
  applied: boolean;
  /** Whether the database holds a retention period at all. False: nothing is ever purged. */
  enabled: boolean;
  configured: RetentionReport["configured"] | null;
  /** What is past the configured periods now (before this run). */
  due: RetentionCounts | null;
  /** What would be past the periods asked about with `preview`. */
  preview: RetentionCounts | null;
  /** Contributions whose photo rows were removed in this run. */
  purged: number;
  filesRemoved: number;
  /** Files whose rows are gone but which could not be removed: the orphan sweep takes them. */
  filesLeft: number;
  errors: string[];
}

/**
 * The retention purge of raw photos. Always reads the report first. Removes something only when ALL of these hold:
 * `apply` is given, the database holds a retention period, and something is past it. The periods are never taken
 * from the caller: `preview` only asks "how many would it be".
 *
 * The database goes first (it decides what is due, removes the photo rows and marks the contribution, in one
 * transaction per batch), then the files. A file that cannot be removed is counted in `filesLeft`; no row names it
 * any more, so nobody can open it, and `sweepOrphanPhotos` removes it.
 */
export async function purgeExpiredRaws(
  store: MaintenanceStore,
  db: MaintenanceDb,
  options: {
    apply?: boolean;
    batch?: number;
    maxBatches?: number;
    preview?: { rejectedDays: number | null; publishedDays: number | null };
  } = {},
): Promise<PurgeResult> {
  const result: PurgeResult = {
    applied: options.apply === true,
    enabled: false,
    configured: null,
    due: null,
    preview: null,
    purged: 0,
    filesRemoved: 0,
    filesLeft: 0,
    errors: [],
  };
  const report = await db
    .retentionReport(options.preview?.rejectedDays ?? null, options.preview?.publishedDays ?? null)
    .catch(() => null);
  if (!report) {
    result.errors.push(
      "the retention report could not be read (is migration 20261211000061 applied?)",
    );
    return result;
  }
  result.configured = report.configured;
  result.due = report.due;
  result.preview = options.preview ? report.preview : null;
  result.enabled =
    report.configured.rejectedDays !== null || report.configured.publishedDays !== null;
  if (!options.apply || !result.enabled) return result;

  const batch = Math.min(Math.max(options.batch ?? 50, 1), 500);
  for (let round = 0; round < (options.maxBatches ?? 20); round++) {
    const done = await db.purgeRaws(batch).catch(() => null);
    if (!done) {
      result.errors.push("the purge could not be run");
      break;
    }
    if (!done.enabled || done.purged === 0) break;
    result.purged += done.purged;
    // only ever a file where the app stores one; anything else in the answer is left alone and said
    const paths = done.paths.filter(isPhotoPath);
    if (paths.length !== done.paths.length)
      result.errors.push("the database named a path that is not a photo file; it was left alone");
    for (let i = 0; i < paths.length; i += PAGE) {
      const part = paths.slice(i, i + PAGE);
      const { error } = await store.remove(part);
      if (error) {
        result.filesLeft += part.length;
        result.errors.push(`removing files failed: ${error.message}`);
      } else result.filesRemoved += part.length;
    }
  }
  return result;
}
