/**
 * WHETHER THE PERSON NEEDS THE CONNECTION OR THE PHONE FOR SOMETHING, for what works in the background (filler.ts): a
 * request of a screen is under way, or a label scan or a batch is open. It says so when that ends, so nobody has to look
 * again and again: a batch can stay open for an hour.
 */
export interface Busy {
  now(): boolean;
  subscribe(listener: () => void): () => void;
}

interface Open {
  get(): unknown;
  subscribe(listener: () => void): () => void;
}

/** `open`: what counts for as long as it holds something. */
export function createBusy(open: readonly Open[]): Busy & {
  /** How many requests someone may be waiting for (api/client.ts). */
  waiting(count: number): void;
} {
  let requests = 0;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  for (const one of open) one.subscribe(tell);
  return {
    now: () => requests > 0 || open.some((one) => one.get() !== null),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    waiting(count) {
      requests = count;
      tell();
    },
  };
}
