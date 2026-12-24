/**
 * Finds known phrases ("saint emilion") as whole words in a plain text (`normalizeText`): the places of those that are
 * there, in the order they were given. The words of the text are looked up, not every phrase searched for: a cellar of
 * thousands of wines is read on a phone.
 */
export function phraseFinder(phrases: readonly string[]): (plain: string) => number[] {
  const byFirstWord = new Map<string, Array<{ at: number; inText: string }>>();
  phrases.forEach((phrase, at) => {
    const first = phrase.split(" ")[0]!;
    const entry = { at, inText: ` ${phrase} ` };
    const same = byFirstWord.get(first);
    if (same) same.push(entry);
    else byFirstWord.set(first, [entry]);
  });
  return (plain) => {
    const text = ` ${plain} `;
    const found = new Set<number>();
    for (const word of plain.split(" "))
      for (const { at, inText } of byFirstWord.get(word) ?? [])
        if (text.includes(inText)) found.add(at);
    return [...found].sort((a, b) => a - b);
  };
}
