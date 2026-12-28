import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import type { Cipher, CopyFile } from "../offline/vault";

/**
 * The saved copy's file (docs/mobile/SAVED-CELLAR.md), in the app's own `Library/Caches`: iOS leaves that folder out of
 * iCloud and computer back-ups, and keeps it from other apps. It may also clear it when the phone is full: then the
 * copy is gone until the next time there is a connection. iOS's own file protection covers it from the first unlock on;
 * the encryption below, with a key the Keychain gives only while the phone is unlocked, covers the rest.
 *
 * Written next to the old one and then moved over it, so that a kill halfway leaves the old copy whole.
 */
const FOLDER = "SavedCellar";

export function savedCopyFile(environment: string): CopyFile {
  const folder = () => new Directory(Paths.cache, FOLDER);
  const copy = () => new File(folder(), `${environment}.bin`);
  const half = () => new File(folder(), `${environment}.new`);
  return {
    async read() {
      const file = copy();
      return file.exists ? await file.bytes() : null;
    },
    async write(bytes) {
      const dir = folder();
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const next = half();
      if (next.exists) next.delete();
      next.create();
      next.write(bytes);
      await next.move(copy(), { overwrite: true });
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
