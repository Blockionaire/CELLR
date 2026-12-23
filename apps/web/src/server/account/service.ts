import "server-only";
import { DomainError, type HouseholdDetail, type Me } from "@cellr/domain";

export interface AccountDeps {
  userId: string;
  email: string | null;
  me: () => Promise<Me>;
  household: (id: string) => Promise<HouseholdDetail>;
  /** Takes the household's photos out of storage. */
  purgePhotos: (householdId: string) => Promise<void>;
  /** Takes my profile photo out of storage. */
  purgeAvatar?: () => Promise<void>;
  /** Takes the bottle photos I sent to the library out of storage (the records go with the account). */
  purgeBottlePhotos?: () => Promise<void>;
  deleteHousehold: (id: string) => Promise<void>;
  /**
   * Removes what is mine from a household I share, before I leave it: my label photos (files included) and the
   * notes I wrote. Safe to run again. Only for deleting the account: leaving a household keeps all of it.
   */
  removeOwnContent?: (householdId: string) => Promise<void>;
  leaveHousehold: (id: string) => Promise<void>;
  /** Removes the bottle pictures CELLR made from my library photos (before their link to me goes with the account). */
  removeBottleArt?: () => Promise<void>;
  /** False when this deployment has no way to delete a sign-in. */
  canDelete: () => boolean;
  /** `refused`: certainly not deleted; `unknown`: it may have been (privileged/account.ts). */
  deleteUser: (userId: string) => Promise<"deleted" | "refused" | "unknown">;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Deleting yourself, without leaving anyone else's data in a mess: a household that only you were in goes
 * with you (photos included); one you share with others you leave, after taking out what is yours in it (your
 * label photos and notes; its bottles stay) — unless you are its only owner, in which case it would be left with
 * nobody in charge, so you are asked to sort that out first. Nothing is touched until every household has been
 * checked. Every step can be run again and the sign-in goes last: a step that fails stops the deletion with the
 * account still there, and trying again finishes it.
 */
export function createAccountService(deps: AccountDeps) {
  return {
    async delete(confirmEmail: string): Promise<void> {
      if (!deps.email || !same(confirmEmail, deps.email))
        throw new DomainError("VALIDATION", "Type your email address exactly to confirm.");
      if (!deps.canDelete())
        throw new DomainError("FORBIDDEN", "Deleting an account isn't switched on for this app.");

      const { households } = await deps.me();
      const alone: string[] = [];
      const leave: string[] = [];
      const stuck: string[] = [];
      for (const h of households) {
        const detail = await deps.household(h.id);
        const others = detail.members.filter((m) => m.userId !== deps.userId);
        const owners = detail.members.filter((m) => m.role === "owner");
        if (others.length === 0) alone.push(h.id);
        else if (h.role === "owner" && owners.length === 1) stuck.push(h.name);
        else leave.push(h.id);
      }
      if (stuck.length > 0)
        throw new DomainError(
          "CONFLICT",
          `You are the only owner of ${stuck.join(", ")}, which still has other people in it. Remove them or delete the household first.`,
        );

      for (const id of alone) {
        await deps.purgePhotos(id);
        await deps.deleteHousehold(id);
      }
      for (const id of leave) {
        await deps.removeOwnContent?.(id);
        await deps.leaveHousehold(id);
      }
      await deps.purgeAvatar?.();
      await deps.removeBottleArt?.();
      await deps.purgeBottlePhotos?.();
      const outcome = await deps.deleteUser(deps.userId);
      // Certain: the sign-in is still there (a client may keep it). Only this code says so, never INTERNAL: an older
      // server sent INTERNAL with a sentence of its own also when Auth's answer was lost after it had deleted.
      if (outcome === "refused")
        throw new DomainError("ACCOUNT_NOT_DELETED", undefined, { retryable: true });
      // It may have happened: the plain server error, which promises nothing (the app then checks the sign-in).
      if (outcome === "unknown") throw new DomainError("INTERNAL");
    },
  };
}

export type AccountService = ReturnType<typeof createAccountService>;
