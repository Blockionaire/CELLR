// The app screen: swipe the shelf, tap a wine, its card opens. This works without the moving bottles.
import { $, EASE, calm } from "./dom.js";
import { CARDS, PICTURES, TODAY } from "./wines.js";

let s = "";
for (let r = 0; r < 5; r++)
  for (let c = 0; c < 7; c++) {
    const me = r == 2 && c == 3,
      empty = (r * 7 + c) % 11 == 5;
    s += `<circle cx="${7 + c * 15}" cy="${7 + r * 15}" r="${me ? 6.5 : 4.6}" fill="${me ? "#d9b873" : empty ? "none" : "#7d2234"}" stroke="${empty && !me ? "#6b5558" : "none"}"/>`;
  }
$("map").innerHTML = s;
const KIND = {
  red: ["Red", "#a8364d"],
  white: ["White", "#c9b87a"],
  bubbles: ["Sparkling", "#cdbb85"],
  sweet: ["Dessert", "#c79a3e"],
};
// phases, stretches and curve follow the app's own drinking window
const PHASES = [
  ["Not yet", "#6aa9bd", "#9ccbd9"],
  ["Opening up", "#7cc08a", "#9ad1a3"],
  ["At its best", "#d9b873", "#e6c98e"],
  ["Drink soon", "#d9805a", "#eba88b"],
];
const row = $("row"),
  detail = $("detail"),
  pic = $("dpic");
{
  // the drinking window on the page: today moves on with the calendar, along the curve
  const x = 4 + (Math.min(TODAY, 2045) - 2019) * 14.4,
    dots = $("curve")
      .getAttribute("d")
      .slice(1)
      .split("L")
      .map((t) => t.split(" ").map(Number)),
    i = Math.max(
      1,
      dots.findIndex((d) => d[0] >= x),
    ),
    [[x0, y0], [x1, y1]] = [dots[i - 1], dots[i]],
    y = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  $("todayLine").setAttribute("d", `M${x.toFixed(1)} ${y.toFixed(1)}V118`);
  $("todayDot").setAttribute("cx", x.toFixed(1));
  $("todayDot").setAttribute("cy", y.toFixed(1));
  $("todayText").setAttribute("x", (x - 3.8).toFixed(1));
  $("window").setAttribute(
    "aria-label",
    $("window")
      .getAttribute("aria-label")
      .replace(/today, in \d+/, `today, in ${Math.floor(TODAY)}`),
  );
}
row.innerHTML =
  "romanee sassicaia perignon montrachet petrus corton margaux scharzhof grange lesclos"
    .split(" ")
    .map(
      (n) =>
        `<button data-wine="${n}" aria-label="Open ${CARDS[n].name} ${CARDS[n].year}"><img src="${PICTURES[n]}" alt="" width="504" height="900" draggable="false"></button>`,
    )
    .join("");

function chart(year, from, until, name) {
  const span = until - from,
    start = Math.min(year, from - 1),
    end = Math.ceil(until + span * 0.45),
    x = (v) => 12 + ((v - start) / (end - start)) * 296;
  const good = (t) => {
      const p = (t - from) / span;
      return p <= -1
        ? 0.15
        : p < 0
          ? 0.55 + 0.4 * p
          : p < 0.25
            ? 0.55 + 1.4 * p
            : p < 0.7
              ? 1 - 0.1 * ((p - 0.475) / 0.225) ** 2
              : p <= 1
                ? 0.9 - (p - 0.7)
                : 0.6 - 0.35 * Math.min(1, (p - 1) / 0.8);
    },
    y = (t) => 8 + (1 - good(t)) * 80;
  let d = "";
  for (let i = 0; i <= 48; i++) {
    const t = start + ((end - start) * i) / 48;
    d += (i ? "L" : "M") + x(t).toFixed(1) + " " + y(t).toFixed(1);
  }
  const b = [from + span * 0.25, from + span * 0.7],
    tx = x(TODAY),
    band = (a, z, c, o) =>
      `<rect x="${x(a)}" width="${x(z) - x(a)}" height="92" fill="${c}" fill-opacity="${o}"/>`;
  const years = [from, until];
  if (x(from) - x(start) > 46) years.unshift(start);
  $("dchart").setAttribute(
    "aria-label",
    `Drinking window of ${name}: opens up from ${from}, at its best ${Math.round(b[0])} to ${Math.round(b[1])}, to be drunk by ${until}.`,
  );
  $("dchart").innerHTML =
    `<defs><linearGradient id="dg" x2="0" y2="1"><stop stop-color="#d9b873" stop-opacity=".4"/><stop offset="1" stop-color="#d9b873" stop-opacity="0"/></linearGradient></defs>${band(from, b[0], "#7cc08a", 0.1) + band(b[0], b[1], "#d9b873", 0.15) + band(b[1], until, "#d9805a", 0.1)}<path d="${d}L308 92L12 92Z" fill="url(#dg)"/><path d="${d}" fill="none" stroke="#d9b873" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 92H308" stroke="#9c908c" stroke-opacity=".4"/><path d="M${tx} 0V92" stroke="#e6c98e" stroke-width="1.25" stroke-dasharray="3 3"/><circle cx="${tx}" cy="${y(TODAY)}" r="12" fill="#e6c98e" fill-opacity=".2"/><circle cx="${tx}" cy="${y(TODAY)}" r="6.500" fill="#e6c98e" stroke="#1a1315" stroke-width="2"/><text x="${Math.max(20, tx)}" y="-6" text-anchor="middle" style="fill:#e6c98e;font-size:12px">Today</text>${years.map((v) => `<text x="${x(v)}" y="110" text-anchor="middle">${v}</text>`).join("")}`;
}

let source = null,
  moves = [],
  closing = false;
function openWine(btn, auto) {
  // auto: opened by scrolling on
  if (source) return;
  const n = btn.dataset.wine,
    { maker, name, year, place, kind, from, until, count, grapes, where, shelf, position } =
      CARDS[n],
    p = (TODAY - from) / (until - from),
    ph = PHASES[p < 0 ? 0 : p < 0.25 ? 1 : p < 0.7 ? 2 : 3];
  for (const [id, t] of Object.entries({
    dyear: year,
    dmaker: maker,
    dname: name,
    dvintage: year,
    dplace: place,
    dtype: KIND[kind][0],
    dphase: ph[0],
    dspot: `${where}`,
    dwindow: `${from}–${until}`,
    dgrapes: grapes,
  }))
    $(id).textContent = t;
  $("dspot").append(
    Object.assign(document.createElement("div"), {
      textContent: `Shelf ${shelf} · Position ${position}`,
      className: "sub",
    }),
  );
  $("dtype").style.setProperty("--c", KIND[kind][1]);
  $("dphase").style.setProperty("--c", ph[1]);
  $("dphase").style.setProperty("--i", ph[2]);
  bottlesLeft(count);
  detail.dataset.wine = n;
  detail.dataset.auto = auto ? 1 : "";
  detail.classList.toggle("pop", n == "perignon");
  chart(year, from, until, name);
  pic.src = PICTURES[n];
  source = n == "yquem" ? $("slot") : btn.firstElementChild;
  // the bottle that was tapped grows from its own place into the card
  const r = source.getBoundingClientRect();
  let h = Math.min(r.height, r.width / 0.56),
    top = r.top + (r.height - h) / 2,
    left = r.left + (r.width - h * 0.56) / 2;
  if (n == "yquem") {
    h = r.height / 0.876;
    top = r.top - h * 0.0535;
    left = r.left + r.width / 2 - h * 0.28;
  }
  detail.hidden = false;
  detail.scrollTop = 0;
  $("home").inert = true;
  source.style.visibility = "hidden";
  dispatchEvent(new Event("wine"));
  const to = pic.getBoundingClientRect(),
    o = { duration: calm ? 1 : 520, easing: EASE, fill: "both" };
  moves = [
    pic.animate(
      [
        { transform: `translate(${left - to.left}px,${top - to.top}px) scale(${h / to.height})` },
        { transform: "none" },
      ],
      o,
    ),
    detail
      .querySelector(".bg")
      .animate([{ opacity: 0 }, { opacity: 1 }], { ...o, duration: calm ? 1 : 300 }),
    $("dyear").animate(
      [
        { opacity: 0, transform: "translateY(26px)" },
        { opacity: 0.09, transform: "none" },
      ],
      { ...o, delay: calm ? 0 : 90 },
    ),
    detail.querySelector(".body").animate(
      [
        { opacity: 0, transform: "translateY(34px)" },
        { opacity: 1, transform: "none" },
      ],
      { ...o, delay: calm ? 0 : 90 },
    ),
    $("back").animate([{ opacity: 0 }, { opacity: 1 }], { ...o, duration: calm ? 1 : 300 }),
  ];
  if (auto) row.scrollTo({ left: 0 });
  else $("dname").focus({ preventScroll: true });
  if (auto == "now") moves.forEach((m) => m.finish());
}
export function closeWine(now) {
  if (!source || (closing && !now)) return;
  const from = source,
    done = () => {
      if (source != from) return;
      moves.forEach((m) => m.cancel());
      detail.hidden = true;
      $("home").inert = false;
      from.style.visibility = "";
      source = null;
      closing = false;
      dispatchEvent(new Event("wine"));
      if (!now && !detail.dataset.auto)
        from.closest(".card,button").matches("button")
          ? from.closest("button").focus({ preventScroll: true })
          : document.querySelector(".over").focus({ preventScroll: true });
    };
  if (now === true) return done();
  closing = true;
  moves.forEach((m) => {
    m.updatePlaybackRate(-1.35);
    m.play();
  });
  moves[0].finished.then(done, () => {});
}
export const showWine = (n, now) => {
  if (detail.dataset.wine == n && source && !closing) return;
  if (source) closeWine(true);
  openWine(row.querySelector(`[data-wine=${n}]`), now ? "now" : "auto");
};
export const settleWine = () => {
  if (!closing) for (const m of moves) if (m.playState == "running") m.finish();
};
export const bottlesLeft = (n) => {
  $("dcount").textContent = n;
  $("dbottles").textContent = n > 1 ? "Bottles" : "Bottle";
};
$("open").onclick = () => dispatchEvent(new Event("pop"));
$("back").onclick = () => closeWine();
addEventListener("keydown", (e) => {
  if (e.key == "Escape") closeWine();
});

// with a mouse the shelf can be dragged; a finger swipes it by itself
let hold = null,
  dragged = false;
row.addEventListener("pointerdown", (e) => {
  dragged = false;
  if (e.pointerType == "mouse" && !e.button) hold = { x: e.clientX, at: row.scrollLeft };
});
addEventListener("pointermove", (e) => {
  if (!hold) return;
  const d = e.clientX - hold.x;
  if (Math.abs(d) > 5) {
    dragged = true;
    row.classList.add("drag");
  }
  if (dragged) row.scrollLeft = hold.at - d;
});
for (const n of ["pointerup", "pointercancel"])
  addEventListener(n, () => {
    hold = null;
    row.classList.remove("drag");
  });
$("home").addEventListener("click", (e) => {
  const b = e.target.closest("[data-wine]");
  if (b && !dragged) openWine(b);
  dragged = false;
});
// the shelf glides in once, which shows that there is more of it
if (!calm)
  new IntersectionObserver(
    (es, o) => {
      if (!es[0].isIntersecting) return;
      o.disconnect();
      [...row.children].slice(0, 6).forEach((b, i) =>
        b.animate(
          [
            { transform: `translateX(${150 + i * 45}px)`, opacity: 0 },
            { transform: "none", opacity: 1 },
          ],
          { duration: 900, delay: i * 45, easing: EASE, fill: "backwards" },
        ),
      );
    },
    { threshold: 0.25 },
  ).observe(row);
