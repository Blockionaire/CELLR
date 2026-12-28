import type { KeptAnswer } from "./batch-kept";

/**
 * WHAT WAS SAID ABOUT A KEPT BATCH SINCE THE APP STARTED (docs/mobile/KEPT-BATCH.md): in memory only, and outside every
 * screen (runtime.ts), so that a household that changes, or a screen drawn anew, does not begin it again.
 */
export interface BatchStart {
  /**
   * The question to ask over the tabs now, or null. Once per start for each person: what comes in its way (the scanner,
   * which asks itself, another sheet, the keyboard) counts as asked too.
   */
  ask(at: {
    userId: string;
    answer: KeptAnswer | null;
    where: "tabs" | "scanner" | "elsewhere";
    /** Another sheet or the keyboard is there. */
    covered: boolean;
  }): Asked | null;
  /** Something new is to be said to them: the batch they had open is one of another household now, and waits. */
  again(userId: string): void;
  /** They tapped "Continue": the scanner may open this batch, and no other, without asking again. */
  goAhead(userId: string, batch: Extract<KeptAnswer, { status: "kept" }>): void;
  /** Whether the scanner may open what it found without asking. Answers yes once at most, and forgets it either way. */
  mayOpen(userId: string, answer: KeptAnswer): boolean;
}

/** What there is something to ask or say about. One of a newer app is not: Bulk Scan says that. */
export type Asked = Exclude<KeptAnswer, { status: "none" } | { status: "newer" }>;

/** How long the scanner may take to come after "Continue": what opens it later is not that tap. */
export const GO_AHEAD_MS = 60_000;

export function createBatchStart(now: () => number = Date.now): BatchStart {
  const asked = new Set<string>();
  let allowed: { userId: string; startedAt: number; at: number } | null = null;
  return {
    ask({ userId, answer, where, covered }) {
      if (asked.has(userId)) return null;
      const found =
        answer === null || answer.status === "none" || answer.status === "newer" ? null : answer;
      if (where !== "scanner" && (where !== "tabs" || !found)) return null;
      asked.add(userId);
      return where === "scanner" || covered ? null : found;
    },
    again: (userId) => void asked.delete(userId),
    goAhead: (userId, { startedAt }) => void (allowed = { userId, startedAt, at: now() }),
    mayOpen(userId, answer) {
      const said = allowed;
      allowed = null;
      return (
        answer.status === "kept" &&
        said?.userId === userId &&
        said.startedAt === answer.startedAt &&
        Math.abs(now() - said.at) <= GO_AHEAD_MS
      );
    },
  };
}
