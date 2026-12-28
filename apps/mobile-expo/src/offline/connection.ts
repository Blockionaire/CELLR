/**
 * WHETHER THIS PHONE CAN REACH CELLR, for everything that changes something (docs/mobile/SAVED-CELLAR.md): the buttons
 * (ui/button.tsx, `needsConnection`), the hearts and drags (`useOffline`, ui/states.tsx) and the one API client, which
 * sends nothing but reads while `readOnly` (api/client.ts). One small store, so they can never disagree.
 *
 * Read only: the iPhone says it has no connection, or a saved copy is on screen and the server has not answered since.
 * A phone that says nothing yet is not offline: then the request itself finds out.
 */
export type CopyState =
  /** What is on screen came from the server, or nothing is. */
  | "none"
  /** The copy is being read from the phone: the launch scene waits for it (app/_layout.tsx). */
  | "looking"
  /** The copy is on screen, and the server has not answered since. */
  | "shown";

export interface ConnectionState {
  phoneOffline: boolean;
  copy: CopyState;
}

export interface Connection {
  get(): ConnectionState;
  /** Nothing may be changed now. */
  readOnly(): boolean;
  subscribe(listener: () => void): () => void;
  setPhoneOffline(offline: boolean): void;
  setCopy(copy: CopyState): void;
}

export function createConnection(): Connection {
  let state: ConnectionState = { phoneOffline: false, copy: "none" };
  const listeners = new Set<() => void>();
  const set = (next: ConnectionState) => {
    if (next.phoneOffline === state.phoneOffline && next.copy === state.copy) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => state,
    readOnly: () => state.phoneOffline || state.copy === "shown",
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setPhoneOffline: (phoneOffline) => set({ ...state, phoneOffline }),
    setCopy: (copy) => set({ ...state, copy }),
  };
}

/** The app's own: made here, not in runtime.ts, because the buttons read it also when there is no runtime. */
export const connection = createConnection();
