import { normalizeText, type WineSummary } from "./cellar";
import { askedBecause, mayBeThisWine } from "./same-wine";
import {
  countryRead,
  isCatalogIdentity,
  MATCH,
  matchLabel,
  scoreWine,
  type LabelFacts,
  type LabelMatch,
  type ScanOutcome,
} from "./scan";

/**
 * WHICH WINE IS THIS? (Wine Intelligence WI-03.) One answer for every place that has facts about a wine — a label
 * the vision model read, text the phone read, something a person typed — and needs to know which CELLR wine that
 * is, if any. It takes the facts and a BOUNDED set of candidates the server looked up (the household's own wines,
 * the catalogue wines of that producer, the best search hits), and says: exactly this one, one of these, or none.
 *
 * It decides nothing new. The decision is `matchLabel`'s (through `matchLabelSafely`, Sprint 004C): a catalogue wine is "the one"
 * only on an exact identity (the producer, the name or a verified alias, no contradicting colour or country), the
 * household's own wine is never passed over, and a similar name is only ever offered. What this adds is the WHY for
 * each candidate, so a review screen can show what tells them apart instead of a bare guess — and two numbers that
 * are never mixed up: how sure the READING was (the facts' confidence) and how sure the MATCH is (`score`).
 *
 * It never changes a wine, never creates one, and never turns a candidate into an identity: a person confirms.
 */
export type ResolveStatus =
  /** Exactly one wine is this identity. Still shown to the person; never assumed. */
  | "exact_candidate"
  /** One or more wines it may be: the person chooses, or says "none of these". */
  | "ambiguous"
  /** Nothing among the candidates comes close: a new wine, typed or confirmed by the person. */
  | "not_found";

export const RESOLVE_REASONS = [
  /** The producer and the name (or a verified alias) are exactly this catalogue wine's. */
  "catalog_identity",
  /** It matched on a verified other name of the wine. */
  "alias",
  /** The household's own wine, by exactly this producer and name. */
  "own_identity",
  /** The household's own wine, close enough to be offered first. */
  "own_similar",
  /** The names are alike, not equal: a spelling, a longer form, or another wine. */
  "similar_name",
  /** Asked about: this very name, but the producer is written longer or shorter ("Conterno" / "Giacomo Conterno"). */
  "maker_written",
  /** Asked about: only one of the two names says how sweet or dry it is ("Special Cuvée" / "Special Cuvée Brut"). */
  "style_word",
  /** Another bottling of that name. No longer given: it is another wine. Kept for answers stored before. */
  "other_bottling",
  /** Only the producer fits. No longer given, and kept, likewise. */
  "producer_only",
  /** What was read contradicts this wine's colour. */
  "type_differs",
  /** What was read contradicts this wine's country. */
  "country_differs",
] as const;
export type ResolveReason = (typeof RESOLVE_REASONS)[number];

/** Offered as a question only (`mayBeThisWine`: "ask"): nothing may say that they have this wine, and no one tap takes it. */
export const isAsked = (reasons: readonly ResolveReason[]): boolean =>
  reasons.includes("maker_written") || reasons.includes("style_word");

export interface ResolveCandidate extends LabelMatch {
  /** Whose wine it is: the household's own, or the shared catalogue's. */
  kind: "household" | "canonical";
  /** This candidate is exactly the identity that was read (never true for a merely similar name). */
  exact: boolean;
  /** Why it is offered, most telling first. */
  reasons: ResolveReason[];
}

export interface ResolveOutcome {
  status: ResolveStatus;
  /** Best first; empty for `not_found`. At most `MATCH.most`. */
  candidates: ResolveCandidate[];
  /** The vintage as it was read. A match never changes it, and never invents one. */
  year: number | null;
  nonVintage: boolean;
}

/** Why a wine that passed the gate (`mayBeThisWine`: this producer, this name) is offered. */
function explain(
  facts: LabelFacts,
  wine: WineSummary,
): { exact: boolean; reasons: ResolveReason[] } {
  const reasons: ResolveReason[] = [];
  const producer = facts.producer ?? "";
  // a label that gives the wine no name of its own: called by its appellation, as the match and a new wine call it
  const name = facts.name ?? facts.appellation ?? facts.region ?? "";
  const sameProducer = producer !== "" && normalizeText(producer) === normalizeText(wine.producer);
  const sameName = name !== "" && normalizeText(name) === normalizeText(wine.name);
  const viaAlias =
    name !== "" &&
    !sameName &&
    (wine.aliases ?? []).some((a) => normalizeText(a) === normalizeText(name));
  // held to the country only where it was read and fits the names beside it (./scan)
  const country = countryRead(facts);
  const exact = wine.catalog
    ? isCatalogIdentity(facts, wine)
    : sameProducer &&
      sameName &&
      !(facts.type && facts.type !== wine.type) &&
      !(country && wine.countryCode && country !== wine.countryCode);

  const asked = askedBecause(facts, wine) ?? [];
  reasons.push(...asked);
  if (exact) reasons.push(wine.catalog ? "catalog_identity" : "own_identity");
  if (viaAlias) reasons.push("alias");
  if (facts.type && facts.type !== wine.type) reasons.push("type_differs");
  if (country && wine.countryCode && country !== wine.countryCode) reasons.push("country_differs");
  // the very name with another colour or country beside it: that is all there is to say
  if (!exact && asked.length === 0 && !(sameProducer && sameName && reasons.length > 0))
    reasons.push(!wine.catalog ? "own_similar" : "similar_name");
  return { exact, reasons };
}

/**
 * The scan's own three outcomes for a resolver status (the screens and the learning signals speak this language).
 */
export const scanOutcomeOf = (status: ResolveStatus): Exclude<ScanOutcome, "unread"> =>
  status === "exact_candidate" ? "found" : status === "ambiguous" ? "choose" : "new";

/** What was read that says this is NOT that wine, even when the names are close. */
const CONTRADICTIONS: ReadonlySet<ResolveReason> = new Set(["type_differs", "country_differs"]);

/**
 * `matchLabel`, with two rules more.
 * 1. Only a wine of the producer and the name that were read takes part at all (same-wine.ts, `mayBeThisWine`): by the
 *    score alone another producer's Barolo was suggested for a Barolo, as its name and country were almost enough. A
 *    "Reserva" label of the household's plain wine is another wine, too.
 * 2. The household's own wine is "found" only when nothing that was read contradicts it (review of Sprint 004C): the
 *    white of its red is offered as a choice, next to "none of these: a new wine". A catalogue wine was already "found"
 *    only on an exact identity.
 * 3. A wine there is something to ask about (`ask`: its producer is written longer or shorter) is never "found". It is a
 *    choice after those, and not when one was found already; only a household's own wine is not passed over for the
 *    catalogue's.
 */
export function matchLabelSafely(
  facts: LabelFacts,
  wines: readonly WineSummary[],
): ReturnType<typeof matchLabel> {
  const same: WineSummary[] = [];
  const asked: WineSummary[] = [];
  for (const wine of wines) {
    const may = mayBeThisWine(facts, wine);
    if (may !== null) (may === "same" ? same : asked).push(wine);
  }
  const result = settled(facts, same);
  const found = result.outcome === "found" ? result.matches[0]!.wine : null;
  const also = found ? (found.catalog ? asked.filter((w) => !w.catalog) : []) : asked;
  if (also.length === 0) return result;
  const questions = also
    // the score says how alike they are, and never enough for one certain answer
    .map((wine) => ({ wine, score: Math.min(scoreWine(facts, wine), MATCH.strong - 0.01) }))
    .sort(
      (a, b) =>
        Number(a.wine.catalog === true) - Number(b.wine.catalog === true) ||
        b.score - a.score ||
        a.wine.name.localeCompare(b.wine.name),
    );
  return {
    outcome: "choose",
    matches: [...result.matches, ...questions].slice(0, MATCH.most),
  };
}

function settled(facts: LabelFacts, wines: readonly WineSummary[]): ReturnType<typeof matchLabel> {
  const result = matchLabel(facts, wines);
  if (result.outcome !== "found") return result;
  const top = result.matches[0]!;
  if (top.wine.catalog) return result;
  return explain(facts, top.wine).reasons.some((r) => CONTRADICTIONS.has(r))
    ? { outcome: "choose", matches: result.matches }
    : result;
}

/**
 * Resolves the facts against the candidates. `candidates` may hold a wine more than once (it came from several
 * lookups): it is considered once. The order of `candidates` never changes the answer.
 */
export function resolveWine(facts: LabelFacts, candidates: readonly WineSummary[]): ResolveOutcome {
  const unique = [...new Map(candidates.map((w) => [w.id, w])).values()];
  const { outcome, matches } = matchLabelSafely(facts, unique);
  const status: ResolveStatus =
    outcome === "found" ? "exact_candidate" : outcome === "choose" ? "ambiguous" : "not_found";
  return {
    status,
    candidates: matches.map((m) => ({
      ...m,
      kind: m.wine.catalog ? "canonical" : "household",
      ...explain(facts, m.wine),
    })),
    year: facts.year,
    nonVintage: facts.nonVintage,
  };
}

/**
 * The words to search the catalogue with for these facts: the producer and the name as read (or whichever there is).
 * Null when nothing was read that could name a wine.
 */
export function resolverQuery(facts: Pick<LabelFacts, "producer" | "name">): string | null {
  const text = [facts.producer, facts.name].filter(Boolean).join(" ").trim();
  return text === "" ? null : text.slice(0, 200);
}
