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

  it("takes from the second read only the same line, never a neighbour", async () => {
    const { linesOf, sameLine } = await import("./ocr");
    const target = { x0: 500, y0: 500, x1: 620, y1: 540 };
    const lines = linesOf(
      page([
        { text: "Depuis 1985", at: 400 },
        { text: "2019", at: 505 },
        { text: "750", at: 600 },
      ]).data.blocks,
    );
    expect(sameLine(lines, target)?.text).toBe("2019");
    expect(sameLine(linesOf(page([{ text: "750", at: 600 }]).data.blocks), target)).toBeNull();
  });

  it("a misread year and its second reading disagree: both on that line, so no year rather than a wrong one", async () => {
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
    // in place, not added at the end: nothing else of the text moves
    expect(reading?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n2018 2019\nPouilly-Fumé");
    expect(yearOf(reading?.text)).toBeNull();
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
    expect(yearOf((await ocr.readLabelText(new Blob(["two"]), 10_000))?.text)).toBeNull();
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

    // the sparse read split "Depuis" from its year: read with its context, the year is a founding year, not a vintage
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "1995", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "Fondée en 1995", at: 500 }]));
    expect(yearOf((await ocr.readLabelText(new Blob(["three"]), 10_000))?.text)).toBeNull();
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "1995", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "Since 1995", at: 500 }]));
    expect(yearOf((await ocr.readLabelText(new Blob(["four"]), 10_000))?.text)).toBeNull();
  });

  it("two years stay no year, whatever the second readings say", async () => {
    const ocr = await loadReader();
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2019", at: 500 }, { text: "2018", at: 600 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]))
      // the second reading of the other line, read as a founding year, would leave 2019 alone: refused
      .mockResolvedValueOnce(page([{ text: "Depuis 2018", at: 600 }]));
    const reading = await ocr.readLabelText(new Blob(["jpeg"]), 10_000);
    expect(worker.recognize).toHaveBeenCalledTimes(3);
    expect(yearOf(reading?.text)).toBeNull();
  });

  it("past the server's limits: nothing is cut in the middle, and a year it would not read is not read again", async () => {
    const ocr = await loadReader();
    const { LABEL_TEXT_LIMITS: LIMITS } = await import("@cellr/domain");
    const filler = (n: number, width = 10) =>
      Array.from({ length: n }, (_, i) => ({
        text: `Ligne ${String(i).padStart(width - 6, "x")}`,
        at: 1000 + i * 50,
      }));

    // the 60th line is the year: its two readings stay on that line, inside the limit
    worker.recognize
      .mockResolvedValueOnce(page([...filler(59), { text: "2018", at: 500 }, ...filler(5)]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]));
    const sixtieth = await ocr.readLabelText(new Blob(["one"]), 10_000);
    expect(labelLines(sixtieth!.text!)).toHaveLength(LIMITS.lines);
    expect(sixtieth!.text!.split("\n").at(-1)).toBe("2018 2019");
    expect(yearOf(sixtieth?.text)).toBeNull();

    // the 61st line: the server never reads it, so it is not read again either
    worker.recognize.mockClear();
    worker.recognize.mockResolvedValueOnce(page([...filler(60), { text: "2018", at: 500 }]));
    const beyond = await ocr.readLabelText(new Blob(["two"]), 10_000);
    expect(worker.recognize).toHaveBeenCalledTimes(1);
    expect(yearOf(beyond?.text)).toBeNull();

    // the year ends just inside 2,000 characters: both readings would not fit, so the line is left out, not cut
    // 40 lines of 48 characters and one of 32: 1,992 with their line breaks; "\n2018" ends at 1,997, "\n2018 2019" at 2,002
    const long = [...filler(40, 48), { text: `Ligne ${"y".repeat(26)}`, at: 3500 }];
    expect(long.map((l) => l.text).join("\n")).toHaveLength(1992);
    worker.recognize
      .mockResolvedValueOnce(page([...long, { text: "2018", at: 500 }]))
      .mockResolvedValueOnce(page([{ text: "2019", at: 500 }]));
    const edge = await ocr.readLabelText(new Blob(["three"]), 10_000);
    expect(edge!.text!.length).toBeLessThanOrEqual(LIMITS.chars);
    expect(yearOf(edge?.text)).toBeNull();
    expect(yearOf(edge?.text?.slice(0, LIMITS.chars))).toBeNull();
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
    expect(reading?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n2018 2019\n2017");
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it("a second look that runs past the budget keeps the first reading, and the reader stays on", async () => {
    const ocr = await loadReader();
    const slow = later<ReturnType<typeof page>>();
    worker.recognize
      .mockResolvedValueOnce(page([...LABEL, { text: "2018", at: 500 }]))
      .mockImplementationOnce(() => slow.promise);
    const { value, ms } = await timed(ocr.readLabelText(new Blob(["jpeg"]), BUDGET));
    // the first text, that line unsettled: no doubt raised, exactly what was sent before the second look existed
    expect(value?.text).toBe("DOMAINE ALPHA\nCuvée Silex\n2018");
    expect(ms).toBeLessThan(BUDGET + 100);
    expect(worker.terminate).not.toHaveBeenCalled();
    expect(ocr.ocrStatus()).toBe("ready");
    // the look that comes back late changes nothing, and the next photo is read as usual
    slow.resolve(page([{ text: "2019", at: 500 }]));
    worker.recognize.mockResolvedValueOnce(page([...LABEL]));
    expect((await ocr.readLabelText(new Blob(["next"]), 10_000))?.text).toBe(
      "DOMAINE ALPHA\nCuvée Silex",
    );
  });
});
