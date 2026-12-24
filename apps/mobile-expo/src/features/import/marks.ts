import type { SecureStorage } from "../../auth/token-store";

/**
 * WHICH BACKUPS THIS PHONE SENT, so that the same file is never brought over a second time without a word: also when
 * the app was closed before the answer came, and for a backup with only opened bottles, which the cellar cannot show
 * (overlap.ts). Per person and household: the file's fingerprint, when it was sent and whether an answer came.
 * Nothing of the file itself. In one Keychain item (the app has no other storage that outlives a restart), wiped with
 * everything else (wipe.ts).
 *
 * Only ever a reason to ask first: when the item cannot be read or written, the comparison with the cellar is what is
 * left, and nothing is stopped or lost by it.
 */
export interface ImportMark {
  userId: string;
  householdId: string;
  /** overlap.ts, `fingerprint`. */
  file: string;
  /** When it was sent (epoch milliseconds). */
  at: number;
  /** `sent`: on its way, or no answer came. `done`: the server said it is in. */
  state: "sent" | "done";
}

export type MarkOwner = Pick<ImportMark, "userId" | "householdId">;

export interface ImportMarks {
  /** Those of this person and household, newest first. Never rejects. */
  of(owner: MarkOwner): Promise<readonly ImportMark[]>;
  /** Keeps it, in the place of an earlier one of the same file. Never rejects. */
  put(mark: ImportMark): Promise<void>;
  /** That file was certainly not brought over. Never rejects. */
  remove(owner: MarkOwner, file: string): Promise<void>;
  /** Forgets every one, also in the Keychain (a cleaner): rejects when the item could not be deleted. */
  clear(): Promise<void>;
}

/** The most that are kept: the oldest goes first. */
const MAX_MARKS = 10;

/** The Keychain key, per environment, like the session's (auth/token-store.ts). */
export const importMarksKey = (environment: string): string => `cellr.imports.${environment}`;

const isMark = (value: unknown): value is ImportMark => {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.userId === "string" &&
    typeof m.householdId === "string" &&
    typeof m.file === "string" &&
    typeof m.at === "number" &&
    (m.state === "sent" || m.state === "done")
  );
};

export function createImportMarks(persist: { storage: SecureStorage; key: string }): ImportMarks {
  const { storage, key } = persist;
  /** Null: not read yet in this launch. */
  let marks: ImportMark[] | null = null;
  /** One at a time, in the order asked, so a wipe clears what was written before it. */
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };
  const load = async (): Promise<ImportMark[]> => {
    if (marks) return marks;
    try {
      const text = await storage.getItem(key);
      const read: unknown = text ? JSON.parse(text) : [];
      marks = Array.isArray(read) ? read.filter(isMark) : [];
    } catch {
      return []; // not remembered as empty: read again the next time
    }
    return marks;
  };
  const save = async (next: ImportMark[]) => {
    marks = next;
    try {
      if (next.length > 0) await storage.setItem(key, JSON.stringify(next));
      else await storage.deleteItem(key);
    } catch {
      // kept in memory for this launch
    }
  };
  const same = (a: MarkOwner, b: MarkOwner) =>
    a.userId === b.userId && a.householdId === b.householdId;
  return {
    of: (owner) =>
      inTurn(async () => (await load()).filter((m) => same(m, owner)).sort((a, b) => b.at - a.at)),
    put: (mark) =>
      inTurn(async () => {
        const others = (await load()).filter((m) => !(same(m, mark) && m.file === mark.file));
        await save([mark, ...others].sort((a, b) => b.at - a.at).slice(0, MAX_MARKS));
      }),
    remove: (owner, file) =>
      inTurn(async () => {
        const all = await load();
        const left = all.filter((m) => !(same(m, owner) && m.file === file));
        if (left.length !== all.length) await save(left);
      }),
    clear: () =>
      inTurn(async () => {
        marks = [];
        await storage.deleteItem(key);
      }),
  };
}
