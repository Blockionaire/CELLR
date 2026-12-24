import "server-only";
import { DomainError, isDomainError, type HouseholdDetail, type Me } from "@cellr/domain";
import { logError } from "@/server/log";

/** The account is still there, part of what is theirs is gone, and trying again carries on (known-messages.ts). */
export const DELETE_UNFINISHED =
  "Deleting your account isn't finished yet: part of it is done. Try again to finish it.";

export interface AccountDeps {
  userId: string;
  email: string | null;
  me: () => Promise<Me>;
  household: (id: string) => Promise<HouseholdDetail>;
  /**
   * Takes what is mine out of every household, by my id (server/account/content.ts, migration 0085): my label photos
   * and their files, the notes I wrote, the pictures made from my library photos, and a household only I am in
   * (claimed first, so nobody joins it meanwhile). "unfinished": its time ran out with work left.
   */
  removeContent: () => Promise<"done" | "unfinished">;
  /** The last check before the sign-in goes: nothing of mine left, and the households that would have no owner. */
  contentLeft: () => Promise<{ ready: boolean; stuck: string[] }>;
  /** Takes my profile photo out of storage. */
  purgeAvatar?: () => Promise<void>;
  /** Takes the bottle photos I sent to the library out of storage (the records go with the account). */
  purgeBottlePhotos?: () => Promise<void>;
  leaveHousehold: (id: string) => Promise<void>;
  /** False when this deployment has no way to delete a sign-in. */
  canDelete: () => boolean;
  /** `refused`: certainly not deleted; `unknown`: it may have been (privileged/account.ts). */
  deleteUser: (userId: string) => Promise<"deleted" | "refused" | "unknown">;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const unfinished = (cause?: unknown) =>
  new DomainError("ACCOUNT_NOT_DELETED", DELETE_UNFINISHED, { retryable: true, cause });

/**
 * Before the sign-in is deleted, every failure is certain: the account is still there. So a failure of the work
 * (the database busy, storage refusing) is ACCOUNT_NOT_DELETED, never the plain server error, which would make a client
 * check whether the sign-in still works; a refusal with a reason (CONFLICT) is kept.
 */
async function beforeSignIn<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isDomainError(error)) throw error;
    logError("account_delete_unfinished", error);
    throw unfinished(error);
  }
}

const onlyOwner = (names: string[]) =>
  new DomainError(
    "CONFLICT",
    `You are the only owner of ${names.join(", ")}, which still has other people in it. Remove them or delete the household first.`,
  );

/**
 * Deleting yourself, without leaving anyone else's data in a mess: a household that only you were in goes
 * with you (photos included); one you share with others you leave, after what is yours in it is taken out (your
 * label photos, the notes you wrote; also in households you left before) while its bottles stay — unless you are its
 * only owner, in which case it would be left with nobody in charge, so you are asked to sort that out first. Nothing
 * is touched until every household has been checked. Every step can run again and the sign-in goes last, only after
 * the database says nothing of yours is left: a deletion that runs out of time stops with the account certainly
 * still there (ACCOUNT_NOT_DELETED), and trying again carries on.
 */
export function createAccountService(deps: AccountDeps) {
  return {
    async delete(confirmEmail: string): Promise<void> {
      if (!deps.email || !same(confirmEmail, deps.email))
        throw new DomainError("VALIDATION", "Type your email address exactly to confirm.");
      if (!deps.canDelete())
        throw new DomainError("FORBIDDEN", "Deleting an account isn't switched on for this app.");

      const { households } = await deps.me();
      const leave: string[] = [];
      const stuck: string[] = [];
      for (const h of households) {
        const detail = await deps.household(h.id);
        const others = detail.members.filter((m) => m.userId !== deps.userId);
        const owners = detail.members.filter((m) => m.role === "owner");
        if (others.length === 0) continue; // only mine: the database claims and deletes it (removeContent)
        if (h.role === "owner" && owners.length === 1) stuck.push(h.name);
        else leave.push(h.id);
      }
      if (stuck.length > 0) throw onlyOwner(stuck);

      await beforeSignIn(async () => {
        if ((await deps.removeContent()) === "unfinished") throw unfinished();
        for (const id of leave) await deps.leaveHousehold(id);
        await deps.purgeAvatar?.();
        await deps.purgeBottlePhotos?.();
        const left = await deps.contentLeft();
        if (left.stuck.length > 0) {
          // someone joined a household of mine meanwhile: it would now be left without an owner
          const names = new Map((await deps.me()).households.map((h) => [h.id, h.name]));
          throw onlyOwner(left.stuck.map((id) => names.get(id) ?? id));
        }
        // something of mine appeared meanwhile (another device): still there, and trying again removes it
        if (!left.ready) throw unfinished();
      });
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
