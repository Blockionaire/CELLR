import "server-only";
import { createPublishableClient } from "@/server/db/clients";

/**
 * The release gate's fallback when its service-role read fails (a restore into a project whose service key is missing
 * or stale): is this database held? Asked with the publishable key (privacy_ledger_held, migration 0067: a boolean,
 * nothing else). Throws when it cannot be answered: the gate then stays closed.
 */
export async function readLedgerHeldPublic(): Promise<boolean> {
  const { data, error } = await createPublishableClient().rpc("privacy_ledger_held");
  if (error)
    throw Object.assign(new Error("privacy ledger held check failed"), { code: error.code });
  if (typeof data !== "boolean") throw new Error("privacy ledger held check: not a boolean");
  return data;
}
