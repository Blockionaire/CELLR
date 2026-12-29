import "server-only";
import {
  DomainError,
  isUsableQuad,
  LABEL_TEXT_LIMITS,
  labelPhrases,
  matchLabelSafely,
  recognizeLabelText,
  normalizeExtraction,
  notAMaker,
  quadFromNumbers,
  confirmedFacts,
  recallScan,
  recognizeRecordText,
  type BottleArtRef,
  type RecordTextRecognition,
  scanOutcomeOf,
  type ImageSide,
  type LabelFacts,
  type RecordSuggestion,
  type ResolveOutcome,
  type ScanAnswerPath,
  type ScanResult,
  type TextRecognition,
  type WineSummary,
} from "@cellr/domain";
import type { AiErrorKind, AiUsage, LlmProvider } from "@/server/ai";
import { sentNothing } from "@/server/ai/consent";
import { labelTimeLeft, MIN_LABEL_MS } from "@/server/ai/label-deadline";
import {
  LABEL_EXTRACTION_SCHEMA,
  LABEL_EXTRACTION_SYSTEM,
  LABEL_EXTRACTION_USER,
  parseLabelExtraction,
} from "@/server/ai/prompts/label-extraction";
import type { ImageService, UploadInput } from "@/server/images/service";
import type { CacheResult, TextMeasure } from "@/server/images/types";
import type { ScanRepository } from "./repository";

/** One scan's reserved place in the hourly scan budget: `release()` gives it back when the reading failed. */
export interface ScanTicket {
  release: () => Promise<void>;
}

export interface ScanDeps {
  images: Pick<ImageService, "prepare" | "save">;
  /** What this household confirmed an identical photo to be (the recognition cache). */
  recall: ScanRepository["recall"];
  /**
   * The wines whose producer or name is printed on the label (Sprint S, database-first recognition). Missing =
   * the label text is not used and every photo is read by the model as before.
   */
  findByText?: ScanRepository["findByText"];
  /** Published 2D bottle pictures by wine (with verified catalogue inheritance). Missing or failing = none. */
  art?: (wineIds: string[]) => Promise<ReadonlyMap<string, BottleArtRef>>;
  /**
   * Notes what the model read on this photo, and what CELLR proposed from it, for catalogue learning (never fails
   * the scan). `proposal`: the catalogue wine proposed, or the AI's own reading when nothing matched; null when the
   * proposal was the household's own wine or several wines (nothing to learn about the catalogue).
   */
  noteRead?: (read: {
    imageId: string;
    householdId: string;
    producer: string;
    name: string;
    type: string | null;
    proposal: ScanProposal | null;
    /** Where the proposal came from (default: the vision model's reading). */
    source?: "vision" | "text";
  }) => Promise<void>;
  /**
   * Database-first from external records (the `scan_record_text` feature, which needs `scan_resolver`): when the
   * printed text names no CELLR wine, the records of sources shown to people whose producer and name are printed,
   * and the household's own wines to check them against (`recognizeRecordText`). Missing, failing or answering null
   * (its database step is not taken) = the photo is read by the model as before.
   */
  recordText?: {
    find: ScanRepository["findRecordsByText"];
    ownWines: (householdId: string) => Promise<WineSummary[]>;
  };
  /** The wines this household can choose from. */
  wines: () => Promise<WineSummary[]>;
  /**
   * The wine resolver (the `scan_resolver` feature): matches a reading against a bounded set of candidates the
   * server looks up, by the same identity rules. Missing, failing or answering null (its database steps are not
   * taken) = matched against `wines()` as before.
   */
  resolve?: (
    householdId: string,
    facts: LabelFacts,
  ) => Promise<(ResolveOutcome & { records?: readonly RecordSuggestion[] }) | null>;
  /** One wine the household can see, by id (for a remembered photo, instead of loading every wine). */
  wineById?: (wineId: string) => Promise<WineSummary | null>;
  householdId: () => Promise<string>;
  /** Null = no AI configured: the photo is kept and the person fills the wine in by hand. */
  llm: LlmProvider | null;
  /**
   * The scan budget (B9): reserves this scan's place (RATE_LIMITED when it is spent). A failed reading (refused, timed
   * out, nothing on the photo, our own error) gives it back with `release()`; a label read keeps it. What the AI
   * charged is recorded either way (`recordUsage`).
   */
  scanRoom: () => Promise<ScanTicket>;
  recordUsage: (entry: {
    householdId: string | null;
    task: string;
    status: "ok" | "error" | "timeout" | "invalid_output" | "rate_limited" | "budget_exhausted";
    usage: AiUsage;
  }) => Promise<void>;
  now?: () => Date;
}

const STATUS: Record<
  AiErrorKind,
  "error" | "timeout" | "invalid_output" | "rate_limited" | "budget_exhausted"
> = {
  unavailable: "error",
  refused: "error",
  timeout: "timeout",
  invalid: "invalid_output",
  rate_limited: "rate_limited",
  budget: "budget_exhausted",
  // only a refusal before the repair is recorded (the first attempt was sent); one that sent nothing is not
  consent: "error",
};

/**
 * Point the phone at a label: the photo is kept first (so nothing the person did is ever lost), then read by
 * a vision model, then checked and matched against the wines already in the household by plain code. An
 * identical photo this household already confirmed is answered from that confirmation, without the model. Every
 * way it can go wrong ends in the same place: the photo is kept and the person fills the wine in by hand.
 */
/** What the phone read on the label itself (local OCR), sent along with the photo. Never stored. */
export interface LabelText {
  /** The printed text, line by line; null or empty when the OCR read nothing. */
  text: string | null;
  /** How long the OCR took on the phone (as it reports it; only used for measuring). */
  ms: number | null;
}

const clampMs = (ms: number | null | undefined) =>
  typeof ms === "number" && Number.isFinite(ms)
    ? Math.max(0, Math.min(60_000, Math.round(ms)))
    : null;

export function createScanService(deps: ScanDeps) {
  const now = deps.now ?? (() => new Date());
  const clock = () => performance.now();

  /**
   * Database-first recognition: does the printed text name exactly one known catalogue wine? Anything that goes
   * wrong (no text, the lookup unavailable, the database) only means "not from the text", and the photo is read by
   * the model as before. Returns what to record about it (never the text), or null when it was not tried.
   */
  async function fromText(
    householdId: string,
    label: LabelText | null | undefined,
  ): Promise<{
    measure: TextMeasure | null;
    match: Extract<TextRecognition, { kind: "match" }> | null;
    record: Extract<RecordTextRecognition, { kind: "match" }> | null;
  }> {
    const nothing = { measure: null, match: null, record: null };
    if (!label || !deps.findByText) return nothing;
    const ocrMs = clampMs(label.ms);
    const text = (label.text ?? "").slice(0, LABEL_TEXT_LIMITS.chars);
    const phrases = labelPhrases(text);
    if (phrases.length === 0) return { ...nothing, measure: { result: "no_text", ocrMs } };
    const started = clock();
    try {
      // The record lookup (when switched on) runs beside the CELLR one: one round trip, not two. It failing only
      // means "no record", never "no text match".
      const [candidates, records] = await Promise.all([
        deps.findByText(householdId, phrases),
        deps.recordText
          ? deps.recordText.find(householdId, phrases).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (candidates === null) return nothing; // the database step is not taken yet
      const found = recognizeLabelText(text, candidates, now());
      if (found.kind === "match")
        return {
          measure: {
            result: "hit",
            wineId: found.wine.id,
            year: found.facts.year,
            ocrMs,
            lookupMs: clampMs(clock() - started),
          },
          match: found,
          record: null,
        };
      // No CELLR wine named: perhaps exactly one record of a source shown to people (by stricter rules).
      const record =
        deps.recordText && records && records.length > 0
          ? recognizeRecordText(
              text,
              records,
              { candidates, own: await deps.recordText.ownWines(householdId) },
              now(),
            )
          : null;
      const lookupMs = clampMs(clock() - started);
      return record?.kind === "match"
        ? {
            measure: {
              result: "record_hit",
              recordId: record.suggestion.hit.recordId,
              year: record.facts.year,
              ocrMs,
              lookupMs,
            },
            match: null,
            record,
          }
        : { measure: { result: "miss", ocrMs, lookupMs }, match: null, record: null };
    } catch {
      return nothing;
    }
  }

  /** The wines a remembered photo was confirmed as: looked up one by one when that is possible, else all wines. */
  const confirmedWines = async (confirmations: ReadonlyArray<{ wineId: string }>) => {
    if (!deps.wineById) return deps.wines();
    // a remembered photo counts only with exactly one confirmation: never more than a few lookups
    const ids = [...new Set(confirmations.map((c) => c.wineId))].slice(0, 3);
    const found = await Promise.all(ids.map((id) => deps.wineById!(id)));
    return found.filter((w): w is WineSummary => w !== null);
  };

  /**
   * Which wine the reading is: through the resolver when there is one (a bounded set of candidates), else against
   * every wine the household can see, as before. Either way the decision is `matchLabelSafely`'s (Sprint 004C).
   */
  const matchReading = async (
    householdId: string,
    facts: LabelFacts,
  ): Promise<Pick<ScanResult, "outcome" | "matches" | "resolution">> => {
    const resolved = deps.resolve ? await deps.resolve(householdId, facts).catch(() => null) : null;
    if (!resolved) return matchLabelSafely(facts, await deps.wines());
    return {
      outcome: scanOutcomeOf(resolved.status),
      matches: resolved.candidates.map(({ wine, score }) => ({ wine, score })),
      resolution: {
        status: resolved.status,
        reasons: Object.fromEntries(resolved.candidates.map((c) => [c.wine.id, c.reasons])),
        // a record is offered only where no CELLR wine is the identity (an exact candidate leaves nothing to suggest)
        ...(resolved.records && resolved.status !== "exact_candidate" && resolved.records.length > 0
          ? { records: resolved.records }
          : {}),
      },
    };
  };

  const artOf = async (wineId: string): Promise<BottleArtRef | null> => {
    if (!deps.art) return null;
    try {
      return (await deps.art([wineId])).get(wineId) ?? null;
    } catch {
      return null; // the drawn bottle, as before
    }
  };

  return {
    async scan(input: {
      photo: Uint8Array;
      thumb?: Uint8Array | null | undefined;
      blurColor?: string | null | undefined;
      side?: ImageSide;
      /** What the phone's own OCR read on the label (Sprint S); absent when it did not try. */
      labelText?: LabelText | null;
      /**
       * Told which step answers this photo, once: `text` or `cache` when no model is needed, `model` when the paid
       * call was made (also when it then failed: it was made). `refused` when the hourly scan limit, the platform
       * budget or a missing AI consent stopped it before any call was sent: nothing was read or paid, so a batch
       * gives the reading back.
       * Never told anything when no step answers for another reason (no AI configured, an unreadable photo). For a
       * batch's bookkeeping (server/scan-sessions).
       */
      onPath?: (path: ScanAnswerPath | "refused") => void;
      /** The milliseconds the AI may still take, from when the request came in (`labelTimeLeft`). Absent: from this call. */
      timeLeftMs?: () => number;
    }): Promise<ScanResult> {
      const timeLeftMs = input.timeLeftMs ?? labelTimeLeft();
      const upload: UploadInput = {
        side: input.side ?? "front",
        photo: input.photo,
        thumb: input.thumb,
        blurColor: input.blurColor,
      };
      const prepared = deps.images.prepare(upload);
      const householdId = await deps.householdId();

      // The recognition cache, before any budget is spent or model asked: this exact photo, confirmed before in
      // this household. Whatever goes wrong here (not set up yet, the database, disagreeing confirmations) only
      // means "not remembered", and the photo is read as before.
      let remembered: ReturnType<typeof recallScan> = null;
      let cacheResult: CacheResult | null = null;
      try {
        const confirmations = await deps.recall(householdId, prepared.fingerprint);
        if (confirmations) {
          remembered =
            confirmations.length > 0
              ? recallScan(confirmations, await confirmedWines(confirmations))
              : null;
          cacheResult = remembered ? "hit" : "miss";
        }
      } catch {
        remembered = null;
        cacheResult = null;
      }

      // Database-first: a new photo of a known catalogue wine, named exactly by its printed text, needs no model.
      // An identical confirmed photo needs no text; the phone read it anyway (it cannot know before the server
      // looked), so only how long that took is kept, to measure what reading first costs on cache hits.
      const text = remembered
        ? {
            measure: input.labelText ? { ocrMs: clampMs(input.labelText.ms) } : null,
            match: null,
            record: null,
          }
        : await fromText(householdId, input.labelText);

      const { image, photo } = await deps.images.save(prepared, cacheResult, text.measure);
      if (text.match) {
        input.onPath?.("text");
        const { wine, facts } = text.match;
        // The catalogue wine is proposed for learning like any other match (source: the label text); a household's
        // own wine (linked to it) proposes nothing to learn about the catalogue.
        if (deps.noteRead && wine.catalog)
          await deps
            .noteRead({
              imageId: image.id,
              householdId,
              producer: wine.producer,
              name: wine.name,
              type: wine.type,
              proposal: { kind: "catalog", wineId: wine.id, year: facts.year },
              source: "text",
            })
            .catch(() => {});
        return {
          image,
          outcome: "found",
          facts,
          matches: [{ wine, score: 1 }],
          reason: null,
          // No model looked at this photo, so there is no label outline to straighten it by.
          labelCorners: null,
          fromText: true,
          art: await artOf(wine.id),
        };
      }
      if (text.record) {
        // A record of a source shown to people, named exactly by the printed text, and nothing in CELLR: no model.
        // It is a suggestion for a NEW wine (never a candidate, never an identity): the review offers it under "a new
        // wine", the person uses its details or not, and adds the bottles. Nothing is noted for catalogue learning:
        // no model read this photo and no CELLR wine was proposed.
        input.onPath?.("text");
        return {
          image,
          outcome: "new",
          facts: text.record.facts,
          matches: [],
          reason: null,
          labelCorners: null,
          textRecord: true,
          resolution: { status: "not_found", reasons: {}, records: [text.record.suggestion] },
        };
      }
      if (remembered) {
        input.onPath?.("cache");
        return {
          image,
          outcome: "found",
          facts: confirmedFacts(remembered.wine, remembered.year),
          matches: [{ wine: remembered.wine, score: 1 }],
          reason: null,
          // Corners belong to one photo; this is a new upload, so none are carried over.
          labelCorners: null,
          remembered: true,
          art: await artOf(remembered.wine.id),
        };
      }
      const unread = (reason: NonNullable<ScanResult["reason"]>): ScanResult => ({
        image,
        outcome: "unread",
        facts: null,
        matches: [],
        reason,
        labelCorners: null,
      });

      if (!deps.llm) return unread("ai-off");
      // No consent to send label photos to the AI: nothing is sent and no allowance spent; the photo is kept and the
      // person fills the wine in (or agrees, and reads it again). The provider checks again before every attempt.
      // In a batch the reading is given back, as for the limit below: nothing was read or paid, so three refusals
      // do not use up the photo's three readings before the person agrees.
      if (deps.llm.mayUse && !(await deps.llm.mayUse("label_extraction"))) {
        input.onPath?.("refused");
        return unread("consent");
      }
      // Too late in the request for an answer (a very slow upload): nothing is asked, reserved or paid, and in a batch
      // the reading is given back.
      if (timeLeftMs() < MIN_LABEL_MS) {
        input.onPath?.("refused");
        return unread("ai-down");
      }
      let ticket: ScanTicket;
      try {
        ticket = await deps.scanRoom();
      } catch (error) {
        if (error instanceof DomainError && error.code === "RATE_LIMITED") {
          // Nothing read and nothing charged: in a batch this reading is given back (it is not one of the photo's 3).
          input.onPath?.("refused");
          return { ...unread("limit"), limit: error.limit };
        }
        throw error;
      }
      // From here the place is kept only when a label was read and matched; every other way out gives it back.
      let read = false;
      try {
        const sent = deps.llm.generateObject({
          task: "label_extraction",
          model: "vision",
          system: LABEL_EXTRACTION_SYSTEM,
          user: LABEL_EXTRACTION_USER,
          images: [{ mime: "image/jpeg", bytes: photo }],
          schemaName: "wine_label",
          jsonSchema: LABEL_EXTRACTION_SCHEMA,
          parse: parseLabelExtraction,
          maxOutputTokens: 800,
          timeoutMs: 40_000,
          timeLeftMs,
        });
        const result = await sent.catch((error: unknown) => {
          input.onPath?.("model"); // it was sent, whatever became of it
          throw error;
        });
        // A call the platform budget, the consent check or the clock stopped was never sent: nothing was paid or read,
        // so the reading is given back. Its usage is still recorded (at zero, which settles its hold), except for a
        // consent refusal that holds nothing.
        input.onPath?.(
          result.ok || (result.kind !== "budget" && !result.usage.notSent) ? "model" : "refused",
        );
        if (!sentNothing(result))
          await deps
            .recordUsage({
              householdId,
              task: "label_extraction",
              status: result.ok ? "ok" : STATUS[result.kind],
              usage: result.usage,
            })
            .catch(() => {});

        if (!result.ok)
          return {
            ...unread(
              result.kind === "budget"
                ? "budget"
                : result.kind === "consent"
                  ? "consent"
                  : "ai-down",
            ),
            ...(result.share ? { share: result.share } : {}),
          };
        const facts = normalizeExtraction(result.value, now());
        if (!facts) return unread("not-a-label");
        const { outcome, matches, resolution } = await matchReading(householdId, facts);
        // a grape or a kind of wine read as the producer teaches the catalogue nothing: no wine is made by "Riesling"
        const maker = notAMaker(facts.producer);
        if (deps.noteRead && facts.producer && facts.name && (maker === null || maker === "place"))
          await deps
            .noteRead({
              imageId: image.id,
              householdId,
              producer: facts.producer,
              name: facts.name,
              type: facts.type,
              proposal: proposalOf(outcome, matches, facts),
            })
            .catch(() => {});

        // The model's idea of where the label is only counts if it is a believable label in this very photo.
        const corners = quadFromNumbers(result.value.label_corners);
        const labelCorners =
          corners && image.width && image.height && isUsableQuad(corners, image.width, image.height)
            ? corners
            : null;
        read = true;
        return {
          image,
          outcome,
          facts,
          matches,
          reason: null,
          labelCorners,
          ...(resolution ? { resolution } : {}),
        };
      } finally {
        if (!read) await ticket.release();
      }
    },
  };
}

export type ScanService = ReturnType<typeof createScanService>;

/** What a scan proposed, for learning whether the catalogue (or the AI's reading) was right. */
export type ScanProposal =
  | { kind: "catalog"; wineId: string; year: number | null }
  | {
      kind: "ai";
      year: number | null;
      ai: {
        producer: string;
        name: string;
        type: string | null;
        country: string | null;
        region: string | null;
      };
    };

/**
 * A single catalogue wine found, or the AI's own reading when nothing matched. A household's own wine, or a choice
 * between several, proposes nothing to learn from.
 */
export function proposalOf(
  outcome: ScanResult["outcome"],
  matches: ScanResult["matches"],
  facts: NonNullable<ScanResult["facts"]>,
): ScanProposal | null {
  const top = matches[0];
  if (outcome === "found" && top?.wine.catalog)
    return { kind: "catalog", wineId: top.wine.id, year: facts.year };
  if (outcome === "new" && facts.producer && facts.name)
    return {
      kind: "ai",
      year: facts.year,
      ai: {
        producer: facts.producer,
        name: facts.name,
        type: facts.type,
        country: facts.countryCode,
        region: facts.region,
      },
    };
  return null;
}
