import { describe, expect, it } from "vitest";
import type { CellarItem } from "./cellar";
import type { SommelierAnswer } from "./sommelier";
import { drinkAnnotation, whereAnnotation, type BottleAnnotation } from "./sommelier-annotate";
import { isStoredAnswer } from "./sommelier-conversation";
import {
  drinkTimeline,
  InteractiveAnswerSchema,
  interactiveFor,
  INTERACTIVE_WINES_MAX,
  readInteractive,
  timelineFraction,
  TIMELINE_REACH_MAX,
  windowPosition,
  withoutInvalidInteractive,
  keptAnswerBytes,
  KEPT_ANSWER_BYTES_MAX,
  withInteractiveIfKept,
} from "./sommelier-interactive";
import { wineStock } from "./sommelier-stock";

const NOW = new Date("2026-12-03T10:15:00.000Z");
const ART = "0a1b2c3d-0000-4000-8000-00000000a471";

const wine = (n: number, over: Partial<CellarItem> = {}): CellarItem => ({
  vintageId: `7000000${n % 10}-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`,
  wineId: `w${n}`,
  producer: `Producer ${n}`,
  wineName: `Wine ${n}`,
  type: "red",
  year: 2018,
  region: "Tuscany",
  countryCode: "IT",
  count: 3,
  places: ["Fridge", "Rack A"],
  unplaced: 1,
  image: null,
  favorite: false,
  rating: null,
  drink: {
    source: "ai",
    reliable: true,
    uncertain: false,
    phase: "peak",
    from: 2024,
    until: 2032,
    urgency: 5,
    yearsUntilOpen: null,
    yearsLeft: 6,
    position: 0.4,
  },
  ...over,
});

const SERVING: NonNullable<BottleAnnotation["serving"]> = {
  tempC: { min: 16, max: 18 },
  fridgeMinutes: 20,
  decant: { kind: "air", minutes: 60 },
  glass: "large-red",
  basis: "style",
  tier: "appellation",
};
const annotationOf = (item: CellarItem, serving = SERVING): BottleAnnotation => ({
  vintageId: item.vintageId,
  drink: drinkAnnotation(item.drink),
  serving,
  reserved: null,
  where: whereAnnotation(item),
});

describe("the part is built in code, one source per fact", () => {
  const tignanello = wine(1, {
    count: 3,
    reserved: { count: 1, title: "Anniversary", on: null },
    formats: [
      { ml: 1500, count: 1 },
      { ml: 750, count: 2 },
    ],
    art: { id: ART, width: 600, height: 1800, shared: true },
  });
  const chablis = wine(2, { type: "white" });

  it("stock, drink and where are the functions the app already uses; the picture is the cellar's", () => {
    const part = interactiveFor([tignanello, chablis], { annotations: null, now: NOW })!;
    expect(part).toEqual({
      v: 1,
      countedAt: "2026-12-03T10:15:00.000Z",
      wines: [
        {
          vintageId: tignanello.vintageId,
          art: { id: ART, width: 600, height: 1800, shared: true },
          stock: wineStock(tignanello),
          drink: drinkAnnotation(tignanello.drink),
          where: whereAnnotation(tignanello),
          serving: null,
        },
        {
          vintageId: chablis.vintageId,
          art: null,
          stock: wineStock(chablis),
          drink: drinkAnnotation(chablis.drink),
          where: whereAnnotation(chablis),
          serving: null,
        },
      ],
    });
    expect(InteractiveAnswerSchema.safeParse(part).success).toBe(true);
    // As kept and read back (JSON): still the same part.
    expect(readInteractive(JSON.parse(JSON.stringify(part)))).toEqual(part);
  });

  it("serving is the answer's own annotation, object for object, and nothing else", () => {
    const annotations = [annotationOf(tignanello)];
    const part = interactiveFor([tignanello, chablis], { annotations, now: NOW })!;
    expect(part.wines[0]!.serving).toEqual(annotations[0]!.serving);
    // A card without an annotation gets no serving: nothing is computed for it here.
    expect(part.wines[1]!.serving).toBeNull();
    // An annotation that says nothing can be said: nothing is said.
    const unknown = [{ ...annotationOf(tignanello), serving: null }];
    expect(
      interactiveFor([tignanello], { annotations: unknown, now: NOW })!.wines[0]!.serving,
    ).toBeNull();
    // Another wine's annotation is not this wine's.
    expect(interactiveFor([chablis], { annotations, now: NOW })!.wines[0]!.serving).toBeNull();
  });

  it("at most eight wines, each once, in card order; none: no part", () => {
    const many = Array.from({ length: 12 }, (_, i) => wine(10 + i));
    const part = interactiveFor([many[0]!, ...many], { annotations: null, now: NOW })!;
    expect(part.wines).toHaveLength(INTERACTIVE_WINES_MAX);
    expect(part.wines.map((w) => w.vintageId)).toEqual(many.slice(0, 8).map((w) => w.vintageId));
    expect(interactiveFor([], { annotations: null, now: NOW })).toBeNull();
    expect(interactiveFor([tignanello], { annotations: null, now: new Date(NaN) })).toBeNull();
  });

  it("what cannot be kept soundly is not built (the answer goes without the part)", () => {
    // A picture id that is not an id would become part of a URL.
    const odd = wine(3, { art: { id: "../../secrets", width: 10, height: 10 } });
    expect(interactiveFor([odd], { annotations: null, now: NOW })).toBeNull();
  });

  it("a wine with nothing known still has a part that says so", () => {
    const bare = wine(4, {
      year: null,
      count: 0,
      places: [],
      unplaced: 0,
      drink: {
        source: "estimate",
        reliable: false,
        uncertain: false,
        phase: "unknown",
        from: null,
        until: null,
        urgency: 99,
        yearsUntilOpen: null,
        yearsLeft: null,
        position: null,
      },
    });
    const part = interactiveFor([bare], { annotations: null, now: NOW })!;
    expect(part.wines[0]).toMatchObject({
      art: null,
      stock: { bottles: 0, free: 0, standardFreeExact: 0 },
      drink: { advice: "unknown", phase: "unknown", from: null, until: null },
      where: { places: [], unplaced: 0 },
      serving: null,
    });
  });
});

describe("a kept part: the envelope whole, each wine on its own", () => {
  const item = wine(1);
  const part = interactiveFor([item], { annotations: [annotationOf(item)], now: NOW })!;
  const broken: Array<[string, unknown]> = [
    ["null", null],
    ["a string", "yes"],
    ["another version", { ...part, v: 2 }],
    ["no time", { ...part, countedAt: undefined }],
    ["a time that is not one", { ...part, countedAt: "yesterday" }],
    ["no wines", { ...part, wines: [] }],
    [
      "a negative count",
      { ...part, wines: [{ ...part.wines[0], stock: { ...part.wines[0]!.stock, free: -1 } }] },
    ],
    [
      "another wine's stock",
      {
        ...part,
        wines: [
          { ...part.wines[0], stock: { ...part.wines[0]!.stock, vintageId: wine(9).vintageId } },
        ],
      },
    ],
    [
      "a year that is not a year",
      { ...part, wines: [{ ...part.wines[0], drink: { ...part.wines[0]!.drink, from: 12 } }] },
    ],
    [
      "a temperature upside down",
      {
        ...part,
        wines: [{ ...part.wines[0], serving: { ...SERVING, tempC: { min: 20, max: 10 } } }],
      },
    ],
    [
      "a picture id that is a path",
      { ...part, wines: [{ ...part.wines[0], art: { id: "../x", width: 1, height: 1 } }] },
    ],
    ["a wine without its stock", { ...part, wines: [{ ...part.wines[0], stock: undefined }] }],
    [
      "a wine id that is not an id",
      {
        ...part,
        wines: [
          {
            ...part.wines[0],
            vintageId: "v1",
            stock: { ...part.wines[0]!.stock, vintageId: "v1" },
          },
        ],
      },
    ],
    [
      "a wine id that is a path",
      {
        ...part,
        wines: [
          {
            ...part.wines[0],
            vintageId: "../admin",
            stock: { ...part.wines[0]!.stock, vintageId: "../admin" },
          },
        ],
      },
    ],
    [
      "more free than there are bottles",
      { ...part, wines: [{ ...part.wines[0], stock: { ...part.wines[0]!.stock, free: 4 } }] },
    ],
    [
      "more reserved than there are bottles",
      { ...part, wines: [{ ...part.wines[0], stock: { ...part.wines[0]!.stock, reserved: 4 } }] },
    ],
    [
      "free and reserved together more than the bottles",
      {
        ...part,
        wines: [{ ...part.wines[0], stock: { ...part.wines[0]!.stock, free: 2, reserved: 2 } }],
      },
    ],
    [
      "half a bottle",
      { ...part, wines: [{ ...part.wines[0], stock: { ...part.wines[0]!.stock, bottles: 2.5 } }] },
    ],
  ];

  it("reads a sound part and nothing else", () => {
    expect(readInteractive(part)).toEqual(part);
    // Each of these has one wine, unsound or in an unsound envelope: nothing sound is left, so no part.
    for (const [name, value] of broken) expect(readInteractive(value), name).toBeNull();
  });

  // Three sound wines, and the same three with the middle one made unsound in each way above.
  const three = interactiveFor([wine(1), wine(2), wine(3)], { annotations: null, now: NOW })!;
  const unsoundWines = broken
    .map(([name, value]) => [name, (value as { wines?: unknown[] } | null)?.wines?.[0]] as const)
    .filter(([, w]) => w !== undefined && w !== part.wines[0]);

  it("one unsound wine costs only its own card the part; the others keep theirs, in order", () => {
    expect(unsoundWines.length).toBeGreaterThan(10);
    for (const [name, bad] of unsoundWines) {
      const read = readInteractive({ ...three, wines: [three.wines[0], bad, three.wines[2]] });
      expect(read, name).toEqual({ ...three, wines: [three.wines[0], three.wines[2]] });
    }
  });

  it("some unsound: the sound ones stay; all unsound: no part", () => {
    const [bad1, bad2, bad3] = unsoundWines.map(([, w]) => w);
    expect(readInteractive({ ...three, wines: [bad1, bad2, three.wines[1]] })).toEqual({
      ...three,
      wines: [three.wines[1]],
    });
    expect(readInteractive({ ...three, wines: [bad1, bad2, bad3] })).toBeNull();
  });

  it("a wine named twice counts once (its first sound entry); at most eight wines", () => {
    expect(readInteractive({ ...part, wines: [part.wines[0], part.wines[0]] })).toEqual(part);
    expect(
      readInteractive({ ...part, wines: Array.from({ length: 9 }, () => part.wines[0]) }),
    ).toEqual(part);
    const first = { ...part.wines[0]!, stock: { ...part.wines[0]!.stock, free: -1 } };
    expect(readInteractive({ ...part, wines: [first, part.wines[0]] })).toEqual(part);
    const ten = interactiveFor(
      Array.from({ length: 10 }, (_, n) => wine(n + 1)),
      { annotations: null, now: NOW },
    )!;
    // interactiveFor itself stops at eight; a kept part of ten (written by hand) is read as its first eight.
    const two = interactiveFor([wine(9), wine(10)], { annotations: null, now: NOW })!;
    const all = [...ten.wines, ...two.wines];
    expect(all).toHaveLength(10);
    const read = readInteractive({ ...ten, wines: all })!;
    expect(read.wines).toEqual(all.slice(0, INTERACTIVE_WINES_MAX));
    expect(InteractiveAnswerSchema.safeParse(read).success).toBe(true);
  });

  it("an unsound envelope drops the part, however sound its wines", () => {
    for (const envelope of [
      { ...three, v: 2 },
      { ...three, countedAt: "yesterday" },
      { ...three, countedAt: undefined },
      { ...three, wines: [] },
      { ...three, wines: "all of them" },
      { v: 1, countedAt: three.countedAt },
    ])
      expect(readInteractive(envelope)).toBeNull();
  });

  it("keeps nothing beyond its shape", () => {
    const extra = {
      ...part,
      html: "<script>",
      wines: [{ ...part.wines[0], onClick: "x", stock: { ...part.wines[0]!.stock, note: "x" } }],
    };
    expect(readInteractive(extra)).toEqual(part);
  });

  const answer: SommelierAnswer = {
    source: "ai",
    text: "Open the Tignanello.",
    basic: null,
    bottles: [],
    reason: null,
  };

  it("an answer without the part is returned as it is (the very object)", () => {
    expect(withoutInvalidInteractive(answer)).toBe(answer);
  });

  it("an answer with a sound part keeps it", () => {
    const kept = withoutInvalidInteractive({ ...answer, interactive: part });
    expect(kept).toEqual({ ...answer, interactive: part });
  });

  it("an answer with an unsound part loses the part and nothing else", () => {
    for (const [name, value] of broken) {
      const stored = { ...answer, interactive: value } as unknown as SommelierAnswer;
      // The stored-answer check does not turn the answer away for it: the turn stays in the conversation.
      expect(isStoredAnswer(stored), name).toBe(true);
      const kept = withoutInvalidInteractive(stored);
      expect(kept, name).toEqual(answer);
      expect("interactive" in kept, name).toBe(false);
    }
  });

  it("an answer whose part has one unsound wine keeps the part without that wine", () => {
    const [, bad] = unsoundWines[0]!;
    const stored = {
      ...answer,
      interactive: { ...three, wines: [three.wines[0], bad, three.wines[2]] },
    } as unknown as SommelierAnswer;
    expect(isStoredAnswer(stored)).toBe(true);
    expect(withoutInvalidInteractive(stored)).toEqual({
      ...answer,
      interactive: { ...three, wines: [three.wines[0], three.wines[2]] },
    });
  });

  it("isStoredAnswer is as it was for an answer with a sound part", () => {
    expect(isStoredAnswer({ ...answer, interactive: part })).toBe(true);
  });
});

describe("the part never costs the answer its place in the kept conversation", () => {
  it("measures an answer as the database does: jsonb's text, a space after every colon and comma", () => {
    // What `select ('…'::jsonb)::text` gives for these values.
    const cases: Array<[unknown, string]> = [
      [{}, "{}"],
      [[], "[]"],
      [{ a: 1 }, '{"a": 1}'],
      [{ a: 1, b: [1, 2, 3] }, '{"a": 1, "b": [1, 2, 3]}'],
      [{ a: { b: null, c: "x, y: z" } }, '{"a": {"b": null, "c": "x, y: z"}}'],
      [{ a: "Château", b: [true, false] }, '{"a": "Château", "b": [true, false]}'],
      [{ a: 'say "hi"\n' }, '{"a": "say \\"hi\\"\\n"}'],
      [{ a: 1, gone: undefined }, '{"a": 1}'],
      [[{ a: 1.5 }, { b: [] }], '[{"a": 1.5}, {"b": []}]'],
    ];
    for (const [value, text] of cases)
      expect(keptAnswerBytes(value), text).toBe(new TextEncoder().encode(text).length);
  });

  it("the limit is the database's own check (migration 0046)", () => {
    expect(KEPT_ANSWER_BYTES_MAX).toBe(65_536);
  });

  // The reviewer's worst case: eight wines, each in twelve places with the longest names, annotated.
  const long = (n: number) =>
    Array.from({ length: 12 }, (_, i) => `${"é".repeat(118)}${n}${i % 10}`);
  const big = Array.from({ length: 8 }, (_, i) => wine(i + 1, { places: long(i + 1) }));
  const annotations = big.map((b) => annotationOf(b));
  const part = interactiveFor(big, { annotations, now: NOW })!;
  const answer = (text: string) => ({
    source: "ai" as const,
    text,
    basic: null,
    bottles: big.map((b) => ({ vintageId: b.vintageId, places: b.places })),
    annotations,
    reason: null,
  });

  it("an answer the part would push over the limit goes without it, and is itself untouched", () => {
    const menu = answer("x".repeat(4_000));
    expect(keptAnswerBytes(menu)).toBeLessThanOrEqual(KEPT_ANSWER_BYTES_MAX);
    expect(keptAnswerBytes({ ...menu, interactive: part })).toBeGreaterThan(KEPT_ANSWER_BYTES_MAX);
    expect(withInteractiveIfKept(menu, part)).toBe(menu);
  });

  it("an ordinary answer keeps its part; exactly at the limit still does, one byte over does not", () => {
    const small = interactiveFor([wine(1), wine(2)], { annotations: null, now: NOW })!;
    const plain = { source: "ai", text: "The Tignanello.", bottles: [] };
    expect(withInteractiveIfKept(plain, small)).toEqual({ ...plain, interactive: small });
    const room =
      KEPT_ANSWER_BYTES_MAX - keptAnswerBytes({ ...plain, text: "", interactive: small });
    const at = { ...plain, text: "x".repeat(room) };
    expect(keptAnswerBytes({ ...at, interactive: small })).toBe(KEPT_ANSWER_BYTES_MAX);
    expect(withInteractiveIfKept(at, small)).toHaveProperty("interactive");
    const over = { ...plain, text: "x".repeat(room + 1) };
    expect(withInteractiveIfKept(over, small)).toBe(over);
    expect(withInteractiveIfKept(plain, null)).toBe(plain);
  });

  it("eight wines of an ordinary cellar stay far under the limit", () => {
    const eight = Array.from({ length: 8 }, (_, i) => wine(i + 1));
    const whole = {
      ...answer("x".repeat(2_000)),
      bottles: eight,
      annotations: eight.map((b) => annotationOf(b)),
      interactive: interactiveFor(eight, {
        annotations: eight.map((b) => annotationOf(b)),
        now: NOW,
      }),
    };
    expect(keptAnswerBytes(whole)).toBeLessThan(KEPT_ANSWER_BYTES_MAX / 3);
  });
});

describe("the drinking-window timeline's data rule", () => {
  it("a bar needs both years; one, none or years that make no window: no bar", () => {
    expect(drinkTimeline({ from: 2026, until: 2034 })).toEqual({
      from: 2026,
      until: 2034,
      start: 2024,
      end: 2036,
    });
    expect(drinkTimeline({ from: 2026, until: null })).toBeNull();
    expect(drinkTimeline({ from: null, until: 2034 })).toBeNull();
    expect(drinkTimeline({ from: null, until: null })).toBeNull();
    expect(drinkTimeline({ from: 2034, until: 2026 })).toBeNull();
    expect(drinkTimeline({ from: 12, until: 2026 })).toBeNull();
    expect(drinkTimeline({ from: 2026.5, until: 2030 })).toBeNull();
  });

  it("room on both sides: a quarter of the window, at least two years", () => {
    expect(drinkTimeline({ from: 2026, until: 2026 })).toMatchObject({ start: 2024, end: 2028 });
    expect(drinkTimeline({ from: 2020, until: 2060 })).toMatchObject({ start: 2010, end: 2070 });
  });

  it("reaches the reader's year when it is near, and leaves a far one off", () => {
    expect(drinkTimeline({ from: 2030, until: 2040 }, [2026])).toMatchObject({
      start: 2025,
      end: 2043,
    });
    expect(drinkTimeline({ from: 2010, until: 2015 }, [2026])).toMatchObject({
      start: 2008,
      end: 2027,
    });
    // On the bar already: nothing changes.
    expect(drinkTimeline({ from: 2020, until: 2030 }, [2026])).toEqual(
      drinkTimeline({ from: 2020, until: 2030 }),
    );
    // Too far to draw without squeezing the window.
    const far = 2015 + TIMELINE_REACH_MAX + 1;
    expect(drinkTimeline({ from: 2010, until: 2015 }, [far])).toEqual(
      drinkTimeline({ from: 2010, until: 2015 }),
    );
    expect(drinkTimeline({ from: 2010, until: 2015 }, [Number.NaN, 99])).toEqual(
      drinkTimeline({ from: 2010, until: 2015 }),
    );
  });

  it("before, within (both ends included) or after, from the two years only", () => {
    const window = { from: 2026, until: 2034 };
    expect(windowPosition(2025, window)).toBe("before");
    expect(windowPosition(2026, window)).toBe("within");
    expect(windowPosition(2031, window)).toBe("within");
    expect(windowPosition(2034, window)).toBe("within");
    expect(windowPosition(2035, window)).toBe("after");
  });

  it("with one year only what that year proves; otherwise not known", () => {
    expect(windowPosition(2020, { from: 2026, until: null })).toBe("before");
    expect(windowPosition(2030, { from: 2026, until: null })).toBeNull();
    expect(windowPosition(2040, { from: null, until: 2034 })).toBe("after");
    expect(windowPosition(2030, { from: null, until: 2034 })).toBeNull();
    expect(windowPosition(2030, { from: null, until: null })).toBeNull();
    expect(windowPosition(2030, { from: 2034, until: 2026 })).toBeNull();
    expect(windowPosition(Number.NaN, { from: 2026, until: 2034 })).toBeNull();
  });

  it("every year of the bar has a place on it, and agrees with its position", () => {
    const timeline = drinkTimeline({ from: 2026, until: 2034 }, [2022])!;
    expect(timelineFraction(timeline.start, timeline)).toBe(0);
    expect(timelineFraction(timeline.end, timeline)).toBe(1);
    expect(timelineFraction(timeline.start - 1, timeline)).toBeNull();
    expect(timelineFraction(timeline.end + 1, timeline)).toBeNull();
    let last = -1;
    for (let y = timeline.start; y <= timeline.end; y++) {
      const at = timelineFraction(y, timeline)!;
      expect(at).toBeGreaterThan(last);
      last = at;
      const position = windowPosition(y, timeline);
      expect(position).toBe(y < 2026 ? "before" : y > 2034 ? "after" : "within");
    }
  });
});
