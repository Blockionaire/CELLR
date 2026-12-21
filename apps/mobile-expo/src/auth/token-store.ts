import type { Environment } from "../config/env";
import type { TokenSet } from "./tokens";

/**
 * Where the session lives between launches: the iOS Keychain and nowhere else (contract §3.2). This module knows
 * the record's shape and its rules; `secure-storage.ts` is the only file that touches the Keychain itself, so the
 * rules can be tested without a device.
 */
export interface SecureStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export interface TokenStore {
  /** The stored session, or null when there is none, it is damaged, or it belongs to another environment. */
  load(): Promise<TokenSet | null>;
  save(tokens: TokenSet): Promise<void>;
  /**
   * Removes this environment's session. When the Keychain refuses the delete, the item is overwritten with a
   * tombstone instead, which `load` treats as damaged (deleted, never used): the tokens are gone either way. Throws
   * only when neither worked, and then the tokens may still be there.
   */
  clear(): Promise<void>;
  /** Removes every Keychain item this app owns, in every environment (first launch after an install). */
  clearAll(): Promise<void>;
}

/** The Keychain key of an environment's session. SecureStore keys take letters, digits, ".", "-" and "_". */
export const sessionKey = (environment: Environment): string => `cellr.session.${environment}`;

interface StoredRecord extends TokenSet {
  /** The environment and origins the tokens were issued for. */
  binding: string;
}

/** What a session item holds when it could not be deleted: no tokens, and `load` refuses it. */
export const TOMBSTONE = "wiped";

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

function parseRecord(raw: string): StoredRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const r = value as Record<string, unknown>;
  if (
    !isText(r.accessToken) ||
    !isText(r.refreshToken) ||
    !isText(r.userId) ||
    !isText(r.binding) ||
    typeof r.expiresAt !== "number" ||
    !Number.isFinite(r.expiresAt)
  )
    return null;
  return {
    accessToken: r.accessToken,
    refreshToken: r.refreshToken,
    expiresAt: r.expiresAt,
    userId: r.userId,
    binding: r.binding,
  };
}

export function createTokenStore(options: {
  storage: SecureStorage;
  environment: Environment;
  /** Every environment a build could have used: their items are this app's too. */
  environments: readonly Environment[];
  binding: string;
}): TokenStore {
  const { storage, environment, environments, binding } = options;
  const key = sessionKey(environment);

  return {
    async load() {
      const raw = await storage.getItem(key);
      if (raw === null) return null;
      const record = parseRecord(raw);
      // Damaged, or issued for other origins than this build talks to: such tokens are never sent anywhere.
      if (!record || record.binding !== binding) {
        await storage.deleteItem(key);
        return null;
      }
      return {
        accessToken: record.accessToken,
        refreshToken: record.refreshToken,
        expiresAt: record.expiresAt,
        userId: record.userId,
      };
    },

    async save(tokens) {
      const record: StoredRecord = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: tokens.expiresAt,
        userId: tokens.userId,
        binding,
      };
      await storage.setItem(key, JSON.stringify(record));
    },

    async clear() {
      try {
        await storage.deleteItem(key);
      } catch (error) {
        try {
          await storage.setItem(key, TOMBSTONE);
        } catch {
          throw error; // the tokens may still be there: the wipe is incomplete
        }
      }
    },

    async clearAll() {
      // Every item is attempted even when one fails; the first failure is reported after the last attempt.
      const results = await Promise.allSettled(
        environments.map((e) => storage.deleteItem(sessionKey(e))),
      );
      const failed = results.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
    },
  };
}
