// The studio: the scene in 3D, which is filmed once (shoot.mjs) and then played back as pictures on the page. Drawing it live
// froze slow computers for seconds. Everything is measured from the middle of the picture, in heights of the screen.
import * as THREE from "three";
import { WINES } from "@labels/wines.js";
import mark from "../src/art/mark.png?url";
import "../src/styles/fonts.css";
import * as T from "../src/scripts/tracks.js";
import { lathe, paint, foilMat, SHAPES, makeBottle, light, fonts, glassReady } from "./bottles.js";
const { L, at, clamp, ease, COLS, ROWS, PX, DEEP, RS, WS, SIZE } = T;
const RED = WINES.sassicaia,
  WHITE = WINES.yquem,
  CHAMPAGNE = WINES.perignon; // the bottles of the story: swap one here

const renderer = new THREE.WebGLRenderer({
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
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

const engraved = Object.assign(new Image(), { src: mark });
await Promise.all([fonts(), glassReady([RED, WHITE, CHAMPAGNE]), engraved.decode()]);
const red = makeBottle(RED, engraved),
  white = makeBottle(WHITE, engraved),
  champ = makeBottle(CHAMPAGNE, engraved, 0.933);
scene.add(red.group, white.group, champ.group);

// ---------- the rack
const rack = new THREE.Group();
scene.add(rack);
const HALF = SHAPES.burgundy.r,
  spot = (c, r) => T.spot([c, r], HALF);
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
const rackMats = [];
rack.traverse((o) => {
  if (o.material && !rackMats.includes(o.material)) {
    o.material.userData.c = o.material.color.clone();
    o.material.userData.e = o.material.envMapIntensity;
    rackMats.push(o.material);
  }
});

// ---------- the bottle mirrored in the wet floor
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
scene.add(pool);

const v = new THREE.Vector3(),
  to = new THREE.Vector3(),
  e = new THREE.Euler(),
  q1 = new THREE.Quaternion(),
  q2 = new THREE.Quaternion(),
  lying = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
  YOUNG = new THREE.Color("#86081a"),
  READY = new THREE.Color("#b30a1e");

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

/** Puts everything where it is at step `p`. */
function pose(p, wide) {
  const P = wide ? T.D : T.P,
    size = wide ? SIZE.wide : SIZE.phone,
    home = at(P.into, p),
    stay = at(P.out, p),
    next = ease(clamp((p - 3) / 0.09)),
    hush = clamp((home - 0.6) / 0.4),
    racked = p > 2.15 && p < 3.85;
  camera.position.set(0, 0, at(P.far, p));
  camera.updateMatrixWorld();
  rack.position.set(0, T.rackUp(wide), at(P.rack, p));
  rack.rotation.y = at(P.yaw, p);
  rack.updateMatrixWorld();
  wings.visible = wide;
  for (const m of rackMats) {
    m.color.copy(m.userData.c).multiplyScalar(1 - 0.62 * hush);
    m.envMapIntensity = m.userData.e * (1 - 0.6 * hush);
  }
  const a = spot(...RS),
    b = spot(...WS);
  lamp.position.set(
    a[0] + (b[0] - a[0]) * next - 0.5,
    a[1] + (b[1] - a[1]) * next + 0.5,
    DEEP / 2 + 1.1,
  );
  lamp.intensity = racked ? 5 * hush : 0;
  scene.environmentRotation.y = at(P.room, p);

  red.group.position.set(...at(P.pos, p));
  red.group.scale.setScalar(size);
  red.group.quaternion.setFromEuler(e.set(0, at(P.turn, p), at(P.lean, p), "ZYX"));
  if (racked && home > 0) lie(red.group, RS, home);
  red.show(1, 1 - 0.6 * next);
  const aged = clamp((p - 1.64) / (wide ? 0.33 : 0.42) / 0.72);
  red.wine.uWine.value.copy(YOUNG).lerp(READY, p < 1.4 ? 1 : aged);
  red.wine.uLit.value = at(P.lit, p);

  white.group.position.set(0, 0.1, wide ? 1 : 3.4);
  white.group.scale.setScalar(size);
  white.group.quaternion.identity();
  if (racked && stay > 0) lie(white.group, WS, stay);
  if (p > 3.3) {
    // on its way to the phone: where it lands is the page's business, here it only turns
    const k = ease(clamp((p - 3.52) / 0.44));
    q2.setFromEuler(e.set(0, (1 - k) * 3, 0));
    q1.copy(white.group.quaternion);
    white.group.quaternion.slerpQuaternions(q1, q2, k);
  }
  white.show(1, 1 - 0.6 * hush * (1 - next));
  white.wine.uLit.value =
    (WHITE.lit ?? 0.1) *
    (WHITE.look ? 0.3 + 0.7 * (1 - stay) : 0.3 + 0.5 * (1 - stay)) *
    (1 - 0.75 * hush * (1 - next));
}

/** Draws the part [left, top, width, height] of the picture, `fine` dots to a height of the screen. */
function draw([x, y, w, h], fine) {
  const W = Math.round(w * fine),
    H = Math.round(h * fine);
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  camera.aspect = 1;
  camera.setViewOffset(fine, fine, (x + 0.5) * fine, (y + 0.5) * fine, W, H);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}
/** The smallest part of the picture that holds an object, as far as it is inside `frame`. */
function around(o, [x, y, w, h]) {
  camera.aspect = 1;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const b = new THREE.Box2();
  o.updateMatrixWorld(true);
  o.traverse((m) => {
    if (!m.geometry || !m.visible) return;
    const g = m.geometry.attributes.position;
    for (let i = 0; i < g.count; i++) {
      v.fromBufferAttribute(g, i).applyMatrix4(m.matrixWorld).project(camera);
      b.expandByPoint({ x: v.x / 2, y: -v.y / 2 });
    }
  });
  const rim = 0.004,
    l = Math.max(x, b.min.x - rim),
    t = Math.max(y, b.min.y - rim);
  return [l, t, Math.min(x + w, b.max.x + rim) - l, Math.min(y + h, b.max.y + rim) - t];
}
const only = (...on) => {
  for (const o of [red.group, white.group, champ.group, rack, pool]) o.visible = on.includes(o);
};
// the rack is not in the picture, but a bottle that slides into it does go behind its shelves
const ghost = new THREE.MeshBasicMaterial({ colorWrite: false });
function shelves(on) {
  rack.traverse((o) => {
    if (!o.material) return;
    o.userData.m ??= o.material;
    o.material = on ? ghost : o.userData.m;
    o.renderOrder = on ? -9 : 0;
  });
}
const picture = () => renderer.domElement.toDataURL("image/png");
const frameOf = (wide) => (wide ? [-0.8, -0.56, 1.6, 1.12] : [-0.7, -0.6, 1.4, 1.42]);
const middle = (o) => {
  camera.aspect = 1;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  v.copy(o.position).project(camera);
  return [v.x / 2, -v.y / 2];
};

/** How long a bottle looks, in heights of the screen, if it stood upright where it is. */
const seen = (o) =>
  (L * o.scale.y) / (2 * Math.tan((14 * Math.PI) / 180) * (camera.position.z - o.position.z));

const actors = { red, white };
window.studio = {
  year: +RED.year,
  half: HALF,
  label: { r: red.r, h: red.LH, y: red.LY - L / 2 },
  /** The steps at which a bottle is filmed: closer together where it turns faster. */
  steps(name, wide, [from, until], turn, always) {
    const o = actors[name].group,
      lit = actors[name].wine.uLit,
      list = [];
    let last = null;
    for (let p = from; p <= until + 1e-6; p += 0.002) {
      pose(p, wide);
      const now = { q: o.quaternion.clone(), s: seen(o), lit: lit.value };
      const far = last
        ? Math.max(
            now.q.angleTo(last.q) / turn,
            Math.abs(Math.log(now.s / last.s)) / 0.12,
            Math.abs(now.lit - last.lit) / 0.07,
          )
        : 9;
      if (far >= 1 || p > until - 0.002 || always.some((a) => Math.abs(a - p) < 0.001)) {
        list.push(+p.toFixed(3));
        last = now;
      }
    }
    return list;
  },
  bottle(name, wide, p, fine) {
    const o = actors[name].group;
    pose(p, wide);
    const hidden = p > 2.15;
    only(o, hidden ? rack : null);
    shelves(hidden);
    const part = around(o, frameOf(wide));
    if (part[2] <= 0 || part[3] <= 0) return null;
    draw(part, fine);
    shelves(false);
    return { part, middle: middle(o), size: seen(o), png: picture() };
  },
  mirrored(wide, fine) {
    pose(0, wide);
    const g = red.group,
      s = g.scale.y,
      h = g.position.y,
      y = (-L / 2) * s - 0.02 + h + 0.02,
      part = [-0.25, 0.3, 0.5, 0.2],
      W = Math.round(part[2] * fine),
      H = Math.round(part[3] * fine);
    only(g);
    mirror.setSize(W, H);
    g.scale.y = -s;
    g.position.y = 2 * y - h;
    draw(part, fine); // sets the camera
    renderer.setRenderTarget(mirror);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    g.scale.y = s;
    g.position.y = h;
    v.set(0, y, 0).project(camera);
    const u = pool.material.uniforms;
    u.size.value.set(W, H);
    u.line.value = (v.y + 1) / 2;
    u.k.value = 0.6;
    only(pool);
    renderer.render(scene, camera);
    return { part, png: picture() };
  },
  rack(wide, p, part, fine, z) {
    pose(p, wide);
    if (z !== undefined) {
      rack.position.z = z;
      rack.updateMatrixWorld();
    }
    only(rack);
    draw(part, fine);
    const P = wide ? T.D : T.P;
    return {
      part,
      far: at(P.far, p),
      z: rack.position.z,
      yaw: rack.rotation.y,
      png: picture(),
    };
  },
  champagne(what, fine) {
    pose(4, true);
    const g = champ.group;
    only(g);
    g.position.set(0, 0, 0);
    g.quaternion.identity();
    g.scale.setScalar(1);
    champ.show(1, 1);
    for (const o of g.children) o.visible = (o == champ.cork) == (what == "cork");
    const part = around(g, [-1, -1, 2, 2]);
    draw(part, fine);
    const size = L / (2 * Math.tan((14 * Math.PI) / 180) * camera.position.z); // a bottle's length in this picture
    return {
      part: part.map((n) => n / size),
      mouth: champ.mouth / L,
      home: champ.cork.userData.home / L,
      png: picture(),
    };
  },
};
document.title = "ready";
