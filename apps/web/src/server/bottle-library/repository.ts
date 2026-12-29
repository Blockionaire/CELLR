import "server-only";
import {
  BOTTLE_PHOTO_REFUSALS,
  DomainError,
  type ActiveContribution,
  type BottleArtRef,
  type BottlePhotoInvite,
  type BottlePhotoRole,
  type ContributionState,
  type ContributionStatus,
  type WineType,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import type { ServerCalls } from "@/server/privileged/server-calls";

export interface BottleLibraryRepository {
  /**
   * Records one contribution of 1 to 3 photos the server has stored, as the sender (consent, ownership, the number
   * of photos and the reward are checked there, all or nothing).
   */
  submit(input: {
    vintageId: string;
    /**
     * `role` and `sha256` (of the cleaned bytes) are stored and checked by the database since 20261211000061: roles
     * (exactly one front, each at most once), the same bytes twice, and the sender's own rejected photo of this wine
     * sent again. A database without that step ignores both keys and records the photos by position, as before.
     */
    photos: {
      path: string;
      width: number;
      height: number;
      role?: BottlePhotoRole;
      sha256?: string;
    }[];
    consent: boolean;
  }): Promise<{ id: string; points: number }>;
  /**
   * My own waiting or used contribution per wine (only wines I can see, only where I have one). Null when the
   * database step (20261211000061) has not been taken yet: then nothing is known, and nothing can be withdrawn.
   */
  active(wineIds: string[]): Promise<Map<string, ActiveContribution> | null>;
  /**
   * Withdraws my own contribution that is still pending or approved: its rows go and the points it earned are taken
   * back, in one step in the database. Gives the files for the server to remove. "missing": the database step is not
   * taken yet (nothing changed).
   */
  withdraw(
    submissionId: string,
  ): Promise<{ id: string; points: number; paths: string[] } | "missing">;
  /** My points (what the ledger holds for me). */
  points(): Promise<number>;
  /**
   * Where I stand with each of these wines (only wines I can see come back). Null when the database step
   * (20261110000033) has not been taken yet.
   */
  status(wineIds: string[]): Promise<ContributionState[] | null>;
  /** The one wine of this household's cellar Home may invite me to picture, if any (null also before that step). */
  invite(householdId: string): Promise<BottlePhotoInvite | null>;
  /** "Not now" for Home's invitation (30 days, on every device). */
  dismissInvite(): Promise<void>;
  /** The published 2D bottle picture of each of these wines that has one (household wines through their mapping). */
  art(wineIds: string[]): Promise<Map<string, BottleArtRef>>;
  /**
   * A published picture's file, read as the person: the storage policy lets it through only while it is the published
   * picture of a wine they can see. Null otherwise. `shared` = a catalogue wine's picture. `asAsked` = false: the
   * picture itself, because it has no small version (yet).
   */
  artFile(
    artId: string,
    size: "full" | "small",
  ): Promise<{ bytes: Uint8Array; type: string; shared: boolean; asAsked: boolean } | null>;
}

/** The database step not taken yet: the library is simply empty. */
const notThere = (e: { code?: string }) =>
  isMissingTable(e) || e.code === "PGRST202" || e.code === "42883";

/** The refusals of sending and withdrawing that have their own sentence; everything else: `mapDbError`. */
function mapPhotoError(error: { code?: string; message?: string }): DomainError {
  switch (error.message) {
    case "duplicate_photo":
      return new DomainError("UPLOAD_REJECTED", BOTTLE_PHOTO_REFUSALS.duplicate);
    case "photo_rejected_before":
      return new DomainError("UPLOAD_REJECTED", BOTTLE_PHOTO_REFUSALS.rejectedBefore);
    case "not_withdrawable":
      return new DomainError("CONFLICT", BOTTLE_PHOTO_REFUSALS.notWithdrawable);
    case "points_not_reversible":
      return new DomainError("CONFLICT", BOTTLE_PHOTO_REFUSALS.pointsUnclear);
    default:
      return mapDbError(error);
  }
}

/**
 * The library as the signed-in person: row-level security and the storage policy apply to every read. Sending and
 * withdrawing a contribution are the server's calls, as the person (0078): the server measured the photos it sends,
 * and removes the files of a withdrawal.
 */
export function createBottleLibraryRepository(
  db: Db,
  calls: Pick<ServerCalls, "submitBottlePhotos" | "withdrawBottlePhotos">,
): BottleLibraryRepository {
  return {
    async submit({ vintageId, photos, consent }) {
      const { data, error } = await calls.submitBottlePhotos({
        p_vintage_id: vintageId,
        p_photos: photos,
        p_consent: consent,
      });
      if (error) throw mapPhotoError(error);
      const result = data as { id: string; points: number };
      return { id: result.id, points: Number(result.points) || 0 };
    },

    async active(wineIds) {
      const found = new Map<string, ActiveContribution>();
      const ids = [...new Set(wineIds)].slice(0, 100);
      if (ids.length === 0) return found;
      const { data, error } = await db.rpc("bottle_photo_active", {
        p_wine_ids: ids,
      });
      if (error && notThere(error)) return null;
      if (error) throw mapDbError(error);
      type Row = {
        wine_id: string;
        submission_id: string;
        points: number;
        sent_at: string;
        withdrawable: boolean;
      };
      for (const r of (data ?? []) as Row[])
        found.set(r.wine_id, {
          id: r.submission_id,
          points: Number(r.points) || 0,
          sentAt: r.sent_at,
          withdrawable: r.withdrawable === true,
        });
      return found;
    },

    async withdraw(submissionId) {
      const { data, error } = await calls.withdrawBottlePhotos({
        p_submission_id: submissionId,
      });
      if (error && notThere(error)) return "missing";
      if (error) throw mapPhotoError(error);
      const result = data as { id: string; points: number; paths: unknown };
      return {
        id: result.id,
        points: Number(result.points) || 0,
        paths: Array.isArray(result.paths) ? result.paths.map(String) : [],
      };
    },

    async status(wineIds) {
      const ids = [...new Set(wineIds)].slice(0, 100);
      if (ids.length === 0) return [];
      const { data, error } = await db.rpc("bottle_photo_status", { p_wine_ids: ids });
      if (error && notThere(error)) return null;
      if (error) throw mapDbError(error);
      return (data ?? []).map((r) => ({
        wineId: r.wine_id,
        status: r.status as ContributionStatus,
        points: Number(r.points) || 0,
      }));
    },

    async invite(householdId) {
      const { data, error } = await db.rpc("bottle_photo_invite", { p_household_id: householdId });
      if (error && notThere(error)) return null;
      if (error) throw mapDbError(error);
      const r = data?.[0];
      return r && r.vintage_id
        ? {
            wineId: r.wine_id,
            vintageId: r.vintage_id,
            producer: r.producer,
            wineName: r.name,
            type: r.wine_type as WineType,
            year: r.year ?? null,
          }
        : null;
    },

    async dismissInvite() {
      const { error } = await db.rpc("dismiss_bottle_photo_invite");
      if (error && !notThere(error)) throw mapDbError(error);
    },

    async points() {
      const { data, error } = await db.from("account_points").select("points");
      if (error && notThere(error)) return 0;
      if (error) throw mapDbError(error);
      return (data ?? []).reduce((sum, r) => sum + r.points, 0);
    },

    async art(wineIds) {
      const found = new Map<string, BottleArtRef>();
      const ids = [...new Set(wineIds)];
      if (ids.length === 0) return found;
      for (let i = 0; i < ids.length; i += 500) {
        const { data, error } = await db.rpc("wine_bottle_art_for", {
          p_wine_ids: ids.slice(i, i + 500),
        });
        if (error && notThere(error)) return found;
        if (error) throw mapDbError(error);
        for (const r of data ?? [])
          found.set(r.wine_id, {
            id: r.art_id,
            width: r.width,
            height: r.height,
            shared: r.shared,
          });
      }
      return found;
    },

    async artFile(artId, size) {
      const { data: row, error } = await db
        .from("wine_bottle_art")
        .select("path, content_type, wine_id")
        .eq("id", artId)
        .maybeSingle();
      if (error && notThere(error)) return null;
      if (error) throw mapDbError(error);
      if (!row) return null;
      // read as the viewer too. No small version, or a database without that step (20270118000099): the picture itself
      const small = async () => {
        if (size !== "small") return null;
        const { data } = await db
          .from("wine_bottle_art")
          .select("small_path")
          .eq("id", artId)
          .maybeSingle();
        if (!data?.small_path) return null;
        const file = await db.storage.from("bottle-art").download(data.small_path);
        return file.error ? null : file.data;
      };
      const [reduced, wine] = await Promise.all([
        small(),
        db.from("wines").select("status").eq("id", row.wine_id).maybeSingle(),
      ]);
      if (!wine.data) return null;
      const shared = wine.data.status === "canonical";
      if (reduced)
        return {
          bytes: new Uint8Array(await reduced.arrayBuffer()),
          type: "image/webp",
          shared,
          asAsked: true,
        };
      const file = await db.storage.from("bottle-art").download(row.path);
      if (file.error || !file.data) return null;
      return {
        bytes: new Uint8Array(await file.data.arrayBuffer()),
        type: row.content_type,
        shared,
        asAsked: size === "full",
      };
    },
  };
}
