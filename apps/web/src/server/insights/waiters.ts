import "server-only";
import type { DomainError } from "@cellr/domain";
import type { AiSpendKey } from "@/server/privileged/ai-spend-claims";

/**
 * This many requests may wait for one answer that another request is paying for. Waiting costs a connection and two
 * small database questions every two seconds, for up to a minute, and spends nothing from the person's AI allowance;
 * so it needs a bound of its own. A second tap, a second device and another member fit; whoever comes after them is
 * told at once that it is being looked up.
 */
export const MAX_WAITERS = 4;

/** One request that waits. `outcome`: how the request it waited for ended, when that is known here. */
export interface Waiter {
  outcome: DomainError | null;
  leave: () => void;
}

/**
 * Who waits for which paid answer IN THIS SERVER PROCESS. The hosting may run more than one, each with a count of its
 * own, and a waiter never hears from a holder in another one: the bound is per process, and the outcome is an extra.
 * What must hold everywhere (one payment) is the database's claim, never this.
 */
export function createWaitingRoom(max: number = MAX_WAITERS) {
  const rooms = new Map<string, Set<Waiter>>();
  const nameOf = (key: AiSpendKey) => `${key.householdId}:${key.vintageId}:${key.kind}`;
  return {
    /** A place to wait, given back with `leave`; null when there is none left. */
    enter(key: AiSpendKey): Waiter | null {
      const name = nameOf(key);
      const room = rooms.get(name) ?? new Set<Waiter>();
      if (room.size >= max) return null;
      const waiter: Waiter = {
        outcome: null,
        leave: () => {
          room.delete(waiter);
          if (room.size === 0 && rooms.get(name) === room) rooms.delete(name);
        },
      };
      room.add(waiter);
      rooms.set(name, room);
      return waiter;
    },
    /** Tells whoever waits here at this moment how it ended; a later request hears nothing of it. */
    tell(key: AiSpendKey, outcome: DomainError): void {
      for (const waiter of rooms.get(nameOf(key)) ?? []) waiter.outcome = outcome;
    },
    /** How many answers are waited for here. */
    get size(): number {
      return rooms.size;
    },
  };
}
export type WaitingRoom = ReturnType<typeof createWaitingRoom>;
