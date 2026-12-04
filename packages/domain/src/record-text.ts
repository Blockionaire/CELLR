import { type WineSummary } from "./cellar";
import type { CatalogSearchHit } from "./catalog-search";
import {
  LABEL_TEXT_LIMITS,
  labelLines,
  textContradiction,
  textNamesExactly,
  vintageFromLabel,
  type LabelTextCandidate,
} from "./label-text";
import { suggestRecordsForReading, type RecordSuggestion } from "./record-suggestions";
import { MATCH, scoreWine, type LabelFacts } from "./scan";

/**
 * DATABASE-FIRST RECOGNITION FROM AN EXTERNAL RECORD (feature `scan_record_text`, needs `scan_resolver`). Sprint S
 * recognises a label from its printed text only when it names a canonical CELLR wine. A wine nobody in CELLR has yet
 * may still be a record of a source that is shown to people (public scope, verified rights). When the printed text
 * names exactly one such record, and nothing in CELLR, the scan can propose that record without asking the paid
 * vision model.
 *
 * The bar is deliberately higher than for a CELLR wine, because a record is never an identity:
 *   - the record's producer AND its own name are printed (the name on a line of its own, saying more than the
 *     producer: the same test as a catalogue wine without aliases);
 *   - exactly one record qualifies (two colours, two countries, two sources, a wine and its reserve: the model reads);
 *   - no CELLR wine of a printed producer or name exists at all (`cellar.candidates` empty): any CELLR wine near it,
 *     a near twin included, is left to the model and the resolver, which offer CELLR wines first;
 *   - none of the household's own wines is even similar (`MATCH.maybe`, compared on producer and name only);
 *   - nothing else on the label contradicts it (a colour word, a country, a qualifier such as "Reserva");
 *   - the vintage is the one year printed on the label, or unknown; never taken from the record's list of vintages.
 *
 * What it returns is a SUGGESTION: the outcome is "a new wine", with this record offered to fill it in from. The
 * person confirms twice (uses the record's details, then adds the bottles), and the wine that is made is the
 * household's own, with the record kept as its origin (R-27). Nothing here becomes canonical.
 */
export type RecordTextMissReason =
  | "no-text"
  | "too-many"
  | "cellar-wine"
  | "no-match"
  | "ambiguous"
  | "incomplete"
  | "contradiction"
  | "qualifier"
  | "own-wine";

export type RecordTextRecognition =
  | {
      kind: "match";
      /** The one record, ranked as the resolver ranks suggestions (always relation `same`). */
      suggestion: RecordSuggestion;
      /**
       * What the review starts from: the producer and name printed on the label (spelled as the record spells them),
       * and the year printed on the label, if exactly one is. Colour, country and region are NOT claimed as read:
       * they come from the record only when the person chooses to use its details.
       */
      facts: LabelFacts;
    }
  | { kind: "none"; reason: RecordTextMissReason };

/** A record in the shape the label-text rules take (an id is all they need beyond the identity). */
const asWine = (hit: CatalogSearchHit): WineSummary => ({
  id: hit.recordId ?? "",
  producer: hit.producer,
  name: hit.name,
  // only read by `textContradiction`, which is reached with a known type
  type: hit.type ?? "red",
  countryCode: hit.countryCode,
  region: hit.region,
});

/**
 * Decides, from the label text, the records the database found for it (producer and name both printed) and what
 * CELLR already holds for it, whether the label names exactly one record. `cellar.candidates` must be the CELLR wines
 * found for the same text (`find_wines_by_label_text`); `cellar.own` the household's own wines.
 */
export function recognizeRecordText(
  text: string,
  records: readonly CatalogSearchHit[],
  cellar: { candidates: readonly LabelTextCandidate[]; own: readonly WineSummary[] },
  now: Date = new Date(),
): RecordTextRecognition {
  const none = (reason: RecordTextMissReason): RecordTextRecognition => ({ kind: "none", reason });
  const lines = labelLines(text);
  if (lines.length === 0) return none("no-text");
  if (records.length >= LABEL_TEXT_LIMITS.candidates) return none("too-many");
  // A CELLR wine of a printed producer or name: CELLR's own wines come first, through the model and the resolver.
  if (cellar.candidates.length > 0) return none("cellar-wine");

  // only records with an id and a provider are considered; which sources are shown to people is decided by the
  // database function (`find_records_by_label_text`), whose rows all come from public, rights-verified sources
  const shown = records.filter(
    (r) => r.kind === "record" && r.recordId && r.provider && r.provider.scope === "public",
  );
  const exact = shown.filter((r) => textNamesExactly(lines, asWine(r), true));
  if (exact.length === 0) return none("no-match");
  if (exact.length > 1) return none("ambiguous");
  const record = exact[0]!;
  // a record whose colour the source does not say cannot be checked against the label: the model reads
  if (record.type === null) return none("incomplete");

  const wine = asWine(record);
  const why = textContradiction(lines, wine, record.countryCode);
  if (why) return none(why);

  const year = vintageFromLabel(lines, wine, now);
  const facts: LabelFacts = {
    producer: record.producer,
    name: record.name,
    year,
    // never assumed: no year read means "not known", not "non-vintage"
    nonVintage: false,
    type: null,
    countryCode: null,
    region: null,
    appellation: null,
    grapes: [],
    abv: null,
    volumeMl: null,
    confidence: { producer: "high", name: "high", year: year === null ? "low" : "medium" },
  };
  // the household's own wines, compared on what was printed only (no colour or country to push a rival away)
  if (cellar.own.some((w) => !w.catalog && scoreWine(facts, w) >= MATCH.maybe))
    return none("own-wine");

  const [suggestion] = suggestRecordsForReading(
    { producer: record.producer, name: record.name, type: record.type, countryCode: null, year },
    [record],
    1,
  );
  if (!suggestion || suggestion.relation !== "same") return none("no-match");
  return { kind: "match", suggestion, facts };
}
