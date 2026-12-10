import { readFile } from "node:fs/promises";
import { UsageError } from "./errors";
import { objectId } from "./paths";

/**
 * The privacy ledger's exclusion list (docs/BACKUP-RECOVERY.md §7.6): objects deleted after the restore point, which a
 * restore must not bring back. One JSON array [bucket, key] per line. It names files: it stays in the restore's
 * private folder and is deleted with it.
 */
export function parseExcludeList(text: string): Set<string> {
  const out = new Set<string>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let v: unknown;
    try {
      v = JSON.parse(line);
    } catch {
      v = null;
    }
    if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== "string" || typeof v[1] !== "string")
      throw new UsageError("--exclude-list: every line must be a JSON [bucket, key]");
    out.add(objectId(v[0], v[1]));
  }
  return out;
}

export const readExcludeList = async (file: string): Promise<Set<string>> =>
  parseExcludeList(await readFile(file, "utf8"));
