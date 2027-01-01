// The full screen on top of the page: the game, its score, and everything about your own spot.
import { $, all } from "./dom.js";

const sheet = $("sheet");
export function show(id) {
  all(".view", (v) => {
    v.hidden = v.id != id;
  });
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  $(id).querySelector('[tabindex="-1"]')?.focus({ preventScroll: true });
}
export const close = () => sheet.close();
$("shut").onclick = close;
sheet.addEventListener("close", () => dispatchEvent(new Event("wine"))); // the bottles rest while the sheet is open

/** The phone's own share menu, else the clipboard. */
export async function share(text, out) {
  const url = location.origin + "/";
  try {
    if (navigator.share) return await navigator.share({ text, url });
  } catch (e) {
    if (e.name == "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    out.textContent = "Copied.";
  } catch {
    out.textContent = url;
  }
}
