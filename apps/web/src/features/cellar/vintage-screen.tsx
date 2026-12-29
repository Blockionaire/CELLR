"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { SourcesSection, useWineSources } from "@/features/sources/sources-section";
import { RatingsPanel } from "@/features/wine-ratings/ratings-panel";
import { useState, ViewTransition, type ReactNode } from "react";
import { uncountedLine } from "@/lib/uncounted";
import {
  currentValueCents,
  currentValueCurrency,
  formatMoney,
  formatVintage,
  historyEvents,
  groupBottlesByPlace,
  placeLine,
  summarizePlaces,
  whereSummary,
  wineSourcesView,
  type WhereSummary,
  summarizeScores,
  type BottleExtrasView,
  type BottleView,
  type ImageRef,
  type TastingView,
  type VintageDetail,
  type WineSummary,
  valueSizeUnsure,
  worthAgainstPaid,
} from "@cellr/domain";
import { BulkBar } from "./bulk-bottles";
import { BottleExtrasSheet } from "@/features/insights/bottle-extras-sheet";
import { ReportButton } from "@/features/report/report-button";
import { RecommendButton } from "@/features/friends/recommend-sheet";
import { useExtras, useInsight } from "@/features/insights/hooks";
import { BottleGlyph } from "@/ui/bottle-glyph";
import { Stars } from "@/ui/stars";
import { Button, buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { ChevronRightIcon, PlusIcon, StarIcon } from "@/ui/icons";
import { BarButton, BarIcon, MoveIcon } from "./action-bar";
import { BottleSpot, useBottlePrice, useDay, useMoney } from "./bottle-bits";
import { WhereSheet } from "./where-sheet";
import { DrinkSheet } from "./drink-sheet";
import { ValueSheet } from "./value-sheet";
import { BottlePortrait, nameSize } from "./bottle-portrait";
import { DrinkChart, PhasePill } from "./drink-chart";
import { EditSheet } from "./edit-sheet";
import { FavoriteButton } from "./favorite-button";
import { LabelImage } from "./label-image";
import { LabelPhotoActions } from "./label-photo-actions";
import { useVintage } from "./hooks";
import { MoveBottleSheet } from "./move-bottle-sheet";
import { MergeWineSheet } from "./merge-wine-sheet";
import { NewPlaceSheet } from "./new-place-sheet";
import { OpenBottleSheet } from "./open-bottle-sheet";
import { RateSheet } from "./rate-sheet";
import { TastingItem } from "./tasting-bits";
import { BottlePhotoContribution } from "./bottle-photo";
import { Facts, Section } from "./vintage-bits";
import { AboutSection, PairsSection, TasteSection, WorthSection } from "./wine-insight";
import { shapeFor } from "./wine-visuals";
import { pictureTransition } from "./wine-picture";

type SheetName = "open" | "move" | "edit" | "place" | "merge" | null;

/** A tile in "at a glance" that opens its own screen: the same look as "Where is it?", a little press to it. */
const TILE_BUTTON =
  "-mx-2 -my-1 inline-flex min-h-11 max-w-[calc(100%+1rem)] flex-col items-center justify-center rounded-control px-2 py-1 transition-[background-color,transform] duration-150 hover:bg-raised active:scale-[0.97] active:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg motion-reduce:transition-none";
const TILE_VALUE =
  "max-w-full truncate underline decoration-hairline decoration-2 underline-offset-[6px]";

/**
 * What "where is it?" opens on when the page was asked to open it (`?where=1`): the places as the page knows them,
 * or null (the sheet stays shut) when it was not asked or no bottle of this vintage has a place to show.
 */
export function initialWhereAt(
  asked: boolean,
  bottles: Parameters<typeof whereSummary>[0],
): WhereSummary | null {
  if (!asked) return null;
  const located = whereSummary(bottles);
  return located.spots.length > 0 ? located : null;
}

/**
 * One vintage of one wine, as a page with a hero: the bottle on its stage with how ready it is and how many you
 * own, then the title, a strip of the numbers that matter, when to drink it, what is known about the wine, the
 * bottles and where they are, what it is worth and cost, its photos, and its history. The things you do with a
 * bottle (open, move, rate, edit) sit in one bar: pinned above the bottom navigation on a phone.
 */
export function VintageScreen({
  initial,
  currency,
  viewer,
  initialRate,
  initialPick = false,
  initialWhere = false,
  sourcesPanel = false,
  ratings = { external: false, community: false },
}: {
  initial: VintageDetail;
  currency: string;
  /** Who is looking, in which household: only what somebody else added can be reported. */
  viewer: { userId: string; householdId: string | null } | null;
  /** An opened bottle to talk about straight away (a link from Home: "rate it"). */
  initialRate?: string | undefined;
  /** Came here to take a bottle out (Tonight's "take this bottle"): the open sheet is up, easiest bottle first. */
  initialPick?: boolean;
  /**
   * Came here to see where it lies (the Sommelier's place line, `?where=1`): "where is it?" is up, exactly as the
   * tile on this page opens it. Ignored when no bottle has a place to show, and when a bottle is being taken out.
   */
  initialWhere?: boolean;
  /** The `sources_panel` feature: "Bronnen & betrouwbaarheid", folded, low on the page. */
  sourcesPanel?: boolean | undefined;
  /** `catalog_ratings` / `community_reviews`: the ratings block and publishing a review. */
  ratings?: { external: boolean; community: boolean } | undefined;
}) {
  const t = useTranslations("vintage");
  const tTasting = useTranslations("tasting");
  const tDrink = useTranslations("drink");
  const tTypes = useTranslations("wineTypes");
  const tPhoto = useTranslations("photo");
  const tInsights = useTranslations("insights");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const { data: detail } = useVintage(initial.vintageId, initial);
  const [sheet, setSheet] = useState<SheetName>(() =>
    initialPick && initial.bottles.length > 0 ? "open" : null,
  );
  /** The wine the bottles go to, when the edit sheet knew it already. */
  const [mergeInto, setMergeInto] = useState<WineSummary | null>(null);
  const moveTo = (to: WineSummary | null) => {
    setMergeInto(to);
    setSheet("merge");
  };
  const [rating, setRating] = useState<BottleView | null>(
    () => initial.opened.find((b) => b.id === initialRate) ?? null,
  );
  const [extrasFor, setExtrasFor] = useState<BottleView | null>(null);
  // "Where is it?": what the page knew when it was opened, so a bottle moved since then is noticed (and said).
  const [whereAt, setWhereAt] = useState<WhereSummary | null>(() =>
    initialWhereAt(initialWhere && !initialPick, initial.bottles),
  );
  // The drinking window and the value, each on a screen of its own (from their tiles).
  const [glance, setGlance] = useState<"drink" | "value" | null>(null);
  const tGlance = useTranslations("drinkDetail");
  const tValue = useTranslations("valueDetail");
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const tBulk = useTranslations("bulk");
  const stopSelecting = () => {
    setSelecting(false);
    setPicked([]);
  };
  const tExtras = useTranslations("bottleExtras");
  const extras = useExtras(initial.vintageId);
  const extrasOf = (bottleId: string) => extras.data?.items.find((e) => e.bottleId === bottleId);
  const insight = useInsight(initial.vintageId);
  const wineSources = useWineSources(initial.wine.id, sourcesPanel);
  const money = useMoney(detail.currency ?? currency);
  // A bottle's own price keeps the currency it was entered in; the mean and the totals are in the household's.
  const priceOf = useBottlePrice(detail.currency ?? currency);
  const day = useDay();

  const { wine } = detail;
  const count = detail.bottles.length;
  const places = summarizePlaces(detail.bottles);
  const history = historyEvents([...detail.bottles, ...detail.opened]);
  const latestPurchase = detail.bottles
    .flatMap((b) => (b.purchasedAt ? [b.purchasedAt] : []))
    .sort()
    .at(-1);
  const mine = (bottleId: string) =>
    detail.tastings.find((x) => x.mine && x.bottleId === bottleId) ?? null;
  const summary = summarizeScores(
    detail.tastings.flatMap((x) => (x.score === null ? [] : [x.score])),
  );
  const earlier = detail.tastings.filter(
    (x) => x.bottleId === null || !detail.opened.some((b) => b.id === x.bottleId),
  );
  const reportTasting = (x: TastingView) =>
    viewer && (
      <ReportButton
        userId={viewer.userId}
        target={{
          kind: "tasting",
          id: x.id,
          authorId: x.mine ? viewer.userId : x.userId,
          householdId: viewer.householdId,
          refs: { vintage: x.vintageId, bottle: x.bottleId },
        }}
        className="-mb-1 -ml-4"
      />
    );
  const reportPhoto = (image: ImageRef) =>
    viewer && (
      <ReportButton
        userId={viewer.userId}
        target={{
          kind: "photo",
          id: image.id,
          authorId: image.addedBy,
          householdId: viewer.householdId,
          refs: { vintage: detail.vintageId },
        }}
        className="-ml-4 mt-1"
      />
    );
  const where = placeLine(wine.region, wine.countryCode, locale);
  const addMoreHref = `/cellar/add?wine=${wine.id}${detail.year === null ? "&nv=1" : `&year=${detail.year}`}`;
  const phase = detail.drink.phase;
  const vintageName = formatVintage(detail.year);

  // The bottle to talk about from the bar: the newest opened one nobody (you) has rated yet, else the newest.
  const rateTarget = detail.opened.find((b) => mine(b.id) === null) ?? detail.opened[0] ?? null;

  // Real numbers only: what the household owns, where, what it paid, and (when known) what it is worth now.
  // The worth in the currency it was made in; set against what was paid only in the same one (money.ts).
  const worthCents = insight.data?.ready ? currentValueCents(insight.data) : null;
  const worthCurrency = insight.data?.ready ? currentValueCurrency(insight.data) : null;
  const averageCents = detail.averagePriceCents;
  const delta = worthAgainstPaid(
    { cents: worthCents, currency: worthCurrency },
    { cents: averageCents, currency: detail.currency ?? currency },
  );
  const located = whereSummary(detail.bottles);
  // Exactly where: one bottle's own spot, or for several the places and how many spots (never one spot for all).
  const placeValue =
    places.length === 0
      ? ""
      : places.length === 1
        ? (places[0]!.label ?? t("notPlaced"))
        : `${places[0]!.label ?? t("notPlaced")} +${places.length - 1}`;
  const placeDetail = located.single
    ? t("spot", { row: located.single.row!, col: located.single.col! })
    : located.spots.length === 0
      ? null
      : located.unplaced > 0
        ? t("whereSpotsUnplaced", { count: located.spots.length, unplaced: located.unplaced })
        : t("whereSpots", { count: located.spots.length });
  const cells: Array<{ key: string; value: ReactNode; label: ReactNode }> = [];
  if (count > 0) {
    cells.push(
      {
        key: "bottles",
        value: (
          <span key={count} data-testid="bottle-count" className="pop-in inline-block">
            {count}
          </span>
        ),
        label: t("factBottles", { count }),
      },
      {
        key: "where",
        value:
          located.spots.length > 0 ? (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setWhereAt(located)}
              data-testid="where-trigger"
              className="-mx-2 -my-1 inline-flex max-w-[calc(100%+1rem)] flex-col items-center rounded-control px-2 py-1 transition-colors duration-150 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
            >
              <span className="max-w-full truncate underline decoration-hairline decoration-2 underline-offset-[6px]">
                {placeValue}
              </span>
              {placeDetail && (
                <span
                  className="max-w-full truncate text-small font-normal text-ink-2"
                  data-testid="where-detail"
                >
                  {placeDetail}
                </span>
              )}
              <span className="sr-only">{t("whereShow")}</span>
            </button>
          ) : (
            placeValue
          ),
        label: t("where"),
      },
    );
  }
  if (!detail.drink.uncertain && detail.drink.from !== null && detail.drink.until !== null) {
    cells.push({
      key: "drink",
      value: (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setGlance("drink")}
          data-testid="drink-trigger"
          className={TILE_BUTTON}
        >
          <span className={TILE_VALUE}>
            {tDrink("window", { from: detail.drink.from, until: detail.drink.until })}
          </span>
          <span className="sr-only">{tGlance("show")}</span>
        </button>
      ),
      label: t("glanceDrink"),
    });
  }
  if (averageCents !== null) {
    cells.push({ key: "average", value: money(averageCents), label: t("factAverage") });
  }
  if (worthCents !== null) {
    cells.push({
      key: "worth",
      value: (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setGlance("value")}
          data-testid="worth-trigger"
          className={TILE_BUTTON}
        >
          <span className={TILE_VALUE}>{formatMoney(worthCents, worthCurrency, locale)}</span>
          <span className="sr-only">{tValue("show")}</span>
        </button>
      ),
      label: (
        <>
          {tInsights("valueTitle")}{" "}
          {delta !== null && Math.round(delta * 100) !== 0 && (
            <span className={cn("font-semibold tnum", delta > 0 ? "text-ok" : "text-danger")}>
              {new Intl.NumberFormat(locale, {
                style: "percent",
                signDisplay: "exceptZero",
                maximumFractionDigits: 0,
              }).format(delta)}
            </span>
          )}
          {insight.data && valueSizeUnsure(insight.data) && (
            <span className="block">{tInsights("valueSizeUnknown")}</span>
          )}
        </>
      ),
    });
  }
  const yearsLeft =
    detail.drink.yearsLeft !== null &&
    (phase === "developing" || phase === "peak" || phase === "ready") &&
    Math.round(detail.drink.yearsLeft) >= 1
      ? Math.round(detail.drink.yearsLeft)
      : null;

  // Everything that would complete the page but is not there yet, gathered in one quiet place.
  const missingFront = !detail.image;
  const missingBack = !detail.backImage;
  const missingWorth = insight.data?.ready === true && worthCents === null;
  /** Where the page goes when a price look-up would miss the vintage or the maker. */
  const fillPrice = {
    year: detail.bottles.length > 0 ? () => setSheet("edit") : null,
    maker: () => (wine.producerEditable ? setSheet("edit") : moveTo(null)),
    correct: wine.producerEditable === true,
  };

  return (
    <div className="mx-auto w-full max-w-3xl pb-32 pt-3 lg:pb-0 lg:pt-10">
      <header>
        <div className="relative -mx-5 md:mx-0">
          <div className="relative flex h-[21rem] items-end justify-center overflow-hidden pb-1 md:h-[25rem]">
            <span
              aria-hidden="true"
              data-year={vintageName}
              className="pointer-events-none absolute inset-x-0 top-8 select-none text-center font-display text-[8.5rem] leading-none text-ink/[0.06] before:content-[attr(data-year)] md:text-[11rem]"
            />
            <ViewTransition
              name={pictureTransition(detail.vintageId)}
              share="wine-morph"
              update="none"
              enter="none"
              exit="none"
            >
              <BottlePortrait
                wine={{
                  type: wine.type,
                  producer: wine.producer,
                  wineName: wine.name,
                  year: detail.year,
                  image: detail.image,
                  art: detail.art ?? null,
                }}
                printAlt={tPhoto("alt", { wine: `${wine.producer} ${wine.name}` })}
                className="h-[17.5rem] w-[12rem] md:h-[21rem] md:w-[14rem]"
              />
            </ViewTransition>
          </div>
          <Link
            href="/cellar"
            aria-label={t("back")}
            className="absolute left-4 top-0 z-10 grid size-11 place-items-center rounded-full bg-surface/80 text-ink shadow-raised backdrop-blur-sm transition-transform duration-200 ease-spring active:scale-[0.92] md:left-0"
          >
            <ChevronRightIcon size={20} className="rotate-180" />
          </Link>
          <div className="absolute right-4 top-0 z-10 flex gap-2 md:right-0">
            <RecommendButton
              vintageId={detail.vintageId}
              wine={`${wine.producer} ${wine.name} ${vintageName}`}
              className="size-11 bg-surface/80 backdrop-blur-sm"
            />
            <FavoriteButton
              wineId={wine.id}
              wine={`${wine.producer} ${wine.name}`}
              favorite={wine.favorite}
              className="size-11 bg-surface/80 shadow-raised backdrop-blur-sm"
              size={22}
            />
          </div>
        </div>

        <div className="mt-5 text-center">
          <p className="text-caption font-medium uppercase tracking-[0.16em] text-bronze">
            {wine.producer}
          </p>
          <h1
            className={cn(
              "mx-auto mt-2 max-w-[22ch] break-words font-display text-ink text-balance",
              nameSize(wine.name, "page"),
            )}
          >
            {wine.name}
          </h1>
          <p className="mx-auto mt-3 flex max-w-xl flex-wrap items-baseline justify-center gap-x-2 text-body text-ink-2 text-pretty">
            <span className="font-display text-headline leading-none text-accent-fg tnum">
              {vintageName}
            </span>
            {where && (
              <span>
                <span className="sr-only"> · </span>
                {where}
              </span>
            )}
          </p>
          <p className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-small text-ink-2">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full"
                style={{ background: `var(--wine-${wine.type})` }}
              />
              {tTypes(wine.type)}
            </span>
            {phase !== "unknown" && !detail.drink.uncertain && <PhasePill phase={phase} />}
            {summary && (
              <span className="inline-flex items-center gap-1.5 tnum">
                <StarIcon size={15} fill="currentColor" className="text-accent-fg" />
                {tTasting("ratingSummary", { average: summary.average, count: summary.count })}
              </span>
            )}
          </p>
        </div>

        {/* At a glance: how many, where, when to drink, what they cost and are worth. Real numbers only. */}
        {cells.length > 0 && (
          <dl
            aria-label={t("glance")}
            data-testid="at-a-glance"
            className={cn(
              "mt-6 grid gap-x-4 gap-y-4 border-y border-hairline py-4 sm:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]",
              cells.length === 3 ? "grid-cols-3" : "grid-cols-2",
            )}
          >
            {cells.map((c) => (
              <div key={c.key} className="flex min-w-0 flex-col-reverse gap-1 text-center">
                <dt className="text-caption font-medium uppercase tracking-[0.12em] text-ink-3">
                  {c.label}
                </dt>
                <dd className="truncate text-title font-medium text-ink tnum">{c.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div
          role="group"
          aria-label={t("actions")}
          className="fixed inset-x-0 bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom))] z-20 border-t border-hairline bg-canvas/90 backdrop-blur-xl lg:static lg:z-auto lg:mt-6 lg:border-0 lg:bg-transparent lg:backdrop-blur-none"
        >
          <div className="mx-auto flex max-w-3xl items-center gap-2 px-5 pb-7 pt-3 md:px-8 lg:max-w-none lg:p-0">
            {count > 0 ? (
              <Button onClick={() => setSheet("open")} className="min-w-0 flex-1">
                {t("open")}
              </Button>
            ) : (
              <Link
                href={addMoreHref}
                className={buttonStyles({ variant: "primary", className: "min-w-0 flex-1" })}
              >
                <PlusIcon size={20} />
                {t("addMore")}
              </Link>
            )}
            {count > 0 && (
              <BarButton label={t("move")} onClick={() => setSheet("move")}>
                <MoveIcon />
              </BarButton>
            )}
            {rateTarget && (
              <BarButton label={tTasting("ratingLabel")} onClick={() => setRating(rateTarget)}>
                <StarIcon size={20} strokeWidth={1.75} />
              </BarButton>
            )}
            <BarButton label={t("edit")} onClick={() => setSheet("edit")}>
              <BarIcon>
                <path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
                <path d="m13.5 6.5 3 3" />
              </BarIcon>
            </BarButton>
          </div>
        </div>
      </header>

      <div className="mt-8 flex flex-col">
        <Section
          title={tDrink("title")}
          action={
            <span
              data-testid="drink-basis"
              className="rounded-full border border-hairline px-2.5 py-0.5 text-caption font-medium text-bronze"
            >
              {tDrink(`basis.${detail.drink.source}`)}
            </span>
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {detail.drink.uncertain ? (
              <span
                data-testid="drink-uncertain"
                className="inline-flex items-center gap-1.5 rounded-full bg-raised px-3 py-1 text-caption font-semibold text-ink-2"
              >
                <span aria-hidden="true" className="size-2 rounded-full bg-ink-3" />
                {tDrink("uncertain")}
              </span>
            ) : (
              <PhasePill phase={phase} />
            )}
            {yearsLeft !== null && (
              <span className="text-small text-ink-2">
                {tDrink("yearsLeft", { years: yearsLeft })}
              </span>
            )}
          </div>
          {!detail.drink.uncertain && (
            <DrinkChart drink={detail.drink} year={detail.year} opened={detail.opened} />
          )}
          <p
            className="mt-4 font-display text-title italic text-balance text-ink"
            data-testid="drink-explain"
          >
            {detail.drink.uncertain
              ? tDrink("explainUncertain")
              : tDrink(`explain.${phase}`, {
                  years: Math.max(1, Math.ceil(detail.drink.yearsUntilOpen ?? 1)),
                })}
          </p>
          <p className="mt-3 text-caption text-ink-2">
            {tDrink(detail.drink.source === "ai" ? "estimateAi" : "estimate")}
          </p>
        </Section>

        <AboutSection vintageId={detail.vintageId} title={t("about")}>
          <Facts
            rows={[
              [t("style"), tTypes(wine.type)],
              ...(wine.region ? [[t("region"), wine.region] as [string, string]] : []),
              ...(wine.appellation
                ? [[t("appellation"), wine.appellation] as [string, string]]
                : []),
              ...(wine.grapes?.length
                ? [[t("grapes"), wine.grapes.join(", ")] as [string, string]]
                : []),
              ...(wine.countryCode
                ? [[t("country"), placeLine(null, wine.countryCode, locale)] as [string, string]]
                : []),
            ]}
          />
        </AboutSection>
        <TasteSection vintageId={detail.vintageId} />
        <PairsSection vintageId={detail.vintageId} />

        <Section title={t("bottlesTitle")}>
          {count > 0 ? (
            <>
              {count > 1 && (
                <div className="mt-3 flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="-ml-3"
                    onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
                  >
                    {selecting ? tBulk("done") : tBulk("select")}
                  </Button>
                  {selecting && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setPicked(picked.length === count ? [] : detail.bottles.map((b) => b.id))
                      }
                    >
                      {picked.length === count ? tBulk("selectNone") : tBulk("selectAll")}
                    </Button>
                  )}
                </div>
              )}
              {selecting && <BulkBar detail={detail} selected={picked} onDone={stopSelecting} />}
              {/* Every bottle's exact spot, grouped by place; the bottles without a place last, said as such. */}
              <div className="mt-2 flex flex-col gap-4" data-testid="bottle-places">
                {groupBottlesByPlace(detail.bottles).map((group) => (
                  <section key={group.label ?? "none"} aria-label={group.label ?? t("notPlaced")}>
                    <h3 className="flex items-baseline justify-between gap-3 border-b border-hairline pb-1.5 text-caption font-medium uppercase tracking-[0.14em] text-bronze">
                      <span className="min-w-0 truncate">{group.label ?? t("notPlaced")}</span>
                      <span className="shrink-0 tnum">×{group.bottles.length}</span>
                    </h3>
                    <ul className="divide-y divide-hairline">
                      {group.bottles.map((b) => (
                        <li
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3"
                        >
                          <span className="flex items-center gap-3 text-body text-ink">
                            {selecting && (
                              <input
                                type="checkbox"
                                checked={picked.includes(b.id)}
                                onChange={(e) =>
                                  setPicked((p) =>
                                    e.target.checked ? [...p, b.id] : p.filter((id) => id !== b.id),
                                  )
                                }
                                aria-label={tBulk("pick", {
                                  spot: b.locationLabel ?? tExtras("unplaced"),
                                })}
                                className="size-5 accent-[var(--accent)]"
                              />
                            )}
                            <BottleGlyph
                              shape={shapeFor(wine.type)}
                              tint={wine.type}
                              className="w-3 shrink-0"
                            />
                            <span>
                              <BottleSpot bottle={b} short />
                            </span>
                          </span>
                          <span className="flex items-center gap-3">
                            {b.priceCents !== null && (
                              <span className="text-small text-ink-2 tnum">{priceOf(b)}</span>
                            )}
                            {extras.data?.ready && (
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={tExtras("editLabel", {
                                  spot: b.locationLabel ?? tExtras("unplaced"),
                                })}
                                onClick={() => setExtrasFor(b)}
                              >
                                {tExtras("edit")}
                              </Button>
                            )}
                          </span>
                          <BottleChips extras={extrasOf(b.id)} day={day} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
              <div className="mt-4 border-t border-hairline pt-4">
                <h3 className="sr-only">{t("purchase")}</h3>
                <Facts
                  rows={[
                    [
                      t("averagePrice"),
                      detail.averagePriceCents === null
                        ? t("notRecorded")
                        : money(detail.averagePriceCents),
                    ],
                    [t("latestPurchase"), latestPurchase ? day(latestPurchase) : t("notRecorded")],
                  ]}
                />
                {/* Prices in another currency are left out of the mean, never added in (money.ts). */}
                {uncountedLine(detail.uncounted, tCommon) && (
                  <p data-testid="vintage-uncounted" className="mt-2 text-caption text-ink-3">
                    {uncountedLine(detail.uncounted, tCommon)}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="font-display text-headline">{t("noneLeft")}</p>
              <p className="mt-1 text-body text-ink-2">{t("noneLeftBody")}</p>
            </>
          )}
        </Section>

        {!missingWorth && (
          <WorthSection
            vintageId={detail.vintageId}
            currency={detail.currency ?? currency}
            wine={wine}
            year={detail.year}
            onFill={fillPrice}
          />
        )}

        {(detail.opened.length > 0 || detail.tastings.length > 0) && (
          <Section title={tTasting("sectionTitle")}>
            {summary && (
              <p className="mb-4 flex items-center gap-2 text-body text-ink">
                <Stars
                  score={summary.average * 2}
                  label={tTasting("rated", { stars: summary.average })}
                />
                <span data-testid="rating-summary">
                  {tTasting("ratingSummary", { average: summary.average, count: summary.count })}
                </span>
              </p>
            )}
            <ul className="flex flex-col gap-5">
              {detail.opened.map((b) => {
                const here = detail.tastings.filter((x) => x.bottleId === b.id);
                return (
                  <li key={b.id} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-body text-ink">
                        {tTasting("openedOn", { day: b.openedAt ? day(b.openedAt) : "" })}
                      </p>
                      {mine(b.id) === null && (
                        <Button size="sm" variant="secondary" onClick={() => setRating(b)}>
                          {tTasting("howWasIt")}
                        </Button>
                      )}
                    </div>
                    {here.map((x) => (
                      <TastingItem
                        key={x.id}
                        tasting={x}
                        onEdit={x.mine ? () => setRating(b) : undefined}
                      >
                        {reportTasting(x)}
                      </TastingItem>
                    ))}
                  </li>
                );
              })}
              {earlier.length > 0 && (
                <li className="flex flex-col gap-2">
                  <p className="text-small font-medium text-ink-2">{tTasting("earlierNotes")}</p>
                  {earlier.map((x) => (
                    <TastingItem key={x.id} tasting={x}>
                      {reportTasting(x)}
                    </TastingItem>
                  ))}
                </li>
              )}
            </ul>
          </Section>
        )}

        {!missingFront || !missingBack ? (
          <Section title={tPhoto("labelsTitle")}>
            <div className="flex flex-col gap-5">
              {!missingFront && (
                <div>
                  <p className="text-small text-ink-2">{tPhoto("frontHave")}</p>
                  <LabelPhotoActions
                    vintageId={detail.vintageId}
                    side="front"
                    image={detail.image}
                  />
                  {/* what the page shows: a library picture goes before the household's own photo */}
                  {!detail.art && reportPhoto(detail.image!)}
                </div>
              )}
              {!missingBack && (
                <div className="flex items-start gap-4">
                  <LabelImage
                    image={detail.backImage!}
                    size="thumb"
                    alt={tPhoto("backAlt", { wine: `${wine.producer} ${wine.name}` })}
                    className="h-28 w-auto rounded-[16px] bg-raised"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-body text-ink-2">{tPhoto("backHave")}</p>
                    <LabelPhotoActions
                      vintageId={detail.vintageId}
                      side="back"
                      image={detail.backImage}
                    />
                    {reportPhoto(detail.backImage!)}
                  </div>
                </div>
              )}
            </div>
          </Section>
        ) : null}

        {history.length > 0 && (
          <Section title={t("history")}>
            <ol className="flex flex-col divide-y divide-hairline">
              {history.map((e) => (
                <li
                  key={`${e.kind}-${e.day}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 first:pt-0 last:pb-0"
                >
                  <span className="text-body text-ink">
                    {e.kind === "added"
                      ? t("historyAdded", { count: e.count })
                      : t("historyOpened", { count: e.count })}
                  </span>
                  <span className="text-small text-ink-3 tnum">{day(e.day)}</span>
                </li>
              ))}
            </ol>
          </Section>
        )}

        {/* Ratings: only for a wine with a catalogue identity; nothing is shown (or made up) otherwise. */}
        <RatingsPanel
          subject={{ kind: "wine", id: wine.id }}
          enabled={ratings.external}
          communityEnabled={ratings.community}
          currentYear={detail.year}
          myTastings={detail.tastings
            .filter((x) => x.mine && x.score !== null)
            .map((x) => ({ id: x.id, score: x.score, year: detail.year }))}
        />

        {/* Where everything on this page comes from. Shown once the server said what may be credited. */}
        {sourcesPanel && wineSources.data && (
          <SourcesSection
            onOpen={() => void wineSources.refetch()}
            view={wineSourcesView({
              wine: {
                type: wine.type,
                countryCode: wine.countryCode,
                region: wine.region,
                appellation: wine.appellation,
              },
              data: wineSources.data,
              drink: detail.drink,
              insight: insight.data?.insight
                ? {
                    generatedAt: insight.data.insight.generatedAt,
                    researched: insight.data.insight.output.researched,
                    sources: insight.data.insight.output.sources,
                  }
                : null,
              valuation: insight.data?.valuation ?? null,
              ownValue: (insight.data?.myValueCents ?? null) !== null,
              yours: {
                bottles: detail.bottles.length,
                opened: detail.opened.length,
                tastings: detail.tastings.length,
                prices: detail.bottles.filter((b) => b.priceCents !== null).length,
                photos: (detail.image ? 1 : 0) + (detail.backImage ? 1 : 0),
              },
            })}
          />
        )}

        {/* Completing the page: everything that could still be added, folded away so it never interrupts. */}
        <details
          className="group/more mt-2 border-t border-hairline py-5"
          data-testid="complete-wine"
          open={missingFront || undefined}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block font-display text-headline text-ink">
                {t("completeTitle")}
              </span>
              <span className="block text-small text-ink-2">{t("completeHint")}</span>
            </span>
            <ChevronRightIcon
              size={20}
              className="shrink-0 rotate-90 text-ink-3 transition-transform duration-300 ease-spring group-open/more:-rotate-90"
            />
          </summary>
          <div className="mt-4 flex flex-col gap-6">
            {missingFront && (
              <div>
                <p className="text-body text-ink">{tPhoto("frontTitle")}</p>
                <p className="text-small text-ink-2">{tPhoto("frontBody")}</p>
                <LabelPhotoActions vintageId={detail.vintageId} side="front" image={null} />
              </div>
            )}
            {missingBack && (
              <div>
                <p className="text-body text-ink">{tPhoto("backTitle")}</p>
                <p className="text-small text-ink-2">{tPhoto("backBody")}</p>
                <LabelPhotoActions vintageId={detail.vintageId} side="back" image={null} />
              </div>
            )}
            {missingWorth && (
              <WorthSection
                vintageId={detail.vintageId}
                currency={detail.currency ?? currency}
                wine={wine}
                year={detail.year}
                onFill={fillPrice}
                bare
              />
            )}
            {!detail.art && (
              <BottlePhotoContribution
                vintageId={detail.vintageId}
                wineId={wine.id}
                wine={`${wine.producer} ${wine.name}`}
              />
            )}
            <div>
              <p className="text-body text-ink">{t("mergeTitle")}</p>
              <p className="text-small text-ink-2">{t("mergeBody")}</p>
              <Button className="mt-2" size="sm" variant="secondary" onClick={() => moveTo(null)}>
                {t("merge")}
              </Button>
            </div>
          </div>
        </details>
      </div>

      <OpenBottleSheet open={sheet === "open"} onClose={() => setSheet(null)} detail={detail} />
      <DrinkSheet
        open={glance === "drink"}
        onClose={() => setGlance(null)}
        vintageId={detail.vintageId}
        title={`${wine.producer} ${wine.name} ${vintageName}`}
        drink={detail.drink}
        year={detail.year}
        opened={detail.opened}
      />
      <ValueSheet
        open={glance === "value"}
        onClose={() => setGlance(null)}
        vintageId={detail.vintageId}
        title={`${wine.producer} ${wine.name} ${vintageName}`}
        currency={detail.currency ?? currency}
        averagePriceCents={averageCents}
        onManage={() => {
          setGlance(null);
          // once the sheet has gone: to "Worth today" on the page, where the value is changed or looked up
          window.setTimeout(
            () =>
              document
                .querySelector('[data-testid="value"]')
                ?.scrollIntoView({ behavior: "smooth", block: "start" }),
            320,
          );
        }}
      />
      <WhereSheet
        open={whereAt !== null}
        onClose={() => setWhereAt(null)}
        vintageId={detail.vintageId}
        where={whereAt ?? located}
      />
      <MoveBottleSheet
        open={sheet === "move"}
        onClose={() => setSheet(null)}
        detail={detail}
        onNewPlace={() => setSheet("place")}
      />
      {extrasFor && (
        <BottleExtrasSheet
          key={extrasFor.id}
          open
          onClose={() => setExtrasFor(null)}
          vintageId={detail.vintageId}
          bottleId={extrasFor.id}
          title={`${wine.name} ${vintageName}`}
          existing={extrasOf(extrasFor.id)}
        />
      )}
      <EditSheet
        open={sheet === "edit"}
        onClose={() => setSheet(null)}
        detail={detail}
        onMove={moveTo}
      />
      <MergeWineSheet
        open={sheet === "merge"}
        onClose={() => setSheet(null)}
        detail={detail}
        into={mergeInto}
      />
      <NewPlaceSheet
        open={sheet === "place"}
        onClose={() => setSheet("move")}
        onCreated={() => undefined}
      />
      {rating && (
        <RateSheet
          key={`${rating.id}-${mine(rating.id)?.id ?? "new"}-${mine(rating.id)?.score ?? ""}`}
          open
          onClose={() => setRating(null)}
          bottleId={rating.id}
          title={`${wine.name} ${vintageName}`}
          existing={mine(rating.id)}
        />
      )}
    </div>
  );
}

/** "A gift from Oma · Keeping it for Christmas dinner · 25 Dec 2026" under a bottle. */
function BottleChips({
  extras,
  day,
}: {
  extras: BottleExtrasView | undefined;
  day: (iso: string) => string;
}) {
  const t = useTranslations("bottleExtras");
  if (!extras) return null;
  const chips = [
    extras.acquiredHow === "gift"
      ? extras.giftFrom
        ? t("chipGiftFrom", { name: extras.giftFrom })
        : t("chipGift")
      : extras.acquiredHow === "bought"
        ? t("chipBought")
        : null,
    extras.occasionTitle
      ? extras.occasionOn
        ? t("chipOccasionOn", { title: extras.occasionTitle, day: day(extras.occasionOn) })
        : t("chipOccasion", { title: extras.occasionTitle })
      : null,
  ].filter((c): c is string => c !== null);
  if (chips.length === 0) return null;
  return (
    <p className="basis-full pl-6 text-small text-ink-2" data-testid="bottle-chips">
      {chips.join(" · ")}
    </p>
  );
}
