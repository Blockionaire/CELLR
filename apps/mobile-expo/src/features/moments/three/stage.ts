import type { ExpoWebGLRenderingContext } from "expo-gl";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * A SMALL 3D STAGE FOR ONE THING: three.js on an expo-gl context, lit as the website's studio (the 3D cellar's
 * three-scene.ts has the same lights), with the room mirrored in glass where the phone can draw it. Shared by the
 * moments (docs/mobile/OPEN-MOMENT.md): a bottle being opened now, a label wrapping round a bottle and a farewell later.
 * The background is see-through, so the page's light shows behind the thing on the stage.
 *
 * Throws when the graphics cannot start: the moment then draws its 2D bottle instead.
 */
export interface Stage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  /** Draws one frame and hands it to the screen. */
  render: () => void;
  /** Frees everything on the GPU that the stage made (what is added to `scene` is freed by its own maker). */
  dispose: () => void;
}

/** A stand-in for the canvas three.js expects: expo-gl gives a context without a DOM element (as three-scene.ts). */
function canvasFor(gl: ExpoWebGLRenderingContext) {
  return {
    width: gl.drawingBufferWidth,
    height: gl.drawingBufferHeight,
    clientHeight: gl.drawingBufferHeight,
    style: {},
    addEventListener: () => {},
    removeEventListener: () => {},
    getContext: () => gl,
  } as unknown as HTMLCanvasElement;
}

/**
 * The stage, its camera `distance` away from the middle looking at it, framing `height` units of what stands there.
 */
export function createStage(
  gl: ExpoWebGLRenderingContext,
  { height, fov = 30, light = 1 }: { height: number; fov?: number; light?: number },
): Stage {
  const renderer = new THREE.WebGLRenderer({
    canvas: canvasFor(gl),
    context: gl as unknown as WebGL2RenderingContext,
    antialias: true,
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(1); // the context is already the screen's own pixels
  renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;

  const scene = new THREE.Scene();
  const aspect = gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight);
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 100);
  // far enough for `height` to fill the view's height with a little room
  const distance = (height * 0.56) / Math.tan(((fov / 2) * Math.PI) / 180);
  camera.position.set(0, 0, distance);
  camera.lookAt(0, 0, 0);

  const hemi = new THREE.HemisphereLight("#fff3e2", "#2b1d16", 0.55 * light);
  const key = new THREE.DirectionalLight("#fff5ea", 1.6 * light);
  key.position.set(-6, 8, 10);
  const rim = new THREE.DirectionalLight("#dfe8ff", 1.1 * light);
  rim.position.set(7, 2, -6);
  const low = new THREE.PointLight("#ffc394", 8 * light, 30, 2);
  low.position.set(5, -3, 7);
  scene.add(hemi, key, rim, low);

  // the room in the glass, where the phone can draw it (a floating-point target); without it the lights still model
  let room: THREE.Texture | null = null;
  const ext = renderer.extensions;
  if (ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float")) {
    let pmrem: THREE.PMREMGenerator | null = null;
    let studio: RoomEnvironment | null = null;
    try {
      pmrem = new THREE.PMREMGenerator(renderer);
      studio = new RoomEnvironment();
      room = pmrem.fromScene(studio, 0.04).texture;
      scene.environment = room;
      scene.environmentIntensity = 0.8;
    } catch {
      room?.dispose();
      room = null;
      scene.environment = null;
      renderer.setRenderTarget(null);
    } finally {
      studio?.dispose();
      pmrem?.dispose();
    }
  }

  return {
    scene,
    camera,
    renderer,
    render: () => {
      renderer.render(scene, camera);
      gl.endFrameEXP();
    },
    dispose: () => {
      room?.dispose();
      renderer.dispose();
    },
  };
}
