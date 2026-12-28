import { utf8Text } from "../features/import/read";
import {
  bottlesMark,
  COPY_FORMAT,
  COPY_MAX_AGE_MS,
  joined,
  nextTurn,
  parseWine,
  stretches,
  type Pause,
  type SavedWine,
} from "./copy-format";

/**
 * THE PAGES OF THE SAVED COPY (docs/mobile/SAVED-CELLAR.md): thousands of small pages in a few dozen files, so that one
 * page is read without the others and one change rewrites half a megabyte, not everything.
 *
 * A file is never changed: what must go from it, and what is added, makes a new one under a new number. The index says
 * which files count and where in them each wine lies. It is written after the new files and before the old ones are
 * deleted, so a kill at any moment leaves an index of which every file is there; and whatever file the index does not
 * name is not of the copy and is deleted (`vault.keepOnly`), at the next start as well.
 */

/** Where a wine lies, and what must be known of it without reading it. */
export interface Kept {
  file: number;
  from: number;
  length: number;
  /** When each part of the page was fetched; 0 for one that is not there. */
  page: number;
  insight: number;
  extras: number;
  /** Which bottles the page has (`bottlesMark`). */
  bottles: string;
}

export interface Shelf {
  /** The next file's number. */
  next: number;
  wines: ReadonlyMap<string, Kept>;
}

export const EMPTY_SHELF: Shelf = { next: 1, wines: new Map() };

/** The index's own name, and a file's. */
export const INDEX = "index";
export const fileName = (file: number): string => `pages-${file}`;
/** Every file this shelf is made of. */
export const filesOf = (shelf: Shelf): string[] => [
  INDEX,
  ...[...new Set([...shelf.wines.values()].map((kept) => kept.file))].map(fileName),
];

/** A page has three parts, each an answer of its own. */
export const isWhole = (kept: Kept): boolean =>
  kept.page > 0 && kept.insight > 0 && kept.extras > 0;
/** When the part of it that was fetched longest ago was. */
export const oldestOf = ({ page, insight, extras }: Pick<Kept, "page" | "insight" | "extras">) =>
  Math.min(...[page, insight, extras].filter((at) => at > 0));
/** Not shown any more: the list may be younger than its pages, so its own age does not see to that. */
export const tooOld = (kept: Kept, now: number): boolean => now - oldestOf(kept) > COPY_MAX_AGE_MS;
/** What a wine takes besides its page: its row in the index. */
const ROW_BYTES = 160;
export const bytesOf = (shelf: Shelf): number =>
  [...shelf.wines.values()].reduce((sum, kept) => sum + kept.length + ROW_BYTES, 0);

/** A file is made no larger than this, unless one page is. */
export const FILE_BYTES = 512 * 1024;

export function shelfBytes(shelf: Shelf): Uint8Array {
  const wines = [...shelf.wines].map(([id, k]) => [
    ...[id, k.file, k.from, k.length, k.page, k.insight, k.extras, k.bottles],
  ]);
  return new TextEncoder().encode(JSON.stringify({ format: COPY_FORMAT, next: shelf.next, wines }));
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** The index read back; an empty shelf for one that is not there or not right: the pages are then fetched again. */
export function parseShelf(bytes: Uint8Array | null): Shelf {
  if (!bytes) return EMPTY_SHELF;
  try {
    const value = JSON.parse(utf8Text(bytes)) as {
      format?: unknown;
      next: unknown;
      wines: unknown;
    };
    if (value.format !== COPY_FORMAT || !isCount(value.next) || !Array.isArray(value.wines))
      return EMPTY_SHELF;
    const wines = new Map<string, Kept>();
    for (const row of value.wines as unknown[][]) {
      const [id, file, from, length, page, insight, extras, bottles] = row;
      const counts = [file, from, length, page, insight, extras];
      if (typeof id !== "string" || typeof bottles !== "string" || !counts.every(isCount))
        return EMPTY_SHELF;
      wines.set(id, { file, from, length, page, insight, extras, bottles } as Kept);
    }
    return { next: value.next, wines };
  } catch {
    return EMPTY_SHELF;
  }
}

/** One wine's page out of its file, or null when it is not there or not right. */
export async function readWine(
  shelf: Shelf,
  id: string,
  read: (name: string) => Promise<Uint8Array | null>,
): Promise<SavedWine | null> {
  const kept = shelf.wines.get(id);
  const bytes = kept && (await read(fileName(kept.file)));
  if (!bytes) return null;
  const wine = parseWine(utf8Text(bytes.subarray(kept.from, kept.from + kept.length)));
  return wine?.page.data.vintageId === id ? wine : null;
}

interface Entry {
  id: string;
  kept: Omit<Kept, "file" | "from">;
  bytes: Uint8Array;
}

/**
 * The shelf with these wines put in (over what was there) and those taken out. Writes the new files and gives the new
 * index, which the caller writes; the old files are still there. Above `maxBytes` the pages fetched longest ago go
 * first. In short stretches: what stays is copied as it lies, never read as text.
 */
export async function changeShelf({
  shelf,
  put,
  drop,
  maxBytes,
  read,
  write,
  pause = nextTurn,
}: {
  shelf: Shelf;
  /** Already without what a copy must not hold (`slimWine`). */
  put: ReadonlyMap<string, SavedWine>;
  drop: ReadonlySet<string>;
  maxBytes: number;
  read: (name: string) => Promise<Uint8Array | null>;
  write: (name: string, bytes: Uint8Array) => Promise<void>;
  pause?: Pause;
}): Promise<Shelf> {
  const breathe = stretches(pause);
  const encoder = new TextEncoder();
  let added: Entry[] = [];
  for (const [id, wine] of put) {
    const bytes = encoder.encode(JSON.stringify(wine));
    added.push({
      id,
      bytes,
      kept: {
        length: bytes.length,
        page: wine.page.at,
        insight: wine.insight?.at ?? 0,
        extras: wine.extras?.at ?? 0,
        bottles: bottlesMark(wine.page.data.bottles.map((b) => b.id)),
      },
    });
    await breathe();
  }

  const stay = new Map([...shelf.wines].filter(([id]) => !put.has(id) && !drop.has(id)));
  let size = bytesOf({ next: 0, wines: stay });
  for (const { kept } of added) size += kept.length + ROW_BYTES;
  if (size > maxBytes) {
    const oldest = [
      ...[...stay].map(([id, kept]) => ({ id, kept })),
      ...added.map(({ id, kept }) => ({ id, kept })),
    ].sort((a, b) => oldestOf(a.kept) - oldestOf(b.kept));
    const out = new Set<string>();
    for (const { id, kept } of oldest) {
      if (size <= maxBytes) break;
      out.add(id);
      size -= kept.length + ROW_BYTES;
    }
    for (const id of out) stay.delete(id);
    added = added.filter(({ id }) => !out.has(id));
  }

  // A file something leaves is made again without it; and what is added goes with the smallest one, or there would be
  // a file for every visit to a page.
  const inFile = new Map<number, number>();
  for (const { file, length } of stay.values()) inFile.set(file, (inFile.get(file) ?? 0) + length);
  const again = new Set<number>();
  for (const [id, { file }] of shelf.wines) if (!stay.has(id)) again.add(file);
  if (added.length > 0) {
    const [smallest] = [...inFile].filter(([file]) => !again.has(file)).sort((a, b) => a[1] - b[1]);
    if (smallest && smallest[1] < FILE_BYTES / 2) again.add(smallest[0]);
  }

  const wines = new Map(stay);
  const loose: Entry[] = [];
  for (const file of again) {
    const members = [...stay].filter(([, kept]) => kept.file === file);
    if (members.length === 0) continue;
    const bytes = await read(fileName(file));
    for (const [id, kept] of members) {
      // a file that cannot be read is lost, not the rest: its wines are fetched again
      if (!bytes || kept.from + kept.length > bytes.length) wines.delete(id);
      else loose.push({ id, kept, bytes: bytes.subarray(kept.from, kept.from + kept.length) });
    }
    await breathe();
  }
  loose.push(...added);

  let { next } = shelf;
  let part: Entry[] = [];
  let partSize = 0;
  const close = async () => {
    if (part.length === 0) return;
    const file = next;
    next += 1;
    let from = 0;
    for (const { id, kept } of part) {
      const { length, page, insight, extras, bottles } = kept;
      wines.set(id, { file, from, length, page, insight, extras, bottles });
      from += length;
    }
    const bytes = joined(part.map((entry) => entry.bytes));
    part = [];
    partSize = 0;
    await write(fileName(file), bytes);
    await breathe();
  };
  for (const entry of loose) {
    if (partSize + entry.kept.length > FILE_BYTES) await close();
    part.push(entry);
    partSize += entry.kept.length;
  }
  await close();
  return { next, wines };
}
