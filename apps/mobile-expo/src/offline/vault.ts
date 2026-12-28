import type { SecureStorage } from "../auth/token-store";
import { utf8Text } from "../features/import/read";

/**
 * WHERE THE SAVED COPY LIES (docs/mobile/SAVED-CELLAR.md): one encrypted file in a folder no back-up takes
 * (device/saved-copy-file.ts), and in the Keychain its key with whose copy it is. The key belongs to that person in that
 * household: another one gets a new key, so what an older file held is lost with it.
 *
 * The key goes first and the file after it: a file without its key is noise.
 */
export interface CopyOwner {
  userId: string;
  householdId: string;
}

/** The file. `write` replaces it whole or not at all. */
export interface CopyFile {
  read(): Promise<Uint8Array | null>;
  write(bytes: Uint8Array): Promise<void>;
  delete(): Promise<void>;
}

/** AES-256-GCM (iOS's CryptoKit). `context` is sealed in: opened with another one it fails. */
export interface Cipher {
  /** A new key, as text. */
  newKey(): Promise<string>;
  seal(plain: Uint8Array, key: string, context: Uint8Array): Promise<Uint8Array>;
  open(sealed: Uint8Array, key: string, context: Uint8Array): Promise<Uint8Array>;
}

export interface CopyVault {
  /** Whose copy is on this phone; null when there is none. Rejects when the Keychain does not answer. */
  owner(): Promise<CopyOwner | null>;
  /**
   * The copy's text, or null when there is none for this person. One that cannot be opened is deleted. Rejects when the
   * Keychain or the disk does not answer: then nothing is known, and nothing is deleted.
   */
  read(userId: string): Promise<{ householdId: string; text: string } | null>;
  /** `stillOurs` is asked right before anything is written: false writes nothing. */
  write(owner: CopyOwner, text: string, stillOurs: () => boolean): Promise<void>;
  /** Rejects when anything of it may still be there. */
  delete(): Promise<void>;
}

/** The Keychain item's name, per environment as every other item (auth/token-store.ts). */
export const savedCopyKey = (environment: string): string => `cellr.saved-copy.${environment}`;

interface Item extends CopyOwner {
  key: string;
}

function itemOf(raw: string | null): Item | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<Item> | null;
    if (!value?.key || !value.userId || !value.householdId) return null;
    return { key: value.key, userId: value.userId, householdId: value.householdId };
  } catch {
    return null;
  }
}

export function createCopyVault(deps: {
  storage: SecureStorage;
  key: string;
  file: CopyFile;
  cipher: Cipher;
}): CopyVault {
  const { storage, key: name, file, cipher } = deps;
  const context = ({ userId, householdId }: CopyOwner) =>
    new TextEncoder().encode(`${name}:${userId}:${householdId}`);
  const remove = async () => {
    const failures: unknown[] = [];
    for (const part of [() => storage.deleteItem(name), () => file.delete()])
      await part().catch((error: unknown) => failures.push(error));
    if (failures.length > 0) throw failures[0];
  };
  return {
    async owner() {
      const item = itemOf(await storage.getItem(name));
      return item && { userId: item.userId, householdId: item.householdId };
    },
    async read(userId) {
      const item = itemOf(await storage.getItem(name));
      const sealed = await file.read();
      if (!sealed) return null;
      if (!item || item.userId !== userId) {
        await remove();
        return null;
      }
      try {
        const plain = await cipher.open(sealed, item.key, context(item));
        return { householdId: item.householdId, text: utf8Text(plain) };
      } catch {
        await remove();
        return null;
      }
    },
    async write(owner, text, stillOurs) {
      let item = itemOf(await storage.getItem(name));
      if (item?.userId !== owner.userId || item.householdId !== owner.householdId) {
        const key = await cipher.newKey();
        if (!stillOurs()) return;
        item = { key, userId: owner.userId, householdId: owner.householdId };
        await storage.setItem(name, JSON.stringify(item));
      }
      const sealed = await cipher.seal(new TextEncoder().encode(text), item.key, context(owner));
      if (!stillOurs()) return;
      await file.write(sealed);
    },
    delete: remove,
  };
}
