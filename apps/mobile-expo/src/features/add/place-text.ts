import { countryName, namesToChoose, placeSentence, type PlaceIssue } from "@cellr/domain";
import type { Translate } from "./copy";

/** What does not fit in a wine's country, region and appellation, in words (the web's sentences). */
export function placeIssueText(issue: PlaceIssue, locale: string, t: Translate): string {
  const names = placeNames(issue, locale);
  return t(`addBottle.placeCheck.${placeSentence(issue)}`, {
    name: issue.because,
    place: namesToChoose(names, locale),
    count: names.length,
  });
}

/** The countries or regions to choose from, by name. */
export const placeNames = (issue: PlaceIssue, locale: string) =>
  issue.options.map((o) => (issue.field === "countryCode" ? (countryName(o, locale) ?? o) : o));
