/**
 * READING A BACKUP WITHOUT ITS PHOTOS. The old app keeps every label photo inside the JSON as text
 * (`"data:image/jpeg;base64,…"`, up to about half a megabyte each, and again in every note and history row about that
 * bottle), so a file may be a hundred megabytes of which one or two matter. Read in one piece it would be in memory
 * three times over (bytes, text, object), and iOS ends an app that takes too much without a word. So the file is read
 * piece by piece, and the photos' text is dropped while it passes: what is kept is the backup without its photos, and
 * at no moment more than that and one piece.
 *
 * Between two pieces the screen gets its turn (`pause`): reading and going through one are work of the same thread that
 * draws, so a large file would otherwise hold everything still until it is done.
 *
 * Bytes that are no text inside a photo's string pass unseen, as nobody reads them: such a backup comes over without a
 * word about it. Everywhere else they become `�` (`utf8Text`).
 *
 * Not proven here: how long a real iPhone takes over a file at the limit, and its memory while doing so (README, the
 * device test).
 */

/** An open file: the next bytes, an empty piece at its end. */
export interface ByteSource {
  read(length: number): Promise<Uint8Array>;
  close(): void;
}

/** How much is read at a time. */
export const PIECE_BYTES = 1024 * 1024;

/** The most that is kept without the photos: far more than what may be sent, so whatever is above it is refused anyway. */
export const MAX_KEPT_BYTES = 10 * 1024 * 1024;

export type ReadText =
  | { ok: true; text: string }
  /** `file`: the file itself is over `maxFile`. `kept`: what is left without its photos is too much. */
  | { ok: false; tooBig: "file" | "kept" };

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const ONE_QUOTE = Uint8Array.of(QUOTE);
const PHOTO = Uint8Array.from("data:image/", (c) => c.charCodeAt(0));

/**
 * Passes JSON on byte by byte, with every string that starts as a photo's data URL left empty (`""`). It only needs to
 * know where strings begin and end, also when a piece ends in the middle of one, of an escape or of `data:image/`.
 */
export function createPhotoFilter(keep: (bytes: Uint8Array) => void): (piece: Uint8Array) => void {
  let mode: "outside" | "opening" | "text" | "photo" = "outside";
  /** How much of `data:image/` the string on hand has matched. */
  let matched = 0;
  /** The backslashes in a row that the last piece ended with: an odd number escapes the quote after them. */
  let slashes = 0;
  return (piece) => {
    let at = 0;
    while (at < piece.length) {
      if (mode === "opening") {
        if (piece[at] === PHOTO[matched]) {
          matched += 1;
          at += 1;
          if (matched === PHOTO.length) mode = "photo";
          continue;
        }
        if (matched > 0) keep(PHOTO.subarray(0, matched));
        mode = "text";
      }
      const quote = piece.indexOf(QUOTE, at);
      const end = quote < 0 ? piece.length : quote;
      let run = 0;
      while (end - run > at && piece[end - run - 1] === BACKSLASH) run += 1;
      if (run === end - at) run += slashes;
      if (mode !== "photo" && end > at) keep(piece.subarray(at, end));
      if (quote < 0) {
        slashes = run;
        return;
      }
      slashes = 0;
      at = quote + 1;
      const escaped = mode !== "outside" && run % 2 === 1;
      if (mode !== "photo" || !escaped) keep(ONE_QUOTE);
      if (mode === "outside") {
        mode = "opening";
        matched = 0;
      } else if (!escaped) mode = "outside";
    }
  };
}

/** Bytes as text (UTF-8; a byte that is none of it becomes `�`). Hermes does not promise a TextDecoder. */
export function utf8Text(bytes: Uint8Array): string {
  const parts: string[] = [];
  let units: number[] = [];
  // a byte order mark is not part of the text
  let at = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (at < bytes.length) {
    const first = bytes[at]!;
    const more = first < 0x80 ? 0 : first < 0xc2 ? -1 : first < 0xe0 ? 1 : first < 0xf0 ? 2 : 3;
    let code = more <= 0 ? first : first & (0x3f >> more);
    let ok = more >= 0 && first < 0xf5;
    let taken = 1;
    for (; ok && taken <= more; taken += 1) {
      const next = bytes[at + taken] ?? 0;
      if ((next & 0xc0) === 0x80) code = (code << 6) | (next & 0x3f);
      else ok = false;
    }
    // written longer than needed, half of a pair, or past the last character: not text
    if (more === 2 && (code < 0x800 || (code >= 0xd800 && code < 0xe000))) ok = false;
    if (more === 3 && (code < 0x10000 || code > 0x10ffff)) ok = false;
    if (!ok) units.push(0xfffd);
    else if (code > 0xffff)
      units.push(0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff));
    else units.push(code);
    at += ok ? taken : 1;
    if (units.length >= 4096) {
      parts.push(String.fromCharCode(...units));
      units = [];
    }
  }
  parts.push(String.fromCharCode(...units));
  return parts.join("");
}

/** Lets everything else that waits for the thread go first: a drawn frame, a tap. */
const nextTurn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The file's text without its photos. Rejects when the file cannot be read; the source is always closed. */
export async function readWithoutPhotos(
  source: ByteSource,
  options: {
    maxFile: number;
    maxKept?: number;
    piece?: number;
    /** Waited for after every piece. */
    pause?: () => Promise<void>;
  },
): Promise<ReadText> {
  const { maxFile, maxKept = MAX_KEPT_BYTES, piece: size = PIECE_BYTES } = options;
  const { pause = nextTurn } = options;
  let kept = new Uint8Array(64 * 1024);
  let length = 0;
  const pass = createPhotoFilter((bytes) => {
    const needed = length + bytes.length;
    if (needed > maxKept) {
      length = maxKept + 1; // from here on only counted
      return;
    }
    if (needed > kept.length) {
      const larger = new Uint8Array(Math.max(needed, kept.length * 2));
      larger.set(kept.subarray(0, length));
      kept = larger;
    }
    kept.set(bytes, length); // copied: a view would hold on to the whole piece
    length = needed;
  });
  try {
    let read = 0;
    for (;;) {
      const piece = await source.read(size);
      if (piece.length === 0) return { ok: true, text: utf8Text(kept.subarray(0, length)) };
      read += piece.length;
      if (read > maxFile) return { ok: false, tooBig: "file" };
      pass(piece);
      if (length > maxKept) return { ok: false, tooBig: "kept" };
      await pause();
    }
  } finally {
    source.close();
  }
}
