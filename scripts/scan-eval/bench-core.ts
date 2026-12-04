import {
  labelPhrases,
  normalizeText,
  recognizeLabelText,
  recognizeRecordText,
  type CatalogSearchHit,
  type LabelTextCandidate,
  type WineSummary,
} from "@cellr/domain";
import { matchName } from "./score";

/**
 * SCAN BENCHMARK, the pure part (C5 release-readiness). Everything that decides a route, scores an answer or adds up
 * a figure lives here, so it can be tested; `bench.ts` only reads photos, runs OCR and measures time.
 *
 * Two pipelines over the same label text:
 *   - `baseline`: what `main` does: the identical-photo cache is not modelled (every photo is new), the printed text
 *     is matched to a CELLR wine (Sprint S), anything else goes to the vision model;
 *   - `new`: the same, plus a record of a source shown to people (`scan_record_text`) before the model.
 * The vision model is never called here. A photo routed to it is counted as a fallback (and as a paid call in the
 * cost estimate); its latency comes from the owner's device run (`/admin/ai`) or `pnpm scan:eval`, not from this.
 */

export type Pipeline = "baseline" | "new";
export type Route = "text" | "record" | "vision";

/** What the benchmark matches label text against: a snapshot of what one household could see. */
export interface BenchCatalog {
  /** Canonical CELLR wines (`catalog: true`) and the household's own wines. */
  wines: WineSummary[];
  /** Records of sources shown to people (scope public). */
  records: CatalogSearchHit[];
}

const LIMIT = 40;

/**
 * `find_wines_by_label_text`, in memory: the canonical wines of a printed producer, and the household's own wines of a
 * printed producer or name. (Links between own and canonical wines are not modelled.) Same normalisation as the
 * database's (`normalizeText` = `private.normalize_text`).
 */
export function lookupWines(
  catalog: BenchCatalog,
  phrases: readonly string[],
): LabelTextCandidate[] {
  const ph = new Set(phrases);
  return catalog.wines
    .filter(
      (w) => ph.has(normalizeText(w.producer)) || (!w.catalog && ph.has(normalizeText(w.name))),
    )
    .slice(0, LIMIT)
    .map((wine) => ({ wine, linkedTo: null }));
}

/** `find_records_by_label_text`, in memory: producer AND name both printed, public sources only, at most 40. */
export function lookupRecords(
  catalog: BenchCatalog,
  phrases: readonly string[],
): CatalogSearchHit[] {
  const ph = new Set(phrases);
  return catalog.records
    .filter(
      (r) =>
        r.provider?.scope === "public" &&
        ph.has(normalizeText(r.producer)) &&
        ph.has(normalizeText(r.name)),
    )
    .slice(0, LIMIT);
}

export interface Proposal {
  producer: string;
  name: string;
  year: number | null;
  /** A CELLR wine (route text) or a source's record (route record). */
  id: string;
}

export interface Decision {
  route: Route;
  proposal: Proposal | null;
  /** Why the text did not answer (the domain's reason word), when it did not. */
  reason: string | null;
}

/** The route one label text takes through a pipeline, and what it proposes (null for the model: not run here). */
export function decide(
  text: string | null,
  catalog: BenchCatalog,
  pipeline: Pipeline,
  now: Date,
): Decision {
  if (!text) return { route: "vision", proposal: null, reason: "no-text" };
  const phrases = labelPhrases(text);
  if (phrases.length === 0) return { route: "vision", proposal: null, reason: "no-text" };
  const candidates = lookupWines(catalog, phrases);
  const found = recognizeLabelText(text, candidates, now);
  if (found.kind === "match")
    return {
      route: "text",
      proposal: {
        producer: found.wine.producer,
        name: found.wine.name,
        year: found.facts.year,
        id: found.wine.id,
      },
      reason: null,
    };
  if (pipeline === "baseline") return { route: "vision", proposal: null, reason: found.reason };
  const own = catalog.wines.filter((w) => !w.catalog);
  const record = recognizeRecordText(
    text,
    lookupRecords(catalog, phrases),
    { candidates, own },
    now,
  );
  if (record.kind === "match")
    return {
      route: "record",
      proposal: {
        producer: record.facts.producer ?? "",
        name: record.facts.name ?? "",
        year: record.facts.year,
        id: record.suggestion.hit.recordId ?? "",
      },
      reason: null,
    };
  return { route: "vision", proposal: null, reason: `${found.reason}/${record.reason}` };
}

/** What the person says the bottle is (the scan eval's `expected.json` fields that matter here). */
export interface Truth {
  producer?: string | null;
  wine?: string | null;
  vintage?: number | null;
}

export type Verdict = "right" | "wrong" | "unknown";

/**
 * Was a proposal made without the model the right wine? STRICT: the producer and the name must be the same name once
 * normalised (no shared-words leniency: "Crianza" is not "Crianza Reserva"). Unknown when the truth lacks them.
 */
export function judgeIdentity(p: Proposal, truth: Truth | undefined): Verdict {
  if (!truth?.producer || !truth.wine) return "unknown";
  const ok =
    matchName(truth.producer, p.producer, 1).how === "exact" &&
    matchName(truth.wine, p.name, 1).how === "exact";
  return ok ? "right" : "wrong";
}

/**
 * The vintage of a proposal: right (the printed year, or none for NV), unread (no year proposed for a dated bottle:
 * the person fills it in, which is allowed), or wrong (a year that is not the bottle's: never allowed).
 */
export function judgeVintage(
  p: Proposal,
  truth: Truth | undefined,
): "right" | "unread" | "wrong" | "unknown" {
  if (!truth || truth.vintage === undefined) return "unknown";
  if (p.year === null) return truth.vintage === null ? "right" : "unread";
  return p.year === truth.vintage ? "right" : "wrong";
}

export interface Stats {
  n: number;
  mean: number | null;
  p50: number | null;
  p90: number | null;
  p95: number | null;
}

/** Percentiles as Postgres's `percentile_cont` computes them (linear between the two nearest ranks). */
export function stats(values: readonly number[]): Stats {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const at = (q: number) => {
    if (v.length === 0) return null;
    const pos = (v.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return Math.round((v[lo]! + (v[hi]! - v[lo]!) * (pos - lo)) * 10) / 10;
  };
  return {
    n: v.length,
    mean: v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null,
    p50: at(0.5),
    p90: at(0.9),
    p95: at(0.95),
  };
}

/**
 * The cost of the vision calls a pipeline makes, per scan and per 1 000 scans: the routes that reach the model times
 * a per-call price. The price is an ESTIMATE given by the caller (from `apps/web/src/server/ai/pricing.ts`, or the
 * measured average on /admin/ai), never an invoice.
 */
export function costOf(routes: readonly Route[], perCallUsdMicro: number) {
  const calls = routes.filter((r) => r === "vision").length;
  const perScan = routes.length ? (calls * perCallUsdMicro) / routes.length : null;
  return {
    visionCalls: calls,
    perScanUsdMicro: perScan === null ? null : Math.round(perScan),
    per1000ScansUsd: perScan === null ? null : Math.round(perScan) / 1000,
  };
}

const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);

export interface PhotoRun {
  file: string;
  pipeline: Pipeline;
  decision: Decision;
  identity: Verdict | null;
  vintage: ReturnType<typeof judgeVintage> | null;
  ms: { prepare: number; ocr: number | null; lookup: number; decide: number };
  coldOcr: boolean;
}

/** The figures of one pipeline over a set of photos. */
export function summarize(runs: readonly PhotoRun[], perCallUsdMicro: number) {
  const routes = runs.map((r) => r.decision.route);
  const proposals = runs.filter((r) => r.decision.proposal);
  const count = (f: (r: PhotoRun) => boolean) => runs.filter(f).length;
  const timed = (k: keyof PhotoRun["ms"], f: (r: PhotoRun) => boolean = () => true) =>
    stats(runs.filter(f).map((r) => r.ms[k] ?? NaN));
  return {
    photos: runs.length,
    routes: {
      text: count((r) => r.decision.route === "text"),
      record: count((r) => r.decision.route === "record"),
      vision: count((r) => r.decision.route === "vision"),
    },
    ocrHitRatio: share(
      count((r) => r.decision.route !== "vision"),
      runs.length,
    ),
    recordMatchRatio: share(
      count((r) => r.decision.route === "record"),
      runs.length,
    ),
    aiFallbackRatio: share(
      count((r) => r.decision.route === "vision"),
      runs.length,
    ),
    identity: {
      right: proposals.filter((r) => r.identity === "right").length,
      wrong: proposals.filter((r) => r.identity === "wrong").length,
      unknown: proposals.filter((r) => r.identity === "unknown").length,
    },
    vintage: {
      right: proposals.filter((r) => r.vintage === "right").length,
      unread: proposals.filter((r) => r.vintage === "unread").length,
      wrong: proposals.filter((r) => r.vintage === "wrong").length,
    },
    ms: {
      prepare: timed("prepare"),
      ocrCold: timed("ocr", (r) => r.coldOcr),
      ocrWarm: timed("ocr", (r) => !r.coldOcr),
      lookup: timed("lookup"),
      decide: timed("decide"),
      // what this machine can measure of photo → proposal for the routes that need no model
      localNoModel: stats(
        runs
          .filter((r) => r.decision.route !== "vision")
          .map((r) => r.ms.prepare + (r.ms.ocr ?? 0) + r.ms.lookup + r.ms.decide),
      ),
    },
    cost: costOf(routes, perCallUsdMicro),
  };
}
