// The film behind the page: the bottles in 3D follow the scrolling from the first screen to the last pour.
import * as THREE from "three";
import { WINES } from "@labels/wines.js";
import {
  L,
  clamp,
  ease,
  lathe,
  paint,
  foilMat,
  SHAPES,
  makeBottle,
  light,
  fonts,
  glassReady,
} from "./bottles.js";
import { $, calm as still } from "./dom.js";
import { bottlesLeft, closeWine, settleWine, showWine } from "./phone.js";

const RED = WINES.sassicaia,
  WHITE = WINES.yquem,
  CHAMPAGNE = WINES.perignon; // the bottles of the story: swap one here

// value of a track [[p, value], ...] at p; values are numbers or arrays
function at(track, p) {
  let i = 0;
  while (i < track.length - 2 && p > track[i + 1][0]) i++;
  const [p0, a] = track[i],
    [p1, b] = track[i + 1],
    t = ease(clamp((p - p0) / (p1 - p0)));
  return Array.isArray(a) ? a.map((v, k) => v + (b[k] - v) * t) : a + (b - a) * t;
}

const renderer = new THREE.WebGLRenderer({ canvas: $("gl"), alpha: true, antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog("#12090c", 19, 40);
const camera = new THREE.PerspectiveCamera(28, 1, 1, 80);

// two tall windows and a warm lamp
light(renderer, scene, [
  [1.5, 9, -6, 1, 3.2, "#fff1dc", 11],
  [0.7, 8, 6, 1, 1, "#ffcf8a", 12],
  [5, 2, 0, 7, 1, "#ffe0b8", 4],
  [12, 5, 0, 0, -8, "#7a2638", 1.2],
]);
const key = new THREE.DirectionalLight("#ffe6c4", 1.7);
key.position.set(-4, 5, 7);
scene.add(key);
const rim = new THREE.DirectionalLight("#ffb870", 1.4);
rim.position.set(6, 2, -3);
scene.add(rim);

const engraved = Object.assign(new Image(), {
  src: $("mark").querySelector("image").getAttribute("href"),
});
await Promise.all([fonts(), glassReady([RED, WHITE]), engraved.decode()]);
const red = makeBottle(RED, engraved),
  white = makeBottle(WHITE, engraved),
  bottle = red.group,
  { LH, LY } = red,
  RAD = red.r / L;
scene.add(red.group, white.group);

// ---------- the rack
const rack = new THREE.Group();
scene.add(rack);
const COLS = 7,
  ROWS = 5,
  PX = 1.08,
  DEEP = 3.3,
  RS = [3, 2],
  WS = [4, 1]; // [column, row] from 0: the red's spot and the white's, as on the small map
{
  const g = document.createElement("canvas");
  g.width = 256;
  g.height = 256;
  const x = g.getContext("2d");
  x.fillStyle = "#3d2119";
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 150; i++) {
    x.strokeStyle = `rgba(${i % 3 ? "30,12,6" : "110,66,46"},${0.06 + ((i * 7) % 10) / 60})`;
    x.lineWidth = 1 + (i % 3);
    x.beginPath();
    const y = (i * 53.7) % 256;
    x.moveTo(0, y);
    x.bezierCurveTo(80, y + (i % 7) - 3, 170, y - (i % 5) + 2, 256, y);
    x.stroke();
  }
  const map = new THREE.CanvasTexture(g);
  map.colorSpace = THREE.SRGBColorSpace;
  const wood = new THREE.MeshStandardMaterial({ map, roughness: 0.6, envMapIntensity: 0.32 });
  const w = COLS * PX,
    h = ROWS * PX,
    board = (a, b, px, py) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(a, b, DEEP), wood);
      m.position.set(px, py, 0);
      rack.add(m);
    };
  for (let r = 0; r <= ROWS; r++) board(w + 0.1, 0.1, 0, h / 2 - r * PX);
  for (let c = 0; c <= COLS; c++) board(0.08, h, c * PX - w / 2, 0);
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ color: "#24120f", roughness: 1 }),
  );
  back.position.z = -DEEP / 2;
  rack.add(back);
}
const wings = new THREE.Group();
rack.add(wings); // on a wide screen the rack goes on to the left and the right
const spot = (c, r) => [
  (c - (COLS - 1) / 2) * PX,
  ((ROWS - 1) / 2 - r) * PX - PX / 2 + 0.05 + SHAPES.burgundy.r,
];
{
  const kinds = [
      ["#1c2016", "#8e2a3f"],
      ["#1c2016", "#6e1f32"],
      ["#6d7440", "#d9c98c"],
      ["#1d2618", "#c9a25b"],
      ["#c9948a", "#e3a19d"],
    ],
    order = [0, 1, 0, 2, 0, 3, 1, 0, 4, 2, 0, 1, 3];
  const spots = [];
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      if (![RS, WS].some(([a, b]) => a == c && b == r) && (r * COLS + c) % 11 != 5)
        spots.push([c, r]);
  const glass = new THREE.InstancedMesh(
    lathe(
      SHAPES.burgundy.prof.filter((_, i) => i < 6 || i % 3 == 0 || i > 26),
      28,
    ),
    paint("#fff"),
    spots.length,
  );
  const caps = new THREE.InstancedMesh(
    lathe(SHAPES.burgundy.foil, 24),
    foilMat.clone(),
    spots.length,
  );
  caps.material.color.set("#fff");
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
    one = new THREE.Vector3(1, 1, 1),
    col = new THREE.Color();
  spots.forEach(([c, r], i) => {
    const [x, y] = spot(c, r),
      k = kinds[order[(i * 5 + r) % order.length]];
    m.compose(new THREE.Vector3(x, y, -DEEP / 2 + 0.1), q, one);
    glass.setMatrixAt(i, m);
    caps.setMatrixAt(i, m);
    glass.setColorAt(i, col.set(k[0]));
    caps.setColorAt(i, col.set(k[1]));
  });
  rack.add(glass, caps);
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    for (const o of [...rack.children])
      if (o != wings) {
        const c = o.isInstancedMesh
          ? new THREE.InstancedMesh(o.geometry, o.material, o.count)
          : new THREE.Mesh(o.geometry, o.material);
        if (o.isInstancedMesh) {
          c.instanceMatrix = o.instanceMatrix;
          c.instanceColor = o.instanceColor;
        }
        c.position.copy(o.position);
        g.add(c);
      }
    g.position.x = s * (COLS * PX + 0.16);
    wings.add(g);
  }
}
const lamp = new THREE.PointLight("#ffc690", 0, 3.4, 1.8);
rack.add(lamp);
const ring = new THREE.Mesh(
  new THREE.TorusGeometry(0.5, 0.022, 12, 64),
  new THREE.MeshBasicMaterial({
    color: "#e9c67f",
    transparent: true,
    fog: false,
    toneMapped: false,
  }),
);
rack.add(ring);

const rackMats = [];
rack.traverse((o) => {
  if (o.material && o != ring && !rackMats.includes(o.material)) {
    o.material.transparent = true;
    o.material.userData.c = o.material.color.clone();
    rackMats.push(o.material);
  }
});

// ---------- candlelight behind the bottle, and the shadow it stands on
const soft = (stops, w, h) => {
  const g = document.createElement("canvas");
  g.width = g.height = 256;
  const x = g.getContext("2d"),
    r = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([o, c]) => r.addColorStop(o, c));
  x.fillStyle = r;
  x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(g);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      map: t,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  scene.add(m);
  return m;
};
const glow = soft(
  [
    [0, "rgba(255,196,130,.62)"],
    [0.35, "rgba(178,66,74,.34)"],
    [1, "rgba(120,30,50,0)"],
  ],
  5.4,
  6.4,
);
const floor = soft(
  [
    [0, "rgba(0,0,0,.85)"],
    [0.45, "rgba(0,0,0,.4)"],
    [1, "rgba(0,0,0,0)"],
  ],
  1.9,
  0.34,
);

// ---------- where everything is at each stop (0 hero, 1 label, 2 window, 3 rack, 4 phone)
const P = {
  pos: [
    [0, [0, 0, 0]],
    [0.3, [0, 0, 0]],
    [0.75, [0, 0.72, 5.6]],
    [1.3, [0, 0.72, 5.6]],
    [1.8, [0, 0, 0.4]],
    [2.3, [0, 0, 0.4]],
    [2.62, [0, 0.1, 3.4]],
  ],
  turn: [
    [0, -0.24],
    [0.3, -0.2],
    [0.75, 0],
    [1.3, 0],
    [1.8, 5.75],
    [2.3, 5.95],
    [2.62, 6.283],
  ],
  lean: [
    [0, 0],
    [1.3, 0],
    [1.8, -0.14],
    [2.3, -0.14],
    [2.55, 0],
  ],
  far: [
    [0, 13.4],
    [1.3, 13.4],
    [2.3, 13.4],
    [2.8, 17.4],
    [3.35, 17.4],
    [3.8, 13.4],
  ],
  rack: [
    [2.15, -34],
    [2.72, -1.8],
    [3.38, -1.8],
    [3.85, -36],
  ],
  fade: [
    [2.15, 0],
    [2.5, 1],
    [3.36, 1],
    [3.62, 0],
  ],
  yaw: [
    [2.3, -0.75],
    [2.8, -0.3],
    [3.3, -0.2],
    [3.8, 0.2],
  ],
  into: [
    [2.56, 0],
    [2.88, 1],
  ],
  out: [
    [3.12, 1],
    [3.46, 0],
  ],
  lit: [
    [0, 0.05],
    [0.35, 0.05],
    [0.8, 0.04],
    [1.35, 0.04],
    [1.72, 0.34],
    [2.3, 0.34],
    [2.6, 0.06],
  ],
  room: [
    [0, 0],
    [1.3, 0.45],
    [2.2, 0.6],
    [2.65, 0],
    [3.4, 0],
    [4, 0.3],
  ],
  glow: [
    [0, 1],
    [0.8, 0.75],
    [1.3, 0.75],
    [1.8, 0.95],
    [2.3, 0.95],
    [2.6, 0],
    [3.5, 0],
  ],
};
// the same on a wide screen: the bottle is in the middle, larger, and the camera goes much closer
const D = {
  ...P,
  pos: [
    [0, [0, -0.2, 0]],
    [0.3, [0, -0.2, 0]],
    [0.78, [0, 0.93, 7.3]],
    [1.3, [0, 0.93, 7.5]],
    [1.8, [0, 0.16, 0.3]],
    [2.3, [0, 0.2, 0.6]],
    [2.62, [0, 0.1, 3]],
  ],
  lean: [
    [0, 0],
    [1.3, 0],
    [1.8, -0.1],
    [2.3, -0.1],
    [2.55, 0],
  ],
  far: [
    [0, 13.4],
    [2.3, 13.4],
    [2.8, 11.6],
    [3.35, 11],
    [3.8, 13.4],
  ],
  yaw: [
    [2.3, -0.6],
    [2.8, -0.16],
    [3.3, 0.1],
    [3.8, 0.3],
  ],
  glow: [
    [0, 0.55],
    [0.8, 0.5],
    [1.3, 0.5],
    [1.8, 0.7],
    [2.3, 0.7],
    [2.6, 0],
    [3.5, 0],
  ],
};
const V = () => (wide ? D : P),
  BIG = 1.55;
// the red behind it: a gradient and a rounded arch in front of it, growing at their own speed, so that you walk into it
const C = {
  far: [
    [0, 1.06],
    [1, 1.3],
    [2, 1.62],
    [2.5, 1.9],
    [3.4, 1.1],
    [4, 1.2],
    [5.2, 1.3],
    [7, 1.75],
  ],
  near: [
    [0, 1],
    [0.45, 1.35],
    [1, 2.5],
    [2.5, 2.5],
    [2.7, 1.08],
    [3.9, 1.11],
    [5.2, 1.15],
    [7, 1.22],
  ],
  lit: [
    [0, 1],
    [0.35, 1],
    [0.8, 0.62],
    [1.35, 0.62],
    [1.75, 0.6],
    [2.15, 0.58],
    [2.6, 0.42],
    [3.3, 0.42],
    [3.9, 0.78],
    [4.9, 0.78],
    [5.4, 0.92],
    [7, 0.88],
  ],
};
let mx = 0,
  my = 0,
  tx = 0,
  ty = 0; // where the mouse is, -1 to 1, and where the view has got to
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
function cellar(p, k) {
  if (!wide) return;
  const [a, b] = $("cellar").children,
    go = 1 - (1 - k) ** 3,
    lit = at(C.lit, p) * ease(clamp(k * 1.6));
  $("cellar").style.opacity = lit;
  if (!lit) return;
  a.style.transform = `translate(${-mx * 10}px,${-my * 5}px) scale(${at(C.far, p) * (1.13 - 0.13 * go) + 0.02})`;
  const n = at(C.near, p);
  b.style.transform = `translate(${-mx * 30}px,${-my * 14}px) scale(${n * (0.94 + 0.06 * go) + 0.04})`;
  b.style.opacity = clamp((2.2 - n) / 0.8);
}
const stops = [...document.querySelectorAll("[data-stop]")];
// the last act, in the same steps: the champagne's card opens, its button is pressed, the bottle leaves the phone,
// the cork flies, it is poured into the logo, and the bottle goes
const OPEN = 4.3,
  PRESS = 4.72,
  LEAVE = 4.85,
  POP = 5.22,
  POUR = 6.05,
  END = 7,
  PACE = 0.5; // at most PACE steps a second, however fast you scroll
// how fine the 3D is drawn: 2 dots a pixel to start with, all of a phone's 3 if the opening shows that it can keep up
let fine = 2,
  beats = [],
  judged = 0; // judged: 0 not yet, 1 can do more, 2 cannot
function pace(ms) {
  if (wide && ms > 0 && ms < 250) {
    // a computer that cannot keep up gets fewer dots, then no dust
    beats.push(ms);
    if (beats.length < 50 || judged == 2) return;
    const mid = beats.sort((a, b) => a - b)[25];
    beats = [];
    if (mid > 25) {
      if (fine > 1 && devicePixelRatio > 1) setFine(Math.max(1, fine - 0.5));
      else {
        judged = 2;
        dust.visible = false;
      }
    }
    return;
  }
  if (judged == 2 || devicePixelRatio <= 2 || ms <= 0 || ms > 250) return;
  beats.push(ms);
  if (beats.length < 40) return;
  const mid = beats.sort((a, b) => a - b)[20];
  beats = [];
  if (!judged && mid < 18) {
    judged = 1;
    setFine(3);
  } else if (judged && mid > 21) {
    judged = 2;
    setFine(2);
  }
}
function setFine(n) {
  fine = n;
  renderer.setPixelRatio(Math.min(devicePixelRatio, n));
}
let W,
  H,
  wide,
  knots,
  room,
  pin = { from: 0, to: 0 },
  spotOnScreen = null;
function measure() {
  const w = innerWidth,
    h = $("gl").clientHeight;
  if (w != W || h != H) {
    W = w;
    H = h;
    wide = W >= 860;
    renderer.setPixelRatio(Math.min(devicePixelRatio, fine));
    renderer.setSize(W, H, false);
  }
  camera.aspect = W / H;
  wings.visible = wide;
  dust.visible = wide && !still && judged != 2;
  // the words are below on a phone and at the left on a desktop: the scene moves out of their way
  // on a phone, `room` is the free height above the words at each stop
  room = stops
    .slice(0, 4)
    .map((s, i) => [i, innerHeight - s.querySelector(".copy").offsetHeight + 90]);
  knots = [[0, 0]];
  stops.forEach((s, i) => {
    const top = s.getBoundingClientRect().top + scrollY,
      h = s.offsetHeight;
    if (i == 4) {
      // the phone stands still on the screen from pin.from to pin.to: the bottle lands in that time
      const c = getComputedStyle(s),
        st = $("stage"),
        at = parseFloat(getComputedStyle(st).top),
        vh = $("toast").offsetHeight;
      pin = {
        from: top + parseFloat(c.paddingTop) - at,
        to: top + h - parseFloat(c.paddingBottom) - vh,
      };
      const size = wide ? clamp((innerHeight * 0.82) / 690, 0.74, 1.45) : 1;
      st.style.setProperty("--big", size);
      st.style.setProperty("--rx", 0);
      st.style.setProperty("--ry", 0);
      frameOf(size);
      if (!spotOnScreen || (!st.classList.contains("up") && shown < 4.3)) {
        const a = st.getBoundingClientRect(),
          r = $("slot").getBoundingClientRect();
        spotOnScreen = { left: r.left, top: r.top - a.top + at, width: r.width, height: r.height };
      }
      // after the landing the phone moves up until all of it is in view
      const ph = $("phone"),
        high = at + ph.offsetTop;
      st.style.setProperty(
        "--up",
        wide ? 0 : Math.max(0, Math.min(high + ph.offsetHeight + 12 - innerHeight, high - 8)),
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

// ---------- wide screens only: the bottle mirrored in the wet floor, and dust in the light
const mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }),
  pool = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        pic: { value: mirror.texture },
        size: { value: new THREE.Vector2() },
        line: { value: 0 },
        k: { value: 0 },
      },
      vertexShader: "void main() { gl_Position = vec4(position.xy, .5, 1.); }",
      fragmentShader: `uniform sampler2D pic; uniform vec2 size; uniform float line, k; void main() { vec2 u = gl_FragCoord.xy / size; float d = line - u.y; if (d < 0.) discard; vec4 c = vec4(0.); float w = .0006 + d * .035; u.x += sin(u.y * 240. + sin(u.x * 60.) * 1.5) * d * .012;
    for (int i = -3; i <= 3; i++) for (int j = -1; j <= 1; j++) c += texture2D(pic, u + vec2(float(i) * w * .5, float(j) * w * 1.1)); c /= 21.; gl_FragColor = vec4(c.rgb / max(c.a, .001), c.a * k * exp(-d * 9.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
    }),
  );
pool.frustumCulled = false;
pool.renderOrder = -2;
pool.visible = false;
scene.add(pool);
function reflect(y, k) {
  // y: the height of the floor in the scene
  pool.visible = k > 0.01;
  if (!pool.visible) return;
  const g = red.group,
    s = g.scale.y,
    h = g.position.y,
    d = renderer.getPixelRatio(),
    hid = [glow, floor, dust, pool].map((o) => [o, o.visible]);
  hid.forEach(([o]) => (o.visible = false));
  if (mirror.width != Math.round((W * d) / 2) || mirror.height != Math.round((H * d) / 2))
    mirror.setSize(Math.round((W * d) / 2), Math.round((H * d) / 2));
  g.scale.y = -s;
  g.position.y = 2 * y - h;
  renderer.setRenderTarget(mirror);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  g.scale.y = s;
  g.position.y = h;
  hid.forEach(([o, on]) => (o.visible = on));
  v.set(0, y, 0).project(camera);
  const u = pool.material.uniforms;
  u.size.value.set(W * d, H * d);
  u.line.value = (v.y + 1) / 2;
  u.k.value = k;
}
const dust = (() => {
  const g = new THREE.BufferGeometry(),
    n = 170,
    a = new Float32Array(n * 3),
    b = new Float32Array(n * 2),
    r = (i) => {
      const v = Math.sin(i * 91.7 + 1.3) * 43758.5453;
      return v - Math.floor(v);
    };
  for (let i = 0; i < n; i++) {
    a.set([(r(i) - 0.5) * 15, (r(i + 0.3) - 0.5) * 8, -5 + r(i + 0.6) * 14], i * 3);
    b.set([r(i + 0.9), i % 9 == 0 ? 3.4 : 0.55 + r(i + 0.2) * 0.9], i * 2);
  }
  g.setAttribute("position", new THREE.BufferAttribute(a, 3));
  g.setAttribute("k", new THREE.BufferAttribute(b, 2));
  const m = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { t: { value: 0 }, px: { value: 1 }, fly: { value: 0 }, lit: { value: 0 } },
      vertexShader: `uniform float t, px, fly, lit; attribute vec2 k; varying float a; varying float soft; void main() { vec3 p = position; p.y = mod(p.y + 4. + t * (.02 + k.x * .05), 8.) - 4.; p.x += sin(t * (.1 + k.x * .16) + k.x * 40.) * .5; p.z = mod(p.z + 5. + fly * 9., 14.) - 5.;
      vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = px * k.y / -v.z; soft = step(3., k.y); a = lit * (soft > .5 ? .085 : .5) * (.55 + .45 * sin(t * (.4 + k.x) + k.x * 60.)) * smoothstep(2., 5., -v.z); }`,
      fragmentShader: `varying float a; varying float soft; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(1., .74, .42, a * (1. - smoothstep(soft > .5 ? .75 : 0., 1., d))); }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 6;
  m.visible = false;
  scene.add(m);
  return m;
})();

const v = new THREE.Vector3(),
  q1 = new THREE.Quaternion(),
  q2 = new THREE.Quaternion(),
  e = new THREE.Euler();
const screen = (x, y, z) => {
  v.set(x, y, z);
  return (v.project(camera), [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]);
};
function onPlane(px, py) {
  // the point of the plane z = 0 under a pixel
  v.set((px / W) * 2 - 1, 1 - (py / H) * 2, 0.5)
    .unproject(camera)
    .sub(camera.position);
  const k = -camera.position.z / v.z;
  return [camera.position.x + v.x * k, camera.position.y + v.y * k];
}
const to = new THREE.Vector3(),
  lying = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));

let shown = 0;
const YOUNG = new THREE.Color("#86081a"),
  READY = new THREE.Color("#b30a1e");
// the champagne in the glass of the logo, and the stream that falls into it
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
  $("toast").classList.toggle("fizz", q > 0.3);
}
function around() {
  // what goes on on the page without the 3D
  $("pill").classList.toggle(
    "in",
    $("top").getBoundingClientRect().bottom < 0 &&
      $("bottom").getBoundingClientRect().top > innerHeight - 40,
  );
}
let spin = 0,
  speed = 0,
  grab = null;
if (!still) {
  addEventListener("pointerdown", (e) => {
    if (shown < 2.5 && !e.target.closest("a,button,input,.copy")) grab = e.clientX;
  });
  addEventListener("pointermove", (e) => {
    if (grab === null) return;
    const d = (e.clientX - grab) * 0.011;
    grab = e.clientX;
    spin += d;
    speed = d;
    if (Math.abs(spin) > 0.5) $("hint").style.opacity = 0;
    ask();
  });
  for (const n of ["pointerup", "pointercancel"])
    addEventListener(n, () => {
      grab = null;
      ask();
    });
}
function coast() {
  // let go: it turns on, then comes back to the label
  if (grab !== null) return;
  const home = Math.round((spin + speed * 9) / 6.2832) * 6.2832;
  speed = (speed + (home - spin) * 0.012) * 0.9;
  spin += speed;
  if (Math.abs(home - spin) < 0.002 && Math.abs(speed) < 0.002) spin = speed = 0;
}

// from standing free (k = 0) to lying in its spot in the rack (k = 1)
function lie(group, at, k) {
  const lay = ease(clamp(k / 0.5)),
    slide = ease(clamp((k - 0.42) / 0.58)),
    [x, y] = spot(...at);
  v.set(x, y, DEEP / 2 + 2.3 - slide * (DEEP / 2 + 2.3 + DEEP / 2 - 0.1 - L / 2));
  rack.localToWorld(v);
  group.position.lerp(v, lay);
  group.scale.lerp(to.setScalar(1), lay);
  q1.setFromRotationMatrix(rack.matrixWorld).multiply(lying);
  q2.copy(group.quaternion);
  group.quaternion.slerpQuaternions(q2, q1, lay);
}
let best = 1; // how far along the curve 2030 is
for (let i = 0, c = $("curve"), n = c.getTotalLength(); i <= 400; i++)
  if (c.getPointAtLength((n * i) / 400).x >= 162.4) {
    best = i / 400;
    break;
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

function aim(p) {
  const free = at(room, Math.min(p, 3));
  camera.position.set(wide ? mx * 0.3 : 0, wide ? -my * 0.12 : 0, at(V().far, p));
  camera.rotation.set(0, wide ? (mx * 0.3) / 13.4 : 0, 0);
  camera.updateMatrixWorld();
  camera.zoom = wide ? 1 : Math.min(1, free / (0.62 * H));
  camera.setViewOffset(W, H, 0, wide ? 0 : (H - free) / 2, W, H);
  camera.updateProjectionMatrix();
  return free;
}

// ---------- the champagne: out of the phone, the cork, the pouring
let champ = null,
  start = null,
  popped = 0,
  filming = false;
const N = 1300,
  spray = (() => {
    // drops that shoot out of the neck; the graphics card works out where each one is
    const g = new THREE.BufferGeometry(),
      dir = new Float32Array(N * 3),
      k = new Float32Array(N * 2),
      rnd = (i) => {
        const v = Math.sin(i * 127.1 + 3.7) * 43758.5453;
        return v - Math.floor(v);
      };
    for (let i = 0; i < N; i++) {
      const slow = i % 5 == 0,
        a = rnd(i) * 6.283,
        w = (slow ? 0.5 : 0.3) * Math.sqrt(rnd(i + 0.3)),
        v = slow ? 1 + rnd(i + 0.6) * 2.4 : 4 + rnd(i + 0.6) * 8;
      dir.set([Math.cos(a) * w * v, v, Math.sin(a) * w * v], i * 3);
      k.set(
        [rnd(i + 0.8) * (slow ? 0.4 : 0.3), (slow ? 0.75 : 0.3) + rnd(i + 0.2) ** 3 * 1.1],
        i * 2,
      );
    }
    g.setAttribute("position", new THREE.BufferAttribute(dir, 3));
    g.setAttribute("k", new THREE.BufferAttribute(k, 2));
    const m = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          t: { value: 0 },
          from: { value: new THREE.Vector3() },
          px: { value: 1 },
          big: { value: 1 },
        },
        vertexShader: `uniform float t, px, big; uniform vec3 from; attribute vec2 k; varying float a; varying vec3 flow;
      void main() { float s = max(0., t - k.x), life = .5 + k.y * .4, fast; vec3 p = from + big * (position * (1. - exp(-2.4 * s)) / 2.4 - vec3(0., 3.4 * s * s, 0.));
        a = step(.0001, s) * (1. - smoothstep(life * .55, life, s)); vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v;
        vec2 go = position.xy * exp(-2.4 * s) - vec2(0., 6.8 * s); fast = length(go); flow = vec3(go / max(fast, .001), 1. + min(fast * .32, 2.6)); gl_PointSize = px * k.y * big * flow.z / -v.z; }`,
        fragmentShader: `varying float a; varying vec3 flow; void main() { vec2 q = (gl_PointCoord - .5) * vec2(2., -2.); float d = length(vec2(dot(q, flow.xy), dot(q, vec2(-flow.y, flow.x)) * flow.z)); // a drop is a streak while it is fast
      gl_FragColor = vec4(1., .955, .83, a * .8 * (1. - smoothstep(.25, 1., d))); }`,
      }),
    );
    m.frustumCulled = false;
    m.visible = false;
    m.renderOrder = 5;
    scene.add(m);
    return m;
  })();
const mist = soft(
  [
    [0, "rgba(255,248,230,.6)"],
    [0.5, "rgba(255,244,224,.2)"],
    [1, "rgba(255,240,220,0)"],
  ],
  1,
  1,
);
mist.visible = false;
mist.renderOrder = 4;
const mouth = new THREE.Vector3(),
  a3 = new THREE.Vector3(),
  b3 = new THREE.Vector3();
function film(p, t) {
  const [sx, sy] = [mx, my];
  mx = my = 0;
  aim(4);
  mx = sx;
  my = sy; // no swaying here: it leaves and lands on fixed places on the page
  for (const o of [red.group, white.group, rack, floor, pool]) o.visible = false;
  dust.material.uniforms.lit.value = wide ? 0.7 : 0;
  start ??= ((r) => ({
    x: r.left + r.width / 2,
    y: r.top + r.height * 0.491,
    h: r.height * 0.876,
  }))($("dpic").getBoundingClientRect());
  const [, oy] = onPlane(0, 0),
    unit = (oy - onPlane(0, 100)[1]) / 100; // how much of the scene one pixel is
  const put = (o, x, y) => {
    const [a, b] = onPlane(x, y);
    return o.set(a, b, 0);
  };
  const out = ease(clamp((p - LEAVE) / 0.33)),
    go = ease(clamp((p - 5.56) / 0.44)),
    tip = ease(clamp((p - 5.95) / 0.16)),
    away = clamp((p - 6.68) / 0.27) ** 2;
  const g = $("glass").getBoundingClientRect(),
    u = g.height / 580,
    tall = wide ? innerHeight * 0.8 : Math.min(innerHeight * 0.62, 560),
    big = start.h + (tall - start.h) * out,
    size = ((big + (g.height * 1.02 - big) * go) * unit) / L;
  const c = champ.group,
    angle = 1.95 * go + 0.42 * tip + 0.1 * clamp((p - POUR) / 0.5) - 0.5 * away,
    since = popped ? (t - popped) / 1000 : -1;
  c.visible = true;
  champ.show(1, 1);
  c.scale.setScalar(size);
  // first in front of its picture on the card, then in the middle, then with its mouth over the glass
  put(a3, start.x, start.y).lerp(put(b3, W / 2, innerHeight * 0.53), out);
  b3.set(-Math.sin(angle), Math.cos(angle), 0)
    .multiplyScalar(-champ.mouth * size)
    .add(put(mouth, g.left + MOUTH[0] * u + 5 * u, g.top + MOUTH[1] * u - 5 * u));
  a3.lerp(b3, go);
  a3.x += away * W * 0.9 * unit;
  a3.y += away * innerHeight * 0.7 * unit;
  if (since >= 0) a3.y -= 0.16 * size * Math.sin(Math.min(since * 9, Math.PI)); // it kicks back
  c.position.copy(a3);
  const shake = popped ? 0 : clamp((p - POP + 0.13) / 0.1) * 0.012;
  c.rotation.set(
    0,
    (1 - out) * -6.283 + (out >= 1 ? 0 : 0),
    angle + Math.sin(t * 0.09) * shake,
    "ZYX",
  );
  c.updateMatrixWorld();
  // the cork: in the neck, then free
  const cork = champ.cork;
  if (since < 0) {
    cork.position.set(0, cork.userData.home, 0);
    cork.rotation.set(0, 0, 0);
    cork.visible = true;
  } else {
    const s = since * 1;
    cork.position.set(1.15 * s, cork.userData.home + 9.5 * s - 5.2 * s * s, 4.2 * s);
    cork.rotation.set(5 * s, 0, -8.5 * s);
    cork.visible = go == 0 && s < 1.9;
  }
  spray.visible = since >= 0 && since < 2.2;
  mist.visible = since >= 0 && since < 1.1;
  if (since >= 0) {
    v.set(0, champ.mouth, 0).applyMatrix4(c.matrixWorld);
    const f = spray.material.uniforms;
    f.t.value = since;
    f.from.value.copy(v);
    f.big.value = size;
    f.px.value =
      ((0.085 * renderer.domElement.height * camera.zoom) / (2 * Math.tan((14 * Math.PI) / 180))) *
      0.7;
    mist.position.copy(v).add(b3.set(0, (0.2 + since * 0.7) * size, 0.1));
    mist.scale.setScalar((0.5 + since * 2.2) * size);
    mist.material.opacity = 0.8 * (1 - since / 1.1);
  }
  glow.visible = true;
  glow.position.set(a3.x * 1.18, a3.y * 1.18, -2.4);
  glow.material.opacity = 0.85 * out * (1 - go) + (since >= 0 ? 0.5 * Math.exp(-5 * since) : 0);
  renderer.render(scene, camera);
}
// everything on the page that belongs to the last act
let atStep = 0;
function act(p, t) {
  const stage = $("stage"),
    open = !$("detail").hidden,
    up = p >= 4.06 || open;
  if (up != stage.classList.contains("up")) {
    stage.classList.toggle("up", up);
    moving = t + 780;
  }
  if (!still) {
    if (p >= PRESS && p < LEAVE + 0.3) showWine("perignon", true);
    if (p >= PRESS) settleWine();
    else if (p >= OPEN && atStep < OPEN) showWine("perignon");
    else if (p < OPEN - 0.05 && atStep >= OPEN - 0.05 && open && $("detail").dataset.auto)
      closeWine();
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
  const gone = clamp((p - LEAVE - 0.04) / 0.28),
    ph = $("phone"),
    words = stage.querySelector(".copy");
  ph.style.opacity = 1 - gone;
  ph.style.scale = 1 - 0.12 * ease(gone);
  stage.style.visibility = gone == 1 ? "hidden" : "";
  if (gone) words.style.opacity = 1 - gone;
  else if (p >= 4) words.style.opacity = 1;
  const toast = $("toast"),
    come = clamp((p - 5.42) / 0.3),
    said = clamp((p - 6.62) / 0.22);
  toast.style.visibility = come ? "visible" : "hidden";
  $("glass").style.opacity = come;
  toast.lastElementChild.style.opacity = said;
  toast.lastElementChild.style.translate = `0 ${(1 - ease(said)) * 18}px`;
  if (come) fill(p, t);
}

function draw(p, intro, pinned) {
  const free = aim(p);
  if (champ) champ.group.visible = false;
  spray.visible = mist.visible = false;
  const P = V(),
    [x, y, z] = at(P.pos, p),
    rise = 1 - (1 - intro) ** 3;
  const fit = wide ? 1 : Math.min(1, W / H / 0.46); // narrow, tall phones
  const full = BIG * Math.min(1, W / H / 1.3);
  bottle.position.set(x, y - (1 - rise) * (wide ? 0 : 1.6), z);
  bottle.scale.setScalar(wide ? full : 1.08 * fit);
  bottle.quaternion.setFromEuler(
    e.set(
      0,
      at(P.turn, p) +
        (1 - rise) * 1.1 +
        (wide ? mx * 0.22 * clamp((2.5 - p) / 0.3) : 0) +
        spin * clamp((2.7 - p) / 0.3),
      at(P.lean, p),
      "ZYX",
    ),
  );

  // the rack comes out of the dark; the bottle lies down in front of its spot and slides in
  rack.visible = p > 2.15 && p < 3.85;
  const seen = rack.visible ? at(P.fade, p) * (wide ? clamp((p - 2.27) / 0.14) : 1) : 0,
    home = at(P.into, p),
    stay = at(P.out, p),
    next = ease(clamp((p - 3) / 0.09));
  if (rack.visible) {
    rack.position.set(0, wide ? 0.12 : 0.35, at(P.rack, p));
    rack.rotation.y = at(P.yaw, p) + (wide ? mx * 0.05 : 0);
    rack.updateMatrixWorld();
    const hush = clamp((home - 0.6) / 0.4),
      a = spot(...RS),
      b = spot(...WS),
      x = a[0] + (b[0] - a[0]) * next,
      y = a[1] + (b[1] - a[1]) * next;
    rackMats.forEach((m) => {
      m.opacity = seen;
      m.color.copy(m.userData.c).multiplyScalar(1 - 0.62 * hush);
      m.envMapIntensity = (m.userData.e ??= m.envMapIntensity) * (1 - 0.6 * hush);
    });
    // the ring and the lamp mark the red's spot, then move on to the white's
    ring.position.set(x, y, DEEP / 2 + 0.06);
    lamp.position.set(x - 0.5, y + 0.5, DEEP / 2 + 1.1);
    lamp.intensity = 5 * hush * seen;
    const on = clamp((home - 0.72) / 0.2) * clamp((stay - 0.7) / 0.25);
    ring.visible = on > 0;
    ring.material.opacity = on;
    ring.scale.setScalar(1 + (1 - clamp((home - 0.72) / 0.28)) * 0.5);
    if (home > 0) lie(red.group, RS, home);
  }
  red.show(p < 2.6 ? 1 : home < 1 ? 1 : seen, 1 - 0.6 * next);

  // the white comes out, and its last stop is a place on the page: in front of the phone's Tonight card
  white.group.position.set(0, 0.1, wide ? 1 : 3.4);
  white.group.scale.setScalar(wide ? full : 1.08 * fit);
  white.group.quaternion.identity();
  if (rack.visible && stay > 0) lie(white.group, WS, stay);
  if (p > 3.3) {
    const k = ease(clamp((p - 3.52) / 0.44)),
      r = { ...spotOnScreen, top: spotOnScreen.top - (pinned ? 0 : Math.max(0, scrollY - pin.to)) },
      [bx, by] = onPlane(r.left + r.width / 2, r.top + r.height / 2),
      [, ty] = onPlane(r.left, r.top),
      s = ((ty - by) * 2) / L;
    white.group.position.lerp(v.set(bx, by, 0), k);
    white.group.scale.lerp(to.setScalar(s), k);
    q2.setFromEuler(e.set(0, (1 - k) * 3, 0));
    q1.copy(white.group.quaternion);
    white.group.quaternion.slerpQuaternions(q1, q2, k);
  }
  const seen2 = 1 - 0.75 * clamp((home - 0.6) / 0.4) * (1 - next);
  white.show(p < 2.15 ? 0 : stay < 1 ? 1 : seen, 1 - 0.6 * clamp((home - 0.6) / 0.4) * (1 - next));
  white.wine.uLit.value =
    (WHITE.lit ?? 0.1) * (WHITE.look ? 0.3 + 0.7 * (1 - stay) : 0.3 + 0.5 * (1 - stay)) * seen2;

  // at the start a light travels round the glass, and it keeps moving as you scroll
  scene.environmentRotation.y = (1 - rise) * -3.4 + at(P.room, p) + (wide ? mx * 0.35 : 0);
  key.position.x = -4 + (wide ? mx * 4 : 0);
  scene.environmentIntensity = 0.12 + 0.88 * ease(clamp(intro * 1.7));
  key.intensity = 1.7 * ease(clamp((intro - 0.35) / 0.5));
  rim.intensity = 1.4 * ease(clamp(intro * 2));

  // the drinking window: the years run from the vintage to the wine's best; a young wine is a deeper red, a ready one a little brighter
  const k = clamp((p - 1.64) / (wide ? 0.33 : 0.42)),
    c = k < 0.72 ? (k / 0.72) * best : best + ((k - 0.72) / 0.28) * (1 - best),
    curve = $("curve"),
    len = curve.getTotalLength(),
    pt = curve.getPointAtLength(len * Math.min(c, best)),
    aged = clamp((pt.x - 4) / 158.4);
  $("cr").setAttribute("width", curve.getPointAtLength(len * c).x + 6);
  $("now").setAttribute("transform", `translate(${pt.x} ${pt.y})`);
  $("now").firstElementChild.setAttribute("d", `M0 0V${118 - pt.y}`);
  $("now").lastElementChild.style.opacity = clamp((c - best + 0.04) / 0.08);
  red.wine.uWine.value.copy(YOUNG).lerp(READY, p < 1.4 ? 1 : aged);
  red.wine.uLit.value = at(P.lit, p) * ease(clamp((intro - 0.4) / 0.6));
  const year = $("year"),
    yo = clamp((p - 1.5) / 0.13) * clamp(((wide ? 2.31 : 2.42) - p) / 0.12);
  year.style.opacity = yo * 0.2;
  if (yo) {
    const n = String(+RED.year + Math.round(aged * 11));
    year.firstChild.data = wide ? n.slice(0, 2) : n;
    year.lastChild.textContent = wide ? n.slice(2) : "";
    if (wide) {
      year.style.top = "";
      year.style.opacity = yo * 0.5;
    } else year.style.top = Math.max(126, free * 0.27) + "px";
  }

  spotCard(next > 0.5);
  $("card").style.setProperty("--lit", clamp((p - 3.75) / 0.2));
  around();
  const g = at(P.glow, p) * ease(clamp((intro - 0.15) / 0.7));
  glow.visible = g > 0.01;
  glow.material.opacity = g;
  glow.position.set(bottle.position.x, bottle.position.y * 0.4 + 0.1, -2.4);
  const f = clamp(1 - Math.abs(p) / 0.4) * rise;
  floor.visible = f > 0.01;
  floor.material.opacity = f;
  floor.position.set(0, (-L / 2) * bottle.scale.y - 0.02 + (wide ? bottle.position.y : 0), 0.1);
  cellar(p, intro);
  if (wide) reflect(floor.position.y + 0.02, still ? 0 : 0.6 * f);
  else pool.visible = false;
  if (dust.visible) {
    const u = dust.material.uniforms;
    u.t.value = (performance.now() / 1000) % 4000;
    u.px.value = (0.075 * renderer.domElement.height) / (2 * Math.tan((14 * Math.PI) / 180));
    u.fly.value = Math.min(p, 2.6) * 0.5;
    u.lit.value = ease(clamp(intro * 1.4 - 0.3)) * (p < 2.5 ? 1 : 0.4);
  }
  renderer.render(scene, camera);

  // the page around it
  $("sky").style.opacity = 1 - 0.75 * clamp((p - 2.3) / 0.4) * clamp((3.9 - p) / 0.4);
  const scan = clamp((p - 0.72) / 0.12) * clamp((1.34 - p) / 0.1),
    box = $("scan");
  box.style.opacity = scan;
  if (scan) {
    const sc = bottle.scale.x,
      cy = bottle.position.y + (LY - L / 2) * sc,
      zf = bottle.position.z + RAD * L * sc;
    const [ax, ay] = screen(
        bottle.position.x - RAD * L * sc * 1.12,
        cy + (LH / 2) * sc * 1.16,
        zf - 0.15,
      ),
      [cx, dy] = screen(
        bottle.position.x + RAD * L * sc * 1.12,
        cy - (LH / 2) * sc * 1.16,
        zf - 0.15,
      );
    box.style.cssText += `;transform:translate(${ax}px,${ay}px);width:${cx - ax}px;height:${dy - ay}px`;
    const t = clamp((p - 0.82) / 0.36),
      line = box.lastElementChild;
    line.style.top = t * 100 + "%";
    line.style.opacity = t > 0 && t < 1 ? 1 : 0;
    [...$("facts").children].forEach((d, i) => d.classList.toggle("on", t > 0.2 + i * 0.2));
  }
  if (p > 1.4) [...$("facts").children].forEach((d) => d.classList.add("on"));
  if (wide)
    stops.forEach((s, i) =>
      s.style.setProperty("--d", (i < 4 ? Math.max(-1, Math.min(1, p - i)) : 0).toFixed(4)),
    );
  stops.forEach((s, i) => {
    s.querySelector(".copy").style.opacity =
      i < 4
        ? 1 -
          clamp(
            (Math.abs(p - i) - (wide && i > 1 && p > i ? 0.18 : 0.33)) /
              (wide && i > 1 ? 0.13 : 0.22),
          )
        : clamp((p - 3.76) / 0.16);
  });
}

// ---------- once the bottle has landed it becomes a picture on the page: it then scrolls with the phone, exactly
let from = 0,
  last = 0,
  moving = 0,
  queued = false,
  hold = null,
  landed = false,
  taken = "",
  settled = false;
const photo = document.createElement("canvas"),
  EDGE = 12;
photo.style.cssText = `left:-${EDGE}px;top:-${EDGE}px;width:calc(100% + ${EDGE * 2}px);height:calc(100% + ${EDGE * 2}px);visibility:hidden`;
$("slot").replaceChildren(photo);
function frameOf(size) {
  const e = EDGE / size;
  photo.style.left = photo.style.top = -e + "px";
  photo.style.width = photo.style.height = `calc(100% + ${e * 2}px)`;
}
function takePhoto() {
  const r = spotOnScreen,
    key = [W, H, r.left, r.top, r.width, r.height].map(Math.round).join();
  if (key == taken) return;
  taken = key;
  const was = renderer.getPixelRatio(),
    d = Math.min(devicePixelRatio, 3),
    size = (v) => Math.round((v + EDGE * 2) * d);
  renderer.setPixelRatio(d); // a still picture can always have every dot of the screen
  photo.width = size(r.width);
  photo.height = size(r.height);
  draw(4, 1, true);
  photo
    .getContext("2d")
    .drawImage(
      renderer.domElement,
      Math.round((r.left - EDGE) * d),
      Math.round((r.top - EDGE) * d),
      photo.width,
      photo.height,
      0,
      0,
      photo.width,
      photo.height,
    );
  renderer.setPixelRatio(was);
  if (!landed) draw(shown, intro(performance.now()));
}
const later = (f) => requestAnimationFrame(() => requestAnimationFrame(f)); // both are on the screen for a moment, so nothing flickers
function land(on) {
  if (on == landed) return;
  landed = on;
  const gl = $("gl");
  if (on) {
    photo.style.visibility = "visible";
    later(() => {
      if (landed && !filming) gl.style.visibility = "hidden";
    });
  } else {
    gl.style.visibility = "visible";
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
  $("stage").style.setProperty("--ry", (mx * 9 * free).toFixed(3));
  $("stage").style.setProperty("--rx", (-my * 5 * free).toFixed(3));
  return Math.abs(tx - mx) + Math.abs(ty - my) > 0.004;
}
const intro = (t) => (still ? 1 : clamp((t - from) / 2400));
function frame(t) {
  queued = false;
  if (hold) return;
  if (last) pace(t - last);
  const real = progress(),
    want = still ? (real < 3.5 ? Math.round(real) : real < 5.4 ? 4 : END) : real,
    dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60;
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
  if (!champ && !still) shown = Math.min(shown, LEAVE - 0.01);
  for (let n = Math.max(1, Math.round(dt * 60)); n--;) coast();
  const swaying = follow(t);
  const card = !$("detail").hidden;
  if (!card || want >= 3.72) settled = card;
  if (card && settled && want < 3.72) closeWine(true);
  else if (shown < 4 && landed && !card && $("stage").classList.contains("up")) act((shown = 4), t); // the phone goes back down before the bottle leaves it
  if (shown < 4 && landed && (card || t < moving)) shown = 4;
  else if (card && shown < 4) {
    shown = 4;
    draw(4, 1);
  }
  if (shown >= 4 && !spin && intro(t) == 1) {
    if (!landed) draw(4, 1);
    land(true);
    act(shown, t);
    cellar(shown, 1);
    const on = !still && !!champ && shown > LEAVE && shown < 6.96,
      gl = $("gl");
    if (on) film(shown, t);
    if (on != filming) {
      filming = on;
      gl.style.visibility = on ? "visible" : "hidden";
      if (on)
        later(() => {
          if (filming) $("dpic").style.opacity = 0;
        });
      else {
        $("dpic").style.opacity = 1;
        start = null;
      }
    }
    around();
    if (
      shown != want ||
      t < moving ||
      (popped && t - popped < 2300 && on) ||
      (shown > POUR && shown < 6.72) ||
      swaying
    ) {
      last = t;
      ask();
    } else last = 0;
    return;
  }
  const k = intro(t),
    mark = $("mark").querySelectorAll("path");
  mark[0].style.strokeDashoffset = 1 - ease(clamp(k / 0.7));
  mark[1].style.strokeDashoffset = 1 - ease(clamp((k - 0.4) / 0.6));
  $("mark").style.opacity = 0.2 * (1 - clamp(shown / 0.4));
  draw(shown, k);
  land(false);
  act(shown, t);
  if (
    shown != want ||
    k < 1 ||
    spin ||
    swaying ||
    (dust.visible && !document.hidden && !$("sheet").open)
  ) {
    last = t;
    ask();
  } else last = 0;
}
const ask = () => {
  if (!queued) {
    queued = true;
    requestAnimationFrame(frame);
  }
};
addEventListener("scroll", ask, { passive: true });
addEventListener("wine", () => {
  // tapped while the phone is still on its way up: bring it to its place
  if (!$("detail").hidden && progress() < 3.72)
    scrollTo({ top: pin.from + innerHeight * 0.75, behavior: still ? "auto" : "smooth" });
  ask();
});
new ResizeObserver(() => {
  measure();
  takePhoto();
  ask();
}).observe(document.body);
addEventListener("resize", () => {
  measure();
  takePhoto();
  ask();
});
addEventListener("pop", () =>
  scrollTo({ top: knots[knots.length - 1][0] + 4, behavior: "instant" }),
); // everything stands still here, so this only starts the film
measure();
from = performance.now();
ask();
// the champagne is made once the page is up, and drawn once unseen, so that it does not stutter later
if (!still)
  setTimeout(
    () =>
      glassReady([CHAMPAGNE]).then(() => {
        champ = makeBottle(CHAMPAGNE, engraved, 0.933);
        scene.add(champ.group);
        if (!landed && !spin) {
          popped = 1;
          start = { x: W / 2, y: H / 2, h: 200 };
          film(5.3, 100);
          popped = 0;
          start = null;
          draw(shown, intro(performance.now()));
        }
        ask();
      }),
    2600,
  );
