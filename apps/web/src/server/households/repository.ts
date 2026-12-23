import "server-only";
import {
  AI_CONSENT_PURPOSES,
  hasCurrentAiConsent,
  type AiConsentPurpose,
  type AiConsentRecord,
  type HouseholdRole,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import type { Database } from "@/server/db/database.types";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import type {
  HouseholdRepository,
  HouseholdRow,
  MemberRow,
  ProfilePatch,
  ProfileRow,
} from "./types";

type Tables = Database["public"]["Tables"];

// ---- Pure row mappers (unit-tested) ---------------------------------------------------------------
export const toHousehold = (
  r: Pick<Tables["households"]["Row"], "id" | "name" | "currency">,
): HouseholdRow => ({
  id: r.id,
  name: r.name,
  currency: r.currency,
});

export const toMember = (r: Tables["household_members"]["Row"]): MemberRow => ({
  householdId: r.household_id,
  userId: r.user_id,
  role: r.role as HouseholdRole,
  joinedAt: r.joined_at,
});

export const toProfile = (
  r: Pick<Tables["profiles"]["Row"], "id" | "display_name" | "locale" | "active_household_id"> &
    Partial<Pick<Tables["profiles"]["Row"], "avatar_path">>,
): ProfileRow => ({
  id: r.id,
  displayName: r.display_name,
  locale: r.locale,
  activeHouseholdId: r.active_household_id,
  avatarPath: r.avatar_path ?? null,
});

type AiConsentRow = Pick<
  Tables["ai_consents"]["Row"],
  "purpose" | "text_version" | "given_at" | "withdrawn_at" | "revision"
>;

/** A stored consent, or null for a purpose this code does not know (the database allows only known ones). */
export const toAiConsent = (r: AiConsentRow): AiConsentRecord | null => {
  const purpose = AI_CONSENT_PURPOSES.find((p) => p === r.purpose);
  if (!purpose) return null;
  return {
    purpose,
    version: r.text_version,
    givenAt: r.given_at,
    withdrawnAt: r.withdrawn_at,
    revision: Number(r.revision),
  };
};

export const AI_CONSENT_COLUMNS = "purpose, text_version, given_at, withdrawn_at, revision";

/**
 * Whether the person has a current consent for a purpose right now, read fresh each time as them (RLS: only their own
 * rows exist for them). The check every AI call makes (server/ai/consent.ts). Fails closed: no record, a withdrawn or
 * outdated one, a database error and a missing table are all no.
 */
export function aiConsentCheck(db: Db, userId: string) {
  return async (purpose: AiConsentPurpose): Promise<boolean> => {
    const { data, error } = await db
      .from("ai_consents")
      .select(AI_CONSENT_COLUMNS)
      .eq("user_id", userId)
      .eq("purpose", purpose)
      .maybeSingle();
    if (error || !data) return false;
    const record = toAiConsent(data);
    return record !== null && record.purpose === purpose && hasCurrentAiConsent(purpose, record);
  };
}

const PROFILE_COLUMNS = "id, display_name, locale, active_household_id, avatar_path";
const HOUSEHOLD_COLUMNS = "id, name, currency";

export function createHouseholdRepository(db: Db): HouseholdRepository {
  return {
    async getProfile(userId) {
      const { data, error } = await db
        .from("profiles")
        .select(PROFILE_COLUMNS)
        .eq("id", userId)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data ? toProfile(data) : null;
    },

    async getAiConsents(userId) {
      const { data, error } = await db
        .from("ai_consents")
        .select(AI_CONSENT_COLUMNS)
        .eq("user_id", userId);
      // before 20270101000082 nothing can have been recorded
      if (error && isMissingTable(error)) return [];
      if (error) throw mapDbError(error);
      return (data ?? []).flatMap((r) => toAiConsent(r) ?? []);
    },

    async getAiConsentGeneration() {
      const { data, error } = await db
        .from("ai_consent_generation")
        .select("generation")
        .maybeSingle();
      // before 20270101000082 nothing can be recorded either: no generation to name
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data?.generation ?? null;
    },

    async updateProfile(userId, patch: ProfilePatch) {
      const update: Tables["profiles"]["Update"] = {};
      if (patch.displayName !== undefined) update.display_name = patch.displayName;
      if (patch.locale !== undefined) update.locale = patch.locale;
      if (patch.activeHouseholdId !== undefined)
        update.active_household_id = patch.activeHouseholdId;
      const { data, error } = await db
        .from("profiles")
        .update(update)
        .eq("id", userId)
        .select(PROFILE_COLUMNS)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data ? toProfile(data) : null;
    },

    async listHouseholds() {
      const { data, error } = await db
        .from("households")
        .select(HOUSEHOLD_COLUMNS)
        .order("created_at", { ascending: true });
      if (error) throw mapDbError(error);
      return (data ?? []).map(toHousehold);
    },

    async listMembers(householdIds) {
      if (householdIds.length === 0) return [];
      const { data, error } = await db
        .from("household_members")
        .select("*")
        .in("household_id", householdIds);
      if (error) throw mapDbError(error);
      return (data ?? []).map(toMember);
    },

    async getDisplayNames(userIds) {
      const names = new Map<string, string | null>();
      if (userIds.length === 0) return names;
      // RLS lets you read your own profile and those of people you share a household with.
      const { data, error } = await db
        .from("profiles")
        .select("id, display_name")
        .in("id", userIds);
      if (error) throw mapDbError(error);
      for (const row of data ?? []) names.set(row.id, row.display_name);
      return names;
    },

    async getAvatarPaths(userIds) {
      const paths = new Map<string, string | null>();
      if (userIds.length === 0) return paths;
      const { data, error } = await db.from("profiles").select("id, avatar_path").in("id", userIds);
      if (error) throw mapDbError(error);
      for (const row of data ?? []) paths.set(row.id, row.avatar_path);
      return paths;
    },

    async createHousehold(name, currency) {
      const { data, error } = await db.rpc("create_household", {
        p_name: name,
        p_currency: currency,
      });
      if (error) throw mapDbError(error);
      return data;
    },

    async updateHousehold(id, patch) {
      const update: Tables["households"]["Update"] = {};
      if (patch.name !== undefined) update.name = patch.name;
      if (patch.currency !== undefined) update.currency = patch.currency;
      const { data, error } = await db
        .from("households")
        .update(update)
        .eq("id", id)
        .select(HOUSEHOLD_COLUMNS)
        .maybeSingle();
      if (error) throw mapDbError(error);
      return data ? toHousehold(data) : null;
    },

    async deleteHousehold(id) {
      const { data, error } = await db.from("households").delete().eq("id", id).select("id");
      if (error) throw mapDbError(error);
      return (data?.length ?? 0) > 0;
    },

    async createInvite(householdId, ttlHours, maxUses) {
      const { data, error } = await db.rpc("create_invite", {
        p_household: householdId,
        p_ttl_hours: ttlHours,
        p_max_uses: maxUses,
      });
      if (error) throw mapDbError(error);
      return data;
    },

    async joinHousehold(code) {
      const { data, error } = await db.rpc("join_household", { p_code: code });
      if (error) throw mapDbError(error);
      // The database returns NULL for an unknown/expired/used-up code; the generated type cannot say so.
      return (data as string | null) ?? null;
    },

    async removeMember(householdId, userId) {
      const { data, error } = await db
        .from("household_members")
        .delete()
        .eq("household_id", householdId)
        .eq("user_id", userId)
        .select("user_id");
      if (error) throw mapDbError(error);
      return (data?.length ?? 0) > 0;
    },
  };
}
