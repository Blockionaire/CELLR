import "server-only";
import { createHash } from "node:crypto";
import {
  BOTTLE_PHOTO_LIMITS,
  BOTTLE_PHOTO_MAX,
  BOTTLE_PHOTO_REFUSALS,
  DomainError,
  parsePhotoRoles,
  sanitizeJpeg,
  type BottleArtRef,
  type BottlePhotoResult,
  type BottlePhotoRole,
  type BottlePhotoWithdrawal,
  type ContributionState,
} from "@cellr/domain";
import { logError } from "@/server/log";
import { unguarded } from "@/server/privacy-ledger/ledger";
import type { ActionSpec, Guard } from "@/server/privacy-ledger/ledger";
import type { BottleLibraryRepository } from "./repository";

/** The private bucket the photos are kept in (privileged/bottle-library.ts). */
const SUBMISSIONS_BUCKET = "bottle-submissions";

/** SHA-256 of a photo's cleaned bytes, as hex: what "the same photo" means on the server. */
export const contentHash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export interface BottleLibraryDeps {
  repo: BottleLibraryRepository;
  /** Keeps a checked photo under the person's own folder in the private bucket; its path, or null. */
  store: (bytes: Uint8Array) => Promise<string | null>;
  /** Removes photo files of this person. */
  remove: (paths: string[]) => Promise<void>;
  /** The Privacy Recovery Ledger: a withdrawal (the contribution, then its files) is written to it first. */
  guard?: Guard;
  /**
   * The ledger's subject of a withdrawal: the contribution, only when it is the person's own (read as them). An id
   * that is not theirs gets no ledger record. Without it nothing is written for the contribution itself.
   */
  mine?: (submissionId: string) => Promise<ActionSpec[]>;
}

const refused = (reason: string) =>
  new DomainError(
    "UPLOAD_REJECTED",
    reason === "too-big"
      ? "That photo is too large. Try a smaller one."
      : reason === "small"
        ? "That photo is too small to work from. Try a sharper one of the whole bottle."
        : "We couldn't use that photo. Try another one.",
  );

/**
 * A person helping the bottle library with a photo of a whole bottle of a wine they own. Only with their explicit
 * consent, only a clean JPEG (its metadata removed), kept where only the admin can see it. The first photo of a
 * wine earns points; more photos of it are welcome and earn nothing.
 */
export function createBottleLibraryService({
  repo,
  store,
  remove,
  guard: given,
  mine,
}: BottleLibraryDeps) {
  return {
    /**
     * One contribution of 1 to 3 photos (front, back, the whole bottle…). Every photo is checked before anything is
     * stored; if storing or recording fails part-way, every file stored for it is removed again, so a contribution
     * is all or nothing. The reward stays once per person and wine, however many photos.
     *
     * `roles`: the place of each photo (front, back, extra), in the same order as the photos, or null from an app
     * that sends none (then the order is all there is, and no role is stored). The same photo twice, by the bytes
     * that would be stored, is refused here before anything is stored; the database refuses it again, and knows
     * whether the sender's own rejected photo of this wine is being sent once more.
     */
    async submit(
      vintageId: string,
      consent: boolean,
      input: Uint8Array | Uint8Array[],
      roles: BottlePhotoRole[] | null = null,
    ): Promise<BottlePhotoResult> {
      if (!consent)
        throw new DomainError("VALIDATION", "Tick the box to let CELLR use your photo.");
      const photos = Array.isArray(input) ? input : [input];
      if (photos.length < 1 || photos.length > BOTTLE_PHOTO_MAX)
        throw new DomainError("VALIDATION", `Send 1 to ${BOTTLE_PHOTO_MAX} photos.`);
      if (roles !== null && parsePhotoRoles(roles, photos.length) === "invalid")
        throw new DomainError(
          "VALIDATION",
          "Bottle photos need one front photo, and at most one back and one extra view.",
        );
      const cleaned = photos.map((bytes) => {
        const clean = sanitizeJpeg(bytes, BOTTLE_PHOTO_LIMITS.bytes);
        if (!clean.ok) throw refused(clean.reason);
        if (Math.min(clean.width, clean.height) < BOTTLE_PHOTO_LIMITS.minEdge)
          throw refused("small");
        return { ...clean, sha256: contentHash(clean.bytes) };
      });
      if (new Set(cleaned.map((c) => c.sha256)).size !== cleaned.length)
        throw new DomainError("UPLOAD_REJECTED", BOTTLE_PHOTO_REFUSALS.duplicate);
      const stored: Parameters<BottleLibraryRepository["submit"]>[0]["photos"] = [];
      let sent: { id: string; points: number };
      try {
        for (const [i, clean] of cleaned.entries()) {
          const path = await store(clean.bytes);
          if (!path)
            throw new DomainError("INTERNAL", "Sending photos isn't available right now.", {
              retryable: true,
            });
          const role = roles?.[i];
          stored.push({
            path,
            width: clean.width,
            height: clean.height,
            sha256: clean.sha256,
            ...(role ? { role } : {}),
          });
        }
        sent = await repo.submit({ vintageId, photos: stored, consent });
      } catch (error) {
        // only photos that were never recorded are taken away again
        if (stored.length) await remove(stored.map((p) => p.path)).catch(() => {});
        throw error;
      }
      // The photos are sent and recorded from here on: a total that can't be read just now is simply not shown.
      const total = await repo.points().catch(() => null);
      return { ...sent, total };
    },

    points: () => repo.points(),

    /**
     * Where I stand with these wines; unknown (null) when it cannot be read, and the app then asks as before. Each
     * wine I have a waiting or used contribution for also says which one (`mine`): what it earned and whether it
     * can be withdrawn. That part is simply absent when it cannot be read, or before its database step.
     */
    async status(wineIds: string[]): Promise<ContributionState[] | null> {
      let states: ContributionState[] | null;
      try {
        states = await repo.status(wineIds);
      } catch {
        return null;
      }
      if (!states || !states.some((s) => s.status === "submitted")) return states;
      const mine = await repo.active(states.map((s) => s.wineId)).catch(() => null);
      if (!mine) return states;
      return states.map((s) => {
        const own = s.status === "submitted" ? mine.get(s.wineId) : undefined;
        return own ? { ...s, mine: own } : s;
      });
    },

    /**
     * Withdraws my own contribution that is still waiting (pending or approved). The database removes its rows and
     * takes back the points it earned in one step; only then are the files removed. A file that cannot be removed
     * just now is logged and left for the maintenance sweep: no row names it any more, so nobody can open it, and
     * the withdrawal itself has happened. The published picture of a wine is never touched by this.
     */
    async withdraw(submissionId: string): Promise<BottlePhotoWithdrawal> {
      const guard = given ?? unguarded;
      const gone = await guard(
        () => (mine ? mine(submissionId) : Promise.resolve([])),
        () => repo.withdraw(submissionId),
      );
      if (gone === "missing")
        throw new DomainError("CONFLICT", BOTTLE_PHOTO_REFUSALS.withdrawUnavailable);
      if (gone.paths.length)
        await guard(
          gone.paths.map((p) => ({
            kind: "file" as const,
            fields: [SUBMISSIONS_BUCKET, p],
            auth: "user" as const,
          })),
          () => remove(gone.paths),
        ).catch((error) =>
          logError("bottle_photo_withdraw_files_left", error, { files: gone.paths.length }),
        );
      const total = await repo.points().catch(() => null);
      return { id: gone.id, points: gone.points, total };
    },

    /** Home's one invitation, or none (also when it cannot be read: Home never fails for it). */
    async invite(householdId: string) {
      try {
        return await repo.invite(householdId);
      } catch {
        return null;
      }
    },

    dismissInvite: () => repo.dismissInvite(),

    /** Published 2D bottle pictures by wine; a library that cannot be read is simply empty (the app falls back). */
    async art(wineIds: string[]): Promise<Map<string, BottleArtRef>> {
      try {
        return await repo.art(wineIds);
      } catch {
        return new Map();
      }
    },

    async artFile(artId: string) {
      const file = await repo.artFile(artId);
      if (!file) throw new DomainError("NOT_FOUND");
      return file;
    },
  };
}

export type BottleLibraryService = ReturnType<typeof createBottleLibraryService>;
