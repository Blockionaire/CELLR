/**
 * WHETHER THIS PHONE CAN REACH CELLR, for everything that changes something (docs/mobile/SAVED-CELLAR.md): the buttons
 * (ui/button.tsx, `needsConnection`), the hearts and drags (`useOffline`, ui/states.tsx) and the one API client, which
 * sends nothing but reads while `readOnly` (api/client.ts). One small store, so they can never disagree.
 *
 * Read only: the iPhone says it has no connection, or a saved copy is on screen that was not fetched again since. A phone
 * that says nothing yet is not offline: then the request itself finds out. And iOS can be wrong: an answer from CELLR
 * proves that there is a connection, whatever the phone said last (`answered`, called by the API client).
 */
export type CopyState =
  /** What is on screen came from the server, or nothing is. */
  | "none"
  /** The copy is being read from the phone: the launch scene waits for it (app/_layout.tsx). */
  | "looking"
  /** The copy is on screen, and not everything on screen has been fetched from the server since. */
  | "shown";

export interface ConnectionState {
  phoneOffline: boolean;
  copy: CopyState;
  /** While the copy is on screen: from when it is, for the line that says so (ui/offline-banner.tsx). */
  from: number | null;
  /** The iPhone says it is on Wi-Fi (or a cable). What it does not say counts as mobile data (offline/filler.ts). */
  wifi: boolean;
  /** The server cannot be reached and there is no copy because the cellar does not fit in one (ui/states.tsx says so). */
  tooLarge: boolean;
  /**
   * The wines whose saved page is on screen while the server is still being asked for it, with a connection as far as
   * anyone knows (saved-copy.ts, rule 6). Only those pages can change nothing then (ui/use-connection.ts); the rest of
   * the app goes on.
   */
  ahead: readonly string[];
  /** Those of them that say so by now: the answer took too long, or the server would not give it. */
  said: readonly string[];
  /**
   * What is still a saved answer on a wine's page that has its own answer since (`lateOf`): its profile or its bottles'
   * details, being fetched again. A form filled from one could save old words over newer ones (ui/until-fetched.tsx).
   */
  late: readonly string[];
}

/** A part of a wine's page, as `late` names it. */
export const lateOf = (wine: string, part: string): string => `${wine}/${part}`;

export interface Connection {
  get(): ConnectionState;
  /** Nothing may be changed now. */
  readOnly(): boolean;
  subscribe(listener: () => void): () => void;
  setPhoneOffline(offline: boolean): void;
  setWifi(wifi: boolean): void;
  /** CELLR answered a request just now. */
  answered(): void;
  setCopy(copy: "none" | "looking"): void;
  /** There is no copy to show, because the cellar is too large for one. */
  copyTooLarge(): void;
  /** The copy is on screen, and this is from when it is. No page is ahead then: everything is read only. */
  showCopy(from: number): void;
  /** `late`: in the same moment, so that nothing takes a saved part for a fetched one in between. */
  setAhead(wines: readonly string[], late?: readonly string[]): void;
  /** A page that is ahead says from now on that it is a saved one. */
  sayAhead(wine: string): void;
}

const NONE: readonly string[] = [];
/** The same names stay the same list: nobody is told of a change that is none. */
const kept = (last: readonly string[], next: readonly string[]): readonly string[] =>
  last.length === next.length && next.every((name, i) => name === last[i]) ? last : next;

export function createConnection(): Connection {
  let state: ConnectionState = {
    phoneOffline: false,
    copy: "none",
    from: null,
    wifi: false,
    tooLarge: false,
    ahead: NONE,
    said: NONE,
    late: NONE,
  };
  const listeners = new Set<() => void>();
  const set = (next: ConnectionState) => {
    if (
      next.phoneOffline === state.phoneOffline &&
      next.copy === state.copy &&
      next.from === state.from &&
      next.wifi === state.wifi &&
      next.tooLarge === state.tooLarge &&
      next.ahead === state.ahead &&
      next.said === state.said &&
      next.late === state.late
    )
      return;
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
    setWifi: (wifi) => set({ ...state, wifi }),
    answered: () => set({ ...state, phoneOffline: false }),
    setCopy: (copy) => set({ ...state, copy, from: null, tooLarge: false }),
    copyTooLarge: () => set({ ...state, copy: "none", from: null, tooLarge: true }),
    showCopy: (from) =>
      set({ ...state, copy: "shown", from, tooLarge: false, ahead: NONE, said: NONE, late: NONE }),
    setAhead: (wines, late = NONE) =>
      set({
        ...state,
        ahead: kept(state.ahead, wines),
        said: kept(
          state.said,
          state.said.filter((id) => wines.includes(id)),
        ),
        late: kept(state.late, late),
      }),
    sayAhead: (wine) => {
      if (state.ahead.includes(wine) && !state.said.includes(wine))
        set({ ...state, said: [...state.said, wine] });
    },
  };
}

/** The app's own: made here, not in runtime.ts, because the buttons read it also when there is no runtime. */
export const connection = createConnection();
