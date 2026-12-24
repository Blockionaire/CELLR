import type { SecureStorage } from "../../auth/token-store";

/**
 * WHICH BACKUPS THIS PHONE SENT, so that the same file is never brought over a second time without a word: also when
 * the app was closed before the answer came, and for a backup with only opened bottles, which the cellar cannot show
 * (overlap.ts). Per person and household: the file's fingerprint, when it was sent and whether an answer came.
 * Nothing of the file itself. In one Keychain item (the app has no other storage that outlives a restart), wiped with
 * everything else (wipe.ts).
 *
 * It also holds that a backup is being read right now: iOS ends an app that takes too much memory without a word, and
 * the next launch can then say what happened (`interrupted`).
 *
 * TWO CLOCKS. The phone's own can be set, or jump, at any moment; how long this launch has been running cannot. So how
 * long the server may still be busy (`busyFor`) is counted on the latter for as long as the app lives, and the phone's
 * clock is only asked how much of it is left when a mark comes from an earlier launch. A clock that then stands before
 * the mark says nothing: the whole time is waited again. One set far ahead meanwhile cannot be told from time that
 * went by: it ends the wait too early, but the mark stays, and with it the question before anything is sent.
 *
 * Only ever a reason to ask first: when the item cannot be read or written, the comparison with the cellar is what is
 * left, and nothing is stopped or lost by it.
 */
export interface ImportMark {
  userId: string;
  householdId: string;
  /** overlap.ts, `fingerprint`. */
  file: string;
  /** When this was last known: sent, given up on, or answered (epoch milliseconds). */
  at: number;
  /** For how long after `at` the server may still be working on it, whatever became of it (flow.ts, SETTLE_MS). */
  busyFor: number;
  /** `sent`: on its way, or no answer came. `done`: the server said it is in. */
  state: "sent" | "done";
}

export type MarkOwner = Pick<ImportMark, "userId" | "householdId">;

export interface ImportMarks {
  /** Those of this person and household, newest first. Never rejects. */
  of(owner: MarkOwner): Promise<readonly ImportMark[]>;
  /** Whether the server may still be working on one of them whose answer never came. Never rejects. */
  busy(owner: MarkOwner): Promise<boolean>;
  /** Keeps it, in the place of an earlier one of the same file. Never rejects. */
  put(mark: ImportMark): Promise<void>;
  /** That file was certainly not brought over. Never rejects. */
  remove(owner: MarkOwner, file: string): Promise<void>;
  /** A backup is about to be read. Never rejects. */
  startReading(owner: MarkOwner): Promise<void>;
  /** It was read, or refused. Never rejects. */
  doneReading(owner: MarkOwner): Promise<void>;
  /** Whether an earlier launch ended while it was reading a backup; said once. Never rejects. */
  interrupted(owner: MarkOwner): Promise<boolean>;
  /** Forgets every one, also in the Keychain (a cleaner): rejects when the item could not be deleted. */
  clear(): Promise<void>;
}

/** The most that are kept: the oldest goes first. */
const MAX_MARKS = 10;

/** The Keychain key, per environment, like the session's (auth/token-store.ts). */
export const importMarksKey = (environment: string): string => `cellr.imports.${environment}`;

/** "A backup is being read", kept among the marks. */
interface Reading extends MarkOwner {
  state: "reading";
  at: number;
}
type Kept = ImportMark | Reading;
const isSent = (mark: Kept): mark is ImportMark => mark.state !== "reading";

const isKept = (value: unknown): value is Kept => {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.userId === "string" &&
    typeof m.householdId === "string" &&
    typeof m.at === "number" &&
    (m.state === "reading" ||
      (typeof m.file === "string" &&
        typeof m.busyFor === "number" &&
        (m.state === "sent" || m.state === "done")))
  );
};

export interface Clocks {
  /** The phone's clock (epoch milliseconds): the only one that means something in the next launch. */
  now: () => number;
  /**
   * Milliseconds since some moment in this launch: never set, never back. It runs on while the phone is locked: React
   * Native's `performance.now()` is C++'s steady_clock (react/timing/primitives.h), which counts sleep on Apple's
   * systems (libc++, CLOCK_MONOTONIC_RAW).
   */
  running: () => number;
}

export const CLOCKS: Clocks = { now: () => Date.now(), running: () => performance.now() };

export function createImportMarks(
  persist: { storage: SecureStorage; key: string },
  { now, running }: Clocks = CLOCKS,
): ImportMarks {
  const { storage, key } = persist;
  /** Null: not read yet in this launch. */
  let marks: Kept[] | null = null;
  /** Until when, on this launch's own clock, the server may be busy with each: noted when it is kept or first read. */
  const busyUntil = new WeakMap<ImportMark, number>();
  const note = (mark: ImportMark) => {
    const since = now() - mark.at;
    const left = since < 0 ? mark.busyFor : Math.max(0, mark.busyFor - since);
    busyUntil.set(mark, running() + left);
  };
  /** The readings begun in this launch: those did not end with an earlier one. */
  const reading = new Set<string>();
  /** One at a time, in the order asked, so a wipe clears what was written before it. */
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };
  const load = async (): Promise<Kept[]> => {
    if (marks) return marks;
    try {
      const text = await storage.getItem(key);
      const read: unknown = text ? JSON.parse(text) : [];
      marks = Array.isArray(read) ? read.filter(isKept) : [];
      marks.filter(isSent).forEach(note);
    } catch {
      return []; // not remembered as empty: read again the next time
    }
    return marks;
  };
  const save = async (next: Kept[]) => {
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
  const nameOf = (owner: MarkOwner) => `${owner.userId}:${owner.householdId}`;
  /** Forgets that a backup is being read; whether there was anything to forget. */
  const stopReading = async (owner: MarkOwner): Promise<boolean> => {
    const all = await load();
    const left = all.filter((m) => isSent(m) || !same(m, owner));
    if (left.length === all.length) return false;
    await save(left);
    return true;
  };
  return {
    of: (owner) =>
      inTurn(async () =>
        (await load())
          .filter(isSent)
          .filter((m) => same(m, owner))
          .sort((a, b) => b.at - a.at),
      ),
    busy: (owner) =>
      inTurn(async () =>
        (await load())
          .filter(isSent)
          .some(
            (m) =>
              same(m, owner) && m.state === "sent" && running() < (busyUntil.get(m) ?? Infinity),
          ),
      ),
    put: (mark) => {
      note(mark); // now, not when its turn comes
      return inTurn(async () => {
        const others = (await load()).filter(
          (m) => !(isSent(m) && same(m, mark) && m.file === mark.file),
        );
        await save([mark, ...others].slice(0, MAX_MARKS)); // by turn, not by a clock that can be set back
      });
    },
    remove: (owner, file) =>
      inTurn(async () => {
        const all = await load();
        const left = all.filter((m) => !(isSent(m) && same(m, owner) && m.file === file));
        if (left.length !== all.length) await save(left);
      }),
    startReading: (owner) =>
      inTurn(async () => {
        reading.add(nameOf(owner));
        const others = (await load()).filter((m) => isSent(m) || !same(m, owner));
        const { userId, householdId } = owner;
        await save([{ userId, householdId, state: "reading", at: now() }, ...others]);
      }),
    doneReading: (owner) =>
      inTurn(async () => {
        reading.delete(nameOf(owner));
        await stopReading(owner);
      }),
    interrupted: (owner) =>
      inTurn(async () => !reading.has(nameOf(owner)) && (await stopReading(owner))),
    clear: () =>
      inTurn(async () => {
        reading.clear();
        marks = [];
        await storage.deleteItem(key);
      }),
  };
}
