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

/** `tooLarge`: there is no copy because their cellar does not fit in one, which the app then says. */
export type KnownOwner = CopyOwner & { tooLarge: boolean };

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
  /** Whose copy (and so whose pictures) this phone has; null when not known. Rejects when the Keychain does not answer. */
  owner(): Promise<KnownOwner | null>;
  /**
   * The copy's text, or null when there is none for this person. One that cannot be opened is deleted. Rejects when the
   * Keychain or the disk does not answer: then nothing is known, and nothing is deleted.
   */
  read(userId: string): Promise<{ householdId: string; text: string } | null>;
  /**
   * `copy`: its text in UTF-8, or null when their cellar is too large for one: an older copy then goes, and only that is
   * kept. `stillOurs` is asked right before anything is written: false writes nothing.
   */
  write(owner: CopyOwner, copy: Uint8Array | null, stillOurs: () => boolean): Promise<void>;
  /** Rejects when anything of it may still be there. */
  delete(): Promise<void>;
}

/** The Keychain item's name, per environment as every other item (auth/token-store.ts). */
export const savedCopyKey = (environment: string): string => `cellr.saved-copy.${environment}`;

interface Item extends CopyOwner {
  key: string;
  tooLarge?: true;
}

function itemOf(raw: string | null): Item | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<Item> | null;
    if (!value?.key || !value.userId || !value.householdId) return null;
    const { key, userId, householdId, tooLarge } = value;
    return { key, userId, householdId, ...(tooLarge === true && { tooLarge }) };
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
      return (
        item && {
          userId: item.userId,
          householdId: item.householdId,
          tooLarge: item.tooLarge ?? false,
        }
      );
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
    async write(owner, copy, stillOurs) {
      let item = itemOf(await storage.getItem(name));
      const theirs = item?.userId === owner.userId && item.householdId === owner.householdId;
      const tooLarge = copy === null;
      if (!item || !theirs || (item.tooLarge ?? false) !== tooLarge) {
        const key = item && theirs ? item.key : await cipher.newKey();
        if (!stillOurs()) return;
        const { userId, householdId } = owner;
        item = { key, userId, householdId, ...(tooLarge && { tooLarge }) };
        await storage.setItem(name, JSON.stringify(item));
      }
      if (copy === null) return file.delete();
      const sealed = await cipher.seal(copy, item.key, context(owner));
      if (!stillOurs()) return;
      await file.write(sealed);
    },
    delete: remove,
  };
}
