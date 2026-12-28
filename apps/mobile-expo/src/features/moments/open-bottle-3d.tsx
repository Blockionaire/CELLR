import { rack3d, type WineType } from "@cellr/domain";
import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import { useEffect, useState } from "react";
import { PixelRatio } from "react-native";
import { createDrawLoop, giveUp, type DrawLoop } from "../places/rack3d/draw-loop";
import { glBox } from "../places/rack3d/view-layout";
import type { Drive } from "./drive";
import { POP_AT } from "./open-moment-model";
import { createBottle, type Bottle3D } from "./three/bottle";
import { createStage, type Stage } from "./three/stage";

/**
 * THE BOTTLE BEING OPENED, IN 3D (docs/mobile/OPEN-MOMENT.md): read only when a moment plays (open-moment.tsx loads it
 * lazily), drawn only while the moment moves, and freed, every geometry, material, texture and the context, when the
 * moment is gone. What it shows is told through `drive`, which the moment writes and this view reads each frame: how far
 * the cork has come, when it popped, and the label photo once it is there. A frame that throws (the graphics gave out)
 * stops it, frees it and says `onFailed`: the moment then shows its 2D bottle.
 */

export interface OpenBottle3DProps {
  type: WineType;
  width: number;
  height: number;
  drive: Drive;
  /** The graphics could not start, or gave out. */
  onFailed: () => void;
}

/** How much of the bottle's length the frame holds: the bottle and the cork's way above it. */
const FRAME = rack3d.BOTTLE_LENGTH * 1.3;
/** Where the bottle stands in the frame: a little low, so the cork has room. */
const STAND = -rack3d.BOTTLE_LENGTH * 0.1;
/** The cork, at rest: its end a little above the lip (three/bottle.ts). */
const REST = rack3d.BOTTLE_LENGTH / 2 + 0.012 * rack3d.BOTTLE_LENGTH;
/** The cork, once out: a still wine's goes up and to the side, a sparkling wine's flies (units per second, and g). */
const FLIGHT = {
  still: { up: 2.6, side: 0.8, spin: 2.4, fall: 5 },
  sparkling: { up: 7.5, side: 2.6, spin: 9, fall: 9 },
};
const MSAA = 4;

const clamp = (t: number) => Math.max(0, Math.min(1, t));
const ease = (t: number) => 1 - (1 - clamp(t)) ** 3;
/** The cork coming out by itself: slowly at first, then it gives (as open-moment.tsx eases its 2D bottle). */
const giving = (t: number) => clamp(t) ** 2;

/** The view's own life, apart from React: made once, started by the GL context, stopped when the view goes. */
class BottleScene {
  private stage: Stage | null = null;
  private bottle: Bottle3D | null = null;
  private loop: DrawLoop | null = null;
  private gone = false;
  private time = 0;
  /** Where the cork is drawn, following the finger closely. */
  private shown = 0;
  private onFailed: () => void = () => undefined;

  constructor(
    private readonly type: WineType,
    private readonly drive: Drive,
  ) {}

  update(onFailed: () => void) {
    this.onFailed = onFailed;
  }

  start(gl: ExpoWebGLRenderingContext) {
    if (this.gone) return;
    try {
      const stage = createStage(gl, { height: FRAME });
      this.stage = stage;
      const bottle = createBottle({ type: this.type, renderer: stage.renderer, label: null });
      bottle.group.position.y = STAND;
      stage.scene.add(bottle.group);
      this.bottle = bottle;
      this.loop = createDrawLoop({
        requestFrame: (cb) => requestAnimationFrame(cb),
        cancelFrame: (h) => cancelAnimationFrame(h),
        step: (dt) => this.step(dt),
        draw: () => this.stage?.render(),
        onError: () => this.fail(),
      });
      this.drive.attach({ wake: () => this.loop?.invalidate(), dress: () => this.dress() });
      this.dress();
      this.loop.invalidate();
    } catch {
      this.fail();
    }
  }

  /** For good: the moment is gone. */
  stop() {
    this.gone = true;
    this.drive.attach(null);
    this.loop?.stop();
    this.free();
  }

  /** The label photo, once both it and the bottle are there; its files go once it is on the GPU (or could not be). */
  private dress() {
    const photo = this.drive.photo;
    if (!this.bottle || !photo) return;
    this.drive.photo = null;
    this.bottle.setLabel(photo);
    this.drive.labelOn();
    this.loop?.invalidate();
  }

  private step(dt: number): boolean {
    const bottle = this.bottle;
    if (!bottle) return false;
    const { drive } = this;
    this.time += dt;
    const t = this.time;
    const now = performance.now();
    // a slow quarter turn as it comes forward, so the glass and the label catch the light
    bottle.group.rotation.y = -0.55 + 0.5 * ease(t / 2.4);
    bottle.group.rotation.z = 0.03 * Math.sin(t * 1.3);

    if (drive.poppedAt === null) {
      const target = drive.auto
        ? drive.auto.from +
          (POP_AT - drive.auto.from) * giving((now - drive.auto.at) / drive.auto.ms)
        : drive.share;
      this.shown += (target - this.shown) * Math.min(1, dt * 28);
      bottle.cork.position.set(0, REST + this.shown * bottle.corkTravel, 0);
      bottle.cork.rotation.set(0, this.shown * 1.4, 0);
    } else {
      const e = (now - drive.poppedAt) / 1000;
      const f = this.type === "sparkling" ? FLIGHT.sparkling : FLIGHT.still;
      const from = REST + POP_AT * bottle.corkTravel;
      bottle.cork.position.set(f.side * e, from + f.up * e - 0.5 * f.fall * e * e, 0.4 * e);
      bottle.cork.rotation.set(0, 1.2, -f.spin * e);
    }
    return !drive.done;
  }

  private free() {
    const stage = this.stage;
    const bottle = this.bottle;
    this.stage = null;
    this.bottle = null;
    bottle?.dispose();
    stage?.dispose();
  }

  private fail() {
    giveUp({
      stop: () => this.loop?.stop(),
      dispose: () => this.free(),
      report: () => {
        if (!this.gone) this.onFailed();
      },
    });
  }
}

export default function OpenBottle3D({ type, width, height, drive, onFailed }: OpenBottle3DProps) {
  const [scene] = useState(() => new BottleScene(type, drive));
  useEffect(() => scene.update(onFailed), [scene, onFailed]);
  useEffect(() => () => scene.stop(), [scene]);
  const fit = glBox(width, height, PixelRatio.get());
  return (
    <GLView
      msaaSamples={MSAA}
      onContextCreate={(gl) => scene.start(gl)}
      pointerEvents="none"
      style={{
        position: "absolute",
        left: fit.left,
        top: fit.top,
        width: fit.width,
        height: fit.height,
        transform: [{ scale: fit.scale }],
      }}
    />
  );
}
