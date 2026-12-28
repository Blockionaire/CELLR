import type { SecureStorage } from "../auth/token-store";
import { utf8Text } from "../features/import/read";

/**
 * WHERE THE SAVED COPY LIES (docs/mobile/SAVED-CELLAR.md): encrypted files in a folder no back-up takes
 * (device/saved-copy-file.ts), and in the Keychain their one key with whose copy it is. The key belongs to that person in
 * that household: another one gets a new key, so what older files held is lost with it. The list is one file, without
 * which there is no copy; the pages are the other parts (pages.ts).
 *
 * The key goes first and the files after it: a file without its key is noise.
 */
export interface CopyOwner {
  userId: string;
  householdId: string;
}

/** `tooLarge`: there is no copy because their cellar does not fit in one, which the app then says. */
export type KnownOwner = CopyOwner & { tooLarge: boolean };

/** The files, by name. `write` replaces one whole or not at all. */
export interface CopyFiles {
  read(name: string): Promise<Uint8Array | null>;
  write(name: string, bytes: Uint8Array): Promise<void>;
  /** Deletes every other file, whatever wrote it: a kill halfway, an older version of the app. */
  keepOnly(names: readonly string[]): Promise<void>;
  /** All of them. */
  delete(): Promise<void>;
}

/** The list's file. */
export const LIST = "list";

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
   * The list's text, or null when there is none for this person: then no other file stays either. One that cannot be
   * opened is deleted, with everything. Rejects when the Keychain or the disk does not answer: then nothing is known,
   * and nothing is deleted.
   */
  read(userId: string): Promise<{ householdId: string; text: string; bytes: number } | null>;
  /**
   * `list`: its text in UTF-8, or null when their cellar is too large for a copy: an older one then goes, and only that
   * is kept. `stillOurs` is asked right before anything is written: false writes nothing.
   */
  write(owner: CopyOwner, list: Uint8Array | null, stillOurs: () => boolean): Promise<void>;
  /** Another part. Null when it is not there or cannot be opened. */
  readPart(owner: CopyOwner, name: string): Promise<Uint8Array | null>;
  writePart(
    owner: CopyOwner,
    name: string,
    bytes: Uint8Array,
    stillOurs: () => boolean,
  ): Promise<void>;
  /** Deletes every file that is not the list and not named. */
  keepOnly(names: readonly string[]): Promise<void>;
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
  files: CopyFiles;
  cipher: Cipher;
}): CopyVault {
  const { storage, key: name, files, cipher } = deps;
  // the part's name too: a file is only what it is called
  const context = ({ userId, householdId }: CopyOwner, part: string) =>
    new TextEncoder().encode(`${name}:${userId}:${householdId}:${part}`);
  const isOf = (item: Item | null, owner: CopyOwner): item is Item =>
    item?.userId === owner.userId && item.householdId === owner.householdId;
  const remove = async () => {
    const failures: unknown[] = [];
    for (const part of [() => storage.deleteItem(name), () => files.delete()])
      await part().catch((error: unknown) => failures.push(error));
    if (failures.length > 0) throw failures[0];
  };
  /** Their key: the one there is, or a new one, and then nothing that was sealed with another stays. Null: not theirs any more. */
  const keyFor = async (owner: CopyOwner, tooLarge: boolean | null, stillOurs: () => boolean) => {
    const item = itemOf(await storage.getItem(name));
    const theirs = isOf(item, owner);
    if (theirs && (tooLarge === null || (item.tooLarge ?? false) === tooLarge)) return item.key;
    const key = theirs ? item.key : await cipher.newKey();
    if (!stillOurs()) return null;
    if (!theirs) await files.keepOnly([]);
    const { userId, householdId } = owner;
    const next: Item = { key, userId, householdId, ...(tooLarge && { tooLarge }) };
    await storage.setItem(name, JSON.stringify(next));
    return key;
  };
  const seal = async (
    owner: CopyOwner,
    part: string,
    key: string | null,
    bytes: Uint8Array,
    stillOurs: () => boolean,
  ) => {
    if (key === null) return;
    const sealed = await cipher.seal(bytes, key, context(owner, part));
    if (stillOurs()) await files.write(part, sealed);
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
      const sealed = await files.read(LIST);
      if (!sealed) {
        await files.keepOnly([]);
        return null;
      }
      if (!item || item.userId !== userId) {
        await remove();
        return null;
      }
      try {
        const plain = await cipher.open(sealed, item.key, context(item, LIST));
        return { householdId: item.householdId, text: utf8Text(plain), bytes: plain.length };
      } catch {
        await remove();
        return null;
      }
    },
    async write(owner, list, stillOurs) {
      const key = await keyFor(owner, list === null, stillOurs);
      if (list !== null) await seal(owner, LIST, key, list, stillOurs);
      else if (key !== null) await files.delete();
    },
    async readPart(owner, part) {
      const item = itemOf(await storage.getItem(name));
      const sealed = isOf(item, owner) ? await files.read(part) : null;
      if (!item || !sealed) return null;
      return cipher.open(sealed, item.key, context(owner, part)).catch(() => null);
    },
    async writePart(owner, part, bytes, stillOurs) {
      await seal(owner, part, await keyFor(owner, null, stillOurs), bytes, stillOurs);
    },
    keepOnly: (names) => files.keepOnly([LIST, ...names]),
    delete: remove,
  };
}
