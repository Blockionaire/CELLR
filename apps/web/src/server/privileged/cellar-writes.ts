import "server-only";
import { DomainError } from "@cellr/domain";
import type { RequestContext } from "@/server/context";
import { createCellarRepository } from "@/server/cellar/repository";
import type { CellarRepository } from "@/server/cellar/types";
import { createSmartCellarRepository } from "@/server/smart-cellar/repository";
import type { SmartCellarRepository } from "@/server/smart-cellar/types";
import { mapDbError } from "@/server/db/errors";
import { createServiceClient } from "./client";

/** Only these named operations run with the writer's credentials. The services
 * resolve the active household under RLS and apply their gates first. Recheck
 * membership for the exact household each statement filters or passes to SQL. */
export function verifiedCellarWrites(ctx: RequestContext) {
  function writer() {
    const db = createServiceClient();
    if (!db) throw new DomainError("INTERNAL");
    return db;
  }

  async function forMember(householdId: string) {
    const { data, error } = await ctx.db
      .from("household_members")
      .select("user_id")
      .eq("household_id", householdId)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (error) throw mapDbError(error);
    if (!data) throw new DomainError("FORBIDDEN");
    return writer();
  }

  const smart: Pick<
    SmartCellarRepository,
    "moveBottle" | "swapBottles" | "saveLayout" | "schemaStatus"
  > = {
    // The OpenAPI description lists only functions executable by the calling role.
    schemaStatus: () => createSmartCellarRepository(writer()).schemaStatus(),
    async moveBottle(householdId, ...args) {
      return createSmartCellarRepository(await forMember(householdId)).moveBottle(
        householdId,
        ...args,
      );
    },
    async swapBottles(householdId, ...args) {
      return createSmartCellarRepository(await forMember(householdId)).swapBottles(
        householdId,
        ...args,
      );
    },
    async saveLayout(householdId, ...args) {
      return createSmartCellarRepository(await forMember(householdId)).saveLayout(
        householdId,
        ...args,
      );
    },
  };
  const updateStorage: CellarRepository["updateStorage"] = async (householdId, id, patch) => {
    const resize = patch.kind !== undefined || patch.rows !== undefined || patch.cols !== undefined;
    const db = resize ? await forMember(householdId) : ctx.db;
    return createCellarRepository(db).updateStorage(householdId, id, patch);
  };

  return { smart, updateStorage };
}
