import type { AskFor, AskKind, AskState, InsightAsk } from "./insight-ask";

/**
 * THE ASKS UNDER WAY, held outside the screens (runtime.ts), as the scan in progress is (scan/store.ts): one per person,
 * household, vintage and kind. An ask can cost money, so a page that is left and opened again, or that is open twice,
 * shows the ask that is on its way instead of offering a second one.
 *
 * An entry is made by a tap and goes when its ask is settled and no page shows it. One that ended unclear stays: the
 * next tap then first reads whether the answer was stored after all (insight-ask.ts). All of them go with every wipe
 * (wipe.ts) and when the server says that the session is someone else's.
 */
export interface InsightAsks {
  /** `idle` when nothing was asked. */
  state(key: string): AskState;
  /** A page shows this ask, from now until the returned function is called. Asks nothing. */
  subscribe(key: string, listener: () => void): () => void;
  /** One ask, for a tap (`what`: see `InsightAsk.ask`). `make` is used only when there is none under this key. */
  ask(key: string, make: (links: AskLinks) => InsightAsk, what?: AskFor): Promise<AskState>;
  dismiss(key: string): void;
  /** Forgets every ask: what is still on its way is neither kept nor shown. */
  clear(): void;
}

/** What ties one ask to its entry. */
export interface AskLinks {
  onChange: (state: AskState) => void;
  /** Whether a page shows it now. */
  watched: () => boolean;
  /** Whether it is still the ask of its key: not after `clear`. */
  current: () => boolean;
}

export const askKey = (id: {
  userId: string;
  householdId: string | null;
  vintageId: string;
  kind: AskKind;
}): string => JSON.stringify([id.userId, id.householdId, id.vintageId, id.kind]);

const IDLE: AskState = { step: "idle" };

export function createInsightAsks(): InsightAsks {
  const entries = new Map<string, InsightAsk>();
  const watchers = new Map<string, Set<() => void>>();
  const tell = (key: string) => {
    for (const listener of [...(watchers.get(key) ?? [])]) listener();
  };
  const tidy = (key: string) => {
    if (!watchers.has(key) && entries.get(key)?.settled()) entries.delete(key);
  };
  return {
    state: (key) => entries.get(key)?.state() ?? IDLE,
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
    async ask(key, make, what) {
      let entry = entries.get(key);
      if (!entry) {
        const current = () => entries.get(key) === entry;
        entry = make({
          onChange: () => {
            if (current()) tell(key);
          },
          watched: () => watchers.has(key),
          current,
        });
        entries.set(key, entry);
      }
      try {
        return await entry.ask(what);
      } finally {
        if (entries.get(key) === entry) tidy(key);
      }
    },
    dismiss: (key) => entries.get(key)?.dismiss(),
    clear() {
      const keys = [...entries.keys()];
      entries.clear();
      keys.forEach(tell);
    },
  };
}
