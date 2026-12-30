// Open or wait? The windows are those on the wine cards. A line that says "until 2028" is due for a new one in 2028.
import { $, EASE, all, calm } from "./dom.js";
import { share, show } from "./sheet.js";
import { CARDS, PICTURES, TODAY } from "./wines.js";

const GAME = [
  ["lesclos", true, "Ready since 2025, and good until 2045."],
  ["grange", false, "Give it until 2028. After that it can last for decades."],
  ["perignon", true, "Ready since 2025, and good until 2042."],
  ["petrus", false, "Not before 2030. Patience pays off here."],
  ["romanee", false, "A 2008, and still worth waiting for until 2028."],
];
let turn = 0,
  right = [],
  busy = false;
const card = $("dealt"),
  deck = $("deck");
function deal() {
  const [n] = GAME[turn],
    { maker, name, year, place } = CARDS[n];
  busy = false;
  $("step").textContent = `Bottle ${turn + 1} of ${GAME.length}`;
  $("gname").textContent = `${name} ${year}`;
  $("gfrom").textContent =
    `${maker == name || place.startsWith(maker) ? "" : maker + ", "}${place}`;
  card.src = PICTURES[n];
  card.alt = `${name} ${year}`;
  $("verdict").hidden = true;
  $("choose").hidden = false;
  tilt(0);
  if (!calm)
    card.animate(
      [
        { transform: "translateY(40px)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 420, easing: EASE },
    );
  if (GAME[turn + 1]) new Image().src = PICTURES[GAME[turn + 1][0]];
}
function tilt(d) {
  card.style.transform = d ? `translateX(${d}px) rotate(${d * 0.05}deg)` : "";
  deck.querySelector(".w").style.opacity = Math.min(1, Math.max(0, -d / 70));
  deck.querySelector(".o").style.opacity = Math.min(1, Math.max(0, d / 70));
}
function answer(open) {
  if (busy) return;
  busy = true;
  const [n, yes, line] = GAME[turn],
    { year, from, until } = CARDS[n],
    ok = open == yes,
    start = Math.min(year, from - 1),
    x = (v) => ((v - start) / (until - start)) * 100;
  right.push(ok);
  tilt(0);
  $("told").textContent = `${ok ? "Right." : "Not quite."} ${yes ? "Open it." : "Let it wait."}`;
  $("why").textContent = line;
  $("scale").innerHTML =
    `<b style="left:${x(from)}%;right:0"></b><em style="left:${x(TODAY)}%"></em><span style="left:${Math.max(6, Math.min(94, x(TODAY)))}%">Today</span>${Math.abs(x(from) - x(TODAY)) > 13 ? `<span style="left:${x(from)}%">${from}</span>` : ""}<span style="left:96%">${until}</span>`;
  $("scale").setAttribute(
    "aria-label",
    `Best opened between ${from} and ${until}. Today is in ${Math.floor(TODAY)}.`,
  );
  $("choose").hidden = true;
  $("verdict").hidden = false;
  $("next").textContent = turn < GAME.length - 1 ? "Next bottle" : "See your score";
  $("told").focus({ preventScroll: true });
  if (!calm)
    $("verdict").animate(
      [
        { opacity: 0, transform: "translateY(14px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 320, easing: EASE },
    );
}
$("gwait").onclick = () => answer(false);
$("gopen").onclick = () => answer(true);
$("next").onclick = () => {
  if (++turn < GAME.length) return deal();
  const n = right.filter(Boolean).length;
  $("score").textContent = `${n}/5`;
  $("dots").innerHTML = right.map((o) => `<i class="${o ? "ok" : ""}"></i>`).join("");
  $("rank").textContent = [
    "Those poor bottles",
    "Those poor bottles",
    "A few came out too soon",
    "A good nose",
    "Almost perfect",
    "You could run a cellar",
  ][n];
  $("bragged").textContent = "";
  show("over");
};
$("again").onclick = () => {
  turn = 0;
  right = [];
  deal();
  show("play");
};
let pull = null;
deck.addEventListener("pointerdown", (e) => {
  if (!busy && !e.button) {
    pull = e.clientX;
    try {
      deck.setPointerCapture(e.pointerId);
    } catch {
      /* a pointer that is gone already */
    }
  }
});
deck.addEventListener("pointermove", (e) => {
  if (pull !== null) tilt(e.clientX - pull);
});
deck.addEventListener("pointerup", (e) => {
  if (pull === null) return;
  const d = e.clientX - pull;
  pull = null;
  Math.abs(d) > 70 ? answer(d > 0) : tilt(0);
});
deck.addEventListener("pointercancel", () => {
  pull = null;
  tilt(0);
});
addEventListener("keydown", (e) => {
  if (!$("sheet").open || $("play").hidden || busy) return;
  if (e.key == "ArrowLeft") answer(false);
  if (e.key == "ArrowRight") answer(true);
});

all(
  "[data-play]",
  (b) =>
    (b.onclick = () => {
      turn = 0;
      right = [];
      deal();
      show("play");
    }),
);
$("brag").onclick = () =>
  share(
    `I got ${right.filter(Boolean).length} out of 5 in “Open or wait?”. Can you beat that?`,
    $("bragged"),
  );
