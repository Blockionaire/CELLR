// The drinking window calculator: everything it knows is in the list itself (src/guides.ts).
import { $ } from "./dom.js";

const form = $("calc"),
  { style, year } = form.elements,
  bar = form.querySelector("u"),
  dot = form.querySelector("em");

function answer() {
  const option = style.selectedOptions[0],
    harvest = Number(year.value),
    now = new Date().getFullYear();
  const good = /^\d{4}$/.test(year.value) && harvest >= 1900 && harvest <= now;
  year.setAttribute("aria-invalid", String(!good && year.value.length === 4));
  if (!good) return;
  const from = harvest + Number(option.dataset.from),
    until = harvest + Number(option.dataset.until),
    fade = from + (until - from) * 0.7; // the last part of a window: still good, no reason to wait
  $("calc-say").textContent =
    now < from
      ? `Wait until ${from}`
      : now > until
        ? `Open it soon: its best years were ${from} to ${until}`
        : now >= fade
          ? `Ready now, and best opened by ${until}`
          : `Ready now, and good until about ${until}`;
  $("calc-why").textContent =
    `${option.textContent}: usually at its best ${option.dataset.from} to ${option.dataset.until} years after the harvest. For ${harvest} that is ${from} to ${until}.`;
  $("calc-more").href = option.dataset.guide;
  const start = Math.min(harvest, now) - 1,
    end = Math.max(until, now) + 1,
    at = (v) => ((v - start) / (end - start)) * 100;
  bar.style.left = `${at(from)}%`;
  bar.style.width = `${at(until) - at(from)}%`;
  dot.style.left = `${at(now)}%`;
}
form.addEventListener("input", answer);
form.addEventListener("submit", (e) => e.preventDefault());
answer();
