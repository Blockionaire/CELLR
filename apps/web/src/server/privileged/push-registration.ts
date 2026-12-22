import "server-only";
import { DomainError, type PushSubscriptionInput } from "@cellr/domain";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import { isPushEndpoint } from "@/server/push/endpoint";
import { createServiceClient } from "./client";

export async function registerPhone(userId: string, { endpoint, keys }: PushSubscriptionInput) {
  if (!isPushEndpoint(endpoint)) throw new DomainError("VALIDATION");
  const db = createServiceClient();
  if (!db) throw new DomainError("INTERNAL");
  const { error } = await db
    .from("push_subscriptions")
    .upsert(
      { user_id: userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, active: true },
      { onConflict: "user_id,endpoint" },
    );
  if (error && isMissingTable(error)) return null;
  if (error) throw mapDbError(error);
  return true;
}
