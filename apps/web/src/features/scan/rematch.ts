import {
  MATCH,
  matchLabelSafely,
  scoreWine,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";

/**
 * A photo read a while ago, matched again against the wines as they are now (`list`: the household's wines from the
 * cache). A wine added from an earlier photo of the same batch is then found, instead of being offered as a new wine
 * a second time. The decision is `matchLabelSafely`'s, the same rule the server applies (Sprint 004C): a near twin of
 * the household's own wine (a reserve, another colour or country) is offered as a choice, never "found".
 */
export function rematchScan(
  result: ScanResult,
  list: readonly WineSummary[] | undefined,
): ScanResult {
  // A remembered photo already names the wine this household confirmed for it; a label-text match names the
  // catalogue wine (or the household's own wine linked to it) the server checked against the household's wines.
  if (!result.facts || result.outcome === "unread" || result.remembered || result.fromText || !list)
    return result;
  // The resolver's answer (WI-03) came from a bounded lookup on the server. It is matched again only against its own
  // candidates plus the household's own wines as they are now (a wine added from an earlier photo of this batch),
  // never against the whole catalogue; and only when that changes something is its "why" let go.
  if (result.resolution) {
    // A proposal from a source's record (`textRecord`) reads no colour or country of its own (the record's are not
    // claimed as read). Matched as it is, the household's white of the same producer and name would be "found" for a
    // red record. So the comparison, and only the comparison, takes the offered record's colour and country where the
    // reading has none: a near twin then stays a choice. What was read is not changed.
    const offered = result.textRecord ? result.resolution.records?.[0]?.hit : undefined;
    const facts = offered
      ? {
          ...result.facts,
          type: result.facts.type ?? offered.type,
          countryCode: result.facts.countryCode ?? offered.countryCode,
        }
      : result.facts;
    const own = list.filter((w) => !w.catalog);
    const known = new Set(result.matches.map((m) => m.wine.id));
    if (own.every((w) => known.has(w.id) || scoreWine(facts, w) < MATCH.maybe)) return result;
    const again = matchLabelSafely(facts, [
      ...result.matches.map((m) => m.wine),
      ...own.filter((w) => !known.has(w.id)),
    ]);
    // Matched again here: the server's status and reasons no longer describe this answer, so they are let go. A
    // source's records stay offered while no wine is found (they were never candidates, so nothing changed them).
    const { resolution: stale, ...rest } = result;
    const records = again.outcome !== "found" ? stale.records : undefined;
    return {
      ...rest,
      ...again,
      ...(records && records.length > 0
        ? {
            resolution: {
              status: again.outcome === "choose" ? "ambiguous" : "not_found",
              reasons: {},
              records,
            },
          }
        : {}),
    };
  }
  return { ...result, ...matchLabelSafely(result.facts, list) };
}
