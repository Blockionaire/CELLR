import { Accelerometer } from "expo-sensors";
import { Animated, AppState, Easing, PanResponder, type PanResponderInstance } from "react-native";
import { say } from "../../ui/announce";
import { popped, tick } from "../../ui/feel";
import { fetchLabel } from "../places/rack3d/label-file";
import { Drive } from "./drive";
import type { OpenMomentSpec } from "./moment-store";
import {
  CORK_TRAVEL,
  corkShare,
  POP_AT,
  pops,
  ticksAt,
  TIMING,
  type MomentKind,
  type Timing,
} from "./open-moment-model";
import { atRest, levelFor, rollOf, step, STILL, type Slosh } from "./slosh";
import { EMPTY_DROP } from "./wine-glass";

/**
 * ONE OPENING MOMENT'S TIMELINE, apart from React (open-moment.tsx draws it): the values its picture moves by, the
 * finger on the cork, the timers, the tilt of the phone and the label download, all made once and all stopped by
 * `stop`. Every value moves on the native driver, but for the wine's tilt, which follows the phone and is set per frame
 * only while the surface moves (slosh.ts).
 */

export interface RunProps {
  /** It begins to go; `rating`: into the rating, which the page now opens. */
  onLeave: (rating: boolean) => void;
  /** It is gone from the screen. */
  onGone: () => void;
  /** The cork is out: a tap anywhere may go on now. */
  onPoured: () => void;
  screenReader: boolean;
  /** What VoiceOver hears once the bottle is open. */
  opened: string;
}

/** A tap after the pop, or Skip: the moment goes this quickly. */
const QUICKLY = 200;
/** The push the pour gives the wine's surface (radians per second), so that it settles once. */
const POUR_KICK = 0.8;
/** The 2D bottle comes up by this share of the cork's way, so the pull is felt where there is no 3D cork. */
const FLAT_LIFT = 0.3;
const native = { useNativeDriver: true } as const;

export class MomentRun {
  readonly values: {
    /** The whole moment, in and out. */
    shown: Animated.Value;
    /** The bottle: 0 coming, 1 there, 2 stepped back. */
    bottle: Animated.Value;
    /** The glass: 0 not there yet, 1 there. */
    glass: Animated.Value;
    drop: Animated.Value;
    foam: Animated.Value;
    tilt: Animated.Value;
    /** The wine's light on the page, which grows as the glass fills. */
    light: Animated.Value;
    /** The 2D bottle comes up a little with the cork, in points. */
    lift: Animated.Value;
    hint: Animated.Value;
    /** Into the rating: the glass sinks. */
    sink: Animated.Value;
  };
  readonly drive = new Drive();
  readonly pan: PanResponderInstance;

  private readonly timing: Timing;
  private readonly still: boolean;
  private readonly sparkling: boolean;
  private props: RunProps = {
    onLeave: () => undefined,
    onGone: () => undefined,
    onPoured: () => undefined,
    screenReader: false,
    opened: "",
  };
  private timers: ReturnType<typeof setTimeout>[] = [];
  private left = false;
  private poppedAt: number | null = null;
  private share = 0;
  private ticks = 0;
  private auto = false;
  private label: { controller: AbortController; files: string[] } | null = null;
  private slosh: Slosh = STILL;
  private target = 0;
  private seen = false;
  private frame: number | null = null;
  private last: number | null = null;
  private sensor: { remove: () => void } | null = null;
  private sensing = false;
  private app: { remove: () => void } | null = null;

  constructor(
    kind: MomentKind,
    private readonly spec: OpenMomentSpec,
  ) {
    this.timing = TIMING[kind];
    this.still = kind === "still";
    this.sparkling = spec.type === "sparkling";
    const { still, sparkling } = this;
    this.values = {
      shown: new Animated.Value(0),
      bottle: new Animated.Value(0),
      glass: new Animated.Value(still ? 1 : 0),
      drop: new Animated.Value(still ? 0 : EMPTY_DROP),
      foam: new Animated.Value(still && sparkling ? 0.25 : 0),
      tilt: new Animated.Value(0),
      light: new Animated.Value(still ? 1 : 0.2),
      lift: new Animated.Value(0),
      hint: new Animated.Value(0),
      sink: new Animated.Value(0),
    };
    this.drive.labelOn = () => {
      if (this.label) void spec.files.forget(this.label.files);
    };
    const free = () => this.poppedAt === null && !this.left && !this.auto;
    this.pan = PanResponder.create({
      onStartShouldSetPanResponder: free,
      onMoveShouldSetPanResponder: free,
      onPanResponderGrant: () => this.clearTimers(),
      onPanResponderMove: (_, g) => {
        if (free()) this.pull(Math.max(0, -g.dy));
      },
      // let go before the pop (or only tapped): it comes out by itself
      onPanResponderRelease: () => this.autoPull(),
      onPanResponderTerminate: () => this.autoPull(),
    });
  }

  update(props: RunProps): void {
    this.props = props;
  }

  /** It begins: in, and the cork waits (or, under VoiceOver and in the short one, comes out by itself). */
  start(): void {
    const { values: v, timing } = this;
    this.left = false;
    Animated.parallel([
      Animated.timing(v.shown, {
        toValue: 1,
        duration: timing.arrive,
        easing: Easing.out(Easing.cubic),
        ...native,
      }),
      Animated.timing(v.bottle, {
        toValue: 1,
        duration: timing.arrive,
        easing: Easing.out(Easing.cubic),
        ...native,
      }),
    ]).start();
    if (this.still) {
      if (this.props.screenReader) say(this.props.opened);
      this.after(timing.arrive + timing.hold, () => this.leave(false));
    } else {
      this.after(timing.arrive, () => {
        const reader = this.props.screenReader;
        // "pull the cork" only where it waits for a finger
        if (!reader && timing.waitFor > TIMING.short.waitFor)
          Animated.timing(v.hint, { toValue: 1, duration: 220, ...native }).start();
        // with VoiceOver there is no gesture to make: the cork comes out by itself
        this.after(reader ? 0 : timing.waitFor, () => this.autoPull());
      });
      this.listen();
      this.fetchLabel();
    }
    // into the background: the moment goes, and the rating waits for the page
    this.app = AppState.addEventListener("change", (state) => {
      if (state !== "active") this.leave(true, false);
    });
  }

  /** For good: the moment's view is gone. Everything it started stops, and the label's files go. */
  stop(): void {
    this.clearTimers();
    this.app?.remove();
    this.app = null;
    this.sensing = false;
    this.sensor?.remove();
    this.sensor = null;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    const label = this.label;
    this.label = null;
    if (label) {
      label.controller.abort(new Error("moment: gone"));
      void this.spec.files.forget(label.files);
    }
  }

  /** It goes: quickly after Skip or a tap; into the rating when that was asked for. */
  leave(quickly: boolean, rating = this.spec.rating): void {
    if (this.left) return;
    this.left = true;
    this.clearTimers();
    this.props.onLeave(rating);
    const { values: v } = this;
    const ms = quickly ? QUICKLY : this.timing.leave;
    Animated.parallel([
      Animated.timing(v.shown, {
        toValue: 0,
        duration: ms,
        easing: Easing.in(Easing.quad),
        ...native,
      }),
      Animated.timing(v.sink, {
        toValue: rating && !this.still ? 1 : 0,
        duration: ms,
        easing: Easing.in(Easing.cubic),
        ...native,
      }),
    ]).start(() => this.props.onGone());
  }

  // ---- the cork -----------------------------------------------------------------------------------------------------

  /** The finger has pulled `drag` points up. */
  private pull(drag: number) {
    this.share = Math.min(corkShare(drag), POP_AT);
    this.drive.share = this.share;
    this.drive.wake();
    this.values.lift.setValue(-this.share * CORK_TRAVEL * FLAT_LIFT);
    // a fine tick each time the cork gives a little more
    const felt = ticksAt(drag);
    if (felt > this.ticks) {
      this.ticks = felt;
      tick();
    }
    if (pops(drag)) this.pop();
  }

  /** The cork comes out by itself, from where the finger left it. */
  private autoPull() {
    if (this.poppedAt !== null || this.left || this.auto) return;
    this.auto = true;
    const from = this.share;
    const ms = Math.max(120, this.timing.autoPull * (1 - from / POP_AT));
    this.drive.auto = { from, at: performance.now(), ms };
    this.drive.wake();
    Animated.timing(this.values.lift, {
      toValue: -POP_AT * CORK_TRAVEL * FLAT_LIFT,
      duration: ms,
      easing: Easing.in(Easing.quad),
      ...native,
    }).start();
    this.after(ms, () => this.pop());
  }

  /** Out: the bottle steps back and the glass fills. */
  private pop() {
    if (this.poppedAt !== null || this.left) return;
    this.clearTimers();
    this.poppedAt = performance.now();
    this.drive.poppedAt = this.poppedAt;
    this.drive.wake();
    popped();
    if (this.props.screenReader) say(this.props.opened);
    this.props.onPoured();
    // a label that has not come by now is not wanted any more: the bottle steps back
    this.label?.controller.abort(new Error("moment: popped"));
    const { values: v } = this;
    const { pour } = this.timing;
    Animated.parallel([
      Animated.timing(v.hint, { toValue: 0, duration: 120, ...native }),
      Animated.timing(v.bottle, {
        toValue: 2,
        duration: pour * 0.7,
        easing: Easing.inOut(Easing.quad),
        ...native,
      }),
      Animated.timing(v.glass, {
        toValue: 1,
        duration: Math.min(280, pour * 0.4),
        easing: Easing.out(Easing.cubic),
        ...native,
      }),
      // as open-moment-model.ts `pouredAt`: fast at first, then softly to the top
      Animated.timing(v.drop, {
        toValue: 0,
        duration: pour,
        easing: Easing.out(Easing.poly(2.2)),
        ...native,
      }),
      Animated.timing(v.light, { toValue: 1, duration: pour, ...native }),
      ...(this.sparkling
        ? [
            // as `foamAt`: it rises as it is poured, stands, and settles to a ring
            Animated.sequence([
              Animated.timing(v.foam, { toValue: 1, duration: pour * 0.6, ...native }),
              Animated.delay(pour * 0.7),
              Animated.timing(v.foam, { toValue: 0.25, duration: pour * 0.6, ...native }),
            ]),
          ]
        : []),
    ]).start();
    this.slosh = { ...this.slosh, speed: this.slosh.speed + POUR_KICK };
    this.wakeSlosh();
    // the bottle has stepped back: its view draws no more
    this.after(pour * 0.7, () => {
      this.drive.done = true;
    });
    this.after(pour + this.timing.hold, () => this.leave(false));
  }

  // ---- the wine's surface, level as the phone tilts ------------------------------------------------------------------

  private listen() {
    this.sensing = true;
    this.seen = false;
    Accelerometer.isAvailableAsync()
      .then((available) => {
        if (!available || !this.sensing) return;
        Accelerometer.setUpdateInterval(33);
        this.sensor = Accelerometer.addListener(({ x, y }) => this.tilted(levelFor(rollOf(x, y))));
      })
      .catch(() => undefined);
  }

  private tilted(to: number) {
    if (!this.seen) {
      // the wine starts level as the phone is held now: no wave at the start
      this.seen = true;
      this.target = to;
      this.slosh = { angle: to, speed: this.slosh.speed };
      this.values.tilt.setValue(to);
      return;
    }
    if (Math.abs(to - this.target) < 0.004) return;
    this.target = to;
    this.wakeSlosh();
  }

  private wakeSlosh() {
    if (this.still || this.frame !== null) return;
    this.frame = requestAnimationFrame(this.run);
  }

  private readonly run = (now: number) => {
    this.frame = null;
    const dt = this.last === null ? 1 / 60 : (now - this.last) / 1000;
    this.last = now;
    this.slosh = step(this.slosh, this.target, dt);
    this.values.tilt.setValue(this.slosh.angle);
    if (atRest(this.slosh, this.target)) this.last = null;
    else this.frame = requestAnimationFrame(this.run);
  };

  // ---- the label photo: fetched while the bottle comes forward, worn if it is there before the pop ----------------

  private fetchLabel() {
    const source = this.spec.label;
    if (!source) return;
    const controller = new AbortController();
    const files: string[] = [];
    this.label = { controller, files };
    fetchLabel(source, controller.signal, (uri) => {
      files.push(uri);
      this.spec.files.add(uri);
    })
      .then((photo) => {
        if (!controller.signal.aborted) this.drive.wear(photo);
      })
      // not there (offline, gone, too late): the drawn label stays
      .catch(() => undefined);
  }

  // ---- timers --------------------------------------------------------------------------------------------------------

  private after(ms: number, run: () => void) {
    this.timers.push(setTimeout(run, ms));
  }

  private clearTimers() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }
}
