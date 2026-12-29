import type { InsightOutput } from "./insights";
import { LOCALES, type Locale } from "./languages";

/**
 * WHICH LANGUAGE A STORED WINE PROFILE IS WRITTEN IN (docs/LANGUAGE.md). A household's profile does not say it (only the
 * shared ones are kept per language), so its own words do: the small words every sentence has. No AI, and right for old
 * profiles too, also when the model once answered in another language than it was asked for.
 *
 * Only words that are common in one language and are no word in any other here, nor in the French, Italian, Spanish or
 * German names a profile is full of ("de", "en", "is", "in", "die", "on" and "van" are not in it for that reason).
 */
const SMALL_WORDS: Record<Locale, readonly string[]> = {
  en: "the and with of this from its that are it by for has which often well when than drink now".split(
    " ",
  ),
  nl: "het een met dit uit zijn voor deze maar ook bij niet wordt heeft naar aan door vaak jaar goed nu".split(
    " ",
  ),
};

/** So few small words say nothing yet: a list of names has none, a sentence has several. */
const ENOUGH = 3;

/** The language of a text, or null when it does not say so clearly: then nothing is done about it. */
export function languageOfText(text: string): Locale | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const counts = LOCALES.map((locale) => {
    const small = new Set(SMALL_WORDS[locale]);
    return { locale, count: words.filter((word) => small.has(word)).length };
  }).sort((a, b) => b.count - a.count);
  const [first, second] = counts;
  if (!first || first.count < ENOUGH || first.count < 3 * (second?.count ?? 0)) return null;
  return first.locale;
}

/** Its sentences only: grapes, aromas and dishes are too short to tell by. */
export const languageOfProfile = (
  output: Pick<InsightOutput, "summary" | "style" | "tasting" | "aging">,
): Locale | null =>
  languageOfText([output.summary, output.style, output.tasting, output.aging].join("\n"));
