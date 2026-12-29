/**
 * THE WORDS ON A DRAWN BOTTLE'S LABEL (the website's and the iPhone app's bottle where a wine has no picture): the
 * house, in capitals, on one line or two. The whole name where it fits; else without the word every house has in front
 * ("Domaine"), else without the small words before the name, else the first words that fit. Never only a small word: a
 * label that says "DES" for "Domaine des Essais" says nothing.
 */

/** Letters on one line: at more the drawing makes them too small to read. */
export const MARK_LINE = 12;
/** A single long word that is all there is: smaller letters before half a word. */
const LONG_WORD = 16;

const HOUSE_PREFIX =
  /^(ch[âa]teau|domaine|dom\.?|maison|bodegas?|weingut|tenuta|cantina|castello|clos|quinta|herdade|cave|the)\s+/i;

/** Words that say nothing alone, in the languages on labels: articles, "of", "and". They go with the word after them. */
const SMALL = new Set(
  (
    "a an and at of the au aux d' de des du en et l' la le les sous sur " +
    "ai al alla da dal dalla dei del della delle dello degli di e ed gli i il lo " +
    "das do dos el las los y am an der die dem den im und vom von zu zum zur het van dr dr. st st. &"
  ).split(" "),
);
const isSmall = (word: string) => SMALL.has(word.toLowerCase().replace("’", "'"));
/** Whether the words name anything. */
const says = (words: readonly string[]) =>
  words.some((word) => !isSmall(word) && /[\p{L}\p{N}]/u.test(word));

const lineOf = (words: readonly string[]) =>
  words.reduce(
    (line, word) => (line === "" || line.endsWith("-") ? line + word : `${line} ${word}`),
    "",
  );
const fits = (words: readonly string[]) => lineOf(words).length <= MARK_LINE;

/** The words on one line, or on two that both fit, or null. `first`: where the second line best begins. */
function laidOut(words: readonly string[], first = 0): string[] | null {
  if (!says(words)) return null;
  if (fits(words)) return [lineOf(words)];
  const breaks = words
    .map((_, at) => at)
    .filter((at) => at > 0 && !isSmall(words[at - 1]!))
    .filter((at) => fits(words.slice(0, at)) && fits(words.slice(at)));
  const longest = (at: number) =>
    Math.max(lineOf(words.slice(0, at)).length, lineOf(words.slice(at)).length);
  const at = breaks.includes(first) ? first : breaks.sort((a, b) => longest(a) - longest(b))[0];
  return at === undefined ? null : [lineOf(words.slice(0, at)), lineOf(words.slice(at))];
}

/** As many of the words as go on two lines, from the first. */
function firstOf(words: readonly string[]): string[] {
  for (let end = words.length - 1; end > 0; end -= 1) {
    const some = words.slice(0, end);
    if (isSmall(some.at(-1)!)) continue;
    const lines = laidOut(some);
    if (lines) return lines;
  }
  const word = words.find((one) => !isSmall(one)) ?? "";
  return [word.replace(/-$/, "").slice(0, LONG_WORD)];
}

/** How wide the longest line is, in ordinary capitals, for the size of the letters: M and W are wider than the others. */
export const markWidth = (mark: string): number =>
  Math.max(1, ...mark.split("\n").map((l) => l.length + (l.match(/[MW]/g)?.length ?? 0) * 0.35));

/** "Domaine des Essais" → "DOMAINE\nDES ESSAIS". One line or two, with a line break between; "" for no name at all. */
export function labelMark(producer: string, wine: string): string {
  const wordsOf = (text: string) =>
    text
      .replace(/([\p{L}\p{N}])[-–](?=[\p{L}\p{N}])/gu, "$1- ")
      .split(/[\s,;–]+/)
      .filter(Boolean);
  const name = [producer, wine].map((text) => text.trim()).find((text) => says(wordsOf(text)));
  if (!name) return "";
  const whole = wordsOf(name);
  const house = wordsOf(name.replace(HOUSE_PREFIX, ""));
  const bare = house.slice(house.findIndex((word) => !isSmall(word)));
  const lines =
    laidOut(whole, whole.length - house.length) ??
    laidOut(house) ??
    laidOut(bare) ??
    firstOf(says(bare) ? bare : whole);
  return lines.join("\n").toUpperCase();
}
