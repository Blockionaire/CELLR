import type { Fetch } from "./client";

/**
 * THE DEBUG SWITCH "DROP THE NEXT WRITE'S ANSWER" (protocol T6). Armed, the next write (any method but GET) is sent
 * and the server does it, and then the answer is thrown away and the caller hears what a phone hears when the
 * connection drops on the way back: `TypeError("Network request failed")`. That is the one failure after which a
 * client cannot know whether its write happened, so it is the one a retry with the same idempotency key must survive.
 *
 * It fires once and disarms. runtime.ts wires it in development builds only (`__DEV__`); a release build has no
 * switch, and its `fetch` is the platform's own.
 */
export interface WriteFaults {
  /** Arms the switch for the next write. */
  dropNextWriteResponse(): void;
  isArmed(): boolean;
  /** Called with the new state whenever it changes. */
  subscribe(listener: () => void): () => void;
}

export function withWriteFaults(inner: Fetch): { fetch: Fetch; faults: WriteFaults } {
  let armed = false;
  const listeners = new Set<() => void>();
  const set = (next: boolean) => {
    if (armed === next) return;
    armed = next;
    for (const listener of [...listeners]) listener();
  };

  const fetch: Fetch = async (input, init) => {
    const write = (init.method ?? "GET").toUpperCase() !== "GET";
    if (!write || !armed) return inner(input, init);
    set(false);
    const response = await inner(input, init); // the server has done the write by now
    try {
      await response.text(); // read and discarded, as a dropped connection would
    } catch {
      // nothing to read
    }
    throw new TypeError("Network request failed");
  };

  return {
    fetch,
    faults: {
      dropNextWriteResponse: () => set(true),
      isArmed: () => armed,
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  };
}
