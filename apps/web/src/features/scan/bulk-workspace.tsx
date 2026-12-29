"use client";

import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  formatVintage,
  MAX_BOTTLES_PER_ADD,
  saysWhichWine,
  shareWord,
  type StorageUnitView,
} from "@cellr/domain";
import { WineConsentCard } from "@/features/ai-consent/wine";
import { useHaveIt } from "@/features/cellar/have-it";
import { LabelImage } from "@/features/cellar/label-image";
import { resumeClock } from "@/lib/limit-message";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { CheckIcon, MinusIcon, PlusIcon } from "@/ui/icons";
import { spring } from "@/ui/motion";
import { Sheet } from "@/ui/sheet";
import {
  bottlesOf,
  canApproveInline,
  mergedBottlesOf,
  canReadAgain,
  needsAttention,
  overview,
  sameWine,
  type QueueItem,
} from "./queue";

type T = ReturnType<typeof useTranslations<"scan">>;

/** Where a photo stands in the workspace: the five groups a person thinks in. */
export type Group = "review" | "reviewed" | "reading" | "added" | "out";
export const GROUPS: readonly Group[] = ["review", "reviewed", "reading", "added", "out"];

export function groupOf(item: QueueItem): Group {
  if (item.status === "done") return "added";
  if (item.status === "skipped" || item.status === "merged") return "out";
  if (item.status === "waiting" || item.status === "reading" || item.status === "paused")
    return "reading";
  // a failed reading and a held copy both wait for the person: read it (again), or leave it out
  if (item.status === "failed" || item.status === "held") return "review";
  return item.reviewed && !needsAttention(item) ? "reviewed" : "review";
}

/** The wine a photo is, as far as it is known, in a line. */
export function headline(item: QueueItem, t: T): string {
  if (item.status === "done") return item.added?.wine ?? item.outcome ?? t("series.state.done");
  const r = item.result;
  if (!r || item.status === "waiting" || item.status === "reading")
    return item.status === "failed"
      ? t("series.failed")
      : item.status === "paused"
        ? t("series.notSent")
        : item.status === "held"
          ? t("series.notRead")
          : t("series.reading");
  const wine = r.matches[0]?.wine;
  if (r.outcome === "found" && wine) return `${wine.producer} ${wine.name}`;
  const facts = r.facts;
  if (facts && (facts.producer || facts.name))
    return [facts.producer, facts.name].filter(Boolean).join(" ");
  return t("series.unread");
}

/** The vintage read off the label, as it is shown ("2015", "NV"), or null when the label did not say. */
const vintageOf = (item: QueueItem): string | null => {
  const facts = item.result?.facts;
  return facts?.nonVintage ? formatVintage(null) : facts?.year ? formatVintage(facts.year) : null;
};

/** `have`: which years of the wine found are in the cellar, when this one is not among them. */
function detail(item: QueueItem, t: T, have: string | null): string {
  if (item.error) return item.error;
  if (item.status === "waiting") return t("series.waiting");
  if (item.status === "reading") return t("series.readingHint");
  if (item.status === "paused") return t("series.pausedHint");
  if (item.status === "held") return t("series.heldHint");
  if (item.status === "skipped") return t("series.skippedHint");
  if (item.status === "merged") return t("bulk.mergedInto", { n: item.mergedInto ?? 0 });
  if (item.status === "done") {
    const a = item.added;
    if (!a) return item.outcome ?? t("series.state.done");
    return [
      formatVintage(a.year),
      t("bulk.bottles", { count: a.bottles }),
      a.placeLabel ?? t("bulk.notPlaced"),
    ].join(" · ");
  }
  const r = item.result!;
  const kind =
    r.outcome === "found"
      ? needsAttention(item)
        ? t("bulk.checkDetail")
        : (have ?? t("series.found"))
      : r.outcome === "choose"
        ? t("series.choose")
        : r.outcome === "new"
          ? r.facts && !saysWhichWine(r.facts)
            ? t("bulk.checkDetail")
            : t("series.new")
          : t("series.fillIn");
  return [vintageOf(item) ?? (r.outcome === "unread" ? null : t("bulk.noVintage")), kind]
    .filter(Boolean)
    .join(" · ");
}

export interface WorkspaceActions {
  onOpen: (item: QueueItem) => void;
  onApprove: (item: QueueItem, approved: boolean) => void;
  onQuantity: (item: QueueItem, quantity: number) => void;
  onRetry: (item: QueueItem) => void;
  onReadAnyway: (item: QueueItem) => void;
  onSkip: (item: QueueItem) => void;
  onRemove: (item: QueueItem) => void;
  /** Asked and answered with yes: this photo is more bottles of that earlier one. */
  onMerge: (item: QueueItem, intoId: string) => void;
  onUnmerge: (item: QueueItem) => void;
}

/**
 * THE BATCH WORKSPACE (Scanner 2.0): every photo of a Bulk Scan with what it is and where it stands, in the order a
 * person works: what still needs them, what they approved, what is still being read, what is in the cellar, what was
 * left out. A confident reading can be approved right here (the wine, its vintage and how many bottles are on its
 * row); everything else is opened and checked on the review. Nothing is approved for the person, and nothing is added
 * until they say so: one by one on the review ("Confirm & next"), or all approved ones together from the bar below.
 */
export function BulkWorkspace({
  items,
  paused,
  resumeAt = null,
  storageFull = false,
  notices,
  adding,
  actions,
  onResume,
  readOnly = false,
  onAddMore,
  onReviewNext,
  onAddReviewed,
  onSummary,
  onDiscard,
}: {
  items: readonly QueueItem[];
  /** The scan limit or budget stopped the batch (or it was restored): unsent photos wait for "Read them now". */
  paused: boolean;
  /** When an hourly limit stopped the batch: the moment (ms) the person can go on, if known. */
  resumeAt?: number | null;
  /** The household's photos are full: that stopped the batch, and no photo can be read until there is room. */
  storageFull?: boolean;
  /** Lines above the list: the batch was restored, the phone is offline. */
  notices?: ReactNode;
  /** The id of the photo being added right now by "Add all reviewed" (its row shows it), or null. */
  adding: string | null;
  actions: WorkspaceActions;
  onResume: () => void;
  /** Another tab holds this batch: everything is shown, nothing can be changed here. */
  readOnly?: boolean;
  onAddMore: () => void;
  /** Opens the next photo that still needs the person; absent when none does. */
  onReviewNext?: (() => void) | undefined;
  /** Nothing is left to do: on to what the batch came to. Absent while there is. */
  onSummary?: (() => void) | undefined;
  /** Asks where the approved photos' bottles go, and adds them. */
  onAddReviewed: () => void;
  /** Throws the whole batch away (asked first by the caller). */
  onDiscard: () => void;
}) {
  const t = useTranslations("scan");
  const locale = useLocale();
  const o = overview(items);
  const unsent = o.paused;
  // whose AI it was that ran out, as the photo that was refused says
  const share = items.findLast((i) => i.result?.reason === "budget")?.result?.share;
  const [menu, setMenu] = useState<string | null>(null);
  const [merging, setMerging] = useState<{ id: string; intoId: string } | null>(null);
  const menuItem = items.find((i) => i.id === menu) ?? null;
  const mergeItem = items.find((i) => i.id === merging?.id) ?? null;
  const mergeInto = items.find((i) => i.id === merging?.intoId) ?? null;
  const toReview = o.ready + o.attention + o.failed;
  const read = o.total - o.processing - o.paused;
  // A photo came back unread because the person has not allowed the AI to read labels: the batch stopped there.
  const refused = items.filter(
    (i) => i.result?.outcome === "unread" && i.result.reason === "consent" && canReadAgain(i),
  );
  const askConsent = refused.length > 0;
  const reviewedBottles = items
    .filter((i) => groupOf(i) === "reviewed")
    .reduce((sum, i) => sum + bottlesOf(items, i), 0);
  // The rows are given the same functions for as long as the workspace lives (they call whatever the caller handed
  // over last), so a row is drawn again only when something about its own photo changed: with twenty photos and two
  // readings at a time, every answer would otherwise redraw all twenty.
  const actionsNow = useRef(actions);
  useEffect(() => {
    actionsNow.current = actions;
  });
  const stable = useMemo<WorkspaceActions>(
    () => ({
      onOpen: (item) => actionsNow.current.onOpen(item),
      onApprove: (item, approved) => actionsNow.current.onApprove(item, approved),
      onQuantity: (item, quantity) => actionsNow.current.onQuantity(item, quantity),
      onRetry: (item) => actionsNow.current.onRetry(item),
      onReadAnyway: (item) => actionsNow.current.onReadAnyway(item),
      onSkip: (item) => actionsNow.current.onSkip(item),
      onRemove: (item) => actionsNow.current.onRemove(item),
      onMerge: (item, intoId) => actionsNow.current.onMerge(item, intoId),
      onUnmerge: (item) => actionsNow.current.onUnmerge(item),
    }),
    [],
  );
  const askMerge = useCallback((id: string, intoId: string) => setMerging({ id, intoId }), []);
  // What is said at the foot (toasts) is said above the bar that sticks there, not on top of it. One button leaves
  // room under the usual place; two do not.
  const bar = (o.reviewed > 0 ? 1 : 0) + (onSummary ? 1 : 0) + (onReviewNext ? 1 : 0);
  useToastLift(bar > 1 ? "9.25rem" : null);

  return (
    <section aria-labelledby="series-title" className="flex flex-col gap-5" data-testid="workspace">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 id="series-title" className="font-display text-[1.75rem] leading-none">
            {t("series.title")}
          </h1>
          <p className="mt-1.5 text-small text-ink-2 tnum">
            {t("series.photos", { count: o.total })}
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={onAddMore}
          disabled={readOnly}
          data-testid="workspace-add-more"
          className="h-11"
        >
          <PlusIcon size={16} />
          {t("bulk.addMore")}
        </Button>
      </div>

      {/* How far the batch is, in the four numbers that matter; a bar only while photos are still being read. */}
      <div
        className={cn(
          "rounded-card bg-surface p-4 shadow-raised ring-1 ring-hairline",
          o.total === 0 && "hidden",
        )}
      >
        <dl className="grid grid-cols-4 divide-x divide-hairline" data-testid="series-counts">
          <Stat label={t("bulk.stat.review")} value={toReview} strong={toReview > 0} />
          <Stat label={t("bulk.stat.reviewed")} value={o.reviewed} />
          <Stat label={t("bulk.stat.added")} value={o.added} />
          <Stat label={t("bulk.stat.out")} value={o.skipped} />
        </dl>
        {(o.processing > 0 || o.paused > 0) && (
          <div className="mt-4 flex flex-col gap-1.5">
            <div
              role="progressbar"
              aria-label={t("series.progress")}
              aria-valuemin={0}
              aria-valuemax={o.total}
              aria-valuenow={read}
              className="h-1.5 overflow-hidden rounded-full bg-raised"
            >
              <span
                className="block h-full rounded-full bg-accent transition-[width] duration-300 ease-cellr motion-reduce:transition-none"
                style={{ width: `${Math.round((read / Math.max(1, o.total)) * 100)}%` }}
              />
            </div>
            <p className="text-caption text-ink-2 tnum" aria-live="polite">
              {t("bulk.reading", { read, total: o.total })}
            </p>
          </div>
        )}
      </div>

      {notices}

      {/* Allowed: what waits is sent and each photo that came back unread for it is read again, whichever came first;
          "Not now" leaves them for the manual path. Given elsewhere meanwhile, the card offers "Try again" itself. */}
      {askConsent && !readOnly && (
        <WineConsentCard
          refused
          onAnswer={(given) => {
            if (!given) return;
            for (const item of refused) actions.onRetry(item);
            if (unsent > 0) onResume();
          }}
        />
      )}

      {paused && unsent > 0 && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-card bg-raised p-3 ring-1 ring-hairline"
        >
          <p className="text-small text-ink">
            {storageFull
              ? t("series.pausedStorage", { count: unsent })
              : resumeAt === null
                ? t("series.paused", { count: unsent, share: shareWord(share) })
                : t("series.pausedLimit", { count: unsent, time: resumeClock(resumeAt, locale) })}
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={onResume}
            disabled={readOnly}
            className="h-11 self-start"
          >
            {t("series.resume", { count: unsent })}
          </Button>
        </div>
      )}

      {o.total === 0 && (
        // Every photo was taken out again: not a bare page, but the way back to the camera.
        <div
          className="flex flex-col items-center gap-3 rounded-card bg-surface px-6 py-8 text-center ring-1 ring-hairline"
          data-testid="workspace-empty"
        >
          <p className="font-display text-title text-ink">{t("bulk.emptyTitle")}</p>
          <p className="text-small text-ink-2 text-pretty">{t("bulk.emptyBody")}</p>
          <Button onClick={onAddMore} className="mt-1">
            <PlusIcon size={18} />
            {t("bulk.addMore")}
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-5" data-testid="series">
        {GROUPS.map((group) => {
          const rows = items.filter((i) => groupOf(i) === group);
          if (rows.length === 0) return null;
          return (
            <div key={group} className="flex flex-col gap-2" data-group={group}>
              <h2 className="px-1 text-caption font-medium uppercase tracking-[0.14em] text-ink-2">
                {t(`bulk.group.${group}`)} <span className="tnum text-ink-3">{rows.length}</span>
              </h2>
              <ul className="flex flex-col gap-2">
                {rows.map((item) => {
                  const same = sameWine(items, item);
                  return (
                    <Row
                      key={item.id}
                      item={item}
                      group={group}
                      sameId={same?.id ?? null}
                      sameN={same?.n ?? null}
                      sameAdded={same?.added ?? false}
                      total={bottlesOf(items, item)}
                      minimum={mergedBottlesOf(items, item) + 1}
                      busy={adding === item.id}
                      locked={adding !== null || readOnly}
                      actions={stable}
                      onMenu={setMenu}
                      onMergeAsk={askMerge}
                    />
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      {/* The way on, always in reach: add what is approved, or open the next photo that needs you. */}
      {(o.reviewed > 0 || onReviewNext || onSummary) && (
        <div
          className="sticky bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom)+1.25rem)] z-10 -mx-4 flex flex-col gap-2 bg-gradient-to-t from-canvas from-70% to-transparent px-4 pb-2 pt-5 lg:bottom-3"
          data-testid="workspace-actions"
        >
          {o.reviewed > 0 && (
            <Button
              size="lg"
              block
              loading={adding !== null}
              disabled={readOnly}
              onClick={onAddReviewed}
              data-testid="workspace-add-reviewed"
            >
              {t("bulk.addReviewed", { count: reviewedBottles })}
            </Button>
          )}
          {onSummary && (
            <Button size="lg" block onClick={onSummary} data-testid="workspace-summary">
              {t("bulk.seeSummary")}
            </Button>
          )}
          {onReviewNext && (
            <Button
              // beside a primary action it is the smaller of the two: the bar stays low on a small phone
              size={o.reviewed > 0 ? "md" : "lg"}
              block
              variant={o.reviewed > 0 ? "secondary" : "primary"}
              disabled={adding !== null || readOnly}
              onClick={onReviewNext}
              data-testid="workspace-review-next"
            >
              {t("bulk.reviewNext")}
            </Button>
          )}
        </div>
      )}

      {o.total > 0 && (
        <Button variant="ghost" block onClick={onDiscard} disabled={adding !== null || readOnly}>
          {t("bulk.discard")}
        </Button>
      )}

      {/* What else can be done with one photo: kept off the rows, so a row stays a wine and one action. */}
      <Sheet
        open={menuItem !== null}
        onClose={() => setMenu(null)}
        title={menuItem ? t("series.photoN", { n: menuItem.n }) : ""}
        description={menuItem ? headline(menuItem, t) : undefined}
      >
        {menuItem && (
          <div className="flex flex-col gap-2" data-testid="workspace-menu">
            {menuItem.status === "ready" && (
              <Button
                block
                variant="secondary"
                onClick={() => {
                  setMenu(null);
                  actions.onOpen(menuItem);
                }}
              >
                {t("bulk.openReview")}
              </Button>
            )}
            {canReadAgain(menuItem) && (
              <Button
                block
                variant="secondary"
                onClick={() => {
                  setMenu(null);
                  actions.onRetry(menuItem);
                }}
              >
                {menuItem.status === "failed" ? t("series.retry") : t("series.readAgain")}
              </Button>
            )}
            {menuItem.status === "merged" && (
              <Button
                block
                variant="secondary"
                onClick={() => {
                  setMenu(null);
                  actions.onUnmerge(menuItem);
                }}
              >
                {t("bulk.unmerge")}
              </Button>
            )}
            {menuItem.status !== "skipped" &&
              menuItem.status !== "merged" &&
              menuItem.status !== "reading" && (
                <Button
                  block
                  variant="secondary"
                  onClick={() => {
                    setMenu(null);
                    actions.onSkip(menuItem);
                  }}
                >
                  {t("series.skipPhoto")}
                </Button>
              )}
            {/* a merged photo is counted elsewhere: it is taken apart first, then it can go */}
            {menuItem.status !== "merged" && (
              <Button
                block
                variant="danger"
                onClick={() => {
                  setMenu(null);
                  actions.onRemove(menuItem);
                }}
              >
                {t("bulk.removePhoto")}
              </Button>
            )}
          </div>
        )}
      </Sheet>

      {/* Merging is asked, never assumed: two photos of one wine may be two bottles, or the same bottle twice. */}
      <Sheet
        open={mergeItem !== null && mergeInto !== null}
        onClose={() => setMerging(null)}
        title={t("bulk.mergeTitle")}
      >
        {mergeItem && mergeInto && (
          <div className="flex flex-col gap-4" data-testid="workspace-merge">
            <p className="text-body text-ink-2 text-pretty">
              {t("bulk.mergeBody", {
                wine: headline(mergeInto, t),
                n: mergeItem.n,
                into: mergeInto.n,
                count: bottlesOf(items, mergeInto) + bottlesOf(items, mergeItem),
              })}
            </p>
            <Button
              block
              onClick={() => {
                actions.onMerge(mergeItem, mergeInto.id);
                setMerging(null);
              }}
            >
              {t("bulk.mergeConfirm", {
                count: bottlesOf(items, mergeInto) + bottlesOf(items, mergeItem),
              })}
            </Button>
            <Button block variant="ghost" onClick={() => setMerging(null)}>
              {t("bulk.mergeCancel")}
            </Button>
          </div>
        )}
      </Sheet>
    </section>
  );
}

function Stat({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: number;
  strong?: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5 px-1 text-center">
      {/* the number first for the eye; a screen reader hears "To review: 3" */}
      <dt className="order-2 text-caption text-ink-2">{label}</dt>
      <dd
        className={cn(
          "order-1 font-display text-[1.75rem] leading-none tnum",
          strong ? "text-accent-fg" : "text-ink",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

const Row = memo(function Row({
  item,
  group,
  sameId,
  sameN,
  sameAdded,
  total,
  minimum,
  busy,
  locked,
  actions,
  onMenu,
  onMergeAsk,
}: {
  item: QueueItem;
  group: Group;
  /** An earlier photo that reads as the same wine (its id and number, and whether it is added already), or null. */
  sameId: string | null;
  sameN: number | null;
  sameAdded: boolean;
  /** The bottles this row stands for (its own and those merged into it), and the fewest it can be set to. */
  total: number;
  minimum: number;
  busy: boolean;
  /** "Add all reviewed" is running: nothing about any photo is changed until it is through. */
  locked: boolean;
  actions: WorkspaceActions;
  onMenu: (id: string) => void;
  onMergeAsk: (id: string, intoId: string) => void;
}) {
  const t = useTranslations("scan");
  const label = t("series.photoN", { n: item.n });
  const title = headline(item, t);
  const have = useHaveIt();
  const found = item.result?.outcome === "found" ? item.result.matches[0]?.wine.id : undefined;
  const facts = item.result?.facts;
  const year = facts?.nonVintage ? null : (facts?.year ?? undefined);
  const other = found && have.isOther(found, year) ? have.textOf(found, year, "short") : null;
  const approvable = canApproveInline(item);
  const open = item.status === "ready";
  const settled = group === "added" || group === "out";
  const attention = group === "review" && !approvable;
  const same = sameId !== null && sameN !== null;
  return (
    <motion.li
      // A row arriving in a group (read, approved, added) settles in; nothing else moves or waits for it.
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring.snap}
      data-status={item.status}
      data-group={group}
      data-reviewed={item.reviewed || undefined}
      aria-label={`${label}: ${title}`}
      className={cn(
        "flex flex-col rounded-card bg-surface py-2 pl-2.5 pr-1.5 ring-1",
        attention ? "ring-accent-fg/45" : "ring-hairline",
        group === "out" && "opacity-60",
      )}
    >
      <div className="flex items-center gap-3">
        <Thumb item={item} />
        {/* The wine itself opens the review: the whole middle of the row is the target. */}
        <button
          type="button"
          disabled={!open || locked}
          onClick={() => actions.onOpen(item)}
          className="flex min-h-12 min-w-0 flex-1 flex-col justify-center self-stretch text-left disabled:cursor-default"
          data-testid="row-open"
        >
          {/* which photo it is stands on the thumbnail; said here for whoever does not see it */}
          <span className="sr-only">{label}: </span>
          <span className="line-clamp-2 block text-body font-medium leading-snug text-ink">
            {title}
          </span>
          <span
            className={cn(
              "block text-small",
              // what went wrong is read in full; a state is one quiet line
              item.error ? "line-clamp-3 text-danger" : "line-clamp-2 leading-snug text-ink-2",
            )}
            data-testid="state"
          >
            {detail(item, t, other)}
          </span>
        </button>
        <RowAction item={item} group={group} busy={busy} locked={locked} actions={actions} />
        {!locked && item.status !== "done" && item.status !== "reading" && (
          <button
            type="button"
            onClick={() => onMenu(item.id)}
            aria-label={t("bulk.more", { n: item.n })}
            className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-raised hover:text-ink"
          >
            <MoreIcon />
          </button>
        )}
      </div>

      {item.addError && (
        <p role="alert" className="px-1 pt-1 text-small text-danger" data-testid="row-add-error">
          {t("bulk.addFailed", { reason: item.addError })}
        </p>
      )}
      {item.duplicateOf !== null && item.status === "held" && (
        <p className="px-1 pt-1 text-small text-ink">
          {t("series.duplicatePhoto", { n: item.duplicateOf })}
        </p>
      )}

      {/* How many bottles this photo stands for: said here for a confident reading, so approving it is one tap. It
          sits under the wine's name, in one quiet line: no rule, no second card. */}
      {open && approvable && !settled && (
        <div className="flex items-center justify-between gap-2 pl-[3.75rem] pr-1">
          {same && !sameAdded ? (
            <button
              type="button"
              disabled={locked}
              onClick={() => onMergeAsk(item.id, sameId)}
              className="min-h-11 text-left text-small font-medium leading-tight text-accent-fg underline-offset-2 hover:underline"
              data-testid="row-merge"
            >
              {t("bulk.sameMerge", { n: sameN })}
            </button>
          ) : (
            <p className="text-small leading-tight text-ink-2">
              {same ? t("bulk.sameAdded", { n: sameN }) : t("bulk.howMany")}
            </p>
          )}
          <MiniStepper
            label={t("bulk.quantityOf", { n: item.n })}
            value={total}
            min={minimum}
            disabled={locked}
            onChange={(q) => actions.onQuantity(item, q)}
          />
        </div>
      )}
      {open && !approvable && same && (
        <p className="pb-1 pl-[3.75rem] pr-1 text-small text-ink-2">
          {sameAdded ? t("bulk.sameAdded", { n: sameN }) : t("bulk.sameCheck", { n: sameN })}
        </p>
      )}
    </motion.li>
  );
});

/** The one thing to do with a row, at its right edge. */
function RowAction({
  item,
  group,
  busy,
  locked,
  actions,
}: {
  item: QueueItem;
  group: Group;
  busy: boolean;
  locked: boolean;
  actions: WorkspaceActions;
}) {
  const t = useTranslations("scan");
  if (busy)
    return (
      <span
        role="status"
        aria-label={t("bulk.addingRow")}
        className="grid size-11 place-items-center"
      >
        <span className="size-5 animate-spin rounded-full border-2 border-accent-fg border-t-transparent motion-reduce:animate-none" />
      </span>
    );
  if (group === "added")
    return (
      <span className="pop-in grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
        <CheckIcon size={16} />
        <span className="sr-only">{t("series.state.done")}</span>
      </span>
    );
  if (item.status === "failed" && canReadAgain(item))
    return (
      <Button
        size="sm"
        variant="secondary"
        className="h-11"
        disabled={locked}
        onClick={() => actions.onRetry(item)}
      >
        {t("series.retry")}
      </Button>
    );
  if (item.status === "held")
    return (
      <Button
        size="sm"
        variant="secondary"
        className="h-11"
        disabled={locked}
        onClick={() => actions.onReadAnyway(item)}
      >
        {t("series.readAnyway")}
      </Button>
    );
  if (item.status !== "ready") return null;
  if (!canApproveInline(item))
    return (
      // Tonal, not filled: the one filled button of this screen is the bar at its foot. The row's ring already says
      // that this photo needs a look.
      <Button
        size="sm"
        variant="secondary"
        className="h-11 font-semibold text-accent-fg"
        disabled={locked}
        onClick={() => actions.onOpen(item)}
      >
        {t("series.review")}
      </Button>
    );
  return (
    <button
      type="button"
      role="switch"
      aria-checked={item.reviewed}
      aria-label={t("bulk.approve", { n: item.n })}
      disabled={locked}
      onClick={() => actions.onApprove(item, !item.reviewed)}
      data-testid="row-approve"
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-150 ease-cellr active:scale-90",
        item.reviewed
          ? "bg-accent text-accent-ink"
          : "text-ink-2 ring-[1.5px] ring-inset ring-ink-3/70 hover:text-ink hover:ring-ink",
      )}
    >
      <CheckIcon size={18} />
    </button>
  );
}

/** A small "how many": thumb-sized buttons, the number between them. */
function MiniStepper({
  label,
  value,
  min = 1,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  /** Bottles that belong to photos merged into this one cannot be stepped away. */
  min?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const tc = useTranslations("common");
  // Thumb-sized to tap (44 px), smaller to look at: twenty of these should not out-shout the wines.
  const step =
    "group grid size-11 place-items-center rounded-full text-ink disabled:text-ink-3 disabled:opacity-40";
  const face =
    "grid size-8 place-items-center rounded-full bg-raised transition-transform duration-150 ease-cellr group-active:scale-90";
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center">
      <button
        type="button"
        className={step}
        aria-label={tc("oneFewer")}
        disabled={disabled || value <= min}
        onClick={() => onChange(value - 1)}
      >
        <span aria-hidden="true" className={face}>
          <MinusIcon size={14} />
        </span>
      </button>
      {/* no live region: with a stepper on every row, twenty of them would talk at once */}
      <output className="min-w-6 text-center text-body font-medium text-ink tnum">{value}</output>
      <button
        type="button"
        className={step}
        aria-label={tc("oneMore")}
        disabled={disabled || value >= MAX_BOTTLES_PER_ADD}
        onClick={() => onChange(value + 1)}
      >
        <span aria-hidden="true" className={face}>
          <PlusIcon size={14} />
        </span>
      </button>
    </div>
  );
}

/**
 * Which photo a row is, on the photo itself: the number rides on the thumbnail's corner, so the row's first line is
 * the wine and not a label.
 */
function Thumb({ item }: { item: QueueItem }) {
  const busy = item.status === "waiting" || item.status === "reading";
  const className = cn("size-12 rounded-[12px] object-cover", busy && "motion-safe:animate-pulse");
  return (
    <span className="relative shrink-0">
      {item.preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local preview of a photo just taken
        <img src={item.preview} alt="" className={className} />
      ) : item.result ? (
        <LabelImage image={item.result.image} size="thumb" className={className} />
      ) : (
        <span aria-hidden="true" className={cn(className, "block bg-raised")} />
      )}
      <span
        aria-hidden="true"
        className="absolute -left-1 -top-1 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-ink px-1 text-[0.6875rem] font-semibold leading-none text-canvas ring-2 ring-surface tnum"
      >
        {item.n}
      </span>
    </span>
  );
}

function MoreIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

/**
 * "Add all reviewed": where the approved photos' bottles go, said once for all of them, and the yes. Bottles take
 * the next free spots of the place in order (the server decides which, and never a taken one); what does not fit
 * stays unplaced and is said on the last screen.
 */
export function AddReviewedSheet({
  open,
  onClose,
  wines,
  bottles,
  places,
  placeId,
  onPlace,
  note,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  wines: number;
  bottles: number;
  places: readonly StorageUnitView[];
  /** The batch's destination: a place, null for "not placed yet", undefined while not chosen. */
  placeId: string | null | undefined;
  onPlace: (placeId: string | null) => void;
  /** A line about where exactly (the batch was started from a spot in this rack). */
  note?: string | undefined;
  onConfirm: () => void;
}) {
  const t = useTranslations("scan");
  const tAdd = useTranslations("addBottle");
  const chosen = placeId === undefined ? undefined : (places.find((p) => p.id === placeId) ?? null);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("bulk.confirmTitle", { count: bottles })}
      description={t("bulk.confirmBody", { wines, count: bottles })}
    >
      {open && (
        <div className="flex flex-col gap-4" data-testid="workspace-confirm">
          <PlaceChoice places={places} placeId={placeId} onPlace={onPlace} />
          {chosen && chosen.free < bottles && (
            <p role="status" className="text-small text-ink-2">
              {tAdd("notEnough", { free: chosen.free, rest: bottles - chosen.free })}
            </p>
          )}
          {note && (
            <p className="text-small text-ink" data-testid="workspace-confirm-spot">
              {note}
            </p>
          )}
          <Button
            block
            size="lg"
            disabled={placeId === undefined}
            onClick={onConfirm}
            data-testid="workspace-confirm-add"
          >
            {tAdd("submit", { count: bottles })}
          </Button>
        </div>
      )}
    </Sheet>
  );
}

/** The batch's destination as a short list to choose from: every place with its room, and "not placed yet". */
export function PlaceChoice({
  places,
  placeId,
  onPlace,
}: {
  places: readonly StorageUnitView[];
  placeId: string | null | undefined;
  onPlace: (placeId: string | null) => void;
}) {
  const t = useTranslations("scan");
  const tAdd = useTranslations("addBottle");
  const options: { id: string | null; title: string; detail: string }[] = [
    ...places.map((p) => ({
      id: p.id as string | null,
      title: p.label,
      detail: p.free > 0 ? tAdd("freeOf", { free: p.free, capacity: p.capacity }) : tAdd("full"),
    })),
    { id: null, title: tAdd("notPlaced"), detail: tAdd("notPlacedHint") },
  ];
  return (
    <div role="radiogroup" aria-label={t("bulk.destination")} className="flex flex-col gap-2">
      {options.map((option) => {
        const selected = placeId !== undefined && option.id === placeId;
        return (
          <button
            key={option.id ?? "none"}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onPlace(option.id)}
            className={cn(
              "flex min-h-14 items-center justify-between gap-3 rounded-[16px] px-4 py-2.5 text-left transition-transform duration-150 ease-cellr active:scale-[0.99]",
              selected ? "bg-surface ring-2 ring-accent-fg" : "bg-canvas ring-1 ring-hairline",
            )}
          >
            <span className="min-w-0">
              <span className="block text-body font-medium text-ink">{option.title}</span>
              <span className="block text-small text-ink-2">{option.detail}</span>
            </span>
            {selected && (
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
                <CheckIcon size={12} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * While a bar sticks to the foot of a scanner screen, what the app says there in passing (a toast) is lifted above
 * it instead of landing on its buttons: `--toast-lift` is read by ui/toast.tsx, and is gone again with the screen.
 * `lift`: how far above the tab bar, or null for the usual place.
 */
export function useToastLift(lift: string | null) {
  useEffect(() => {
    if (!lift) return;
    const root = document.documentElement;
    root.style.setProperty("--toast-lift", lift);
    return () => {
      root.style.removeProperty("--toast-lift");
    };
  }, [lift]);
}
