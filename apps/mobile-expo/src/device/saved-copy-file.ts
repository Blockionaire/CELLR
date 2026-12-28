import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import type { Cipher, CopyFiles } from "../offline/vault";

/**
 * The saved copy's files (docs/mobile/SAVED-CELLAR.md), in the app's own `Library/Caches`: iOS leaves that folder out of
 * iCloud and computer back-ups, and keeps it from other apps. It may also clear it when the phone is full: then the
 * copy is gone until the next time there is a connection. iOS's own file protection covers it from the first unlock on;
 * the encryption below, with a key the Keychain gives only while the phone is unlocked, covers the rest.
 *
 * Each is written next to the old one and then moved over it, so a file is never half written. iOS deletes the old one for
 * that move, so a kill right there loses that one file: the copy, or that wine's page, is then fetched again. (A file that
 * is nowhere else needs more: scan/batch-disk.ts.) An app
 * from before the pages had files of their own wrote one `<environment>.bin`: `keepOnly` deletes that as well.
 */
const FOLDER = "SavedCellar";

export function savedCopyFiles(environment: string): CopyFiles {
  const folder = () => new Directory(Paths.cache, FOLDER);
  const nameOf = (part: string) => `${environment}.${part}.bin`;
  const half = () => new File(folder(), `${environment}.new`);
  return {
    async read(name) {
      const file = new File(folder(), nameOf(name));
      return file.exists ? await file.bytes() : null;
    },
    async write(name, bytes) {
      const dir = folder();
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const next = half();
      if (next.exists) next.delete();
      next.create();
      next.write(bytes);
      await next.move(new File(folder(), nameOf(name)), { overwrite: true });
    },
    async keepOnly(names) {
      const dir = folder();
      if (!dir.exists) return;
      const kept = new Set(names.map(nameOf));
      for (const entry of dir.list())
        if (entry.name.startsWith(`${environment}.`) && !kept.has(entry.name)) entry.delete();
    },
    async delete() {
      // the whole folder: also what a kill halfway left
      const dir = folder();
      if (dir.exists) dir.delete();
    },
  };
}

/** AES-256-GCM by iOS's CryptoKit, through expo-crypto. The key's text is what the Keychain keeps. */
export const copyCipher: Cipher = {
  async newKey() {
    return (await AESEncryptionKey.generate(AESKeySize.AES256)).encoded("base64");
  },
  async seal(plain, key, context) {
    const sealed = await aesEncryptAsync(plain, await AESEncryptionKey.import(key, "base64"), {
      additionalData: context,
    });
    return sealed.combined();
  },
  async open(sealed, key, context) {
    return aesDecryptAsync(
      AESSealedData.fromCombined(sealed),
      await AESEncryptionKey.import(key, "base64"),
      { additionalData: context },
    );
  },
};
