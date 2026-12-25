import { wijnkelderFileText, type WijnkelderBackup } from "@cellr/domain";

/** Whether a backup's bottles are in the cellar already: the same comparison as the website's (import-overlap.ts). */
export {
  bottlesPresent as present,
  bottlesTotal as total,
  cellarBottles,
  plannedBottles,
  type BottleTally as Tally,
} from "@cellr/domain";

/**
 * A backup's fingerprint, to know the same file again: 53 bits over the fixed part of it that the server's hash is of
 * too (cyrb53), and its length. Not a secret and not a proof; it only makes the app ask first. The date the old app
 * writes in the file is not in it, so the same cellar saved twice is one file here, and so it is after an update.
 */
export function fingerprint(backup: WijnkelderBackup): string {
  const text = wijnkelderFileText(backup);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `${hash.toString(36)}-${text.length.toString(36)}`;
}
