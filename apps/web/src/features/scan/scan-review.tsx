"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { limitMessage } from "@/lib/limit-message";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  askedBecause,
  checkListOf,
  countryName,
  creditOf,
  draftOrigins,
  ERROR_MESSAGES,
  existingWineOrigins,
  filledBy,
  fillRecord,
  formatVintage,
  placeLine,
  recordAfter,
  recordDifferences,
  RESOLVE_REASONS,
  sameYearFirst,
  suggestWine,
  takeFromRecord,
  typeHint,
  vintageOrigin,
  WINE_FIELDS,
  withoutRecord,
  shareWord,
  type CatalogSearchHit,
  type FieldOrigin,
  type FieldSource,
  NEW_WINE_FIELDS,
  type NewWineField,
  type WineField,
  type AddBottlesResult,
  type BottleArtRef,
  type ResolveReason,
  type ScanResult,
  type UsedRecord,
  type WineSummary,
} from "@cellr/domain";
import { WineConsentCard } from "@/features/ai-consent/wine";
import type { PreferredSpot } from "@/features/cellar/add-spot";
import { BottleDetails } from "@/features/cellar/bottle-details";
import { CheckList, useInCellar } from "@/features/cellar/check-list";
import { ChooseWine } from "@/features/cellar/choose-wine";
import { goOnFrom, goOnTo } from "@/features/cellar/go-on";
import { winesKey } from "@/features/cellar/hooks";
import { LabelImage } from "@/features/cellar/label-image";
import {
  checkWineFields,
  fieldsOf,
  fieldsOfDraft,
  WineFields,
  type WineFieldsValue,
} from "@/features/cellar/new-wine-form";
import { useHaveIt } from "@/features/cellar/have-it";
import { WineChoice } from "@/features/cellar/wine-stage";
import { useAddWish } from "@/features/wishlist/hooks";
import { track } from "@/lib/analytics";
import { api, errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { CheckIcon, SearchIcon } from "@/ui/icons";
import type { PickedPhoto } from "@/features/cellar/bottle-photo";
import { creditOfHit, RecordCredit } from "@/features/wine-search/record-credit";
import { ScanPhotoInvite, type InviteStep } from "./photo-invite";
import { RecordSuggestions } from "./record-suggestions";
import type { ScanMode } from "./modes";

/**
 * Which wine the bottles are of: one of the person's (or the catalogue's) wines, a new one from the fields, or not
 * chosen yet (several candidates and none picked: never guessed for them, two cuvées of a producer look alike).
 */
type Pick = { kind: "wine"; wine: WineSummary } | { kind: "new" } | null;

/** How the person settled the wine, for the scan's conversion (a word, never the wine). */
type Choice = "match" | "candidate" | "other_wine" | "new_wine";

/**
 * The review of a scan, on one screen (Sprint "Unified Scan"): the label photo, the wine we found (or the fields for
 * a new one), and everything about the bottles — vintage, how many, where, what they cost — with one button that adds
 * them. The wine can be corrected here without leaving the screen: another candidate, one of the person's own wines,
 * a record of an external source (a suggestion to check, never a fact), or a new wine; what is typed about the bottles
 * stays as it is meanwhile. A wine that exists is never edited from here (a household's own wine and a catalogue wine
 * are changed on their own pages, under their own rules): a different wine is a different choice.
 */
export function ScanReview({
  result,
  wines,
  catalogSearch,
  catalogRatings = false,
  currency,
  mode,
  inBatch,
  initialQuantity = 1,
  minQuantity = 1,
  onQuantityChange,
  addKey,
  preferredPlaceId,
  spot,
  onSpotChange,
  savedHref,
  savedLabel,
  labels,
  onDone,
  onWished,
  onAgain,
  batch,
  photoInvite,
  onInviteStep,
}: {
  result: ScanResult;
  wines: WineSummary[];
  catalogSearch: boolean;
  catalogRatings?: boolean | undefined;
  currency: string;
  mode: ScanMode;
  /** The photo is one of a batch (several bottles in a row). */
  inBatch: boolean;
  /** How many bottles to start with (a photo of a batch keeps its own number; a single scan starts at one). */
  initialQuantity?: number | undefined;
  /** The fewest bottles this add can be (a batch photo other photos were merged into). */
  minQuantity?: number | undefined;
  onQuantityChange?: ((quantity: number) => void) | undefined;
  /** The idempotency key of this add (a photo of a batch has its own): a repeated save adds nothing twice. */
  addKey?: string | undefined;
  preferredPlaceId: string | null | undefined;
  spot: PreferredSpot | null;
  onSpotChange: (spot: PreferredSpot | null) => void;
  /** Where to go when a save whose answer was lost turns out to have happened (sprint 7). */
  savedHref?: string | undefined;
  savedLabel?: string | undefined;
  /** The front label and the optional back label, under the wine. */
  labels?: ReactNode;
  /** The bottles are added; `photos`: the bottle photos kept for the 2D library (with the yes), to send now. */
  onDone: (result: AddBottlesResult, placeId: string | null, photos: File[]) => void;
  /** Saved to the wishlist instead: nothing was added. */
  onWished: (wine: WineSummary) => void;
  onAgain: () => void;
  /**
   * A photo of a batch: back to the batch, or leave this photo out (nothing is added). `index` of `total`: where
   * this photo is among the ones still to review; `more`: another one follows it, so adding goes straight on.
   * `note`: a line about this photo in its batch (the same wine as an earlier photo).
   */
  batch?:
    | {
        onBack: () => void;
        onSkip: () => void;
        n: number;
        left: number;
        more: boolean;
        note?: string | undefined;
      }
    | undefined;
  /** This scan flow has not answered the invitation to send bottle photos yet. */
  photoInvite: boolean;
  onInviteStep: (step: InviteStep, wine: "existing" | "new", photos: number) => void;
}) {
  const t = useTranslations("scan");
  const tAdd = useTranslations("addBottle");
  const tCheck = useTranslations("bottleCheck");
  const tWish = useTranslations("wishlist");
  const tTypes = useTranslations("wineTypes");
  const te = useTranslations();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const addWish = useAddWish();
  const { outcome, facts, matches } = result;
  const match = outcome === "found" ? (matches[0]?.wine ?? null) : null;
  const path = { remembered: result.remembered, fromText: result.fromText };
  // The match is filled in for the person only when the label does not contradict who it is (producer, name, kind):
  // a label that names another cuvée is never added to this wine by default. Otherwise it is offered, to tap.
  const reliable =
    !!match &&
    !(["producer", "name", "type"] as const).some(
      (f) => existingWineOrigins(match, facts, path)[f].conflict !== undefined,
    );
  const have = useHaveIt();
  const offered = sameYearFirst(
    outcome === "choose" ? matches.map((m) => m.wine) : match && !reliable ? [match] : [],
    have.years,
    facts?.nonVintage ? null : (facts?.year ?? undefined),
  );

  const [pick, setPick] = useState<Pick>(() =>
    reliable && match ? { kind: "wine", wine: match } : offered.length > 0 ? null : { kind: "new" },
  );
  const [choice, setChoice] = useState<Choice>(reliable ? "match" : "new_wine");
  // A wrong guess is corrected by finding the right wine among your own, not by typing it in again (a duplicate).
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState(facts?.producer ?? facts?.name ?? "");
  // No kind on the label, but a grape or an appellation that settles it: the new wine starts with that kind, marked as
  // a suggestion.
  const [hint] = useState(() =>
    facts ? typeHint({ ...facts, grapes: [...suggestWine(facts).grapes] }) : null,
  );
  const [read] = useState(() => {
    const wine = facts ? suggestWine(facts) : undefined;
    return fieldsOfDraft(wine && { ...wine, type: wine.type ?? hint?.type ?? null });
  });
  // The country or region that follows from an appellation on the label: worked out, and marked so.
  const [derived] = useState(() => (facts ? suggestWine(facts).derived : []));
  // The producer starts empty although a name was read: what that is instead is said at the field.
  const [producerDoubt] = useState(() => (facts ? suggestWine(facts).producerDoubt : null));
  // What the person has in the new-wine fields: kept while another wine is tried, so nothing typed is lost.
  const [fields, setFields] = useState<WineFieldsValue>(read);
  // What the fields were started from: a field still as started says so.
  const [start] = useState<{
    value: WineFieldsValue;
    from: "label" | "catalog" | "remembered" | "none";
  }>(() => ({
    value: read,
    // A remembered photo was not read again, and a wine named by the phone's text is the catalogue's.
    from:
      !facts || outcome === "unread"
        ? "none"
        : result.remembered
          ? "remembered"
          : result.fromText
            ? "catalog"
            : "label",
  }));
  // A record of an external source the person used (the domain's record-fill.ts): it fills in only what the label did
  // not say, and is compared with the rest. Named above the fields with its credit (ACTIVATION.md B4: wherever a record
  // is shown) and sent along (R-27 provenance) while something of it is in them.
  const [record, setRecord] = useState<{ hit: CatalogSearchHit; used: UsedRecord } | null>(null);
  const [wineError, setWineError] = useState<string | null>(null);
  // The vintage as typed below, shown with the wine at once (also for a new wine).
  const [year, setYear] = useState<number | null | undefined>(
    facts?.nonVintage ? null : (facts?.year ?? undefined),
  );
  const vintage = vintageOrigin(facts, path);
  const yearUnsure = vintage.source === "label" && vintage.check;
  /** The vintage for the check list: also one that is still to come, and whether a doubtful one is confirmed. */
  const [yearLook, setYearLook] = useState<{ typed: number | null | undefined; sure: boolean }>({
    typed: year,
    sure: !yearUnsure,
  });
  const onYear = useCallback((next: number | null | undefined, look: typeof yearLook) => {
    setYear(next);
    setYearLook(look);
  }, []);
  // a label that was hard to read: until the person says they looked
  const [labelSeen, setLabelSeen] = useState(false);
  // The new wine made (or being made) for these fields: an "Add" that then failed (a spot taken, no connection), or
  // "Add" and "Save to wishlist" tapped in one go, never create it a second time.
  const created = useRef<{ key: string; wine: Promise<WineSummary> } | null>(null);
  const wishing = useRef(false);
  // Bottle photos chosen on this review: on the device until the bottles are saved (their previews are local).
  const [kept, setKept] = useState<PickedPhoto[]>([]);
  const keptNow = useRef<PickedPhoto[]>([]);
  useEffect(() => {
    keptNow.current = kept;
  }, [kept]);
  useEffect(() => () => keptNow.current.forEach((p) => URL.revokeObjectURL(p.url)), []);
  const wineSection = useRef<HTMLElement>(null);
  // The invitation moves with the kind of wine (see below): "shown" is still reported once per review.
  const inviteSeen = useRef(false);

  const producers = [...new Set(wines.map((w) => w.producer))];
  const unsure = facts ? Object.values(facts.confidence).includes("low") : false;
  const yearText = year === undefined ? null : formatVintage(year);
  const provider = record?.hit.provider?.name ?? "";
  const filled = record ? creditOf(record.used) !== null : false;
  // also while it is only compared with: what it says is then shown at the fields
  const credit = record && creditOfHit(record.hit);
  // offered already, above the fields: the check list does not ask about them again
  const shown = useMemo(() => matches.map((m) => m.wine), [matches]);
  const { inCellar, near } = useInCellar(
    pick?.kind === "wine" ? pick.wine : pick?.kind === "new" ? fields : null,
    wines,
    shown,
  );
  const canSearch = wines.length > 0 || catalogSearch;

  /** Why the resolver offers this wine (WI-03), in words: what tells the candidates apart. */
  const whyOf = (wine: WineSummary): string | undefined => {
    // matched again on this device: the server's reasons are gone, but what there is to ask is always said
    const asked = askedOf(wine);
    const reasons = result.resolution?.reasons[wine.id] ?? (asked.length > 0 ? asked : null);
    if (!reasons) return undefined;
    return reasons
      .filter((r): r is ResolveReason => (RESOLVE_REASONS as readonly string[]).includes(r))
      .map((r) => t(`why.${r}`))
      .join(" · ");
  };
  /** Only a question, for what was read or for what is typed now: then it is not said that they have this wine. */
  const askedOf = (wine: WineSummary, by: Parameters<typeof askedBecause>[0] | null = facts) =>
    (by && askedBecause(by, wine)) ?? [];
  const haveOf = (wine: WineSummary) =>
    have.textOf(wine.id, year, askedOf(wine).length > 0 ? "asked" : "full");
  /** The same for a wine that the typed fields look like, with why it is asked. */
  const haveNear = (wine: WineSummary) => {
    const asked = askedOf(wine, fields);
    return [
      have.textOf(wine.id, year, asked.length > 0 ? "asked" : "full"),
      ...asked.map((r) => `${t(`why.${r}`)}.`),
    ]
      .filter(Boolean)
      .join(" ");
  };

  function choose(next: Pick, how: Choice) {
    setPick(next);
    setChoice(how);
    setWineError(null);
    setSearching(false);
  }

  /** The person changed the fields: what they changed is no longer the record's. */
  function edit(next: WineFieldsValue) {
    setRecord((was) => {
      const used = was && recordAfter(was.used, fields, next);
      return was && used ? { hit: was.hit, used } : null;
    });
    setFields(next);
    setWineError(null);
  }

  /** Uses a record for the new wine; one that was used before is taken out again first. */
  function takeRecord(hit: CatalogSearchHit) {
    const before = record ? withoutRecord(fields, record.used) : fields;
    const next = fillRecord(before, start.value, facts, hit);
    setFields(fieldsOf(next.fields));
    setRecord({ hit, used: next.record });
    choose({ kind: "new" }, "new_wine");
    goOnTo("[data-record-used]");
  }

  function goOnWithout() {
    if (!record) return;
    setFields(fieldsOf(withoutRecord(fields, record.used)));
    setRecord(null);
  }

  /** Not ready: say why beside the wine, and take the person there. */
  function notReady(message: string): null {
    setWineError(message);
    wineSection.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    wineSection.current?.focus({ preventScroll: true });
    return null;
  }

  /** The wine the bottles go to: the one chosen, or the new one (created once, on the first "Add"). */
  async function resolveWine(): Promise<WineSummary | null> {
    setWineError(null);
    if (searching && pick?.kind !== "wine") return notReady(t("review.pickFirst"));
    if (!pick) return notReady(t("review.pickFirst"));
    if (pick.kind === "wine") return pick.wine;
    const checked = checkWineFields(fields, record && creditOf(record.used), tAdd, te);
    if (!checked.ok) return notReady(checked.error);
    const key = JSON.stringify(checked.input);
    if (created.current?.key === key) return created.current.wine;
    // The server keeps one wine per identity: the same producer, name and kind already in the household is reused.
    const wine = api.post<WineSummary>("/wines", checked.input);
    created.current = { key, wine };
    try {
      await wine;
    } catch (e) {
      // not made: the next tap tries again
      if (created.current?.wine === wine) created.current = null;
      throw e;
    }
    // the list catches up in the background: the bottles do not wait for it
    void queryClient.invalidateQueries({ queryKey: winesKey });
    return wine;
  }

  const report = (action: "added" | "wished") =>
    track("scan_review_completed", {
      outcome,
      choice,
      action,
      mode: inBatch ? "batch" : mode,
      vintage: year === undefined ? "none" : year === null ? "nv" : "dated",
    });

  async function wish() {
    if (wishing.current) return;
    wishing.current = true;
    try {
      let wine: WineSummary | null;
      try {
        wine = await resolveWine();
      } catch (e) {
        // the new wine could not be made (no connection…): said beside the wine, nothing was listed
        notReady(errorMessage(e, (k) => te(k), ERROR_MESSAGES));
        return;
      }
      if (!wine) return;
      await addWish.mutateAsync({
        wineId: wine.id,
        year: year ?? null,
        note: null,
        maxPriceCents: null,
      });
      report("wished");
      onWished(wine);
    } catch {
      // The wishlist (or the new wine) has said what went wrong, for instance that it is on the list already.
    } finally {
      wishing.current = false;
    }
  }

  /** A quiet line per field of a new wine: where it comes from, and only when that says something. */
  const draftSources = (origins: Record<NewWineField, FieldOrigin>) => {
    const ofRecord: readonly NewWineField[] = filledBy(record?.used ?? null);
    return Object.fromEntries(
      NEW_WINE_FIELDS.map((f) => [
        f,
        <SourceTag
          key={f}
          field={f}
          source={ofRecord.includes(f) ? "record" : origins[f].source}
        />,
      ]),
    ) as Record<NewWineField, ReactNode>;
  };

  const status =
    outcome === "unread"
      ? {
          title: t("unreadTitle"),
          body:
            result.reason === "limit" && result.limit
              ? `${limitMessage(result.limit, te, locale)} ${t("unreadLimitHint")}`
              : t(`unread.${result.reason ?? "ai-down"}`, { share: shareWord(result.share) }),
        }
      : outcome === "found" && match && reliable
        ? {
            title: t("foundTitle"),
            body: t(
              result.remembered
                ? "rememberedBody"
                : result.fromText
                  ? facts?.year === null
                    ? "fromTextNoYearBody"
                    : "fromTextBody"
                  : "foundBody",
            ),
          }
        : outcome === "found" && match
          ? { title: t("review.checkTitle"), body: t("review.checkBody") }
          : outcome === "choose"
            ? { title: t("chooseTitle"), body: t("chooseBody") }
            : { title: t("newTitle"), body: t("newBody") };

  // The invitation to picture the bottle, right under what says which wine this is, so it is on the first screen and
  // seen before "Add": under the wine found (inside its card), and for a new wine under the heading, BEFORE the long
  // form of fields. It is never a step: "Add" stays in reach whatever is done with it.
  const invite = (
    <ScanPhotoInvite
      wine={pick?.kind === "wine" ? { id: pick.wine.id } : pick?.kind === "new" ? "new" : null}
      hasArt={!!(match && pick?.kind === "wine" && pick.wine.id === match.id && result.art)}
      open={photoInvite}
      variant={inBatch ? "compact" : "card"}
      kept={kept}
      onKeep={(photos) => {
        // previews no longer kept are let go
        kept.filter((p) => !photos.includes(p)).forEach((p) => URL.revokeObjectURL(p.url));
        setKept(photos);
      }}
      onStep={(step, photos) => {
        if (step === "shown") {
          if (inviteSeen.current) return;
          inviteSeen.current = true;
        }
        onInviteStep(step, pick?.kind === "wine" ? "existing" : "new", photos);
      }}
    />
  );

  return (
    <div
      className="flex flex-col gap-5"
      data-testid="scan-review"
      // A field that takes the focus (a tap just above the bar, "next" on the keyboard) is moved clear of the fixed
      // "Add" bar. A browser only scrolls a focused field into the screen, and under the bar counts as on it.
      onFocus={(e) => {
        const field = e.target as HTMLElement;
        if (!field.matches("input:not([type=file]), select, textarea")) return;
        const bar = e.currentTarget.querySelector<HTMLElement>('[data-testid="add-actions"]');
        if (!bar || getComputedStyle(bar).position !== "fixed") return;
        const over = field.getBoundingClientRect().bottom + 12 - bar.getBoundingClientRect().top;
        if (over > 0) window.scrollBy({ top: over });
      }}
    >
      {batch && (
        // Where this photo is in its batch, and the way back, before anything else.
        <div className="flex items-center justify-between gap-3" data-testid="batch-position">
          <button
            type="button"
            onClick={batch.onBack}
            className="-ml-2 flex min-h-11 items-center gap-1 rounded-full px-2 text-small font-medium text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink"
          >
            <ChevronLeft />
            {t("series.back")}
          </button>
          <p className="text-small text-ink-2 tnum" aria-live="polite">
            {t("bulk.position", { n: batch.n, left: batch.left })}
          </p>
        </div>
      )}
      {/* The photo, the verdict and the wine arrive one after another (each on its own: the bar fixed to the screen
          further down must never sit inside something that is being moved). From photo to photo of a batch this is
          what says "the next one". In a batch the photo is lower: the wine and "Confirm" share the first screen. */}
      <div className="reveal rounded-[28px] bg-hero p-3 shadow-raised">
        <LabelImage
          image={result.image}
          size="photo"
          alt={t("photoAlt")}
          className={cn(
            "w-full rounded-[16px] object-contain",
            batch ? "h-28 md:h-44" : "h-40 md:h-52",
          )}
        />
      </div>

      <div
        role={outcome === "unread" ? "status" : undefined}
        className="reveal flex items-start gap-3"
        style={{ ["--i" as string]: 1 }}
      >
        {outcome === "found" && match && reliable && (
          <span
            aria-hidden="true"
            className="mt-1 grid size-7 shrink-0 place-items-center rounded-full bg-accent text-accent-ink"
          >
            <CheckIcon size={16} />
          </span>
        )}
        <div>
          <h2 className="font-display text-headline">{status.title}</h2>
          <p className="mt-1 text-body text-ink-2">{status.body}</p>
          {/* Nothing was sent: the wine is filled in below, or the person allows the AI for the next photo. */}
          {outcome === "unread" && result.reason === "consent" && (
            <WineConsentCard refused className="mt-3" />
          )}
          {unsure && outcome !== "unread" && (
            <p className="mt-2 text-small text-ink">{t("hardToRead")}</p>
          )}
          {batch?.note && (
            <p className="mt-2 text-small text-ink" data-testid="batch-note">
              {batch.note}
            </p>
          )}
        </div>
      </div>

      {/* (also while searching for another wine: photos already kept must stay in sight and removable) */}
      {(pick?.kind !== "wine" || searching) && invite}

      <section
        ref={wineSection}
        tabIndex={-1}
        aria-labelledby="scan-review-wine"
        data-testid="scan-review-wine"
        className="reveal flex scroll-mt-24 flex-col gap-4 rounded-card bg-surface p-4 shadow-raised outline-none ring-1 ring-hairline"
        style={{ ["--i" as string]: 2 }}
      >
        <h3
          id="scan-review-wine"
          className="text-caption font-medium uppercase tracking-[0.14em] text-ink-2"
        >
          {t("review.wineTitle")}
        </h3>

        {searching ? (
          <div className="flex flex-col gap-4">
            <div>
              <p className="font-display text-title">{t("searchTitle")}</p>
              <p className="mt-1 text-small text-ink-2">{t("searchBody")}</p>
            </div>
            <ChooseWine
              wines={wines}
              query={query}
              onQuery={setQuery}
              selectedId={pick?.kind === "wine" ? pick.wine.id : undefined}
              onPick={(wine) => choose({ kind: "wine", wine }, "other_wine")}
              onNew={() => choose({ kind: "new" }, "new_wine")}
              catalog={catalogSearch ? { surface: "scan", onRecord: takeRecord } : undefined}
            />
            <Button variant="ghost" block onClick={() => setSearching(false)}>
              {t("review.closeSearch")}
            </Button>
          </div>
        ) : (
          <>
            {offered.length > 0 && (
              <ul className="flex flex-col gap-3" aria-label={status.title}>
                {offered.map((w) => (
                  <li key={w.id}>
                    <Candidate
                      wine={w}
                      year={have.isOther(w.id, year) ? null : yearText}
                      have={haveOf(w)}
                      selected={pick?.kind === "wine" && pick.wine.id === w.id}
                      onPick={() => choose({ kind: "wine", wine: w }, "candidate")}
                      why={whyOf(w)}
                      art={match && w.id === match.id ? result.art : undefined}
                    />
                  </li>
                ))}
              </ul>
            )}

            {pick?.kind === "wine" && !offered.some((w) => w.id === pick.wine.id) && (
              <Candidate
                wine={pick.wine}
                year={have.isOther(pick.wine.id, year) ? null : yearText}
                have={haveOf(pick.wine)}
                art={match && pick.wine.id === match.id ? result.art : undefined}
                why={whyOf(pick.wine)}
              />
            )}

            {pick?.kind === "wine" && invite}

            {pick?.kind === "wine" && (
              <WineSources origins={existingWineOrigins(pick.wine, facts, path)} />
            )}
            {pick?.kind !== "wine" && match && !reliable && (
              <WineSources origins={existingWineOrigins(match, facts, path)} conflictsOnly />
            )}

            {pick?.kind === "new" && (
              <div className="flex flex-col gap-5" data-testid="scan-review-new">
                {outcome !== "new" && outcome !== "unread" && (
                  <p className="font-display text-title">{t("newTitle")}</p>
                )}
                {record && (
                  <div
                    data-record-used
                    tabIndex={-1}
                    className="flex flex-col items-start gap-3 rounded-card bg-accent/10 px-4 py-3 outline-none ring-1 ring-accent-fg/30 focus-visible:ring-2 focus-visible:ring-accent-fg"
                  >
                    <p role="status" data-testid="new-wine-notice" className="text-small text-ink">
                      {filled
                        ? tAdd("recordNotice", { provider })
                        : tCheck("record.nothing", { provider })}
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={(e) => {
                        goOnFrom(e.currentTarget);
                        goOnWithout();
                      }}
                    >
                      {tCheck("record.without", { provider })}
                    </Button>
                  </div>
                )}
                {credit && <RecordCredit source={credit} />}
                {facts &&
                  facts.type === null &&
                  !filledBy(record?.used ?? null).includes("type") && (
                    <p className="text-small text-ink" data-testid="scan-type-note">
                      {hint
                        ? t(hint.from === "grape" ? "typeSuggested" : "typeSuggestedPlace", {
                            type: tTypes(hint.type),
                          })
                        : t("typeUnclear")}
                    </p>
                  )}
                <WineFields
                  value={fields}
                  onChange={edit}
                  producers={producers}
                  preview={false}
                  producerDoubt={producerDoubt}
                  record={
                    record && {
                      provider,
                      differs: recordDifferences(fields, record.hit),
                      onTake: (field) => {
                        const next = takeFromRecord(fields, record.used, field, record.hit);
                        setFields(fieldsOf(next.fields));
                        setRecord({ hit: record.hit, used: next.record });
                        setWineError(null);
                      },
                    }
                  }
                  sources={draftSources(
                    draftOrigins(
                      fields,
                      start.value,
                      start.from,
                      start.from === "label"
                        ? [...(hint ? (["type"] as const) : []), ...derived]
                        : [],
                    ),
                  )}
                />
              </div>
            )}

            {/* Sprint 004C: a wine nobody in CELLR has added yet may be known to a source shown to people. */}
            {!record && outcome !== "unread" && outcome !== "found" && (
              <RecordSuggestions
                level={3}
                records={result.resolution?.records}
                onUse={(s) => takeRecord(s.hit)}
                ratingsLink={catalogRatings}
              />
            )}

            {wineError && (
              <p role="alert" className="text-small text-danger" data-testid="scan-review-error">
                {wineError}
              </p>
            )}

            <div className="flex flex-col gap-2">
              {match && reliable && pick?.kind !== "wine" && (
                <Button
                  variant="secondary"
                  block
                  onClick={() => choose({ kind: "wine", wine: match }, "match")}
                >
                  {t("review.useMatch", { wine: `${match.producer} ${match.name}` })}
                </Button>
              )}
              {pick?.kind !== "new" && (
                <Button
                  variant={outcome === "choose" ? "secondary" : "ghost"}
                  block
                  onClick={() => choose({ kind: "new" }, "new_wine")}
                >
                  {outcome === "choose" ? t("noneOfThese") : t("notThisOne")}
                </Button>
              )}
              {canSearch && (
                <Button variant="ghost" block onClick={() => setSearching(true)}>
                  <SearchIcon size={18} />
                  {t("searchMine")}
                </Button>
              )}
            </div>
          </>
        )}
      </section>

      <BottleDetails
        wine={pick?.kind === "wine" ? pick.wine : null}
        currency={currency}
        preferredPlaceId={preferredPlaceId}
        spot={spot}
        onSpotChange={onSpotChange}
        savedHref={savedHref}
        savedLabel={savedLabel}
        initialQuantity={initialQuantity}
        minQuantity={minQuantity}
        // every scanned wine, also one of a batch, can be given its exact spot in a rack
        spotChoice
        onQuantityChange={onQuantityChange}
        stickySubmit
        idempotencyKey={addKey}
        // a wine of a batch gets its AI profile when it is asked for, not twenty at once
        autoProfile={!inBatch}
        submitLabel={
          batch ? () => t(batch.more ? "bulk.confirmNext" : "bulk.confirmLast") : undefined
        }
        initialYear={facts?.nonVintage ? null : (facts?.year ?? undefined)}
        imageId={result.image.id}
        labels={labels}
        autoFocusYear={false}
        yearSource={<VintageSource origin={vintage} />}
        yearUnsure={yearUnsure}
        checks={
          pick && !searching ? (
            <CheckList
              fields={pick.kind === "new" ? fields : null}
              lines={checkListOf({
                fields: pick.kind === "new" ? fields : null,
                label: outcome === "unread" ? "unread" : unsure && !labelSeen ? "hard" : "read",
                year: yearLook.typed,
                yearUnsure: !yearLook.sure,
                inCellar,
              })}
              near={near}
              have={haveNear}
              onPick={(wine) => {
                choose({ kind: "wine", wine }, "candidate");
                // to the wine that is chosen now, in place of the fields
                goOnTo('[data-testid="scan-review-wine"]');
              }}
              onSeen={() => setLabelSeen(true)}
            />
          ) : undefined
        }
        resolveWine={resolveWine}
        onYearChange={onYear}
        footer={
          <Button
            type="button"
            variant="ghost"
            size="lg"
            block
            loading={addWish.isPending}
            onClick={() => void wish()}
          >
            {tWish("saveFromScan")}
          </Button>
        }
        onDone={(added, placeId) => {
          report("added");
          onDone(
            added,
            placeId,
            kept.map((p) => p.file),
          );
        }}
      />

      {batch ? (
        <Button variant="ghost" size="lg" block onClick={batch.onSkip}>
          {t("series.skipPhoto")}
        </Button>
      ) : (
        <Button variant="ghost" size="lg" block onClick={onAgain}>
          {t("tryAnother")}
        </Button>
      )}
      {/* Room for the "Add" bar fixed above the tab bar on a phone: the last control is never under it. */}
      <div aria-hidden="true" className="h-28 lg:hidden" />
    </div>
  );
}

function Candidate({
  wine,
  year,
  have,
  selected = false,
  onPick,
  art,
  why,
}: {
  wine: WineSummary;
  /**
   * The vintage as it stands in the form below. Null: none given yet, or only other years of this wine are in the cellar:
   * beside the wine's name it would say that this very year is there.
   */
  year: string | null;
  /** The years of it in the cellar, in words. */
  have: string | null;
  selected?: boolean;
  onPick?: () => void;
  art?: BottleArtRef | null | undefined;
  /** Why this wine is offered (the resolver's reasons, in words). With it, or as a choice, the colour is shown too. */
  why?: string | undefined;
}) {
  const locale = useLocale();
  const tTypes = useTranslations("wineTypes");
  const detail = [
    year,
    // what tells two candidates apart: they have one name now, so often nothing else does (same-wine.ts)
    onPick || why !== undefined ? tTypes(wine.type) : null,
    placeLine(wine.region, wine.countryCode, locale),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      className="flex flex-col gap-1.5"
      data-testid="scan-candidate"
      data-wine={wine.id}
      data-selected={onPick ? String(selected) : undefined}
    >
      <WineChoice
        wine={wine}
        detail={detail}
        selected={selected}
        onPick={onPick}
        size={onPick ? "thumb" : "card"}
        art={art}
      />
      {have && (
        <p className="px-1 text-small text-ink" data-testid="scan-have">
          {have}
        </p>
      )}
      {why && (
        <p className="px-1 text-caption text-ink-2" data-testid="scan-why">
          {why}
        </p>
      )}
    </div>
  );
}

function ChevronLeft() {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m15 6-6 6 6 6" />
    </svg>
  );
}

/** Under a field of a new wine: where its value comes from. Nothing for what the person typed themselves. */
function SourceTag({ field, source }: { field: NewWineField; source: FieldSource }) {
  const t = useTranslations("scan.source");
  if (source === "typed") return null;
  return (
    <span data-testid="field-source" data-field={field} data-source={source}>
      {t(source)}
    </span>
  );
}

/**
 * Under the wine chosen: where each part of it comes from, grouped ("From the label: producer, name, kind · CELLR
 * database: region"), and what the label says that differs from it. Quiet, in the caption's size: the wine is the
 * point, this says how much of it the label confirmed.
 */
function WineSources({
  origins,
  conflictsOnly = false,
}: {
  origins: Record<WineField, FieldOrigin>;
  conflictsOnly?: boolean;
}) {
  const t = useTranslations("scan.source");
  const tf = useTranslations("scan.field");
  const tTypes = useTranslations("wineTypes");
  const locale = useLocale();
  const groups = new Map<FieldSource, WineField[]>();
  for (const f of WINE_FIELDS) {
    const { source } = origins[f];
    groups.set(source, [...(groups.get(source) ?? []), f]);
  }
  const said = (f: WineField, value: string) =>
    f === "type"
      ? tTypes(value as WineSummary["type"])
      : f === "countryCode"
        ? (countryName(value, locale) ?? value)
        : value;
  const conflicts = WINE_FIELDS.filter((f) => origins[f].conflict !== undefined);
  return (
    <div className="flex flex-col gap-1.5 px-1" data-testid="wine-sources">
      {!conflictsOnly && (
        <p className="text-caption text-ink-3">
          {[...groups.entries()].map(([source, fields], i) => (
            <span
              key={source}
              data-testid="wine-source"
              data-source={source}
              data-fields={fields.join(" ")}
            >
              {i > 0 && " · "}
              {t("group", {
                source: t(source),
                fields: fields.map((f) => tf(f)).join(", "),
              })}
            </span>
          ))}
        </p>
      )}
      {conflicts.map((f) => (
        <p key={f} className="text-small text-ink" data-testid="wine-conflict" data-field={f}>
          {t("conflict", { field: tf(f), value: said(f, origins[f].conflict!) })}
        </p>
      ))}
    </div>
  );
}

/** Under the vintage: where the year it starts with comes from (never from the vintages a wine has). */
function VintageSource({
  origin,
}: {
  origin: { source: "label" | "remembered" | "unknown"; check: boolean };
}) {
  const t = useTranslations("scan.vintageSource");
  return (
    <span data-testid="vintage-source" data-source={origin.source}>
      {t(origin.source === "label" && origin.check ? "labelCheck" : origin.source)}
    </span>
  );
}
