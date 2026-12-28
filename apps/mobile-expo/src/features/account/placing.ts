import type { AskSquare, SquareCrop } from "../../device/camera";

/**
 * PLACING A PROFILE PHOTO in its circle, apart from React Native so it runs under Node: a finger moves the photo, two
 * fingers zoom it, and what is inside the circle's square is what is kept. The web's step
 * (apps/web/src/features/account/avatar.tsx) with the same limits: never smaller than the circle, at most three times
 * as large. Past a limit the photo gives a little, as iOS's own does, and goes back when the fingers let go.
 */
export const MAX_ZOOM = 3;
/** One tap on + or −. */
export const ZOOM_STEP = 1.25;
/** One "move left" for VoiceOver, as a part of the circle. */
export const MOVE_STEP = 0.1;

/** Where the photo's middle lies from the circle's, in points, and how far it is zoomed in. */
export interface Placed {
  x: number;
  y: number;
  zoom: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Past `limit` the photo follows ever less, and never further than a `room`. */
function give(value: number, limit: number, room: number): number {
  const over = Math.abs(value) - limit;
  if (over <= 0) return value;
  return Math.sign(value) * (limit + (1 - 1 / ((over * 0.55) / room + 1)) * room);
}

export class Placing {
  /** The photo at its smallest: its short side fills the circle. In points. */
  readonly width: number;
  readonly height: number;
  private at: Placed = { x: 0, y: 0, zoom: 1 };

  constructor(
    private readonly photo: { width: number; height: number },
    readonly frame: number,
  ) {
    const fit = frame / Math.min(photo.width, photo.height);
    this.width = photo.width * fit;
    this.height = photo.height * fit;
  }

  /** How far the middle may lie from the circle's before its edge shows. */
  private reach(zoom: number) {
    return {
      x: (this.width * zoom - this.frame) / 2,
      y: (this.height * zoom - this.frame) / 2,
    };
  }

  /** Taken up where it is on the screen, also while it was still going back. */
  hold(at: Placed) {
    this.at = at;
  }

  drag(dx: number, dy: number) {
    this.at = { ...this.at, x: this.at.x + dx, y: this.at.y + dy };
  }

  /** `factor` larger, with the point between the fingers (from the circle's middle) staying under them. */
  zoomBy(factor: number, fx = 0, fy = 0) {
    const zoom = clamp(this.at.zoom * factor, 0.4, MAX_ZOOM * 2);
    const ratio = zoom / this.at.zoom;
    this.at = { x: fx - (fx - this.at.x) * ratio, y: fy - (fy - this.at.y) * ratio, zoom };
  }

  /** What to draw while fingers are on it. */
  shown(): Placed {
    const { x, y } = this.at;
    const zoom =
      this.at.zoom < 1 ? 1 - give(1 - this.at.zoom, 0, 0.5) : give(this.at.zoom, MAX_ZOOM, 1);
    const reach = this.reach(Math.max(1, zoom));
    return { x: give(x, reach.x, this.frame / 3), y: give(y, reach.y, this.frame / 3), zoom };
  }

  /** The fingers let go: within the limits again. The new place, to go to. */
  settle(): Placed {
    const zoom = clamp(this.at.zoom, 1, MAX_ZOOM);
    const ratio = zoom / this.at.zoom;
    const reach = this.reach(zoom);
    this.at = {
      x: clamp(this.at.x * ratio, -reach.x, reach.x),
      y: clamp(this.at.y * ratio, -reach.y, reach.y),
      zoom,
    };
    return this.at;
  }

  /** The square of the photo in the circle, in the photo's own pixels, whole and never past its edges. */
  crop(): SquareCrop {
    const { x, y, zoom } = this.settle();
    const { width, height } = this.photo;
    const short = Math.min(width, height);
    const perPoint = short / this.frame / zoom;
    const size = clamp(Math.round(short / zoom), 1, short);
    return {
      size,
      x: clamp(Math.round(width / 2 - x * perPoint - size / 2), 0, width - size),
      y: clamp(Math.round(height / 2 - y * perPoint - size / 2), 0, height - size),
    };
  }
}

/** A photo that waits to be placed, and what to do with the answer: its square, or null to leave it. */
export interface ToPlace {
  uri: string;
  width: number;
  height: number;
}

/**
 * The camera asks, the page answers. Each photo being taken has a placing of its own (`begin`), made before the
 * camera opens: a page that goes away (`leave`) has answered for that photo, also while it is still being prepared and
 * nothing has been asked yet. The camera then does not open any more, and a question, however late, gets null at once, so
 * the copy is deleted. A photo that starts while the page is away is left from the start.
 */
export function createPlacer(onChange: (photo: ToPlace | null) => void) {
  let away = false;
  let current: { left: boolean } | null = null;
  let answer: ((crop: SquareCrop | null) => void) | null = null;
  const done = (crop: SquareCrop | null) => {
    const waiting = answer;
    if (!waiting) return;
    answer = null;
    onChange(null);
    waiting(crop);
  };
  const drop = () => {
    if (current) current.left = true;
    current = null;
    done(null);
  };
  return {
    /** The page is there (again). */
    enter() {
      away = false;
    },
    leave() {
      away = true;
      drop();
    },
    /** For one photo that is about to be taken; one before it is left. */
    begin(): AskSquare {
      drop();
      const mine = (current = { left: away });
      return {
        left: () => mine.left,
        async place(photo) {
          if (mine.left) return null;
          done(null);
          return new Promise((resolve) => {
            answer = resolve;
            onChange(photo);
          });
        },
      };
    },
    done,
  };
}

/**
 * Whether the photo lies still: no finger on it and nothing on its way. Only then is what will be kept what is seen,
 * so only then can it be used.
 */
export class Stillness {
  private fingers = 0;
  private glides = 0;
  private under = false;
  private was = true;

  constructor(private readonly onChange: (still: boolean) => void) {}

  get still() {
    return this.fingers === 0 && !this.under;
  }

  private tell() {
    if (this.still === this.was) return;
    this.was = this.still;
    this.onChange(this.was);
  }

  /** A finger takes it up. True for the first. */
  touch(): boolean {
    this.fingers += 1;
    this.tell();
    return this.fingers === 1;
  }

  /** A finger lets go. True for the last; it is not still before what follows has ended (`glide`). */
  lift(): boolean {
    const last = this.fingers === 1;
    if (last) this.under = true;
    this.fingers = Math.max(0, this.fingers - 1);
    this.tell();
    return last;
  }

  /** It is on its way. The answer is to be called when it has arrived; a later glide makes an earlier one's void. */
  glide(): () => void {
    const mine = ++this.glides;
    this.under = true;
    this.tell();
    return () => {
      if (mine !== this.glides) return;
      this.under = false;
      this.tell();
    };
  }
}
