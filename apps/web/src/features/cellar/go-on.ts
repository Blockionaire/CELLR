/**
 * WHERE THE KEYBOARD AND THE SCREEN READER GO after a tap that takes its own button away ("Choose France", "I checked
 * it", "Go on without …"). The browser would leave them at the top of the page. They go on to the next thing there is to
 * look at, else to the head of the check list, which says what is left. The page only moves for somebody at the
 * keyboard: under a finger it stays where it is.
 */
const OPEN =
  "[data-open-point], [data-check-line]:is([data-state=check], [data-state=impossible]) > button";
const HEADING = "[data-check-heading]";

/** The first of these after `from`, or inside it. */
export const nextOpen = <T extends Pick<HTMLElement, "getClientRects">>(
  from: Pick<Node, "compareDocumentPosition">,
  points: Iterable<T>,
): T | null =>
  [...points].find(
    (point) =>
      (from.compareDocumentPosition(point as unknown as Node) & 4) !== 0 && // DOCUMENT_POSITION_FOLLOWING
      point.getClientRects().length > 0,
  ) ?? null;

const atKeyboard = () => document.activeElement?.matches(":focus-visible") ?? false;

function focusOn(target: HTMLElement, keyboard: boolean) {
  // what was not made to take the focus takes it once
  if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) {
    target.setAttribute("tabindex", "-1");
    target.addEventListener("blur", () => target.removeAttribute("tabindex"), { once: true });
  }
  target.focus({ preventScroll: true });
  if (keyboard) target.scrollIntoView({ block: "center" });
}

/** Called with the button that was tapped, beside what it does. A button that stays keeps the focus. */
export function goOnFrom(button: HTMLElement): void {
  const keyboard = atKeyboard();
  const around: HTMLElement[] = [];
  for (let e = button.parentElement; e; e = e.parentElement) around.push(e);
  requestAnimationFrame(() => {
    if (button.isConnected) return;
    const from = around.find((e) => e.isConnected && e.getClientRects().length > 0);
    if (!from) return;
    const target =
      nextOpen(from, document.querySelectorAll<HTMLElement>(OPEN)) ??
      document.querySelector<HTMLElement>(HEADING) ??
      from;
    focusOn(target, keyboard);
  });
}

/** After a tap that puts something else in place of what was there: to that, once it is on the page. */
export function goOnTo(selector: string): void {
  const keyboard = atKeyboard();
  requestAnimationFrame(() => {
    const target = document.querySelector<HTMLElement>(selector);
    if (target) focusOn(target, keyboard);
  });
}
