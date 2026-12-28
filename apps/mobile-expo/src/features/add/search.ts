import {
  CATALOG_SEARCH,
  normalizeText,
  searchableQuery,
  WINE_COUNTRIES,
  type CatalogSearchHit,
  type DraftFields,
  type CatalogSearchResponse,
  type WineSummary,
} from "@cellr/domain";
import { ApiError } from "../../api/client";
import { textOf } from "../../scan/wine-text";

/**
 * FINDING THE WINE as the person types (WP5): the web's search controller
 * (apps/web/src/features/wine-search/controller.ts) in the app's own plain TypeScript, so its rules are tested:
 *
 * - Nothing is asked until the person pauses (`debounceMs`), and nothing for fewer than two letters.
 * - Only the newest question counts. A request still on its way when the person types on is cancelled (its
 *   `AbortSignal`), and an answer that comes anyway is dropped: a slow answer for "chat" never replaces the one for
 *   "chateau".
 * - The last answers are reused for a minute (typing back to an earlier query asks nothing). A record of an external
 *   source is never reused: what may be shown of it can change.
 * - "Too many searches" (429): nothing is asked until the cool-down has passed (the server's time when it gives one,
 *   else 30 seconds), and then once more by itself for what is typed by then.
 * - No connection, or another failure: said, and what was typed stays. "Try again" asks now.
 * - The search is not there in this deployment (`available: false`): the household's own list (`GET /wines`) is
 *   fetched once and filtered on the phone, as the web falls back to its own list.
 * - What the person typed is never changed by anything that comes back.
 */

export type SearchStatus = "idle" | "loading" | "ready" | "limited" | "offline" | "error";

/** One result: a CELLR wine to choose as it is, or an external record to start a new wine from. */
export type SearchHit =
  | { kind: "wine"; wine: WineSummary; hit: CatalogSearchHit | null }
  | { kind: "record"; hit: CatalogSearchHit };

export interface SearchState {
  /** Exactly what is in the field. */
  input: string;
  /** The normalised query the results answer; null when there are none. */
  query: string | null;
  status: SearchStatus;
  results: SearchHit[];
  /** The results come from the household's own list, filtered on the phone (the search is not available). */
  local: boolean;
}

export const SEARCH_DEFAULTS = {
  /** On a phone, letters come about 330 ms apart: a shorter pause would ask for nearly every letter. */
  debounceMs: 350,
  cooldownMs: 30_000,
  cacheSize: 40,
  cacheTtlMs: 60_000,
} as const;

export interface SearchOptions {
  search: (query: string, signal: AbortSignal) => Promise<CatalogSearchResponse>;
  /** The household's own wines, for when the search is not available. */
  wines: (signal: AbortSignal) => Promise<WineSummary[]>;
  debounceMs?: number;
  cooldownMs?: number;
  cacheSize?: number;
  cacheTtlMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const IDLE: SearchState = { input: "", query: null, status: "idle", results: [], local: false };

/** A search hit as the screen offers it. A wine hit without an id or a kind cannot be chosen, and is left out. */
export function hitOf(hit: CatalogSearchHit): SearchHit | null {
  if (hit.kind === "record") return { kind: "record", hit };
  if (!hit.wineId || !hit.type) return null;
  return {
    kind: "wine",
    hit,
    wine: {
      id: hit.wineId,
      producer: hit.producer,
      name: hit.name,
      type: hit.type,
      countryCode: hit.countryCode,
      region: hit.region,
      // only the catalogue's wines are verified: a review then says where its details come from
      ...(hit.verified ? { catalog: true } : {}),
    },
  };
}

/**
 * A record of an external source, as the start of a new wine's fields (the web's `draftOfRecord`): never a CELLR
 * wine itself; the person checks every field, and its id goes along as `sourceRecordId`.
 */
export function fieldsOfRecord(hit: CatalogSearchHit): { fields: DraftFields; recordId: string } {
  return {
    fields: {
      producer: hit.producer,
      name: hit.name,
      type: hit.type,
      countryCode: (WINE_COUNTRIES as readonly string[]).includes(hit.countryCode ?? "")
        ? hit.countryCode!
        : "",
      region: hit.region ?? "",
    },
    recordId: hit.recordId ?? "",
  };
}

/** The household's own wines that every word of the query is in (producer and name), best first. */
export function filterWines(wines: readonly WineSummary[], query: string): SearchHit[] {
  const words = normalizeText(query).split(" ").filter(Boolean);
  const scored = wines
    .map((wine) => {
      const { producer, name } = textOf(wine);
      const text = `${producer} ${name}`;
      if (!words.every((w) => text.includes(w))) return null;
      return { wine, starts: text.startsWith(words[0] ?? "") ? 0 : 1 };
    })
    .filter((x): x is { wine: WineSummary; starts: number } => x !== null)
    .sort((a, b) => a.starts - b.starts);
  return scored
    .slice(0, CATALOG_SEARCH.maxLimit)
    .map(({ wine }) => ({ kind: "wine", wine, hit: null }));
}

type Failure = "aborted" | "limited" | "network" | "other";

function classify(error: unknown): Failure {
  if (!(error instanceof ApiError)) return "aborted"; // the controller cancelled it (or the screen is gone)
  if (error.code === "RATE_LIMITED") return "limited";
  if (error.code === "NETWORK") return "network";
  return "other";
}

export interface WineSearch {
  getState(): SearchState;
  subscribe(listener: () => void): () => void;
  /** The person typed (or the field was filled). Never throws. */
  setInput(input: string): void;
  /** Ask again now for what is typed (after "offline" or an error). */
  retry(): void;
  /** The screen went away: nothing is asked or set any more. */
  dispose(): void;
}

export function createWineSearch(options: SearchOptions): WineSearch {
  const debounceMs = options.debounceMs ?? SEARCH_DEFAULTS.debounceMs;
  const cooldownMs = options.cooldownMs ?? SEARCH_DEFAULTS.cooldownMs;
  const cacheSize = options.cacheSize ?? SEARCH_DEFAULTS.cacheSize;
  const cacheTtlMs = options.cacheTtlMs ?? SEARCH_DEFAULTS.cacheTtlMs;
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));

  let state: SearchState = IDLE;
  const listeners = new Set<() => void>();
  const cache = new Map<string, { results: SearchHit[]; at: number }>();
  let timer: unknown = null;
  let resume: unknown = null;
  let inFlight: AbortController | null = null;
  /** Only the answer to the request with this number may change what is shown. */
  let sequence = 0;
  let limitedUntil = 0;
  /** The search is not available here: the own list is used, fetched once. */
  let unavailable = false;
  let ownWines: Promise<WineSummary[]> | null = null;
  let disposed = false;

  const set = (next: SearchState) => {
    if (disposed) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };
  const cancelPending = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    inFlight?.abort();
    inFlight = null;
    sequence += 1;
  };
  const remember = (query: string, results: SearchHit[]) => {
    cache.delete(query);
    if (results.some((r) => r.kind === "record")) return;
    cache.set(query, { results, at: now() });
    while (cache.size > cacheSize) cache.delete(cache.keys().next().value as string);
  };
  const recall = (query: string): SearchHit[] | null => {
    const known = cache.get(query);
    if (!known) return null;
    if (now() - known.at > cacheTtlMs) {
      cache.delete(query);
      return null;
    }
    return known.results;
  };

  /** "Too many searches": when the cool-down ends, ask once more for what is typed by then. */
  const limited = (wait: number) => {
    limitedUntil = Math.max(limitedUntil, now() + wait);
    if (resume !== null) clearTimer(resume);
    resume = setTimer(
      () => {
        resume = null;
        if (disposed || state.status !== "limited") return;
        const query = searchableQuery(state.input);
        if (query === null) return set({ ...state, status: "idle", query: null, results: [] });
        set({ ...state, status: "loading" });
        void ask(query);
      },
      Math.max(0, limitedUntil - now()),
    );
    set({ ...state, status: "limited", query: null, results: [] });
  };

  async function askOwnList(query: string, mine: number, signal: AbortSignal) {
    ownWines ??= options.wines(signal).catch((error: unknown) => {
      ownWines = null; // not loaded: the next search asks again
      throw error;
    });
    const wines = await ownWines;
    if (disposed || mine !== sequence) return;
    inFlight = null;
    const results = filterWines(wines, query);
    set({ ...state, status: "ready", query, results, local: true });
  }

  async function ask(query: string) {
    timer = null;
    if (disposed) return;
    if (now() < limitedUntil) return limited(0);
    inFlight?.abort();
    const controller = new AbortController();
    inFlight = controller;
    const mine = ++sequence;
    try {
      if (unavailable) return await askOwnList(query, mine, controller.signal);
      const response = await options.search(query, controller.signal);
      if (disposed || mine !== sequence) return; // a newer query was typed meanwhile: this answer is stale
      if (!response.available) {
        unavailable = true;
        return await askOwnList(query, mine, controller.signal);
      }
      inFlight = null;
      const results = response.results
        .slice(0, CATALOG_SEARCH.maxLimit)
        .map(hitOf)
        .filter((r): r is SearchHit => r !== null);
      remember(query, results);
      set({ ...state, status: "ready", query, results, local: false });
    } catch (error) {
      if (disposed || mine !== sequence) return;
      inFlight = null;
      const why = classify(error);
      if (why === "aborted") return;
      if (why === "limited") {
        const seconds = error instanceof ApiError ? error.retryAfterSeconds : null;
        return limited(seconds !== null ? seconds * 1000 : cooldownMs);
      }
      set({ ...state, status: why === "network" ? "offline" : "error", query: null, results: [] });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setInput(input) {
      if (disposed) return;
      const query = searchableQuery(input);
      if (query === null) {
        cancelPending();
        return set({ ...IDLE, input, local: state.local });
      }
      if (query === state.query && state.status === "ready" && timer === null && !inFlight)
        return set({ ...state, input });
      cancelPending();
      const known = unavailable ? null : recall(query);
      if (known) return set({ input, query, status: "ready", results: known, local: false });
      if (now() < limitedUntil) {
        set({ ...state, input });
        return limited(0);
      }
      set({ ...state, input, status: "loading" });
      timer = setTimer(() => void ask(query), debounceMs);
    },
    retry() {
      if (disposed) return;
      const query = searchableQuery(state.input);
      if (query === null || now() < limitedUntil) return;
      cancelPending();
      set({ ...state, status: "loading" });
      void ask(query);
    },
    dispose() {
      cancelPending();
      if (resume !== null) clearTimer(resume);
      resume = null;
      disposed = true;
      listeners.clear();
    },
  };
}
