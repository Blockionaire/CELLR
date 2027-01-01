// The film behind the page: the bottles follow the scrolling from the first screen to the last pour. The studio filmed them
// once (studio/); here the pictures are only put in their place, so that it also runs without a graphics card.
import { FILM } from "@labels/film/film.js";
import { $, calm as still } from "./dom.js";
import { bottlesLeft, closeWine, settleWine, showWine } from "./phone.js";
import { C, D, DEEP, L, P, RS, SIZE, WS, at, clamp, ease, rackUp, spot } from "./tracks.js";

const files = import.meta.glob("@labels/film/*.{webp,film}", {
  query: "?url",
  import: "default",
  eager: true,
});
const file = (name) => files[Object.keys(files).find((f) => f.endsWith(`/${name}`))];

const F = 1 / (2 * Math.tan((14 * Math.PI) / 180)), // from the scene to heights of the screen, at a distance of 1
  VINTAGE = FILM.year,
  BEST = 11; // years until the red is at its best

/** Changes a style only when it is another one: nothing to work out again for what stands still. */
const styles = new WeakMap();
function set(el, name, value) {
  let known = styles.get(el);
  if (!known) styles.set(el, (known = {}));
  if (known[name] === value) return;
  known[name] = value;
  if (name[0] == "-") el.style.setProperty(name, value);
  else el.style[name] = value;
}
const fade = (el, k) => {
  set(el, "opacity", k.toFixed(3));
  set(el, "visibility", k > 0.004 ? "visible" : "hidden");
};

// ---------- the stage: everything that is in front of the background and behind the words
const gl = $("gl"),
  add = (tag, name, into = gl) =>
    into.appendChild(Object.assign(document.createElement(tag), { className: name })),
  glow = add("i", "glow"),
  rackBox = add("div", "rack"),
  ring = add("i", "ring"),
  floor = add("i", "floor"),
  mirror = add("img", "mirror"),
  canvas = add("canvas", "bottle"),
  ctx = canvas.getContext("2d"),
  drops = add("canvas", "drops"),
  champ = add("div", "champ"),
  cork = add("img", "", champ),
  body = add("img", "", champ),
  dust = add("div", "dust");
for (const e of [mirror, cork, body]) e.alt = "";

// ---------- the pictures
const reels = {}; // wide and phone: loaded when they are needed
let reel = null;
function load(kind) {
  if (reels[kind]) return reels[kind];
  const r = (reels[kind] = { film: FILM[kind], r: [], w: [], racks: [] });
  let from = 0;
  for (const [who, p, x, y, w, h, mx, my, size, bytes] of r.film.frames) {
    r[who].push({ p, x, y, w, h, mx, my, size, from, to: (from += bytes), bmp: null, busy: false });
  }
  const first = Object.assign(new Image(), { src: file(`${kind}-first.webp`) });
  first.decode().then(
    () => {
      r.r[0].bmp ??= first;
      r.r[0].keep = true;
      gl.classList.add("on");
      ask();
    },
    () => {},
  );
  const rest = async () => {
    const answer = await fetch(file(`${kind}.film`), { priority: "low" });
    if (!answer.ok) throw new Error("film");
    r.bytes = await answer.blob();
    for (const name of ["rackFar", "rackRed", "rackWhite"]) {
      const img = new Image();
      img.alt = "";
      img.src = file(`${kind}-${name}.webp`);
      await img.decode();
      r.racks.push({ img, ...r.film[name], back: unproject(r.film[name], kind == "wide") });
    }
    for (const img of slot.querySelectorAll("img")) img.style.visibility = "hidden"; // this bottle comes out of the rack now
    if (reel == r) rackBox.replaceChildren(...r.racks.map((k) => k.img));
    ask();
  };
  const go = () => rest().catch((e) => console.error(e)); // without it the first picture stays
  if (document.readyState == "complete") go();
  else addEventListener("load", go, { once: true });
  return r;
}
/** Has the pictures around step `p` ready and lets go of the ones far away: a phone has little memory. */
function ready(r, p) {
  if (!r.bytes) return;
  let busy = 0;
  const near = [...r.r, ...r.w].map((f) => [Math.abs(f.p - p), f]).sort((a, b) => a[0] - b[0]);
  for (const [far, f] of near) {
    if (f.busy) busy++;
    else if (far < 0.75 && !f.bmp && busy < 6) {
      busy++;
      f.busy = true;
      createImageBitmap(r.bytes.slice(f.from, f.to, "image/webp"))
        .then((bmp) => {
          f.bmp = bmp;
          f.busy = false;
          ask();
        })
        .catch(() => {
          f.busy = false;
          f.bad = true;
        });
    } else if (far > 1.1 && f.bmp && !f.keep) {
      f.bmp.close?.();
      f.bmp = null;
    }
  }
}

// ---------- the camera: where a point of the scene is on the screen
let W = 0,
  H = 0,
  wide = false,
  dots = 1,
  zoom = 1,
  cx = 0,
  cy = 0,
  far = 13.4;
const T = () => (wide ? D : P);
function aim(p) {
  const free = at(room, Math.min(p, 3));
  far = at(T().far, p);
  zoom = wide ? 1 : Math.min(1, free / (0.62 * H));
  cx = W / 2;
  cy = wide ? H / 2 : free / 2;
  return free;
}
const scale = (z) => (F / (far - z)) * H * zoom; // pixels to one step in the scene, at depth z
const point = (x, y, z) => [cx + x * scale(z), cy - y * scale(z)];

// the front of the rack is flat: a picture of it, taken from one place, can be turned into the view from another
const times = (a, b) =>
  a.map((_, i) => {
    const r = (i / 3) | 0,
      c = i % 3;
    return a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6];
  });
function inverse([a, b, c, d, e, f, g, h, i]) {
  const A = e * i - f * h,
    B = f * g - d * i,
    G = d * h - e * g,
    k = 1 / (a * A + b * B + c * G);
  return [
    A,
    c * h - b * i,
    b * f - c * e,
    B,
    a * i - c * g,
    c * d - a * f,
    G,
    b * g - a * h,
    a * e - b * d,
  ].map((v) => v * k);
}
function project(far, z, yaw, up) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    h = DEEP / 2;
  return [F * c, 0, F * h * s, 0, -F, -F * up, s, 0, far - z - h * c];
}
const UNIT = 900; // how large a picture of the rack is on the page before it is put in place
const unproject = (k, wide) =>
  times(inverse(project(k.far, k.z, k.yaw, rackUp(wide))), [
    1 / UNIT,
    0,
    k.part[0],
    0,
    1 / UNIT,
    k.part[1],
    0,
    0,
    1,
  ]);
function rackAt(p, home, next, seen) {
  fade(rackBox, seen);
  const on = clamp((home - 0.72) / 0.2) * clamp((at(T().out, p) - 0.7) / 0.25) * seen;
  fade(ring, on);
  if (!seen) return;
  const z = at(T().rack, p),
    yaw = at(T().yaw, p) + (wide ? mx * 0.05 : 0),
    up = rackUp(wide),
    now = times([H * zoom, 0, cx, 0, H * zoom, cy, 0, 0, 1], project(far, z, yaw, up)),
    hush = clamp((home - 0.6) / 0.4),
    light = [1, hush, next];
  reel.racks.forEach(({ img, part, back }, i) => {
    const k = light[i + 1] == 1 ? 0 : light[i]; // what is behind a full picture need not be drawn
    fade(img, k);
    if (!k) return;
    const [a, b, c, d, e, f, g, h, j] = times(now, back);
    set(img, "width", part[2] * UNIT + "px");
    set(img, "height", part[3] * UNIT + "px");
    set(
      img,
      "transform",
      `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, j].map((v) => +(v / j).toFixed(7)).join()})`,
    );
  });
  // the ring marks the red's spot, then moves on to the white's
  const A = spot(RS, FILM.half),
    B = spot(WS, FILM.half),
    x = A[0] + (B[0] - A[0]) * next,
    y = A[1] + (B[1] - A[1]) * next,
    h = DEEP / 2 + 0.06,
    Z = -x * Math.sin(yaw) + h * Math.cos(yaw) + z,
    [X, Y] = point(x * Math.cos(yaw) + h * Math.sin(yaw), y + up, Z),
    big = 1 + (1 - clamp((home - 0.72) / 0.28)) * 0.5;
  set(
    ring,
    "transform",
    `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) scale(${((scale(Z) * big) / 100).toFixed(4)})`,
  );
}

// ---------- a bottle: the two pictures around this step, over each other in the place between them
let resting = 0; // 1 once nothing moves: then only the nearest picture shows, and its letters are sharp
function bottle(list, p, { opacity = 1, size = 1, land = null }) {
  let i = list.findLastIndex((f) => f.p <= p && f.bmp),
    j = list.findIndex((f) => f.p > p && f.bmp);
  if (i < 0) i = j;
  if (j < 0) j = i;
  if (i < 0) return;
  const a = list[i],
    b = list[j],
    t = a == b ? 0 : clamp((p - a.p) / (b.p - a.p)),
    mix = t + (Math.round(t) - t) * resting,
    mid = (k) => a[k] + (b[k] - a[k]) * t;
  let x = cx + mid("mx") * H * zoom,
    y = cy + mid("my") * H * zoom,
    long = mid("size") * size * H * zoom;
  if (land) {
    x += (land.x - x) * land.k;
    y += (land.y - y) * land.k;
    long += (land.h - long) * land.k;
  }
  const put = (f, alpha) => {
    if (alpha < 0.01) return;
    const k = (long / f.size) * dots;
    ctx.globalAlpha = alpha * opacity;
    ctx.drawImage(
      f.bmp,
      (x - left) * dots + (f.x - f.mx) * k,
      y * dots + (f.y - f.my) * k,
      f.w * k,
      f.h * k,
    );
  };
  put(a, a == b ? 1 : mix < 0.99 ? 1 : 0);
  if (a != b) put(b, mix);
  const reach = long * 0.62;
  dirty = [Math.min(dirty[0], y - reach), Math.max(dirty[1], y + reach)];
  return { x, y, long };
}
let left = 0, // where the canvas starts: on a wide screen only the middle is drawn
  dirty = [0, 0];
function wipe() {
  const top = Math.max(0, Math.floor(dirty[0] * dots)),
    end = Math.min(canvas.height, Math.ceil(dirty[1] * dots));
  if (end > top) ctx.clearRect(0, top, canvas.width, end - top);
  dirty = [1e9, -1e9];
}

// ---------- where the mouse is, -1 to 1, and where the view has got to
let mx = 0,
  my = 0,
  tx = 0,
  ty = 0;
if (!still && matchMedia("(hover: hover)").matches)
  addEventListener(
    "pointermove",
    (e) => {
      if (!wide) return;
      tx = (e.clientX / W) * 2 - 1;
      ty = (e.clientY / innerHeight) * 2 - 1;
      ask();
    },
    { passive: true },
  );
const [deep, arch] = $("cellar").children;
function cellar(p) {
  if (!wide) return;
  set($("cellar"), "opacity", at(C.lit, p).toFixed(3));
  const n = at(C.near, p),
    px = (v) => v.toFixed(1) + "px";
  set(
    deep,
    "transform",
    `translate(${px(-mx * 10)},${px(-my * 5)}) scale(${(at(C.far, p) + 0.02).toFixed(4)})`,
  );
  set(
    arch,
    "transform",
    `translate(${px(-mx * 30)},${px(-my * 14)}) scale(${(n + 0.04).toFixed(4)})`,
  );
  fade(arch, clamp((2.2 - n) / 0.8));
}

// ---------- the steps of the story on the page
const stops = [...document.querySelectorAll("[data-stop]")],
  copies = stops.map((s) => s.querySelector(".copy")),
  words = [...stops[0].querySelectorAll("h1 span")],
  facts = [...$("facts").children],
  logo = $("mark"),
  stage = $("stage"),
  phone = $("phone"),
  toast = $("toast"),
  slot = $("slot"),
  detail = $("detail");
// the last act, in the same steps: the champagne's card opens, its button is pressed, the bottle leaves the phone,
// the cork flies, it is poured into the logo, and the bottle goes
const OPEN = 4.3,
  PRESS = 4.72,
  LEAVE = 4.85,
  POP = 5.22,
  POUR = 6.05,
  END = 7,
  PACE = 0.5; // at most PACE steps a second, however fast you scroll
let knots = [[0, 0]],
  room = [[0, 0]],
  pin = { from: 0, to: 0 },
  landing = null;
function measure() {
  const w = document.documentElement.clientWidth,
    h = gl.clientHeight;
  if (w != W || h != H) {
    W = w;
    H = h;
    wide = W >= 860;
    dots = Math.min(devicePixelRatio, slow ? 1 : 2);
    const across = wide ? Math.min(W, H * 1.1) : W;
    left = (W - across) / 2;
    canvas.width = Math.round(across * dots);
    canvas.height = Math.round(H * dots);
    canvas.style.cssText = `left:${left}px;width:${across}px;height:${H}px`;
    dirty = [0, H];
    const was = reel;
    reel = load(wide ? "wide" : "phone");
    if (was != reel) {
      rackBox.replaceChildren(...reel.racks.map((k) => k.img));
      for (const f of was ? [...was.r, ...was.w] : [])
        if (f.bmp && !f.keep) {
          f.bmp.close();
          f.bmp = null;
        }
      if (wide) {
        mirror.src = file("wide-mirror.webp");
        const [x, y, mw, mh] = FILM.wide.mirror.part;
        mirror.style.cssText = `left:calc(50% + ${x * 100}lvh);top:${(y + 0.5) * 100}%;width:${mw * 100}lvh;height:${mh * 100}%`;
      }
    }
  }
  // the words are below on a phone and around the bottle on a desktop: the scene moves out of their way
  // on a phone, `room` is the free height above the words at each stop
  room = copies.slice(0, 4).map((c, i) => [i, innerHeight - c.offsetHeight + 90]);
  knots = [[0, 0]];
  stops.forEach((s, i) => {
    const top = s.getBoundingClientRect().top + scrollY,
      h = s.offsetHeight;
    if (i == 4) {
      // the phone stands still on the screen from pin.from to pin.to: the bottle lands in that time
      const c = getComputedStyle(s),
        at = parseFloat(getComputedStyle(stage).top),
        vh = toast.offsetHeight;
      pin = {
        from: top + parseFloat(c.paddingTop) - at,
        to: top + h - parseFloat(c.paddingBottom) - vh,
      };
      const size = wide ? clamp((innerHeight * 0.82) / 690, 0.74, 1.45) : 1;
      set(stage, "--big", size);
      set(stage, "--rx", 0);
      set(stage, "--ry", 0);
      if (!landing || (!stage.classList.contains("up") && shown < 4.3)) {
        const a = stage.getBoundingClientRect(),
          r = slot.getBoundingClientRect();
        landing = { x: r.left + r.width / 2, y: r.top - a.top + at + r.height / 2, h: r.height };
      }
      // after the landing the phone moves up until all of it is in view
      const high = at + phone.offsetTop;
      set(
        stage,
        "--up",
        wide ? 0 : Math.max(0, Math.min(high + phone.offsetHeight + 12 - innerHeight, high - 8)),
      );
      knots.push(
        [pin.from, 3.7],
        [pin.from + vh * 0.63, 4],
        [pin.from + vh * 1.13, OPEN],
        [pin.to - vh * 0.12, END],
      );
      start = null;
    } else if (i) knots.push([top, i - 0.28], [top + h - innerHeight, i + 0.28]);
    else knots.push([h - innerHeight, 0.15]);
  });
}
function progress() {
  const y = scrollY;
  for (let i = 1; i < knots.length; i++)
    if (y <= knots[i][0]) {
      const [y0, a] = knots[i - 1],
        [y1, b] = knots[i];
      return a + (b - a) * clamp((y - y0) / Math.max(1, y1 - y0));
    }
  return END;
}

// the button in the corner: there while neither form is on the screen
{
  let gone = false,
    below = false;
  const see = () => $("pill").classList.toggle("in", gone && !below);
  new IntersectionObserver(([e]) => {
    gone = !e.isIntersecting && e.boundingClientRect.bottom <= 0;
    see();
  }).observe($("top"));
  new IntersectionObserver(
    ([e]) => {
      below = e.isIntersecting || e.boundingClientRect.top < 0;
      see();
    },
    { rootMargin: "0px 0px -40px" },
  ).observe($("bottom"));
}

// the curve of the drinking window, measured once
const curve = (() => {
  const c = $("curve"),
    long = c.getTotalLength();
  return Array.from({ length: 401 }, (_, i) => c.getPointAtLength((long * i) / 400));
})();
const best = curve.findIndex((q) => q.x >= 162.4) / 400, // how far along it 2030 is
  along = (k) => curve[Math.round(clamp(k) * 400)];
function years(p, free) {
  // the years run from the vintage to the wine's best
  const k = clamp((p - 1.64) / (wide ? 0.33 : 0.42)),
    c = k < 0.72 ? (k / 0.72) * best : best + ((k - 0.72) / 0.28) * (1 - best),
    now = $("now"),
    year = $("year");
  if (now.at !== c) {
    now.at = c;
    const q = along(Math.min(c, best));
    $("cr").setAttribute("width", along(c).x + 6);
    now.setAttribute("transform", `translate(${q.x} ${q.y})`);
    now.firstElementChild.setAttribute("d", `M0 0V${118 - q.y}`);
    now.lastElementChild.style.opacity = clamp((c - best + 0.04) / 0.08);
    const n = String(VINTAGE + Math.round(clamp((q.x - 4) / 158.4) * BEST));
    year.firstChild.data = wide ? n.slice(0, 2) : n;
    year.lastChild.textContent = wide ? n.slice(2) : "";
  }
  fade(
    year,
    clamp((p - 1.5) / 0.13) * clamp(((wide ? 2.31 : 2.42) - p) / 0.12) * (wide ? 0.5 : 0.2),
  );
  set(year, "top", wide ? "" : Math.round(Math.max(126, free * 0.27)) + "px");
}
let card = null;
function spotCard(second) {
  // the words beside the small map
  if (card === second) return;
  card = second;
  const dot = ([c, r], on, col) => {
    const d = $("map").children[r * 7 + c];
    d.setAttribute("r", on ? 6.5 : 4.6);
    d.setAttribute("fill", on ? "#d9b873" : col);
  };
  dot(RS, !second, "#7d2234");
  dot(WS, second, "#c9b87a");
  $("spot").textContent = second ? "Row 2, spot 5" : "Row 3, spot 4";
  $("state").textContent = second ? "Ready tonight" : "Resting until 2030";
}

function draw(p) {
  const free = aim(p),
    t = T(),
    // a window that is narrow for its height gets a smaller bottle
    fit = Math.min(1, W / H / (wide ? 1.3 : 0.46)),
    home = at(t.into, p),
    stay = at(t.out, p),
    next = ease(clamp((p - 3) / 0.09)),
    seen = p > 2.15 && p < 3.85 ? at(t.fade, p) * (wide ? clamp((p - 2.27) / 0.14) : 1) : 0;
  ready(reel, p);
  rackAt(p, home, next, seen);
  wipe();
  const free1 = fit + (1 - fit) * ease(clamp(home / 0.5)), // in the rack every bottle has its own size
    free2 = fit + (1 - fit) * ease(clamp(stay / 0.5)),
    red = home < 1 ? 1 : seen,
    white = p < 2.15 ? 0 : stay < 1 ? 1 : seen;
  const drawWhite = () => {
    if (white < 0.01) return;
    const k = ease(clamp((p - 3.52) / 0.44));
    bottle(reel.w, p, {
      opacity: white,
      size: free2,
      land: k && { ...landing, y: landing.y - Math.max(0, scrollY - pin.to), k },
    });
  };
  if (p < 2.9) drawWhite(); // in the rack behind the red one, and later in front of it
  const at0 = red > 0.01 && p < 3.64 ? bottle(reel.r, p, { opacity: red, size: free1 }) : null;
  if (p >= 2.9) drawWhite();

  // candlelight behind the bottle, the shadow it stands on, and its reflection
  const pos = at(t.pos, p),
    size = (wide ? SIZE.wide : SIZE.phone) * fit,
    g = at(t.glow, p),
    [gx, gy] = point(pos[0], pos[1] * 0.4 + 0.1, -2.4);
  fade(glow, g > 0.01 ? g : 0);
  set(
    glow,
    "transform",
    `translate(${gx.toFixed(1)}px,${gy.toFixed(1)}px) scale(${(scale(-2.4) / 100).toFixed(4)})`,
  );
  const f = clamp(1 - p / 0.4),
    [fx, fy] = point(0, (-L / 2) * size - 0.02 + (wide ? pos[1] : 0), 0.1);
  fade(floor, f);
  set(
    floor,
    "transform",
    `translate(${fx.toFixed(1)}px,${fy.toFixed(1)}px) scale(${(scale(0.1) / 100).toFixed(4)})`,
  );
  fade(mirror, wide && !still && fit == 1 && p < 0.3 ? f : 0);
  cellar(p);

  years(p, free);
  spotCard(next > 0.5);
  set($("card"), "--lit", clamp((p - 3.75) / 0.2).toFixed(3));
  fade(logo, 0.2 * (1 - clamp(p / 0.4)));
  set($("sky"), "opacity", (1 - 0.75 * clamp((p - 2.3) / 0.4) * clamp((3.9 - p) / 0.4)).toFixed(3));

  // the scan: a frame around the label, and a line that runs down it
  const scan = at0 ? clamp((p - 0.72) / 0.12) * clamp((1.34 - p) / 0.1) : 0,
    box = $("scan");
  fade(box, scan);
  if (scan) {
    const { r, h, y } = FILM.label,
      z = pos[2] + r * size - 0.15,
      [x0, y0] = point(-r * size * 1.12, pos[1] + (y + (h / 2) * 1.16) * size, z),
      [x1, y1] = point(r * size * 1.12, pos[1] + (y - (h / 2) * 1.16) * size, z),
      k = clamp((p - 0.82) / 0.36),
      line = box.lastElementChild,
      px = (v) => Math.round(v) + "px";
    set(box, "transform", `translate(${px(x0)},${px(y0)})`);
    set(box, "width", px(x1 - x0));
    set(box, "height", px(y1 - y0));
    set(line, "transform", `translateY(${(k * (y1 - y0)).toFixed(1)}px)`);
    set(line, "opacity", k > 0 && k < 1 ? 1 : 0);
  }
  const read = p > 1.4 ? 1 : p < 0.72 ? null : clamp((p - 0.82) / 0.36);
  if (read !== null)
    facts.forEach((d, i) => d.classList.toggle("on", read > 0.2 + i * 0.2 || p > 1.4));

  if (wide)
    words.forEach((s, i) =>
      set(s, "transform", `translateX(${((i % 2 ? 26 : -26) * clamp(p)).toFixed(2)}vw)`),
    );
  copies.forEach((c, i) =>
    fade(
      c,
      i < 4
        ? 1 -
            clamp(
              (Math.abs(p - i) - (wide && i > 1 && p > i ? 0.18 : 0.33)) /
                (wide && i > 1 ? 0.13 : 0.22),
            )
        : clamp((p - 3.76) / 0.16),
    ),
  );
}

// ---------- the white bottle on the phone's Tonight card: the last picture of its film, which scrolls with the phone
const photo = document.createElement("canvas");
function takePhoto() {
  const last = reel.w.at(-1);
  if (!last.bmp || photo.of == last) return;
  photo.of = last;
  photo.width = last.bmp.width;
  photo.height = last.bmp.height;
  photo.getContext("2d").drawImage(last.bmp, 0, 0);
  const pc = (v) => (v / last.size) * 100 + "cqh";
  photo.style.cssText = `left:calc(50% + ${pc(last.x - last.mx)});top:calc(50% + ${pc(last.y - last.my)});width:${pc(last.w)};height:${pc(last.h)}`;
  slot.replaceChildren(photo);
  photo.style.visibility = landed ? "visible" : "hidden";
}

// ---------- the champagne: out of the phone, the cork, the pouring
let start = null,
  popped = 0,
  filming = false,
  poured = false;
function pictures() {
  // fetched when the phone comes near: most people see them, but not yet
  if (body.src) return;
  body.src = file("champagne-open.webp");
  cork.src = file("champagne-cork.webp");
  body.decode().then(
    () => {
      poured = true;
      ask();
    },
    () => {},
  );
}
const MOUTH = [228, 26]; // where the bottle pours from, in the drawing of the logo
function fill(p, t) {
  const q = clamp((p - POUR - 0.05) / 0.6),
    run = clamp((p - POUR) / 0.07),
    stop = clamp((p - POUR - 0.56) / 0.07),
    y = 372 - 176 * (1 - (1 - q) ** 1.35),
    a = q > 0 && q < 1 ? 7 : 0;
  let d = `M0 380V${y}`,
    f = "";
  for (let x = 0; x <= 320; x += 8) {
    const w = y + Math.sin(x * 0.05 + t * 0.011) * a;
    d += `L${x} ${w.toFixed(1)}`;
    f += `${x ? "L" : "M"}${x} ${(w - 1).toFixed(1)}`;
  }
  $("wine").setAttribute("d", d + "V380Z");
  const head = q > 0 ? 5 + 15 * Math.sin(Math.PI * Math.min(1, q * 1.02)) ** 0.7 : 0; // foam: high while it is poured, a thin line after
  for (let x = 320; x >= 0; x -= 8)
    f += `L${x} ${(y + head * (0.8 + 0.2 * Math.sin(x * 0.13 + t * 0.004)) + Math.sin(x * 0.05 + t * 0.011) * a).toFixed(1)}`;
  $("foam").setAttribute("d", q > 0 ? f + "Z" : "");
  $("foam").style.opacity = 0.82;
  const [mx, my] = MOUTH,
    sway = Math.sin(t * 0.013) * 1.5;
  for (const s of $("stream").children) {
    s.setAttribute(
      "d",
      `M${mx} ${my}C${mx - 13} ${my + 4} ${mx - 23 + sway} ${my + 40} ${mx - 27 + sway} ${Math.min(y, 336) + 4}`,
    );
    s.style.strokeDasharray = `0 ${stop} ${Math.max(0, run - stop)} 9`;
    s.style.visibility = run > stop ? "visible" : "hidden";
  }
  toast.classList.toggle("fizz", q > 0.3);
}
// drops that shoot out of the neck
const spray = Array.from({ length: 380 }, (_, i) => {
  const rnd = (k) => {
      const v = Math.sin((i + k) * 127.1 + 3.7) * 43758.5453;
      return v - Math.floor(v);
    },
    slow = i % 5 == 0,
    w = (slow ? 0.5 : 0.3) * (2 * rnd(0) - 1) * Math.sqrt(rnd(0.3)),
    v = slow ? 1 + rnd(0.6) * 2.4 : 4 + rnd(0.6) * 8;
  return {
    x: w * v,
    y: v,
    wait: rnd(0.8) * (slow ? 0.4 : 0.3),
    big: (slow ? 0.75 : 0.3) + rnd(0.2) ** 3 * 1.1,
  };
});
function splash(since, x, y, unit) {
  // `unit`: pixels to one step in the scene, with the bottle as large as it is now
  const on = since >= 0 && since < 2.2;
  set(drops, "visibility", on ? "visible" : "hidden");
  if (!on) return;
  const g = drops.getContext("2d"),
    size = Math.round(unit * 3.4);
  if (drops.width != size) drops.width = drops.height = size;
  else g.clearRect(0, 0, size, size);
  set(
    drops,
    "transform",
    `translate(${(x - size / 2).toFixed(1)}px,${(y - size * 0.8).toFixed(1)}px)`,
  );
  const ox = size / 2,
    oy = size * 0.8;
  if (since < 1.1) {
    const r = (0.5 + since * 2.2) * 0.5 * unit,
      cy = oy - (0.2 + since * 0.7) * unit,
      m = g.createRadialGradient(ox, cy, 0, ox, cy, r);
    m.addColorStop(0, "rgba(255,248,230,.6)");
    m.addColorStop(0.5, "rgba(255,244,224,.2)");
    m.addColorStop(1, "rgba(255,240,220,0)");
    g.globalAlpha = 0.8 * (1 - since / 1.1);
    g.fillStyle = m;
    g.fillRect(ox - r, cy - r, 2 * r, 2 * r);
  }
  g.strokeStyle = "#fff4d4";
  g.lineCap = "round";
  for (const d of spray) {
    const s = since - d.wait,
      life = 0.5 + d.big * 0.4;
    if (s <= 0 || s > life) continue;
    const slow = Math.exp(-2.4 * s),
      way = (1 - slow) / 2.4,
      X = ox + d.x * way * unit,
      Y = oy - (d.y * way - 3.4 * s * s) * unit,
      vx = d.x * slow,
      vy = d.y * slow - 6.8 * s,
      long = 0.006 * unit; // a drop is a streak while it is fast
    g.globalAlpha = 0.8 * (1 - clamp((s / life - 0.55) / 0.45));
    g.lineWidth = Math.max(0.8, d.big * 0.021 * unit);
    g.beginPath();
    g.moveTo(X, Y);
    g.lineTo(X - vx * long, Y + vy * long);
    g.stroke();
  }
}
function film(p, t) {
  aim(4);
  wipe();
  fade(rackBox, 0);
  start ??= (() => {
    const r = $("dpic").getBoundingClientRect(),
      g = $("glass").getBoundingClientRect();
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height * 0.491,
      h: r.height * 0.876,
      glass: { x: g.left, y: g.top, h: g.height },
    };
  })();
  const out = ease(clamp((p - LEAVE) / 0.33)),
    go = ease(clamp((p - 5.56) / 0.44)),
    tip = ease(clamp((p - 5.95) / 0.16)),
    away = clamp((p - 6.68) / 0.27) ** 2,
    g = start.glass,
    u = g.h / 580,
    tall = wide ? innerHeight * 0.8 : Math.min(innerHeight * 0.62, 560),
    big = start.h + (tall - start.h) * out,
    size = big + (g.h * 1.02 - big) * go,
    angle = 1.95 * go + 0.42 * tip + 0.1 * clamp((p - POUR) / 0.5) - 0.5 * away, // to the left
    since = popped ? (t - popped) / 1000 : -1,
    mouth = FILM.open.mouth * size;
  // first in front of its picture on the card, then in the middle, then with its mouth over the glass
  let x = start.x + (W / 2 - start.x) * out,
    y = start.y + (innerHeight * 0.53 - start.y) * out;
  x += (g.x + (MOUTH[0] + 5) * u + Math.sin(angle) * mouth - x) * go;
  y += (g.y + (MOUTH[1] - 5) * u + Math.cos(angle) * mouth - y) * go;
  x += away * W * 0.9;
  y -= away * innerHeight * 0.7;
  if (since >= 0) y += 0.047 * size * Math.sin(Math.min(since * 9, Math.PI)); // it kicks back
  const shake = popped ? 0 : clamp((p - POP + 0.13) / 0.1) * 0.012,
    turn = angle + Math.sin(t * 0.09) * shake,
    [bx, by, bw, bh] = FILM.open.part;
  set(champ, "visibility", "visible");
  // the pictures are as large on the page as they get, and only ever made smaller
  const full = Math.max(tall, g.h * 1.02);
  for (const e of [body, cork]) {
    set(e, "left", bx * full + "px");
    set(e, "top", by * full + "px");
    set(e, "width", bw * full + "px");
    set(e, "height", bh * full + "px");
  }
  set(
    champ,
    "transform",
    `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(-turn).toFixed(4)}rad) scale(${(size / full).toFixed(4)})`,
  );
  // the cork: in the neck, then free
  if (since < 0) {
    set(cork, "transform", "none");
    set(cork, "visibility", "inherit");
  } else {
    const s = since,
      near = 1 + 0.45 * s;
    set(cork, "transformOrigin", `50% ${((-by - FILM.cork.home) / bh) * 100}%`);
    set(
      cork,
      "transform",
      `translate(${((1.15 * s * full) / L).toFixed(1)}px,${((-(9.5 * s - 5.2 * s * s) * full) / L).toFixed(1)}px) rotate(${(8.5 * s).toFixed(3)}rad) scale(${near.toFixed(3)})`,
    );
    set(cork, "visibility", go == 0 && s < 1.9 ? "inherit" : "hidden");
  }
  splash(since, x - Math.sin(turn) * mouth, y - Math.cos(turn) * mouth, size / L);
  fade(glow, 0.85 * out * (1 - go) + (since >= 0 ? 0.5 * Math.exp(-5 * since) : 0));
  set(
    glow,
    "transform",
    `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${(scale(-2.4) / 100).toFixed(4)})`,
  );
}
// everything on the page that belongs to the last act
let atStep = 0;
function act(p, t) {
  const open = !detail.hidden,
    up = p >= 4.06 || open;
  if (up != stage.classList.contains("up")) {
    stage.classList.toggle("up", up);
    moving = t + 780;
  }
  if (!still) {
    if (p >= PRESS && p < LEAVE + 0.3) showWine("perignon", true);
    if (p >= PRESS) settleWine();
    else if (p >= OPEN && atStep < OPEN) showWine("perignon");
    else if (p < OPEN - 0.05 && atStep >= OPEN - 0.05 && open && detail.dataset.auto) closeWine();
    const pressed = p >= PRESS;
    if (pressed != atStep >= PRESS) {
      $("open").classList.toggle("press", pressed);
      bottlesLeft(pressed ? 1 : 2);
      if (pressed) setTimeout(() => $("open").classList.remove("press"), 260);
    }
  }
  if (p >= POP && !popped) popped = t;
  else if (p < POP - 0.02) popped = 0;
  atStep = p;
  const gone = clamp((p - LEAVE - 0.04) / 0.28);
  set(phone, "opacity", 1 - gone);
  set(phone, "scale", 1 - 0.12 * ease(gone));
  set(stage, "visibility", gone == 1 ? "hidden" : "");
  if (p >= 4) fade(copies[4], 1 - gone);
  const come = clamp((p - 5.42) / 0.3),
    said = clamp((p - 6.62) / 0.22);
  set(toast, "visibility", come ? "visible" : "hidden");
  set($("glass"), "opacity", come);
  set(toast.lastElementChild, "opacity", said);
  set(toast.lastElementChild, "translate", `0 ${(1 - ease(said)) * 18}px`);
  if (come) fill(p, t);
}

// ---------- once the bottle has landed it is a picture on the page: it then scrolls with the phone, exactly
let shown = 0,
  last = 0,
  moving = 0,
  queued = false,
  landed = false,
  settled = false;
const later = (f) => requestAnimationFrame(() => requestAnimationFrame(f)); // both are on the screen for a moment, so nothing flickers
function land(on) {
  if (on == landed) return;
  landed = on;
  if (on) {
    photo.style.visibility = "visible";
    later(() => {
      if (landed) set(canvas, "visibility", "hidden");
    });
  } else {
    set(canvas, "visibility", "visible");
    later(() => {
      if (!landed) photo.style.visibility = "hidden";
    });
  }
}
// the view follows the mouse a little, slowly; on the page the phone tilts with it, except while a bottle leaves or lands
let sway = 0;
function follow(t) {
  if (!wide || still) return false;
  const k = 1 - Math.exp(-Math.min(0.05, (t - sway) / 1000) * 3.2);
  sway = t;
  mx += (tx - mx) * k;
  my += (ty - my) * k;
  const free = clamp((shown - 4) / 0.08) * clamp((PRESS - 0.02 - shown) / 0.1);
  set(stage, "--ry", (mx * 9 * free).toFixed(2));
  set(stage, "--rx", (-my * 5 * free).toFixed(2));
  return Math.abs(tx - mx) + Math.abs(ty - my) > 0.004;
}
// a computer that cannot keep up gets fewer dots, and no dust
let slow = false;
const beats = [];
function pace(ms) {
  if (slow || ms <= 0 || ms > 400) return;
  beats.push(ms);
  if (beats.length < 24) return;
  const mid = beats.sort((a, b) => a - b)[12];
  beats.length = 0;
  if (mid < 27) return;
  slow = true;
  dust.remove();
  if (dots > 1) {
    W = 0;
    measure();
    ask();
  }
}
/** Looks at the dust alone, once the page is up: moving all the time has to cost next to nothing. */
function rehearse() {
  let was = 0,
    left = 50;
  const beat = (t) => {
    if (was) pace(t - was);
    was = t;
    if (left-- && !slow) requestAnimationFrame(beat);
  };
  requestAnimationFrame(beat);
}
function frame(t) {
  queued = false;
  if (last) pace(t - last);
  const real = progress(),
    want = still ? (real < 3.5 ? Math.round(real) : real < 5.4 ? 4 : END) : real,
    dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60;
  if (want > 3.2) pictures();
  // the same speed at 30, 60 and 120 frames a second
  let step = (want - shown) * (still ? 1 : 1 - Math.exp(-dt * 10.5));
  const beyond = scrollY - pin.to;
  if (beyond > innerHeight * 0.5 && shown < want) {
    step = want - shown;
    atStep = want;
  } // jumped to the end, with the button for instance
  else if (!still && shown < 4 && shown + step > 4)
    step = 4 - shown; // first land
  else if (!still && shown >= 4 && step > 0) step = Math.min(step, dt * (beyond > 0 ? 2.5 : PACE)); // the last act plays like a film
  shown += step;
  if (Math.abs(want - shown) < 0.0008) shown = want;
  if (!poured && !still) shown = Math.min(shown, LEAVE - 0.01);
  const swaying = follow(t),
    card = !detail.hidden;
  if (!card || want >= 3.72) settled = card;
  if (card && settled && want < 3.72) closeWine(true);
  else if (shown < 4 && landed && !card && stage.classList.contains("up")) act((shown = 4), t); // the phone goes back down before the bottle leaves it
  if (shown < 4 && landed && (card || t < moving)) shown = 4;
  else if (card && shown < 4) shown = 4;
  const calm = shown == want;
  resting = still ? 1 : calm ? Math.min(1, resting + dt * 6) : Math.max(0, resting - dt * 12);
  let go = !calm || swaying || (resting > 0 && resting < 1);
  if (shown >= 4) {
    takePhoto();
    if (!landed) draw(4);
    if (photo.of) land(true);
    act(shown, t);
    cellar(shown);
    const on = !still && poured && shown > LEAVE && shown < 6.96;
    if (on) film(shown, t);
    if (on != filming) {
      filming = on;
      if (on)
        later(() => {
          if (filming) $("dpic").style.opacity = 0;
        });
      else {
        $("dpic").style.opacity = 1;
        start = null;
        set(champ, "visibility", "hidden");
        set(cork, "visibility", "hidden");
        set(drops, "visibility", "hidden");
        fade(glow, 0);
      }
    }
    go ||= t < moving || (popped && t - popped < 2300 && on) || (shown > POUR && shown < 6.72);
  } else {
    draw(shown);
    land(false);
    act(shown, t);
  }
  last = go ? t : 0;
  if (go) ask();
}
function ask() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(frame);
}
addEventListener("scroll", ask, { passive: true });
addEventListener("wine", () => {
  // tapped while the phone is still on its way up: bring it to its place
  if (!detail.hidden && progress() < 3.72)
    scrollTo({ top: pin.from + innerHeight * 0.75, behavior: still ? "auto" : "smooth" });
  ask();
});
const again = () => {
  measure();
  ask();
};
new ResizeObserver(again).observe(document.body);
addEventListener("resize", again);
addEventListener("pop", () => scrollTo({ top: knots.at(-1)[0] + 4, behavior: "instant" })); // everything stands still here, so this only starts the film

// dust in the light, on wide screens: the style sheet lets it float
if (!still && matchMedia("(min-width: 860px)").matches)
  for (let i = 0; i < 42; i++) {
    const rnd = (k) => {
        const v = Math.sin((i + k) * 91.7 + 1.3) * 43758.5453;
        return v - Math.floor(v);
      },
      big = i % 6 == 0,
      size = big ? 22 + rnd(0.2) * 26 : 3 + rnd(0.2) * 5;
    add("i", big ? "big" : "", dust).style.cssText =
      `left:${(rnd(0) * 100).toFixed(1)}%;top:${(rnd(0.3) * 100).toFixed(1)}%;width:${size.toFixed(0)}px;height:${size.toFixed(0)}px;--t:${(14 + rnd(0.6) * 16).toFixed(1)}s;--w:${(-rnd(0.9) * 30).toFixed(1)}s`;
  }
measure();
ask();
if (dust.firstChild) setTimeout(rehearse, 1500);
