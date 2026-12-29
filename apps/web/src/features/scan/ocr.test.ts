import { labelLines, vintageFromLabel } from "@cellr/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The on-device label reader's time budget: decoding the photo, waiting behind another photo, reading and stopping
 * the reader all stay inside it, and whatever finishes after it is dropped without leaks or unhandled errors.
 * (tesseract.js and the browser's image decoding are stand-ins here; vitest fails on any unhandled rejection.)
 */

const worker = {
  setParameters: vi.fn(async (params: Record<string, string>) => ({ params })),
  recognize: vi.fn(),
  // never settles: stopping the reader must not hold the photo up
  terminate: vi.fn(() => new Promise<never>(() => {})),
};
vi.mock("tesseract.js", () => ({
  createWorker: vi.fn(async () => worker),
  OEM: { LSTM_ONLY: 1 },
  PSM: { SPARSE_TEXT: "11", SINGLE_BLOCK: "6" },
}));

const BUDGET = 150;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const later = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const bitmap = () => ({ width: 1600, height: 1200, close: vi.fn() });
const decode = vi.fn<(photo: Blob) => Promise<ReturnType<typeof bitmap>>>();

async function loadReader() {
  vi.resetModules();
  const ocr = await import("./ocr");
  await ocr.warmOcr();
  expect(ocr.ocrStatus()).toBe("ready");
  return ocr;
}

async function timed<T>(work: Promise<T>) {
  const started = performance.now();
  const value = await work;
  return { value, ms: performance.now() - started };
}

beforeEach(() => {
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("Worker", class {});
  vi.stubGlobal("document", {
    documentElement: { dataset: {} },
    createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {} }) }),
  });
  vi.stubGlobal("createImageBitmap", decode);
  decode.mockReset().mockImplementation(async () => bitmap());
  worker.recognize
    .mockReset()
    .mockResolvedValue({ data: { text: "DOMAINE ALPHA\nCuvée Silex\n" } });
  worker.terminate.mockClear();
  worker.setParameters.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("reading a label on the phone, within its budget", () => {
  it("reads the text when everything is quick", async () => {
    const ocr = await loadReader();
    const reading = await ocr.readLabelText(new Blob(["jpeg"]), BUDGET);
    expect(reading).toMatchObject({ text: "DOMAINE ALPHA\nCuvée Silex" });
    expect(reading!.ms).toBeLessThan(BUDGET);
  });

  it("a slow image decode ends at the budget; when it finishes later, nothing is read and nothing leaks", async () => {
    const ocr = await loadReader();
    const slow = later<ReturnType<typeof bitmap>>();
    decode.mockImplementationOnce(() => slow.promise);
    const { value, ms } = await timed(ocr.readLabelText(new Blob(["jpeg"]), BUDGET));
    expect(value).toMatchObject({ text: null });
    expect(ms).toBeGreaterThanOrEqual(BUDGET - 5);
    expect(ms).toBeLessThan(BUDGET + 100);
    // the decode completes after the photo went on
    const late = bitmap();
    slow.resolve(late);
    await sleep(20);
    expect(late.close).toHaveBeenCalled(); // its memory is let go
    expect(worker.recognize).not.toHaveBeenCalled(); // and it never reaches the reader
    // a slow decode is not a slow reader: the next photo is read as usual
    expect(ocr.ocrStatus()).toBe("ready");
    expect((await ocr.readLabelText(new Blob(["jpeg"]), BUDGET))?.text).toContain("ALPHA");
  });

  it("a decode that fails after the budget raises nothing", async () => {
    const ocr = await loadReader();
    const slow = later<ReturnType<typeof bitmap>>();
    decode.mockImplementationOnce(() => slow.promise);
    expect(await ocr.readLabelText(new Blob(["jpeg"]), BUDGET)).toMatchObject({ text: null });
    slow.reject(new Error("decode failed"));
    await sleep(20);
    expect(worker.recognize).not.toHaveBeenCalled();
  });

  it("a slow read ends at the budget, stops the reader without waiting for it, and is not tried again", async () => {
    const ocr = await loadReader();
    const slow = later<{ data: { text: string } }>();
    worker.recognize.mockImplementationOnce(() => slow.promise);
    const { value, ms } = await timed(ocr.readLabelText(new Blob(["jpeg"]), BUDGET));
    expect(value).toMatchObject({ text: null });
    expect(ms).toBeLessThan(BUDGET + 100); // terminate() never settles, and is not waited for
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(ocr.ocrStatus()).toBe("failed");
    // the read fails late (the reader was stopped): nothing is raised
    slow.reject(new Error("terminated"));
    await sleep(20);
    expect(await ocr.readLabelText(new Blob(["jpeg"]), BUDGET)).toBeNull();
  });

  it("a photo still queued behind another when its budget ends goes on without text, and is never read", async () => {
    const ocr = await loadReader();
    const first = later<{ data: { text: string } }>();
    worker.recognize.mockImplementationOnce(() => first.promise);
    const one = ocr.readLabelText(new Blob(["one"]), 10_000);
    await sleep(10);
    const { value, ms } = await timed(ocr.readLabelText(new Blob(["two"]), BUDGET));
    expect(value).toMatchObject({ text: null });
    expect(ms).toBeLessThan(BUDGET + 100);
    first.resolve({ data: { text: "FIRST" } });
    expect((await one)?.text).toBe("FIRST");
    await sleep(20);
    expect(worker.recognize).toHaveBeenCalledTimes(1);
    expect(ocr.ocrStatus()).toBe("ready");
  });

  it("a read that fails at once stops the reader and returns at once", async () => {
    const ocr = await loadReader();
    worker.recognize.mockRejectedValueOnce(new Error("worker crashed"));
    const { value, ms } = await timed(ocr.readLabelText(new Blob(["jpeg"]), BUDGET));
    expect(value).toMatchObject({ text: null });
    expect(ms).toBeLessThan(BUDGET);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});

/** A read as tesseract.js returns it with `blocks: true`: the text and its lines with where they are. */
const page = (lines: { text: string; at: number }[]) => ({
  data: {
    text: lines.map((l) => l.text).join("\n") + "\n",
    blocks: [
      {
        paragraphs: [
          {
            lines: lines.map((l) => ({
              text: `${l.text}\n`,
              bbox: { x0: 500, y0: l.at, x1: 620, y1: l.at + 40 },
            })),
          },
        ],
      },
    ],
  },
});
const LABEL = [
  { text: "DOMAINE ALPHA", at: 300 },
  { text: "Cuvée Silex", at: 400 },
];
const yearOf = (text: string | null | undefined) =>
  vintageFromLabel(labelLines(text ?? ""), null, new Date("2026-06-01T00:00:00Z"));

describe("a year printed alone on its line is read a second time", () => {
  const NOW = new Date("2026-06-01T00:00:00Z");
  /** The text as the server gets it: a form field's line breaks travel as CR LF, then the server cuts it. */
  const asServerReads = (text: string | null | undefined) =>
    (text ?? "").replace(/\n/g, "\r\n").slice(0, LIMITS.chars);
  let LIMITS: { chars: number; lines: number };
  beforeEach(async () => {
    LIMITS = (await import("@cellr/domain")).LABEL_TEXT_LIMITS;
  });

  it("knows which lines are a year and nothing else, as the server reads a year", async () => {
    const { loneYear } = await import("./ocr");
    expect(loneYear("2019", NOW)).toBe(2019);
    expect(loneYear(" 2019. ", NOW)).toBe(2019);
    for (const t of [
      "Millésime 2019",
      "750",
      "20119",
      "20H",
      "2091",
      "1855",
      "Depuis 1985",
      "2019 2018",
    ])
      expect(loneYear(t, NOW)).toBeNull();
  });

  it("reads the line again together with its neighbours, within the picture", async () => {
    const { aroundLine } = await import("./ocr");
    expect(aroundLine({ x0: 500, y0: 600, x1: 620, y1: 640 }, 1280, 960)).toEqual({
      left: 180,
      top: 480,
      width: 760,
      height: 280,
    });
    // near the edge: cut off at the picture's border
    expect(aroundLine({ x0: 10, y0: 20, x1: 130, y1: 60 }, 300, 200)).toEqual({
      left: 0,
      top: 0,
      width: 300,
      height: 180,
    });
  });

  it("takes from the second read only the same line: a neighbour's box, or two candidates, are no evidence", async () => {
    const { sameLine } = await import("./ocr");
    const target = { x0: 500, y0: 500, x1: 620, y1: 540 };
    const at = (text: string, x0: number, y0: number, x1: number, y1: number) => ({
      text,
      bbox: { x0, y0, x1, y1 },
    });
    // the same line, a little off, and wider ("2019 France"): it
    expect(sameLine([at("2019 France", 495, 503, 800, 543)], target)?.text).toBe("2019 France");
    // a neighbour that touches it by a pixel or two, above or below: not it
    expect(sameLine([at("Depuis 1985", 500, 459, 620, 501)], target)).toBeNull();
    expect(sameLine([at("750", 500, 538, 620, 578)], target)).toBeNull();
    // a box beside it, or one so tall it is mostly something else: not it
    expect(sameLine([at("1985", 630, 500, 750, 540)], target)).toBeNull();
    expect(sameLine([at("1985 2019", 500, 420, 620, 620)], target)).toBeNull();
    // two that qualify: no evidence
    expect(
      sameLine([at("2019", 500, 500, 600, 540), at("2018", 510, 502, 620, 540)], target),
    ).toBeNull();
  });

  it("a misread year and its second reading disagree: the year is blanked, nothing is added", async () => {
    const ocr = await loadReader();
    worker.recognize
      .mockResolvedValueOnce(
        page([...LABEL, { text: "2018", at: 500 }, { text: "Pouilly-Fumé", at: 600 }]),
      )
      .mockResolvedValueOnce(
        page([
          { text: "Cuvée Silex", at: 400 },
          { text: "2019", at: 500 },
          { text: "Pouilly-Fumé", at: 600 },
        ]),
      );
    const reading = await ocr.readLabelText(new Blob(["jpeg"]), 10_000);
    expect(worker.recognize).toHaveBeenCalledTimes(2);
    // the second look reads a block around the line, then the next photo is read sparse again
    expect(worker.recognize.mock.calls[1]).toEqual([
      expect.anything(),
      { rectangle: { left: 180, top: 380, width: 760, height: 280 } },
      { text: true, blocks: true },
    ]);
    expect(worker.setParameters.mock.calls.map(([p]) => p)).toEqual([
      { tessedit_pageseg_mode: "11" },
      { tessedit_pageseg_mode: "6" },
    ]);
    // the same length and the same lines as the first read
    expect(reading?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n0000\nPouilly-Fumé");
    expect(yearOf(reading?.text)).toBeNull();
  });

  it("a wine whose alias holds a year: the other reading's year never comes in", async () => {
    const ocr = await loadReader();
    const wine = {
      id: "w",
      producer: "Domaine Alpha",
      name: "Cuvée Silex",
      type: "white" as const,
      countryCode: "FR",
      region: null,
      aliases: ["Silex 2018"],
    };
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2018", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]));
    const reading = await ocr.readLabelText(new Blob(["jpeg"]), 10_000);
    // "2018 2019" would have made 2018 the alias's own word and proposed 2019
    expect(vintageFromLabel(labelLines(reading!.text!), wine, NOW)).toBeNull();
  });

  it("the same year read again, alone or with words beside it ('2019 France'), stays", async () => {
    const ocr = await loadReader();
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2019", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "2019 France", at: 500 }]));
    const one = await ocr.readLabelText(new Blob(["one"]), 10_000);
    expect(one?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n2019");
    expect(yearOf(one?.text)).toBe(2019);
    // and "2018 France" for a first "2019" is a disagreement like any other
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2019", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "2018 France", at: 500 }]));
    expect((await ocr.readLabelText(new Blob(["two"]), 10_000))?.text).toBe(
      "DOMAINE ALPHA\nCuvée Silex\n0000",
    );
  });

  it("a founding year and fine print never become the vintage: 'Depuis 1985' and '750'", async () => {
    const ocr = await loadReader();
    // a non-vintage label: nothing is a lone year, so nothing is read again, and there is no year (as before)
    worker.recognize.mockResolvedValueOnce(
      page([...LABEL, { text: "Depuis 1985", at: 500 }, { text: "750", at: 600 }]),
    );
    const plain = await ocr.readLabelText(new Blob(["one"]), 10_000);
    expect(worker.recognize).toHaveBeenCalledTimes(1);
    expect(yearOf(plain?.text)).toBeNull();

    // a lone year with them as its neighbours: the second read returns them too, and they are not taken
    worker.recognize.mockClear();
    worker.recognize
      .mockResolvedValueOnce(
        page([
          ...LABEL,
          { text: "Depuis 1985", at: 500 },
          { text: "2019", at: 600 },
          { text: "750", at: 700 },
        ]),
      )
      .mockResolvedValueOnce(
        page([
          { text: "1985", at: 500 },
          { text: "2019", at: 600 },
          { text: "750", at: 700 },
        ]),
      );
    const around = await ocr.readLabelText(new Blob(["two"]), 10_000);
    expect(worker.recognize).toHaveBeenCalledTimes(2);
    expect(around?.text).toBe("DOMAINE ALPHA\nCuvée Silex\nDepuis 1985\n2019\n750");
    expect(yearOf(around?.text)).toBe(2019);

    // the sparse read split the word from its year: read with its context, it is a founding year, and it is blanked
    for (const context of ["Fondée en 1995", "Since 1995", "Depuis 1995"]) {
      worker.recognize
        .mockResolvedValueOnce(page([...LABEL, { text: "1995", at: 500 }]))
        .mockResolvedValueOnce(page([{ text: context, at: 500 }]));
      const split = await ocr.readLabelText(new Blob([context]), 10_000);
      expect(split?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n0000");
    }
  });

  it("two years: each line is confirmed or blanked on its own, and no year comes from elsewhere", async () => {
    const ocr = await loadReader();
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2019", at: 500 }, { text: "2018", at: 600 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "2018", at: 600 }]));
    expect(yearOf((await ocr.readLabelText(new Blob(["one"]), 10_000))?.text)).toBeNull();
    // the second line, read in its context, is a founding year: only 2019 is left, and it was printed
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2019", at: 500 }, { text: "2018", at: 600 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "Depuis 2018", at: 600 }]));
    const two = await ocr.readLabelText(new Blob(["two"]), 10_000);
    expect(two?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n2019\n0000");
    // two lines that read the same are told apart by their order
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2019", at: 500 }, { text: "2019", at: 600 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "2016", at: 600 }]));
    expect((await ocr.readLabelText(new Blob(["three"]), 10_000))?.text).toBe(
      "DOMAINE ALPHA\nCuvée Silex\n2019\n0000",
    );
  });

  it("a long text keeps its length and its lines: every limit of the server falls where it falls without the look", async () => {
    const ocr = await loadReader();
    const filler = (n: number, width = 10, from = 0) =>
      Array.from({ length: n }, (_, i) => ({
        text: `Ligne ${String(from + i).padStart(width - 6, "x")}`,
        at: 1000 + (from + i) * 50,
      }));

    // 1,962 characters with their 41 line breaks, the year last: as a form field it is 2,003, and the server cuts it
    // three characters short ("2018 2019" used to arrive as "2018 2")
    const long = [
      { text: `Ligne ${"z".repeat(71)}`, at: 900 },
      ...filler(40, 46),
      { text: "2018", at: 500 },
    ];
    const first = long.map((l) => l.text).join("\n");
    expect(first).toHaveLength(1962);
    worker.recognize
      .mockResolvedValueOnce(page(long))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]));
    const cut = await ocr.readLabelText(new Blob(["one"]), 10_000);
    expect(cut!.text).toHaveLength(first.length);
    expect(cut!.text!.split("\n")).toHaveLength(long.length);
    expect(yearOf(asServerReads(cut?.text))).toBeNull();
    expect(asServerReads(cut?.text)).not.toMatch(/2018|2019/);

    // the last line the server reads is "2019 France": it stays in, as it does without the second look
    const lines = [
      ...filler(10),
      { text: "2018", at: 500 },
      ...filler(48, 10, 10),
      { text: "2019 France", at: 4000 },
    ];
    worker.recognize
      .mockResolvedValueOnce(page(lines))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]));
    const last = await ocr.readLabelText(new Blob(["two"]), 10_000);
    expect(labelLines(asServerReads(last?.text))).toHaveLength(LIMITS.lines);
    expect(labelLines(asServerReads(last?.text)).at(-1)).toEqual(["2019", "france"]);
    expect(yearOf(asServerReads(last?.text))).toBe(2019);
  });

  it("a label without a lone year line is read once", async () => {
    const ocr = await loadReader();
    worker.recognize.mockResolvedValueOnce(page([...LABEL, { text: "Millésime 2019", at: 500 }]));
    const reading = await ocr.readLabelText(new Blob(["jpeg"]), 10_000);
    expect(worker.recognize).toHaveBeenCalledTimes(1);
    expect(yearOf(reading?.text)).toBe(2019);
  });

  it("at most two lines are read again", async () => {
    const ocr = await loadReader();
    worker.recognize.mockResolvedValueOnce(
      page([
        ...LABEL,
        { text: "2017", at: 500 },
        { text: "2019", at: 600 },
        { text: "2021", at: 700 },
      ]),
    );
    await ocr.readLabelText(new Blob(["jpeg"]), 10_000);
    expect(worker.recognize).toHaveBeenCalledTimes(3);
  });

  it("no second look when the budget would not hold it: the first reading is kept", async () => {
    const ocr = await loadReader();
    worker.recognize.mockImplementationOnce(async () => {
      await sleep(90); // more than the 60 ms the budget leaves after it
      return page([...LABEL, { text: "2019", at: 500 }]);
    });
    const reading = await ocr.readLabelText(new Blob(["jpeg"]), BUDGET);
    expect(worker.recognize).toHaveBeenCalledTimes(1);
    expect(reading?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n2019");
  });

  it("each second look waits for room in the budget: the next one is skipped when it has run out", async () => {
    const ocr = await loadReader();
    worker.recognize
      .mockImplementationOnce(async () => {
        await sleep(100); // the first read: 100 ms, so a look needs 100 ms left
        return page([...LABEL, { text: "2018", at: 500 }, { text: "2017", at: 600 }]);
      })
      .mockImplementationOnce(async () => {
        await sleep(420); // the first look: afterwards about 80 ms of the 600 are left, too little for another
        return page([{ text: "2019", at: 500 }]);
      });
    const reading = await ocr.readLabelText(new Blob(["jpeg"]), 600);
    expect(worker.recognize).toHaveBeenCalledTimes(2);
    expect(reading?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n0000\n2017");
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it("two lone lines that read the same, both doubted: both are blanked, each in its own place", async () => {
    const ocr = await loadReader();
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2018", at: 500 }, { text: "2018", at: 600 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 600 }]));
    expect((await ocr.readLabelText(new Blob(["jpeg"]), 10_000))?.text).toBe(
      "DOMAINE ALPHA\nCuvée Silex\n0000\n0000",
    );
    // only the second doubted: the second is blanked, not the first
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2018", at: 500 }, { text: "2018", at: 600 }]))
      .mockResolvedValueOnce(page([{ text: "2018", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 600 }]));
    expect((await ocr.readLabelText(new Blob(["two"]), 10_000))?.text).toBe(
      "DOMAINE ALPHA\nCuvée Silex\n2018\n0000",
    );
  });

  it("a second look that fails: the first reading goes, and that reader is replaced, not switched off", async () => {
    const ocr = await loadReader();
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2018", at: 500 }]))
      .mockRejectedValueOnce(new Error("the worker broke"));
    const reading = await ocr.readLabelText(new Blob(["jpeg"]), 10_000);
    expect(reading?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n2018");
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(ocr.ocrStatus()).not.toBe("failed");
    // the next photo starts a fresh reader and is read
    worker.recognize.mockResolvedValueOnce(page([...LABEL]));
    expect((await ocr.readLabelText(new Blob(["next"]), 10_000))?.text).toBe(
      "DOMAINE ALPHA\nCuvée Silex",
    );
    expect(ocr.ocrStatus()).toBe("ready");
  });

  it("a scan keeps nothing on the reader once it is read: no waiter left behind, one photo or two at once", async () => {
    const ocr = await loadReader();
    for (let i = 0; i < 20; i++) await ocr.readLabelText(new Blob([String(i)]), 10_000);
    expect(ocr.waitingPhotos()).toBe(0);
    await Promise.all([
      ocr.readLabelText(new Blob(["a"]), 10_000),
      ocr.readLabelText(new Blob(["b"]), 10_000),
      ocr.readLabelText(new Blob(["c"]), 10_000),
    ]);
    expect(ocr.waitingPhotos()).toBe(0);
  });

  it("a second look that never ends: the first reading goes, that reader is stopped, and later photos read as usual", async () => {
    const canvases: { width: number; height: number }[] = [];
    vi.stubGlobal("document", {
      documentElement: { dataset: {} },
      createElement: () => {
        const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() {} }) };
        canvases.push(canvas);
        return canvas;
      },
    });
    const ocr = await loadReader();
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2018", at: 500 }]))
      .mockImplementationOnce(() => new Promise<never>(() => {}));
    // a second photo of the same batch, already waiting on that reader
    const [first, waiting] = await Promise.all([
      timed(ocr.readLabelText(new Blob(["one"]), BUDGET)),
      timed(ocr.readLabelText(new Blob(["two"]), 10_000)),
    ]);
    // the first text, that line unsettled: no doubt raised, exactly what was sent before the second look existed
    expect(first.value?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n2018");
    expect(first.ms).toBeLessThan(BUDGET + 100);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    // the waiting photo stops waiting at once (it goes on without text), not at the end of its own budget
    expect(waiting.value).toMatchObject({ text: null });
    expect(waiting.ms).toBeLessThan(BUDGET + 100);
    // every picture is let go
    expect(canvases.length).toBeGreaterThan(0);
    for (const canvas of canvases) expect(canvas).toMatchObject({ width: 0, height: 0 });
    // photos three and four start a fresh reader and are read
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL]))
      .mockResolvedValueOnce(page([...LABEL]));
    expect((await ocr.readLabelText(new Blob(["three"]), 10_000))?.text).toBe(
      "DOMAINE ALPHA\nCuvée Silex",
    );
    expect((await ocr.readLabelText(new Blob(["four"]), 10_000))?.text).toBe(
      "DOMAINE ALPHA\nCuvée Silex",
    );
    expect(ocr.ocrStatus()).toBe("ready");
  });
});
