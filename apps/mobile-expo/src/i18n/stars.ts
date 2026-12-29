import { starsOf } from "@cellr/domain";
import { useTranslations } from "use-intl";

/** Any translator that reaches the whole catalogue, as the screens' copy helpers take it. */
type Translate = (key: string, values?: Record<string, string | number>) => string;

/**
 * THE ONE WAY THE APP WRITES A NUMBER OF STARS: always one decimal, with the language's own decimal sign ("4.0",
 * "4.2"; in Dutch "4,0", "4,2"), in sheets, rows and what VoiceOver reads alike. The sign is a word of the catalogue
 * (mobile.cellar.decimalSign), so the copy helpers that only get a translator write it right in both languages.
 */
export function starsNumber(t: Translate, stars: number): string {
  return (Math.round(stars * 10) / 10).toFixed(1).replace(".", t("mobile.cellar.decimalSign"));
}

/** A score of 1..10 (stars × 2) as its stars. */
export const scoreNumber = (t: Translate, score: number): string => starsNumber(t, starsOf(score));

/** A half-star band of the distribution: "4.0–4.4", "4.5–4.9", and "5.0" on its own (the domain's starBand). */
export function bandNumber(t: Translate, index: number): string {
  const from = (index + 1) / 2;
  return index === 9 ? starsNumber(t, 5) : `${starsNumber(t, from)}–${starsNumber(t, from + 0.4)}`;
}

/** The same for a screen: `stars(4.2)` and `score(8.4)` in the person's language. */
export function useStarsNumber() {
  const t = useTranslations() as unknown as Translate;
  return {
    stars: (stars: number) => starsNumber(t, stars),
    score: (score: number) => scoreNumber(t, score),
  };
}

/** A line with "4.5★" as VoiceOver should read it: "4.5 stars". */
export const starsAloud = (t: Translate, line: string): string =>
  line.replace(/\s*★/g, ` ${t("mobile.mine.taste.starsWord")}`);
