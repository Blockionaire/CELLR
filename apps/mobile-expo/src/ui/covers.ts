/**
 * Whether a sheet lies over the page, for something in the page that must wait while it cannot be seen (the message
 * pill's time). Every sheet of the app is ui/sheet.tsx, which reports here. Plain TypeScript, so its test runs in Node.
 */
let over = 0;
const listeners = new Set<() => void>();
const change = (by: 1 | -1) => {
  over += by;
  for (const listener of listeners) listener();
};

/** A sheet is open; call what it returns when it is gone. */
export function cover(): () => void {
  change(1);
  let gone = false;
  return () => {
    if (gone) return;
    gone = true;
    change(-1);
  };
}

export const covered = (): boolean => over > 0;

export function onCover(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
