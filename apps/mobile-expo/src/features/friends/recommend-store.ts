import type { ApiClient } from "../../api/client";
import { createWrite, type WriteState } from "../../api/write-runner";
import { newSubmission, sendToEach, tried, underWay, type Submission } from "./recommend-send";

/**
 * RECOMMENDATIONS NOT FINISHED YET, held outside the wine's page (runtime.ts), as the asks for a wine's profile are
 * (features/cellar/insight-asks.ts): one per person, household and vintage. Without it a page that is left would lose
 * the submission's key with who has it and who may have it: the same choice made again would get a new key and arrive
 * twice, and a failure after leaving would never be told.
 *
 * - It goes when everyone chosen has it, when the person gives it up, and with every wipe (wipe.ts), also when the
 *   server says that the session is someone else's (runtime.ts). What was only ticked or typed goes with the page.
 * - While it is unclear whether someone has it, the text is FROZEN: the key makes the server answer a repeat with
 *   the first delivery, so a changed text would be lost without a word. Who was sent to is fixed as well: whoever may
 *   have it is not ticked like the others, but sent the same again, each on their own, or not at all.
 * - Someone who is no friend any more is never sent to: the server would refuse it and end the round. When they may
 *   have it, the person can leave it at that (`dismiss`), so that the rest can still be finished.
 */
export interface Recommending {
  submission: Submission;
  /** Ticked, and not sent to yet. */
  picked: readonly string[];
  note: string;
  write: WriteState<Submission>;
  /** How many got it, once everyone did, until the page shows the sheet again. */
  finished: number | null;
}

/** One round, for a tap. Everything in it is captured when it starts. */
export interface RecommendRound {
  api: ApiClient;
  householdId: string;
  vintageId: string;
  /** Whether the person is still in that household here (api/query-cache.ts, `stillInHousehold`). */
  stillHere: () => boolean;
  /** Whom to send to: those ticked, or one of those who may have it. */
  to: readonly string[];
  /** Who my friends are now. Nobody else is sent to, or waited for. */
  friends: readonly string[];
}

export interface Recommendings {
  state(key: string): Recommending;
  /** A page shows it, from now until the returned function is called. */
  subscribe(key: string, listener: () => void): () => void;
  /** Ignored while a round is on its way; the text also while it is frozen. */
  edit(key: string, change: { picked?: readonly string[]; note?: string }): void;
  send(key: string, round: RecommendRound): Promise<void>;
  /**
   * Leaves it at "we don't know" for someone who may have it and is no friend any more; the last one finishes it.
   * Ignored while a round is on its way, and for a friend: they can be sent the same again.
   */
  dismiss(key: string, friendId: string, friends: readonly string[]): void;
  /**
   * The friends list was read again: whoever is ticked and not on it is let go, and when they were the last one that
   * finishes it. Nothing changes while a round is on its way, or when everyone ticked is still a friend.
   */
  settle(key: string, friends: readonly string[]): void;
  /** Forgets it, unless a round is on its way. */
  giveUp(key: string): void;
  /** Forgets all of them: what is still on its way is neither kept nor shown. */
  clear(): void;
}

export const recommendKey = (id: {
  userId: string;
  householdId: string | null;
  vintageId: string;
}): string => JSON.stringify([id.userId, id.householdId, id.vintageId]);

/** Whether the text can no longer be changed. */
export const noteFrozen = (r: Recommending): boolean => r.submission.unsure.length > 0;

const EMPTY: Recommending = {
  submission: newSubmission(""),
  picked: [],
  note: "",
  write: { status: "idle" },
  finished: null,
};

/**
 * Finished when something was sent, nobody is unclear and no friend is still ticked. Who stopped being a friend is not
 * waited for.
 */
function settled(state: Recommending, friends: readonly string[]): Recommending {
  const { delivered, unsure } = state.submission;
  const picked = state.picked.filter((id) => friends.includes(id));
  return underWay(state.submission) && unsure.length + picked.length === 0
    ? { ...EMPTY, finished: delivered.length }
    : { ...state, picked };
}

interface Entry {
  state: Recommending;
  run: ReturnType<typeof createWrite<Submission>>["run"];
}

export function createRecommendings(newKey: () => string): Recommendings {
  const entries = new Map<string, Entry>();
  const watchers = new Map<string, Set<() => void>>();
  const tell = (key: string) => {
    for (const listener of [...(watchers.get(key) ?? [])]) listener();
  };
  const pending = (entry: Entry) => entry.state.write.status === "pending";
  /** Nobody looks at it: only what still has something to tell stays. */
  const tidy = (key: string) => {
    const entry = entries.get(key);
    if (!entry || watchers.has(key) || pending(entry)) return;
    if (underWay(entry.state.submission) && entry.state.finished === null) return;
    if (entry.state.write.status === "failed") return;
    entries.delete(key);
  };
  const open = (key: string): Entry => {
    const known = entries.get(key);
    if (known && known.state.finished === null) return known;
    const current = () => entries.get(key) === entry;
    const write = createWrite<Submission>({
      current,
      onChange: (next) => {
        if (!current()) return;
        entry.state = { ...entry.state, write: next };
        tell(key);
      },
    });
    const entry: Entry = {
      state: { ...EMPTY, submission: newSubmission(newKey()) },
      run: write.run,
    };
    entries.set(key, entry);
    return entry;
  };
  const drop = (key: string) => {
    if (entries.delete(key)) tell(key);
  };

  return {
    state: (key) => entries.get(key)?.state ?? EMPTY,
    subscribe(key, listener) {
      const mine = () => listener(); // the same function twice is two pages
      const all = watchers.get(key) ?? new Set();
      watchers.set(key, all.add(mine));
      return () => {
        all.delete(mine);
        if (all.size === 0 && watchers.get(key) === all) watchers.delete(key);
        tidy(key);
      };
    },
    edit(key, change) {
      const entry = open(key);
      if (pending(entry)) return;
      const had = tried(entry.state.submission);
      entry.state = {
        ...entry.state,
        ...(change.picked ? { picked: change.picked.filter((id) => !had.includes(id)) } : {}),
        ...(change.note !== undefined && !noteFrozen(entry.state) ? { note: change.note } : {}),
      };
      tell(key);
    },
    async send(key, { api, householdId, vintageId, stillHere, to, friends }) {
      const entry = open(key);
      const still = to.filter((id) => friends.includes(id));
      if (pending(entry) || still.length === 0) return;
      const { submission } = entry.state;
      await entry.run(() =>
        sendToEach(
          api,
          submission,
          { vintageId, note: entry.state.note.trim(), householdId, stillHere },
          still,
          (next) => {
            const had = tried(next);
            entry.state = {
              ...entry.state,
              submission: next,
              picked: entry.state.picked.filter((id) => !had.includes(id)),
            };
            if (entries.get(key) === entry) tell(key);
          },
        ),
      );
      if (entries.get(key) !== entry) return;
      if (entry.state.write.status === "done") {
        entry.state = settled(entry.state, friends);
        tell(key);
      }
      tidy(key);
    },
    dismiss(key, friendId, friends) {
      const entry = entries.get(key);
      if (!entry || pending(entry) || friends.includes(friendId)) return;
      const { submission } = entry.state;
      if (!submission.unsure.includes(friendId)) return;
      const next: Submission = {
        ...submission,
        unsure: submission.unsure.filter((id) => id !== friendId),
        dismissed: [...submission.dismissed, friendId],
      };
      entry.state = settled({ ...entry.state, submission: next }, friends);
      tell(key);
      tidy(key);
    },
    settle(key, friends) {
      const entry = entries.get(key);
      if (!entry || pending(entry)) return;
      if (entry.state.picked.every((id) => friends.includes(id))) return;
      entry.state = settled(entry.state, friends);
      tell(key);
      tidy(key);
    },
    giveUp(key) {
      const entry = entries.get(key);
      if (entry && !pending(entry)) drop(key);
    },
    clear: () => [...entries.keys()].forEach(drop),
  };
}
