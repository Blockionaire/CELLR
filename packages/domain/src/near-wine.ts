import { normalizeText, type WineSummary } from "./cellar";
import type { DraftFields } from "./scan-provenance";
import { ESTATE_WORDS, MATCH } from "./scan";
import { isAsked, resolveWine, type ResolveReason } from "./wine-resolver";

/**
 * A wine's names as they are compared, made once per wine: a cellar of some thousands of wines is looked through at
 * every key, and normalising each of them again is most of that work.
 */
interface WineText {
  producer: string;
  name: string;
}

const texts = new WeakMap<WineSummary, WineText>();

export function wineTextOf(wine: WineSummary): WineText {
  let text = texts.get(wine);
  if (!text) {
    text = { producer: normalizeText(wine.producer), name: normalizeText(wine.name) };
    texts.set(wine, text);
  }
  return text;
}

/** The letter pairs of each distinguishing word of a name, its ends included, as `nameSimilarity` compares them. */
const pairsOf = (text: string): string[][] => {
  const all = normalizeText(text).split(" ").filter(Boolean);
  const telling = all.filter((word) => !ESTATE_WORDS.has(word));
  return (telling.length > 0 ? telling : all).map((word) => {
    const padded = ` ${word} `;
    return Array.from({ length: padded.length - 1 }, (_, i) => padded.slice(i, i + 2));
  });
};

const someWordIn = (words: readonly string[][], text: string, share: number): boolean => {
  const padded = ` ${text} `;
  return words.some(
    (pairs) => pairs.filter((pair) => padded.includes(pair)).length >= share * pairs.length,
  );
};

/**
 * A quick look before the real comparison (`scoreWine`): the wines that can reach `MATCH.strong` at all. That takes a
 * producer at least 0.72 alike and a name at least 0.62 alike (55 and 40 of the 100 points, 5 for the country), so at
 * least one word of each has more than half, and more than 45 in 100, of its letter pairs in the wine's. It may let a
 * wine through that is not alike; it leaves out none that is.
 */
export function mayBeStrong(
  read: { producer: string; name: string },
  wines: readonly WineSummary[],
): WineSummary[] {
  const [producer, name] = [pairsOf(read.producer), pairsOf(read.name)];
  // a label's one big name may be the estate: the name read counts as the producer too, as in `scoreWine`
  const estate = [...producer, ...name];
  return wines.filter((wine) => {
    const text = wineTextOf(wine);
    return someWordIn(name, text.name, 0.45) && someWordIn(estate, text.producer, 0.55);
  });
}

export interface NearWine {
  wine: WineSummary;
  /** What tells them apart; `own_identity` when nothing does. */
  reasons: ResolveReason[];
}

/**
 * The household's own wines this new wine nearly is, by the server's own rule for one certain answer (`MATCH.strong`):
 * a misreading put right, or a wine that came into the cellar after this photo was read (an earlier photo of the same
 * batch). The server keeps one wine for exactly the same producer, name and kind; for a spelling it cannot, so it is
 * asked here, before there are two. Only once producer and name are both there, and never a wine `shown` already. One
 * letter in a very short producer's name can be too much of it for this rule: the search is there for that.
 */
export function nearlyOwn(
  fields: DraftFields,
  own: readonly WineSummary[],
  shown: readonly WineSummary[],
): NearWine[] {
  const [producer, name] = [fields.producer.trim(), fields.name.trim()];
  if (producer.length < 2 || name.length < 2) return [];
  const known = new Set(shown.map((w) => w.id));
  const { candidates } = resolveWine(
    {
      producer,
      name,
      type: fields.type,
      countryCode: fields.countryCode.trim() || null,
      region: null, // says nothing here: a name is there
      year: null,
      nonVintage: false,
      // "Francia" of the appellation Barolo is their "Barolo Francia"
      appellation: fields.appellation?.trim() || null,
      grapes: [],
      abv: null,
      volumeMl: null,
      confidence: { producer: "high", name: "high", year: "high" },
    },
    mayBeStrong({ producer, name }, own).filter((w) => !known.has(w.id)),
  );
  return (
    candidates
      // not certain by the score, but it may be their wine under a producer written otherwise: asked all the same
      .filter((c) => c.score >= MATCH.strong || isAsked(c.reasons))
      .map(({ wine, reasons }) => ({ wine, reasons }))
  );
}
