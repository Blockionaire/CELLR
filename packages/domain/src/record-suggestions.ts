import { identityRelation, type IdentityRelation } from "./catalog-identity";
import type { CatalogSearchHit } from "./catalog-search";
import { makerRead, mayBeThisWine } from "./same-wine";
import { countryRead, type LabelFacts } from "./scan";

/**
 * A WINE NOBODY IN CELLR HAS ADDED YET (Sprint 004B). When a label is read and no CELLR wine fits (or several do),
 * an external source may know the wine. This ranks the source's records for what was read, so the review can offer
 * "this may be it" and pre-fill the new-wine form from a credited record.
 *
 * It never decides an identity. A record is never a CELLR wine: choosing one still creates the household's own wine,
 * which the person confirms. The resolver's candidates (CELLR wines, by `matchLabel`'s unchanged rules) always come
 * first and are never replaced by a record. Only records the server already offered to this person are ranked (the
 * people's search returns sources in the "public" scope only), so nothing here can widen what anyone sees.
 */

export const RECORD_SUGGESTIONS = {
  /** At most this many records are offered under the CELLR candidates. */
  most: 3,
} as const;

export const RECORD_REASONS = [
  /** Producer and name are equal to what was read (after case, accents and punctuation). Still only a suggestion. */
  "same_name",
  /** The same words apart from estate words, articles or order ("Château Margaux" / "Margaux"). */
  "name_variant",
  /** Alike letter for letter, not the same words: a misread or another wine. */
  "similar_name",
  /** Another bottling, and another name of that producer. No longer offered; kept for answers stored before. */
  "other_bottling",
  "producer_only",
  /** The source lists the year read off the label. */
  "vintage_listed",
  /** The source lists vintages, but not the one read. Not a contradiction: its list may be incomplete. */
  "vintage_not_listed",
] as const;
export type RecordReason = (typeof RECORD_REASONS)[number];

export interface RecordSuggestion {
  hit: CatalogSearchHit;
  relation: IdentityRelation;
  reasons: RecordReason[];
  /** True / false when a year was read and the source lists vintages; null when either is missing. */
  vintageListed: boolean | null;
}

/** Best first. Another wine, producer, colour or country is never offered. */
const ORDER = { same: 0, variant: 1, uncertain: 2 } as const;

const REASON: Record<keyof typeof ORDER, RecordReason> = {
  same: "same_name",
  variant: "name_variant",
  uncertain: "similar_name",
};

/**
 * The provider records among `hits` that may be the wine on this label, best first, at most `most`: only one of the
 * producer and the name that were read (same-wine.ts), and none whose colour or country contradicts what was read (a
 * red label never suggests a white wine). The search's order breaks ties.
 */
export function suggestRecordsForReading(
  facts: Pick<LabelFacts, "producer" | "name" | "type" | "countryCode" | "year"> &
    Partial<Pick<LabelFacts, "region" | "appellation" | "derived">>,
  hits: readonly CatalogSearchHit[],
  most: number = RECORD_SUGGESTIONS.most,
): RecordSuggestion[] {
  const producer = makerRead(facts);
  if (producer === null) return [];
  // a label that gives the wine no name of its own: called by its appellation, as a new wine is
  const name = facts.name ?? facts.appellation ?? facts.region ?? producer;
  const countryCode = countryRead({ region: null, appellation: null, ...facts });
  const out: Array<RecordSuggestion & { rank: number; at: number }> = [];
  hits.forEach((hit, at) => {
    if (hit.kind !== "record" || !hit.provider || !hit.recordId) return;
    if (facts.type && hit.type && facts.type !== hit.type) return;
    if (countryCode && hit.countryCode && countryCode !== hit.countryCode) return;
    // the producer and the name that were read, both: never another wine of this producer, nor another producer's
    // (nor one there is something to ask about: its details would stand in the form as this wine's)
    if (mayBeThisWine(facts, hit) !== "same") return;
    const found = identityRelation({ producer, name }, { producer: hit.producer, name: hit.name });
    // the gate forgives a little more than the relation does (a "Fratelli", the appellation in one of the names)
    const relation = found.relation in ORDER ? (found.relation as keyof typeof ORDER) : "uncertain";
    const rank = ORDER[relation];
    const reasons: RecordReason[] = [REASON[relation]];
    const listed = hit.vintages ?? [];
    const vintageListed =
      facts.year !== null && listed.length > 0 ? listed.includes(facts.year) : null;
    if (vintageListed === true) reasons.push("vintage_listed");
    if (vintageListed === false) reasons.push("vintage_not_listed");
    out.push({ hit, relation, reasons, vintageListed, rank, at });
  });
  return out
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.vintageListed === true) - Number(a.vintageListed === true) ||
        a.at - b.at,
    )
    .slice(0, Math.max(0, most))
    .map(({ hit, relation, reasons, vintageListed }) => ({
      hit,
      relation,
      reasons,
      vintageListed,
    }));
}
