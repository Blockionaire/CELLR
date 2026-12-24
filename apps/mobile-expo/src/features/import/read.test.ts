import { describe, expect, it } from "vitest";
import { readWithoutPhotos, utf8Text, type ByteSource } from "./read";

const bytesOf = (text: string) => new TextEncoder().encode(text);

/** A file with these bytes, handed out at most `most` at a time; it counts what was read and whether it was closed. */
function file(bytes: Uint8Array, most = Infinity) {
  const seen = { read: 0, closed: false };
  const source: ByteSource = {
    async read(length) {
      const piece = bytes.slice(seen.read, seen.read + Math.min(length, most));
      seen.read += piece.length;
      return piece;
    },
    close() {
      seen.closed = true;
    },
  };
  return { source, seen };
}
const read = async (text: string, piece?: number) => {
  const answer = await readWithoutPhotos(file(bytesOf(text)).source, {
    maxFile: 1e9,
    pause: async () => undefined, // thousands of pieces here
    ...(piece ? { piece } : {}),
  });
  if (!answer.ok) throw new Error("too big");
  return answer.text;
};

const photo = `data:image/jpeg;base64,${"/9j/4AAQ+=".repeat(50)}`;
/** Everything that could throw the reader off: quotes and backslashes in texts, half a photo prefix, other letters. */
const tricky = {
  a: "",
  b: 'a "quoted" word',
  c: "ends with a backslash \\",
  d: '\\" and \\\\"',
  e: "data:",
  f: "data:image",
  g: "data: 2019, lekker",
  h: "Château €12 🍷",
  'key "with" quotes\\': 1,
  list: ["da", "data:image/", null, true, -1.5],
};

describe("a backup read without its photos", () => {
  it("is the same JSON with every photo left empty, wherever the pieces end", async () => {
    const whole = JSON.stringify({ foto: photo, ...tricky, nested: [{ foto: photo, z: "after" }] });
    const expected = {
      foto: "",
      ...tricky,
      list: ["da", "", null, true, -1.5], // that one is what a photo starts with
      nested: [{ foto: "", z: "after" }],
    };
    for (const piece of [1, 2, 3, 5, 7, 11, 64, 1_000, undefined])
      expect(JSON.parse(await read(whole, piece)), `pieces of ${piece}`).toEqual(expected);
  });

  it("an escaped quote inside a photo does not end it, wherever the pieces end", async () => {
    const odd = '{"foto":"data:image/svg+xml,<a b=\\"c\\\\\\">\\\\","z":"after"}';
    for (const piece of [1, 2, 3, 4, 5, 6, 7])
      expect(JSON.parse(await read(odd, piece))).toEqual({ foto: "", z: "after" });
  });

  it("text that is no JSON at all comes through as it is, for the parser to refuse", async () => {
    expect(await read('hello "data:image/x')).toBe('hello "');
    expect(await read("")).toBe("");
  });

  it("holds no more than what is left: a file of photos goes through under a small limit", async () => {
    const photos = JSON.stringify(Array.from({ length: 200 }, () => photo));
    const { source, seen } = file(bytesOf(photos), 1_000);
    const answer = await readWithoutPhotos(source, { maxFile: 1e9, maxKept: 700 });
    expect(answer).toMatchObject({ ok: true });
    expect(seen.closed).toBe(true);
  });

  it("stops at a file over the limit, and at too much without photos, and closes the file", async () => {
    const long = bytesOf(JSON.stringify({ note: "x".repeat(10_000) }));
    const big = file(long, 100);
    expect(await readWithoutPhotos(big.source, { maxFile: 500 })).toEqual({
      ok: false,
      tooBig: "file",
    });
    expect(big.seen).toEqual({ read: 600, closed: true });
    const kept = file(long, 100);
    expect(await readWithoutPhotos(kept.source, { maxFile: 1e9, maxKept: 500 })).toEqual({
      ok: false,
      tooBig: "kept",
    });
    expect(kept.seen.closed).toBe(true);
    expect(kept.seen.read).toBeLessThan(1_000);
  });

  it("gives the screen its turn after every piece, before the next one is read", async () => {
    const { source, seen } = file(bytesOf(JSON.stringify({ note: "x".repeat(989) })));
    const turns: number[] = [];
    await readWithoutPhotos(source, {
      maxFile: 1e9,
      piece: 250,
      pause: async () => void turns.push(seen.read),
    });
    expect(turns).toEqual([250, 500, 750, 1_000]);

    let others = 0;
    const timer = setInterval(() => (others += 1), 0);
    await readWithoutPhotos(file(bytesOf(" ".repeat(50))).source, { maxFile: 1e9, piece: 1 });
    clearInterval(timer);
    expect(others).toBeGreaterThan(1); // without a pause of its own too
  });

  it("a file that stops answering halfway is closed too", async () => {
    let closed = false;
    const source: ByteSource = {
      read: () => Promise.reject(new Error("gone")),
      close: () => void (closed = true),
    };
    await expect(readWithoutPhotos(source, { maxFile: 1e9 })).rejects.toThrow("gone");
    expect(closed).toBe(true);
  });
});

describe("bytes as text", () => {
  it("reads what TextDecoder reads", () => {
    for (const text of [
      "",
      "plain",
      "é€🍷漢",
      "\u0000\u007f\u0080\u07ff\u0800\uffff\u{10ffff}",
      "é".repeat(9_000),
    ])
      expect(utf8Text(bytesOf(text))).toBe(text);
    expect(utf8Text(Uint8Array.of(0xef, 0xbb, 0xbf, 0x7b))).toBe("{"); // a byte order mark
  });

  it("a broken byte becomes a mark, and what is around it stays", () => {
    for (const broken of [
      [0xff],
      [0xc3],
      [0xe2, 0x82],
      [0xc0, 0x80],
      [0xed, 0xa0, 0x80],
      [0xf4, 0x90, 0x80, 0x80],
    ]) {
      const text = utf8Text(Uint8Array.of(0x61, ...broken, 0x62));
      expect(text).toMatch(/^a\ufffd+b$/);
    }
  });
});
