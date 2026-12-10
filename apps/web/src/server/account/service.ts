import "server-only";
import { DomainError, type HouseholdDetail, type Me } from "@cellr/domain";
import { unguarded, type ActionSpec, type Guard } from "@/server/privacy-ledger/ledger";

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
  leaveHousehold: (id: string) => Promise<void>;
  /** False when this deployment has no way to delete a sign-in. */
  canDelete: () => boolean;
  deleteUser: (userId: string) => Promise<boolean>;
  /** The Privacy Recovery Ledger: the whole deletion is written to it before anything is touched. */
  guard?: Guard;
}

/** One household of the person, as far as deleting their account needs to know it. */
export interface DeletionHousehold {
  id: string;
  name: string;
  role: "owner" | "member";
  members: ReadonlyArray<{ userId: string; role: "owner" | "member"; joinedAt: string }>;
}
export interface AccountDeletionPlan {
  /** Households only I am in: deleted with me. */
  alone: string[];
  /** Households I share: I leave them (my stay, with the moment I joined). */
  leave: { id: string; joinedAt: string }[];
  /** Names of households I am the only owner of, with others in them: the deletion is refused. */
  stuck: string[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Pure: what deleting this person does to each of their households. */
export function planAccountDeletion(
  userId: string,
  households: readonly DeletionHousehold[],
): AccountDeletionPlan {
  const plan: AccountDeletionPlan = { alone: [], leave: [], stuck: [] };
  for (const h of households) {
    const others = h.members.filter((m) => m.userId !== userId);
    const owners = h.members.filter((m) => m.role === "owner");
    const mine = h.members.find((m) => m.userId === userId);
    if (others.length === 0) plan.alone.push(h.id);
    else if (h.role === "owner" && owners.length === 1) plan.stuck.push(h.name);
    else if (mine) plan.leave.push({ id: h.id, joinedAt: mine.joinedAt });
  }
  return plan;
}

/**
 * The ledger's actions of one account deletion: the account, each household that goes with it, and each stay it ends.
 * Its files (photos, profile photo, library photos) are found from these by their folder (the restore and the relay
 * both derive them), so they need no action of their own.
 */
export function accountDeletionActions(
  userId: string,
  plan: AccountDeletionPlan,
  origin: "app" | "deferred" = "app",
): ActionSpec[] {
  const auth = "user_confirmed" as const;
  return [
    { kind: "account", fields: [userId], auth, origin },
    ...plan.alone.map((id): ActionSpec => ({ kind: "household", fields: [id], auth, origin })),
    ...plan.leave.map((s): ActionSpec => ({
      kind: "household_stay",
      fields: [s.id, userId, s.joinedAt],
      auth,
      origin,
    })),
  ];
}

/** Carries out a checked plan, in the order that leaves nothing unreachable behind (photos before their household). */
export async function executeAccountDeletion(
  userId: string,
  plan: AccountDeletionPlan,
  deps: Pick<
    AccountDeps,
    | "purgePhotos"
    | "purgeAvatar"
    | "purgeBottlePhotos"
    | "deleteHousehold"
    | "leaveHousehold"
    | "deleteUser"
  >,
): Promise<void> {
  for (const id of plan.alone) {
    await deps.purgePhotos(id);
    await deps.deleteHousehold(id);
  }
  for (const { id } of plan.leave) await deps.leaveHousehold(id);
  await deps.purgeAvatar?.();
  await deps.purgeBottlePhotos?.();
  if (!(await deps.deleteUser(userId)))
    throw new DomainError("INTERNAL", "We couldn't finish deleting your account. Try again.");
}

export const stuckError = (stuck: readonly string[]) =>
  new DomainError(
    "CONFLICT",
    `You are the only owner of ${stuck.join(", ")}, which still has other people in it. Remove them or delete the household first.`,
  );

/**
 * Deleting yourself, without leaving anyone else's data in a mess: a household that only you were in goes
 * with you (photos included); one you share with others you simply leave — unless you are its only owner, in
 * which case it would be left with nobody in charge, so you are asked to sort that out first. Nothing is
 * touched until every household has been checked, and (with the ledger on) until the deletion is in the ledger.
 */
export function createAccountService(deps: AccountDeps) {
  const guard = deps.guard ?? unguarded;
  return {
    /** Checks the typed address and the households; returns the plan (nothing is changed). */
    async check(confirmEmail: string): Promise<AccountDeletionPlan> {
      if (!deps.email || !same(confirmEmail, deps.email))
        throw new DomainError("VALIDATION", "Type your email address exactly to confirm.");
      if (!deps.canDelete())
        throw new DomainError("FORBIDDEN", "Deleting an account isn't switched on for this app.");
      const { households } = await deps.me();
      const detailed: DeletionHousehold[] = [];
      for (const h of households) {
        const detail = await deps.household(h.id);
        detailed.push({ id: h.id, name: h.name, role: h.role, members: detail.members });
      }
      const plan = planAccountDeletion(deps.userId, detailed);
      if (plan.stuck.length > 0) throw stuckError(plan.stuck);
      return plan;
    },

    async delete(confirmEmail: string): Promise<void> {
      const plan = await this.check(confirmEmail);
      await guard(accountDeletionActions(deps.userId, plan), () =>
        executeAccountDeletion(deps.userId, plan, deps),
      );
    },
  };
}

export type AccountService = ReturnType<typeof createAccountService>;
