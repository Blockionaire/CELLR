/**
 * How many sheets (ui/sheet.tsx) are open now. For what comes up by itself and must not come over one: iOS shows one
 * at a time, and the person is busy in it (features/security/pin-offer-sheet.tsx).
 */
let open = 0;

/** A sheet opened; call what it returns when it closed. */
export function sheetOpened(): () => void {
  open += 1;
  let closed = false;
  return () => {
    if (!closed) open -= 1;
    closed = true;
  };
}

export const aSheetIsOpen = (): boolean => open > 0;
