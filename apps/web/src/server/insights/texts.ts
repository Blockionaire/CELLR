import "server-only";
import {
  InsightOutputSchema,
  languageOfProfile,
  type InsightOutput,
  type ProfileLanguage,
  type VintageDetail,
  type VintageInsightView,
} from "@cellr/domain";

/**
 * A household's own profile of a vintage in other languages than the one it keeps in `vintage_insights` (0101,
 * public.vintage_profile_texts; docs/LANGUAGE.md).
 */
export interface ProfileText {
  /** The language it was written in; "und-1", "und-2": kept in a merge of two wines, which did not say. */
  language: string;
  output: InsightOutput;
  model: string;
  generatedAt: string;
}

export const PROFILE_TEXT_COLUMNS = "language, output, model, generated_at";

/** As stored, checked again on the way out; one that is no profile (any more) is left out. */
export function toProfileTexts(
  rows: ReadonlyArray<{
    language: string;
    output: unknown;
    model: string | null;
    generated_at: string;
  }>,
): ProfileText[] {
  return rows.flatMap((r) => {
    const parsed = InsightOutputSchema.safeParse(r.output);
    return parsed.success
      ? [
          {
            language: r.language,
            output: parsed.data,
            model: r.model ?? "",
            generatedAt: r.generated_at,
          },
        ]
      : [];
  });
}

/**
 * By its words, and by its label when they are not clear. So a text that a merge kept without a language has one, and one
 * the model wrote in another language than it was asked for is not taken for that one (it can then be written again).
 */
export const languageOf = ({ language, output }: ProfileText): string | null =>
  languageOfProfile(output) ?? (language.startsWith("und-") ? null : language);

/**
 * The one in this language. When there are more, the one that is stored as such goes before one a merge brought along, which
 * only its words say it of: a merge keeps what the household had about the wine that stays. Between equals, the newest.
 */
export const textIn = (
  texts: readonly ProfileText[],
  language: ProfileLanguage,
): ProfileText | null => {
  const said = (t: ProfileText) => Number(t.language === language);
  return (
    texts
      .filter((t) => languageOf(t) === language)
      .sort(
        (a, b) => said(b) - said(a) || Date.parse(b.generatedAt) - Date.parse(a.generatedAt),
      )[0] ?? null
  );
};

/** The page with this text instead of the stored one. What the wine is worth is not a matter of language: it stays. */
export const withText = (
  view: VintageInsightView,
  text: Pick<ProfileText, "output" | "model" | "generatedAt">,
  language: ProfileLanguage,
  detail: VintageDetail,
): VintageInsightView => ({
  ...view,
  insight: {
    output: {
      ...text.output,
      grapes: detail.wine.grapes?.length ? detail.wine.grapes : text.output.grapes,
      value: view.insight?.output.value ?? null,
    },
    model: text.model,
    generatedAt: text.generatedAt,
    language,
    rewriteIn: null,
  },
});
