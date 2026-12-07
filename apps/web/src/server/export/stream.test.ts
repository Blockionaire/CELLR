import { describe, expect, it } from "vitest";
import { streamedJson } from "./stream";

const decoder = new TextDecoder();
const read = async (stream: ReadableStream<Uint8Array>, each?: (chunk: string) => void) => {
  const reader = stream.getReader();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text;
    const chunk = decoder.decode(value, { stream: true });
    each?.(chunk);
    text += chunk;
  }
};
const line = (k: number) => ({
  rackId: "r1",
  type: "bottle_moved",
  occurredAt: new Date(Date.UTC(2026, 0, 1) + k * 1000).toISOString(),
  asActor: k % 2 === 0,
  asOwner: true,
  asSubject: false,
  wine: { producer: 'Château "Q"', name: "Ünïcode   wine", vintage: 2019 },
  from: { shelf: 1, position: 1, index: 1 },
  to: { shelf: 2, position: 3, index: 1 },
});
const doc = (history: unknown) => ({
  app: "cellr",
  version: 2,
  household: { name: "Home", currency: "EUR" },
  sharedRacks: { memberships: [], bottles: [], requests: [], invitations: [], history },
  tail: [1, 2],
});

describe("streamedJson: the export's history written page by page (ADR-010 §15.5)", () => {
  it("without a history to stream the document is written exactly as before, in one piece", async () => {
    const data = doc([]);
    expect(await read(streamedJson(data, null, null))).toBe(JSON.stringify(data, null, 2));
  });

  it("an empty history reads exactly as JSON.stringify writes it", async () => {
    const pages = (async function* () {
      yield [];
    })();
    expect(await read(streamedJson(doc("T"), "T", pages))).toBe(JSON.stringify(doc([]), null, 2));
  });

  it("60,000 lines: the whole file is valid JSON with every line once, in order, and the server is at most two pages ahead of the reader", async () => {
    const PAGES = 60;
    const SIZE = 1000;
    let produced = 0;
    let taken = 0;
    let ahead = 0;
    const pages = (async function* () {
      for (let p = 0; p < PAGES; p += 1) {
        produced += 1;
        ahead = Math.max(ahead, produced - taken);
        yield Array.from({ length: SIZE }, (_, k) => line(p * SIZE + k));
      }
    })();
    const stream = streamedJson(doc("TOKEN-1"), "TOKEN-1", pages);
    // nothing is read before the reader asks
    expect(produced).toBe(0);
    let chunks = 0;
    let biggest = 0;
    const text = await read(stream, (chunk) => {
      chunks += 1;
      taken = Math.max(0, chunks - 1); // the first chunk is the document's head
      biggest = Math.max(biggest, chunk.length);
    });
    const parsed = JSON.parse(text) as ReturnType<typeof doc> & {
      sharedRacks: { history: ReturnType<typeof line>[] };
    };
    expect(parsed.sharedRacks.history).toHaveLength(60_000);
    expect(parsed.sharedRacks.history[0]).toEqual(line(0));
    expect(parsed.sharedRacks.history[59_999]).toEqual(line(59_999));
    expect(parsed.sharedRacks.history.every((l, k) => l.occurredAt === line(k).occurredAt)).toBe(
      true,
    );
    expect({ ...parsed, sharedRacks: { ...parsed.sharedRacks, history: [] } }).toEqual(doc([]));
    // memory: one page per chunk, and never more than two pages read ahead of what the reader has taken
    expect(chunks).toBe(PAGES + 2);
    expect(ahead).toBeLessThanOrEqual(2);
    expect(biggest).toBeLessThan(text.length / 50);
    // readable: one line of the file per line of history, indented under "history"
    expect(text.split("\n").filter((l) => l.startsWith('      {"rackId"'))).toHaveLength(60_000);
  });

  it("a page that fails ends the file unfinished, which no reader takes for a whole export", async () => {
    const pages = (async function* () {
      yield [line(0)];
      throw new Error("export_cursor_gone");
    })();
    let text = "";
    await expect(
      read(streamedJson(doc("T"), "T", pages), (c) => {
        text += c;
      }),
    ).rejects.toThrow("export_cursor_gone");
    expect(() => JSON.parse(text)).toThrow();
  });

  it("a download that is broken off stops the reading of pages", async () => {
    let finished = false;
    let read2 = 0;
    const pages = (async function* () {
      try {
        for (;;) {
          read2 += 1;
          yield [line(read2)];
        }
      } finally {
        finished = true;
      }
    })();
    const reader = streamedJson(doc("T"), "T", pages).getReader();
    await reader.read();
    await reader.read();
    await reader.cancel();
    expect(finished).toBe(true);
    expect(read2).toBeLessThanOrEqual(2);
  });

  it("the token must be in the document exactly once", () => {
    const none = (async function* () {})();
    expect(() => streamedJson(doc("A"), "B", none)).toThrow();
    expect(() => streamedJson({ a: "T", b: "T" }, "T", none)).toThrow();
  });
});
