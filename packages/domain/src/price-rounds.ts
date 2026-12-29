import { z } from "zod";
import { STANDARD_BOTTLE_ML } from "./buying/offers";
import type { WineType } from "./cellar";

/**
 * LOOKING UP THE PRICES THAT ARE MISSING, many wines after one tap: which wines that is about (`priceGaps`, worked out
 * by the server), and the round that asks for them one by one (`PriceRounds`, the same for the website and the app).
 * No network and no storage of its own: everything goes through `PriceRoundDeps`, so each rule has its own test.
 *
 * - ONE LOOK-UP PER WINE AND YEAR, however many bottles there are. The server decides that again for every single wine
 *   right before it pays (server/insights/service.ts, `priceStep`); nothing here can make it pay twice.
 * - ONLY AFTER A TAP, and at most `PRICE_ROUND_WINES` per tap. A round that was cut off (the app was closed, the page was
 *   reloaded) goes on when the screen is opened again: the person has asked for these wines already.
 * - ONE AT A TIME. After each wine what is left is kept on the device: ids and counts, never a name or a price.
 * - EVERY START READS THE LIST AFRESH, so what was priced meanwhile (by an answer that got lost, by another member) is
 *   found, not bought.
 * - NOTHING FOUND: the wine rests for `PRICE_REST_DAYS.none`, for the whole household where the server keeps it. NO
 *   ANSWER, or a failed one, may have been paid for as well: it rests for a day instead of being asked again straight
 *   away, for the household too where the server saw it.
 * - IT STOPS and says why: the hour's allowance, the household's month, the platform's budget, no consent, the AI away
 *   (two failures in a row), no connection, or `PRICE_BARREN_STOP` wines in a row without a price.
 */

/** The most wines one tap asks for: below the hourly allowance, so that a few are left for a wine's own page. */
export const PRICE_ROUND_WINES = 25;

/** How long a wine is left alone after an answer without a price, or after no answer at all. */
export const PRICE_REST_DAYS = { none: 14, open: 1 } as const;

/** This many wines in a row without a price: the list may be of another kind than the look-up can find. It asks first. */
export const PRICE_BARREN_STOP = 5;

/** This many failures in a row mean that the AI is away. */
export const PRICE_FAILED_STOP = 2;

export const PRICE_PAUSE_MS = 800;

const DAY_MS = 86_400_000;

// ---- which wines -------------------------------------------------------------------------------------------

/** A wine and year in the cellar that has no price. */
export interface PriceGap {
  vintageId: string;
  /** How many 75 cl bottles of it there are. */
  bottles: number;
}

/** A wine without a price that is left alone for now, and after what. */
export interface PriceRest {
  vintageId: string;
  after: keyof typeof PRICE_REST_DAYS;
}

/** `GET /cellar/prices`. */
export interface PriceGapsView {
  /** Whose cellar this is, so that a list of another household is never taken for this one's. */
  householdId: string;
  /** Whether prices of many wines can be looked up here at all. False: the screens show nothing of it. */
  offered: boolean;
  /** This month's look-ups of the household (or of this person) are used up; from when there are new ones. */
  monthDoneUntil: string | null;
  /** What can be looked up, the wines with most bottles first. */
  wines: PriceGap[];
  /** Wines without a price that are left out: a still wine whose year is not known finds the wrong prices. */
  withoutYear: number;
  /** Left out too: there is no 75 cl bottle of it, and a price is what a 75 cl bottle sells for. */
  otherSize: number;
  /**
   * Left alone for the whole household, whoever looked and wherever, and not in `wines` until that is over: nothing was
   * found (`none`), or no answer came (`open`), each for its PRICE_REST_DAYS. Absent or empty: the server keeps none, and
   * only this device knows (`KeptPrices`).
   */
  resting?: PriceRest[];
}

/** A bottle in the cellar, as far as a missing price goes. */
export interface PriceGapBottle {
  vintageId: string;
  type: WineType;
  year: number | null;
  formatMl?: number | null | undefined;
}

/** Sparkling and fortified wines are sold without a year; of any other wine no year means that nobody filled it in. */
export const SOLD_WITHOUT_YEAR: ReadonlySet<WineType> = new Set(["sparkling", "fortified"]);

/** What is in the cellar without a price. `priced`: every vintage with a value, or looked up too short ago. */
export function priceGaps(
  bottles: readonly PriceGapBottle[],
  priced: ReadonlySet<string>,
): Pick<PriceGapsView, "wines" | "withoutYear" | "otherSize"> {
  const found = new Map<string, { bottles: number; yearMissing: boolean }>();
  for (const b of bottles) {
    if (priced.has(b.vintageId)) continue;
    const have = found.get(b.vintageId) ?? {
      bottles: 0,
      yearMissing: b.year === null && !SOLD_WITHOUT_YEAR.has(b.type),
    };
    if ((b.formatMl ?? STANDARD_BOTTLE_ML) === STANDARD_BOTTLE_ML) have.bottles += 1;
    found.set(b.vintageId, have);
  }
  const all = [...found].map(([vintageId, w]) => ({ vintageId, ...w }));
  const inSize = all.filter((w) => w.bottles > 0);
  return {
    wines: inSize
      .filter((w) => !w.yearMissing)
      .map(({ vintageId, bottles: count }) => ({ vintageId, bottles: count }))
      .sort((a, b) => b.bottles - a.bottles || a.vintageId.localeCompare(b.vintageId)),
    withoutYear: inSize.filter((w) => w.yearMissing).length,
    otherSize: all.length - inSize.length,
  };
}

// ---- one step ----------------------------------------------------------------------------------------------

/** The body of `POST /cellar/prices`. */
export const PriceStepSchema = z.object({ vintageId: z.uuid() });

/** Why the server does not go on: nothing was asked or paid for this wine. */
export type PriceHalt =
  /** The person's allowance for this hour. */
  | "hour"
  /** The household's, or the person's, own month. */
  | "month"
  /** The platform's budget for the day or the month. */
  | "budget"
  /** The person has not allowed the AI for wine information. */
  | "consent"
  /** Not switched on here. */
  | "off";

/** `POST /cellar/prices { vintageId }`: what came of one wine. */
export type PriceStep =
  | {
      result:
        /** A price was found and kept. */
        | "found"
        /** Looked up; no price that can be trusted, or one of an unknown bottle size. */
        | "none"
        /** Nothing to look up (any more): it has a price, or it is not in the cellar. */
        | "known"
        /** Someone else's request is looking it up right now. */
        | "busy"
        /** It was tried and did not work. */
        | "failed";
    }
  | {
      result: "stop";
      why: PriceHalt;
      /** From when it can go on, where that is known. */ until: string | null;
    };

/**
 * What the client makes of it: `lost` when no answer came, `unsent` when it certainly never left the device, `left`
 * when the person or household is another one now, so that nothing was sent or the server refused it. The round then
 * waits for them to come back.
 */
export type PriceAnswer =
  PriceStep | { result: "lost" } | { result: "unsent" } | { result: "left" };

/** Why a round is not going on. `person`: they stopped it. */
export type PriceStop = PriceHalt | "away" | "offline" | "barren" | "person";

const STOPS: readonly PriceStop[] = [
  "hour",
  "month",
  "budget",
  "consent",
  "off",
  "away",
  "offline",
  "barren",
  "person",
];

// ---- the round ---------------------------------------------------------------------------------------------

/** What is kept on the device, per person and household: ids, counts and moments. */
export interface KeptPrices {
  round: {
    left: string[];
    total: number;
    found: number;
    none: number;
    /** No answer, or a failed one. */
    open: number;
    /** It was going on: it goes on by itself when the screen is opened again. */
    running: boolean;
    stop: PriceStop | null;
    until: string | null;
    /** Asked, and no answer yet. */
    asking: string | null;
  } | null;
  /** Wines that are left alone for now, each until when (epoch milliseconds). */
  resting: Record<string, number>;
}

const EMPTY: KeptPrices = { round: null, resting: {} };

/** Reads what was kept, defensively: anything that is not as written here is left out. */
export function readKeptPrices(text: string | null | undefined): KeptPrices | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const kept = value as { round?: unknown; resting?: unknown } | null;
  if (typeof kept !== "object" || kept === null) return null;
  const resting = Object.fromEntries(
    Object.entries((kept.resting ?? {}) as Record<string, unknown>).filter(
      (e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1]),
    ),
  );
  const r = kept.round as Partial<Record<string, unknown>> | null | undefined;
  const count = (n: unknown) => (typeof n === "number" && n >= 0 ? Math.floor(n) : 0);
  const round =
    r && Array.isArray(r.left)
      ? {
          left: r.left.filter((id): id is string => typeof id === "string"),
          total: count(r.total),
          found: count(r.found),
          none: count(r.none),
          open: count(r.open),
          running: r.running === true,
          stop: STOPS.find((s) => s === r.stop) ?? null,
          until: typeof r.until === "string" ? r.until : null,
          asking: typeof r.asking === "string" ? r.asking : null,
        }
      : null;
  return { round, resting };
}

export interface PriceRoundDeps {
  /** `GET /cellar/prices`; throws when it cannot be read, or is about another household. */
  gaps: () => Promise<PriceGapsView>;
  /** One wine. Never throws. */
  ask: (vintageId: string) => Promise<PriceAnswer>;
  load?: () => KeptPrices | null;
  save?: (kept: KeptPrices) => void;
  /** Runs `body` unless another tab of this browser works on it already ("busy", without running it). */
  exclusive?: (body: () => Promise<void>) => Promise<"ran" | "busy">;
  /** A round, or a part of one, that found prices is over: what shows them is out of date. */
  onFound?: () => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  pauseMs?: number;
}

export interface PriceRoundView {
  /** The list has not been read yet, or could not be. */
  status: "loading" | "failed" | "ready";
  offered: boolean;
  /** Wines without a price that can be asked for now, and how many of them the next tap takes. */
  askable: number;
  next: number;
  /** Wines left alone for now: nothing was found for them, or no answer came. */
  resting: number;
  withoutYear: number;
  otherSize: number;
  monthDoneUntil: string | null;
  busy: boolean;
  /** Another tab of this browser is on it. */
  elsewhere: boolean;
  /** The round that is going on, stopped or just finished. */
  round: {
    total: number;
    done: number;
    found: number;
    none: number;
    open: number;
    stop: PriceStop | null;
    until: string | null;
  } | null;
}

const NOTHING: PriceRoundView = {
  status: "loading",
  offered: false,
  askable: 0,
  next: 0,
  resting: 0,
  withoutYear: 0,
  otherSize: 0,
  monthDoneUntil: null,
  busy: false,
  elsewhere: false,
  round: null,
};

export class PriceRounds {
  private kept: KeptPrices = EMPTY;
  private gaps: PriceGapsView | null = null;
  private status: PriceRoundView["status"] = "loading";
  private working = false;
  private stopping = false;
  private elsewhere = false;
  private over = false;
  /** `wake` was called since the last wine was asked for: an answer that got lost did so before it. */
  private woken = false;
  /** Counts the reads of the list: only the newest one settles anything. */
  private reads = 0;
  private view: PriceRoundView = NOTHING;
  private readonly listeners = new Set<() => void>();
  private readonly deps: PriceRoundDeps;

  constructor(deps: PriceRoundDeps) {
    this.deps = deps;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getView = (): PriceRoundView => this.view;

  /** The screen is opened: reads the list, and goes on with a round that was cut off. */
  open(): Promise<void> {
    if (this.working || this.over) return Promise.resolve();
    this.kept = this.read();
    const { round } = this.kept;
    if (round?.running) return this.work("on");
    // One that is finished, or that the person stopped, has been told: the next tap begins a new one.
    if (round && (round.left.length === 0 || round.stop === "person"))
      this.kept = { ...this.kept, round: null };
    return this.look().then(() => undefined);
  }

  /** Another tab of this browser kept something: shown here too. Never a reason to ask for anything. */
  adopt(): void {
    if (this.working || this.over || this.gaps === null) return;
    this.kept = this.read();
    this.elsewhere = this.kept.round?.running ?? false;
    this.publish();
  }

  /** "Look up N prices". */
  start(): Promise<void> {
    return this.work("new");
  }

  /** "Go on", after it stopped. */
  goOn(): Promise<void> {
    return this.work("on");
  }

  /** The connection is back, or the app is in front again: a round that stopped for it goes on. */
  wake(): Promise<void> {
    this.woken = this.working;
    return this.kept.round?.stop === "offline" ? this.work("on") : Promise.resolve();
  }

  /**
   * No other wine is asked for. The one on its way cannot be called back, and its answer is kept. Also the "not now" to
   * the question for consent.
   */
  stop(): void {
    if (!this.working) {
      if (this.kept.round?.stop === "consent") this.halt("person", null);
      return;
    }
    this.stopping = true;
    this.halt("person", null);
  }

  /** Signed out: nothing more is asked, kept or shown. */
  end(): void {
    this.over = true;
    this.stopping = true;
  }

  private now = () => (this.deps.now ?? Date.now)();

  private read(): KeptPrices {
    try {
      return this.deps.load?.() ?? this.kept;
    } catch {
      return this.kept;
    }
  }

  private changed(): void {
    if (this.over) return;
    try {
      this.deps.save?.(this.kept);
    } catch {
      // not kept: it still works for this visit
    }
    this.publish();
  }

  private isResting = (id: string) => (this.kept.resting[id] ?? 0) > this.now();

  private askable(): string[] {
    return (this.gaps?.wines ?? []).map((w) => w.vintageId).filter((id) => !this.isResting(id));
  }

  private publish(): void {
    if (this.over) return;
    const { gaps } = this;
    const { round } = this.kept;
    const askable = this.askable().length;
    this.view = {
      status: this.status,
      offered: gaps?.offered ?? false,
      askable,
      next: Math.min(PRICE_ROUND_WINES, askable),
      resting: (gaps?.wines.length ?? 0) - askable + (gaps?.resting?.length ?? 0),
      withoutYear: gaps?.withoutYear ?? 0,
      otherSize: gaps?.otherSize ?? 0,
      monthDoneUntil: gaps?.monthDoneUntil ?? null,
      busy: this.working,
      elsewhere: this.elsewhere,
      round: round && {
        total: round.total,
        done: round.found + round.none + round.open,
        found: round.found,
        none: round.none,
        open: round.open,
        stop: round.stop,
        until: round.until,
      },
    };
    for (const listener of this.listeners) listener();
  }

  private halt(stop: PriceStop, until: string | null): void {
    if (this.kept.round) Object.assign(this.kept.round, { running: false, stop, until });
    this.changed();
  }

  /** Reads the list, and settles what is kept with it. False: it could not be read. */
  private async look(): Promise<boolean> {
    const read = ++this.reads;
    const mine = () => read === this.reads && !this.over;
    try {
      const gaps = await this.deps.gaps();
      if (!mine()) return false;
      this.gaps = gaps;
      this.status = "ready";
    } catch {
      if (!mine()) return false;
      if (this.gaps === null) this.status = "failed";
      this.publish();
      return false;
    }
    const missing = new Set(this.gaps.wines.map((w) => w.vintageId));
    // Of a wine that is not on the list any more, and of a wait that is over, nothing needs to be known.
    const resting = Object.fromEntries(
      Object.entries(this.kept.resting).filter(([id]) => missing.has(id) && this.isResting(id)),
    );
    const round = this.kept.round && { ...this.kept.round };
    if (round) {
      const { asking } = round;
      if (asking !== null) {
        // Asked, and the answer never came: now the list says it.
        round.left = round.left.filter((id) => id !== asking);
        round.asking = null;
        if (missing.has(asking)) {
          round.open += 1;
          resting[asking] = this.now() + PRICE_REST_DAYS.open * DAY_MS;
        } else {
          const rest = this.gaps.resting?.find((r) => r.vintageId === asking);
          round[rest?.after ?? "found"] += 1;
        }
      }
      // Priced or gone meanwhile: not this round's any more.
      const left = round.left.filter((id) => missing.has(id));
      round.total -= round.left.length - left.length;
      round.left = left;
    }
    this.kept = { round, resting };
    this.changed();
    return true;
  }

  private rest(id: string, days: number): void {
    this.kept.resting = { ...this.kept.resting, [id]: this.now() + days * DAY_MS };
  }

  private async work(what: "new" | "on"): Promise<void> {
    if (this.working || this.over) return;
    this.working = true;
    this.stopping = false;
    let before = 0;
    this.publish();
    const body = async () => {
      this.elsewhere = false;
      this.kept = this.read(); // what another tab did since
      before = this.kept.round?.found ?? 0;
      if (!(await this.look())) {
        if (what === "new") this.status = "failed";
        else this.halt("offline", null);
        return;
      }
      if (what === "new") {
        const left = this.askable().slice(0, PRICE_ROUND_WINES);
        before = 0;
        this.kept.round = {
          left,
          total: left.length,
          found: 0,
          none: 0,
          open: 0,
          running: true,
          stop: null,
          until: null,
          asking: null,
        };
      } else if (this.kept.round)
        Object.assign(this.kept.round, { running: true, stop: null, until: null });
      if (this.stopping) return this.halt("person", null);
      this.changed();
      await this.pass();
    };
    try {
      const answer = this.deps.exclusive ? await this.deps.exclusive(body) : (await body(), "ran");
      this.elsewhere = answer === "busy";
    } catch {
      this.halt("away", null); // a dependency broke its promise not to throw
    } finally {
      this.working = false;
      // The list as it is now, for the next tap; without it the last one is shown.
      if (!this.over && !this.elsewhere) await this.look();
      this.publish();
      if (!this.over && (this.kept.round?.found ?? 0) > before) this.deps.onFound?.();
    }
    // A phone cuts a request off while the app is away, and only says so once it is in front again.
    if (this.woken) {
      this.woken = false;
      await this.wake();
    }
  }

  private async pass(): Promise<void> {
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let failed = 0;
    let barren = 0;
    for (let first = true; ; first = false) {
      const { round } = this.kept;
      const id = round?.left[0];
      if (!round || id === undefined) break;
      if (!first) await sleep(this.deps.pauseMs ?? PRICE_PAUSE_MS);
      if (this.stopping) return;
      this.woken = false;
      round.asking = id;
      this.changed();
      const answer = await this.deps.ask(id);
      if (this.over) return;
      if (answer.result === "left") {
        round.asking = null;
        return this.changed(); // still `running`: it goes on when they are back
      }
      // It may have been given, and paid for: `look` settles it before anything else is asked.
      if (answer.result === "lost") return this.halt(this.stopping ? "person" : "offline", null);
      round.asking = null;
      if (answer.result === "unsent") return this.halt(this.stopping ? "person" : "offline", null);
      if (answer.result === "stop") return this.halt(answer.why, answer.until);
      round.left = round.left.slice(1);
      failed = answer.result === "failed" ? failed + 1 : 0;
      barren = answer.result === "none" ? barren + 1 : answer.result === "found" ? 0 : barren;
      if (answer.result === "found") round.found += 1;
      else if (answer.result === "none") {
        round.none += 1;
        this.rest(id, PRICE_REST_DAYS.none);
      } else if (answer.result === "known") round.total -= 1;
      else {
        round.open += 1;
        this.rest(id, PRICE_REST_DAYS.open);
      }
      this.changed();
      if (round.left.length === 0) break;
      if (this.stopping) return;
      if (failed >= PRICE_FAILED_STOP) return this.halt("away", null);
      if (barren >= PRICE_BARREN_STOP) return this.halt("barren", null);
    }
    if (this.kept.round)
      Object.assign(this.kept.round, { running: false, stop: null, until: null });
    this.changed();
  }
}

// ---- what a screen says ------------------------------------------------------------------------------------

/** A sentence of the messages' `prices`, with its numbers; `until` is a moment, for the screen to write out. */
export interface PriceLine {
  key: PriceLineKey;
  values?: Record<string, number>;
  until?: string;
}
export type PriceLineKey =
  | "ready"
  | "busy"
  | "elsewhere"
  | "unread"
  | "finished"
  | "allResting"
  | "leftOut"
  | "stopHour"
  | "stopHourUntil"
  | "stopMonth"
  | "stopBudget"
  | "stopConsent"
  | "stopOff"
  | "stopAway"
  | "stopOffline"
  | "stopBarren"
  | "stopPerson"
  | "found"
  | "none"
  | "open"
  | "howLong"
  | "round"
  | "more"
  | "resting"
  | "withoutYear"
  | "otherSize";

export interface PriceCard {
  /** Where it stands: the one line that is read out when it changes. */
  status: PriceLine;
  notes: PriceLine[];
  /** `start`: a new round of `next` wines. `retry`: read the list again. */
  action: "start" | "goOn" | "stop" | "retry" | null;
  next: number;
  /** The person's consent has to be asked first; given, the round goes on. */
  consent: boolean;
}

const STOP_LINE: Record<PriceStop, PriceLineKey> = {
  hour: "stopHour",
  month: "stopMonth",
  budget: "stopBudget",
  consent: "stopConsent",
  off: "stopOff",
  away: "stopAway",
  offline: "stopOffline",
  barren: "stopBarren",
  person: "stopPerson",
};

/** What the website and the app show of it, the same on both; null when there is nothing to say. */
export function priceCard(view: PriceRoundView): PriceCard | null {
  if (!view.offered) return null;
  const { round, askable, next, resting, withoutYear, otherSize } = view;
  const count = (key: PriceLineKey, n: number): PriceLine[] =>
    n > 0 ? [{ key, values: { count: n } }] : [];
  const leftOut = [...count("withoutYear", withoutYear), ...count("otherSize", otherSize)];
  const came = round
    ? [...count("found", round.found), ...count("none", round.none), ...count("open", round.open)]
    : [];
  const card = (
    status: PriceLine,
    action: PriceCard["action"],
    notes: PriceLine[] = [],
  ): PriceCard => ({ status, notes, action, next, consent: status.key === "stopConsent" });
  /** What the next tap does, said before it is tapped. */
  const before: PriceLine[] = [
    ...(askable > next ? [{ key: "round" as const, values: { count: next, all: askable } }] : []),
    { key: "howLong" },
  ];

  if (view.elsewhere) return card({ key: "elsewhere" }, null, came);
  if (view.busy)
    return round
      ? card({ key: "busy", values: { done: round.done, total: round.total } }, "stop", came)
      : card({ key: "busy", values: { done: 0, total: next } }, "stop");
  if (view.status === "failed") return card({ key: "unread" }, "retry");
  const month = view.monthDoneUntil;
  if (round?.stop && round.stop !== "person") {
    const { stop } = round;
    const until = round.until ?? (stop === "month" ? month : null);
    return card(
      {
        key: stop === "hour" && until ? "stopHourUntil" : STOP_LINE[stop],
        ...(until ? { until } : {}),
      },
      stop === "month" || stop === "off" || stop === "consent" ? null : "goOn",
      came,
    );
  }
  const monthDone: PriceLine[] = month ? [{ key: "stopMonth", until: month }] : [];
  if (round) {
    const status: PriceLine = round.stop
      ? { key: "stopPerson" }
      : { key: "finished", values: { count: round.done } };
    if (askable === 0 || month) return card(status, null, [...came, ...monthDone, ...leftOut]);
    return card(status, "start", [...came, ...count("more", askable), ...before, ...leftOut]);
  }
  if (askable > 0)
    return month
      ? card({ key: "ready", values: { count: askable } }, null, [...monthDone, ...leftOut])
      : card({ key: "ready", values: { count: askable } }, "start", [
          ...before,
          ...count("resting", resting),
          ...leftOut,
        ]);
  if (resting > 0) return card({ key: "allResting", values: { count: resting } }, null, leftOut);
  const without = withoutYear + otherSize;
  return without > 0 ? card({ key: "leftOut", values: { count: without } }, null, leftOut) : null;
}
