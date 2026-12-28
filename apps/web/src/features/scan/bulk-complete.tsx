"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { LabelImage } from "@/features/cellar/label-image";
import { MissingPrices } from "@/features/insights/missing-prices";
import { Button, buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { CheckIcon } from "@/ui/icons";
import { Sheet } from "@/ui/sheet";
import { BulkProfiles } from "./bulk-profiles";
import { headline } from "./bulk-workspace";
import { overview, totals, type QueueItem } from "./queue";

/**
 * A BATCH, FINISHED: what went into the cellar and where, what was left out, and the ways on. The numbers come from
 * what the server answered for each add (`AddedSummary`), never from what was planned; a photo that was skipped or
 * could not be read is counted as exactly that.
 */
export function BulkComplete({
  items,
  scope,
  photoContributions,
  onNewBatch,
  onBack,
}: {
  items: readonly QueueItem[];
  /** `<userId>:<householdId>`: whose batch this is (the profiles' progress is kept per person and household). */
  scope: string;
  /** For how many wines of this batch bottle photos were sent to the 2D library. */
  photoContributions: number;
  /** Another batch; the destination chosen for this one is kept. */
  onNewBatch: () => void;
  /** Back to the list (to look at what was left out). */
  onBack: () => void;
}) {
  const t = useTranslations("scan");
  const tAdd = useTranslations("addBottle");
  const total = totals(items);
  const o = overview(items);
  const added = items.filter((i) => i.status === "done" && i.added);
  const nothing = total.bottles === 0;
  return (
    <section
      aria-labelledby="bulk-complete-title"
      data-testid="series-summary"
      className="flex flex-col items-center gap-6 py-2 text-center"
    >
      <div className="reveal flex w-full flex-col items-center gap-4 rounded-[28px] bg-hero px-5 py-7 text-hero-ink shadow-raised">
        {!nothing && (
          <span
            aria-hidden="true"
            className="pop-in grid size-14 place-items-center rounded-full bg-hero-gold text-black"
          >
            <CheckIcon size={26} />
          </span>
        )}
        <div>
          <h1 id="bulk-complete-title" className="font-display text-headline">
            {nothing ? t("bulk.doneNothingTitle") : t("bulk.doneTitle")}
          </h1>
          <p className="mt-1 text-body text-hero-ink/80">
            {nothing
              ? t("bulk.doneNothingBody")
              : t("bulk.doneBody", { wines: total.wines, count: total.bottles })}
          </p>
        </div>
        {!nothing && (
          <dl className="grid w-full grid-cols-2 divide-x divide-white/15">
            <div className="flex flex-col items-center gap-0.5">
              <dd className="order-1 font-display text-display leading-none tnum">{total.wines}</dd>
              <dt className="order-2 text-small text-hero-ink/75">
                {t("bulk.doneWines", { count: total.wines })}
              </dt>
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <dd className="order-1 font-display text-display leading-none tnum">
                {total.bottles}
              </dd>
              <dt className="order-2 text-small text-hero-ink/75">
                {t("bulk.doneBottles", { count: total.bottles })}
              </dt>
            </div>
          </dl>
        )}
        {added.length > 0 && (
          <ul
            aria-label={t("bulk.doneList")}
            // a row that scrolls can be reached and moved with the keyboard
            tabIndex={0}
            className="scrollbar-none flex max-w-full gap-2 overflow-x-auto"
          >
            {added.map((item, index) => (
              <li
                key={item.id}
                className="reveal shrink-0"
                style={{ ["--i" as string]: Math.min(index, 8) + 2 }}
                title={headline(item, t)}
              >
                {item.result && (
                  <LabelImage
                    image={item.result.image}
                    size="thumb"
                    alt={headline(item, t)}
                    className="size-12 rounded-[12px] object-cover ring-1 ring-white/30"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Where the bottles went, and what did not go in: plain lines, no more cards than needed. */}
      <dl className="flex w-full flex-col divide-y divide-hairline rounded-card bg-surface px-4 text-left shadow-raised ring-1 ring-hairline">
        {total.destinations.map((d) => (
          <Line
            key={d.placeLabel}
            label={d.placeLabel}
            value={t("bulk.bottles", { count: d.bottles })}
          />
        ))}
        {total.unplaced > 0 && (
          <Line label={tAdd("notPlaced")} value={t("bulk.bottles", { count: total.unplaced })} />
        )}
        {total.withoutBottles > 0 && (
          <Line label={t("bulk.doneWished")} value={String(total.withoutBottles)} />
        )}
        <Line label={t("bulk.doneSkipped")} value={String(o.skipped)} testid="done-skipped" />
        <Line label={t("bulk.doneFailed")} value={String(o.failed)} testid="done-failed" />
        <Line
          label={t("bulk.donePhotos")}
          value={String(photoContributions)}
          testid="done-photos"
        />
      </dl>

      {/* The ways on come before the profiles: with twenty wines that list is long, and nobody should have to scroll
          past it to start the next batch. */}
      <div className="flex w-full max-w-sm flex-col gap-3">
        <Button size="lg" block onClick={onNewBatch} data-testid="bulk-new-batch">
          {t("series.newBatch")}
        </Button>
        <Link
          href="/cellar"
          className={buttonStyles({ variant: "secondary", size: "lg", block: true })}
        >
          {tAdd("seeCellar")}
        </Link>
        {(o.skipped > 0 || o.failed > 0) && (
          <Button variant="ghost" size="lg" block onClick={onBack}>
            {t("bulk.doneBack")}
          </Button>
        )}
      </div>

      {/* The wines' AI profiles: reused where one exists, written one by one where not, never in the way. */}
      <BulkProfiles scope={scope} items={items} />

      {/* The prices these wines, and the ones that were here already, do not have yet: only after a tap. */}
      {!nothing && <MissingPrices scope={scope} />}
    </section>
  );
}

function Line({ label, value, testid }: { label: string; value: string; testid?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3" data-testid={testid}>
      <dt className="min-w-0 text-body text-ink-2">{label}</dt>
      {/* a line with nothing to report is there (it says "none"), and steps back */}
      <dd
        className={cn(
          "shrink-0 text-body tnum",
          value === "0" ? "text-ink-2" : "font-medium text-ink",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Bulk Scan is not part of this household's plan (only where the deployment restricts it: by default it is open to
 * everyone). Said plainly, without a price: nothing is sold here yet. Single scanning stays as it is.
 */
export function BulkGateSheet({
  open,
  onClose,
  reason,
}: {
  open: boolean;
  onClose: () => void;
  reason: "premium_required" | "unavailable";
}) {
  const t = useTranslations("scan");
  return (
    <Sheet open={open} onClose={onClose} title={t(`bulk.gate.${reason}.title`)}>
      <div className="flex flex-col gap-4" data-testid="bulk-gate" data-reason={reason}>
        <p className="text-body text-ink-2 text-pretty">{t(`bulk.gate.${reason}.body`)}</p>
        {reason === "premium_required" && (
          <ul className="flex flex-col gap-2 text-body text-ink">
            {(["one", "two", "three"] as const).map((key) => (
              <li key={key} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent text-accent-ink"
                >
                  <CheckIcon size={12} />
                </span>
                {t(`bulk.gate.points.${key}`)}
              </li>
            ))}
          </ul>
        )}
        <Button block size="lg" onClick={onClose}>
          {t("bulk.gate.ok")}
        </Button>
      </div>
    </Sheet>
  );
}

/** A photo of the batch, looked at from the capture tray: take it out, or take it again. */
export function TrayPhotoSheet({
  item,
  readOnly = false,
  onClose,
  onRemove,
  onRetake,
}: {
  item: QueueItem | null;
  /** This tab only looks (the batch is written in another one): the photo is shown, nothing can be done to it. */
  readOnly?: boolean;
  onClose: () => void;
  onRemove: (item: QueueItem) => void;
  /** Takes it out and goes back to the camera for a new one. */
  onRetake: (item: QueueItem) => void;
}) {
  const t = useTranslations("scan");
  const removable = !!item && item.status !== "done" && !readOnly;
  return (
    <Sheet
      open={item !== null}
      onClose={onClose}
      title={item ? t("series.photoN", { n: item.n }) : ""}
      description={item ? headline(item, t) : undefined}
    >
      {item && (
        <div className="flex flex-col gap-4" data-testid="tray-photo">
          <div className="grid place-items-center rounded-[20px] bg-hero p-3">
            {item.preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local preview of a photo just taken
              <img
                src={item.preview}
                alt={t("photoAlt")}
                className="max-h-[40vh] w-auto max-w-full rounded-[12px] object-contain"
              />
            ) : item.result ? (
              <LabelImage
                image={item.result.image}
                size="photo"
                alt={t("photoAlt")}
                className="max-h-[40vh] w-auto max-w-full rounded-[12px] object-contain"
              />
            ) : null}
          </div>
          {removable && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" block onClick={() => onRetake(item)}>
                {t("bulk.retake")}
              </Button>
              <Button variant="danger" block onClick={() => onRemove(item)}>
                {t("bulk.removePhoto")}
              </Button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
