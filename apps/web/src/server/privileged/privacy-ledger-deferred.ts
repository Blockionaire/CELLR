import "server-only";
import {
  accountDeletionActions,
  executeAccountDeletion,
  planAccountDeletion,
  type DeletionHousehold,
} from "@/server/account/service";
import { allRows } from "@/server/db/paging";
import type { Guard } from "@/server/privacy-ledger/ledger";
import { createServiceClient } from "./client";
import { deleteAuthUser } from "./account";
import { purgeBottlePhotos } from "./bottle-library";

/**
 * Carrying out a "deletion requested" registration (made while the ledger was unreachable), once the ledger answers
 * again: the same plan and the same steps as the person's own deletion (account/service.ts), with the service role,
 * always for that one person, and written to the ledger first (origin `deferred`). Their registration is their
 * confirmation: the database accepts one only with their own address typed, checked against their account
 * (privacy_ledger_request_deletion), and they can withdraw it until it runs.
 *
 * "blocked": they became the only owner of a household others share in the meantime; their registration stays (the
 * person sees its state through GET /api/v1/me/deletion-request), and nothing is deleted.
 */
export async function runDeferredDeletion(
  userId: string,
  guard: Guard,
): Promise<"done" | "blocked" | "failed"> {
  const db = createServiceClient();
  if (!db) return "failed";
  const mine = await db
    .from("household_members")
    .select("household_id, role")
    .eq("user_id", userId);
  if (mine.error) throw new Error("deferred deletion: memberships unreadable");
  const households: DeletionHousehold[] = [];
  for (const m of mine.data ?? []) {
    const members = await db
      .from("household_members")
      .select("user_id, role, joined_at")
      .eq("household_id", m.household_id);
    if (members.error) throw new Error("deferred deletion: members unreadable");
    households.push({
      id: m.household_id,
      // the name only appears in the refusal shown to the person; here the outcome is "blocked"
      name: "",
      role: m.role as "owner" | "member",
      members: (members.data ?? []).map((r) => ({
        userId: r.user_id,
        role: r.role as "owner" | "member",
        joinedAt: r.joined_at,
      })),
    });
  }
  const plan = planAccountDeletion(userId, households);
  if (plan.stuck.length > 0) return "blocked";

  await guard(accountDeletionActions(userId, plan, "deferred"), () =>
    executeAccountDeletion(userId, plan, {
      async purgePhotos(householdId) {
        const { data, error } = await allRows((from, to) =>
          db
            .from("bottle_images")
            .select("original_path, web_path, texture_path")
            .eq("household_id", householdId)
            .order("id")
            .range(from, to),
        );
        if (error) throw new Error("deferred deletion: photos unreadable");
        const paths = data.flatMap((r) =>
          [r.original_path, r.web_path, r.texture_path].filter((p): p is string => p !== null),
        );
        for (let i = 0; i < paths.length; i += 100) {
          const { error: e } = await db.storage
            .from("bottle-images")
            .remove(paths.slice(i, i + 100));
          if (e) throw new Error("deferred deletion: photos not removed");
        }
      },
      async purgeAvatar() {
        const { data } = await db
          .from("profiles")
          .select("avatar_path")
          .eq("id", userId)
          .maybeSingle();
        const path = data?.avatar_path;
        if (path && path.startsWith(`${userId}/`)) {
          const { error } = await db.storage.from("user-avatars").remove([path]);
          if (error) throw new Error("deferred deletion: profile photo not removed");
        }
      },
      purgeBottlePhotos: () => purgeBottlePhotos(userId),
      async deleteHousehold(id) {
        const { error } = await db.from("households").delete().eq("id", id);
        if (error) throw new Error("deferred deletion: household not deleted");
      },
      async leaveHousehold(id) {
        const { error } = await db
          .from("household_members")
          .delete()
          .eq("household_id", id)
          .eq("user_id", userId);
        if (error) throw new Error("deferred deletion: household not left");
      },
      deleteUser: deleteAuthUser,
    }),
  );
  return "done";
}
