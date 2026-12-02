"use client";

import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { CatalogScanNote } from "@/features/account/catalog-section";
import { LabelImage } from "@/features/cellar/label-image";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { CheckIcon } from "@/ui/icons";
import { spring } from "@/ui/motion";
import type { Camera } from "./camera";
import { ModeBar, type ScanMode } from "./modes";
import { bucketOf, type QueueItem } from "./queue";

/** Four gold corner brackets: the frame a label should fill. Decorative. */
export function FramingGuide({ className }: { className?: string }) {
  const corner = "absolute size-9 border-hero-gold";
  return (
    <span aria-hidden="true" className={cn("pointer-events-none absolute", className)}>
      <span
        className={cn(corner, "left-0 top-0 rounded-tl-[28px] border-l-[3px] border-t-[3px]")}
      />
      <span
        className={cn(corner, "right-0 top-0 rounded-tr-[28px] border-r-[3px] border-t-[3px]")}
      />
      <span
        className={cn(corner, "bottom-0 left-0 rounded-bl-[28px] border-b-[3px] border-l-[3px]")}
      />
      <span
        className={cn(corner, "bottom-0 right-0 rounded-br-[28px] border-b-[3px] border-r-[3px]")}
      />
    </span>
  );
}

/** What the capture screen needs of a Bulk Scan batch: its photos so far, and the way on to the workspace. */
export interface CaptureBatch {
  items: readonly QueueItem[];
  limit: number;
  /** "Done capturing": opens the batch workspace. */
  onReview: () => void;
  /** A photo in the tray was tapped (to look at it, take it out or take it again). */
  onOpen: (item: QueueItem) => void;
}

/**
 * The scanner as it opens: the viewfinder, the shutter in the thumb zone, and nothing in between. The mode switch
 * sits beside the title; in Bulk Scan the photos taken so far ride along in a small tray over the viewfinder's
 * foot, with a counter and the way on to the batch, so the camera never has to be left between two labels.
 */
export function Capture({
  camera,
  error,
  retry,
  mode,
  onMode,
  locked,
  onLocked,
  onFiles,
  batch,
  notice,
}: {
  camera: Camera;
  error: string | null;
  retry: File | null;
  mode: ScanMode;
  onMode: (mode: ScanMode) => void;
  /** Modes this household may not use yet, and what to do when one is chosen anyway. */
  locked?: readonly ScanMode[];
  onLocked?: (mode: ScanMode) => void;
  onFiles: (files: File[]) => void;
  /** The batch so far, in Bulk Scan. */
  batch?: CaptureBatch | undefined;
  /** A line above the viewfinder (an unfinished batch to go back to, being offline). */
  notice?: ReactNode;
}) {
  const t = useTranslations("scan");
  const { attach, state: cameraState, capture, start, retry: retryCamera } = camera;
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  const [flash, setFlash] = useState(0);
  const live = cameraState === "live";
  const bulk = mode === "batch";
  const count = batch?.items.length ?? 0;
  const full = !!batch && count >= batch.limit;
  // Where the label goes: the brackets, and whatever is said while there is no live picture, share this box.
  const framed = bulk && count > 0 ? "bottom-[38%]" : "bottom-[28%]";
  // With the tray in the picture the frame is lower: what is said in it keeps to the essentials.
  const crowded = bulk && count > 0;

  const pick = (multiple: boolean) => (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = ""; // choosing the same file again must work
    if (files.length > 0) onFiles(multiple ? files : files.slice(0, 1));
  };

  async function shoot() {
    // Without the live picture (not asked for, refused, none) the phone's own camera takes the photo.
    if (!live) return cameraInput.current?.click();
    // The tap is answered at once (a flash, a tick in the hand), before the frame is even encoded: taking the
    // picture must never feel like waiting for it.
    navigator.vibrate?.(12);
    setFlash((n) => n + 1);
    const file = await capture();
    if (!file) return cameraInput.current?.click();
    onFiles([file]);
  }

  const status =
    cameraState === "idle"
      ? t("camera.idle")
      : cameraState === "starting"
        ? t("camera.starting")
        : cameraState === "denied"
          ? t("camera.denied")
          : cameraState === "unavailable"
            ? t("camera.unavailable")
            : cameraState === "error"
              ? t("camera.error")
              : null;

  return (
    // One screen tall, whatever the phone: the shutter always sits in the thumb zone, above the tab bar.
    <div
      data-testid="capture"
      data-mode={mode}
      className="flex h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-var(--nav-height)-3rem)] min-h-[27rem] flex-col gap-3 lg:h-[min(80dvh,52rem)]"
    >
      {/* The phone's own camera and the photo library, opened by the buttons below. */}
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={pick(false)}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />
      <input
        ref={libraryInput}
        type="file"
        accept="image/*"
        multiple={bulk}
        onChange={pick(bulk)}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 font-display text-[1.75rem] leading-none">{t("title")}</h1>
        <ModeBar
          value={mode}
          onChange={onMode}
          {...(locked ? { locked } : {})}
          {...(onLocked ? { onLocked } : {})}
        />
      </div>
      {notice}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-card bg-raised p-3 ring-1 ring-hairline"
        >
          <p className="text-small text-ink">{error}</p>
          {retry && (
            <Button size="sm" onClick={() => onFiles([retry])}>
              {t("tryAgain")}
            </Button>
          )}
        </div>
      )}

      {/* The viewfinder fills what is left; the controls float in its lower edge. */}
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[28px] bg-hero text-hero-ink shadow-raised">
        <video
          ref={attach}
          playsInline
          muted
          autoPlay
          aria-label={t("camera.preview")}
          data-state={cameraState}
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity duration-300",
            live ? "opacity-100" : "opacity-0",
          )}
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/60"
        />
        <FramingGuide
          className={cn(
            // it makes room for the tray in one move, not a jump
            "inset-x-[14%] top-[16%] rounded-[28px] ring-1 ring-white/15 transition-[bottom,opacity] duration-300 ease-cellr motion-reduce:transition-none",
            framed,
            // without a live picture there is nothing to frame yet: the brackets step back for the invitation
            !live && "opacity-40",
          )}
        />
        <div className="absolute inset-x-4 top-3 flex items-start justify-center gap-3">
          <p className="min-w-0 text-balance text-center text-small text-hero-ink/90">
            {bulk ? t("bulk.captureHint") : t("tips")}
          </p>
        </div>
        {status && (
          // No live picture (yet): said inside the frame, where the eye already is. The first time, this is an
          // invitation with one obvious button; the shutter below works whatever is answered here.
          <div
            role="status"
            className={cn(
              "absolute inset-x-[10%] top-[16%] flex flex-col items-center justify-center gap-3 text-center",
              framed,
            )}
          >
            {cameraState !== "starting" && !crowded && (
              <span
                aria-hidden="true"
                className="grid size-12 place-items-center rounded-full bg-white/10 text-hero-gold ring-1 ring-hero-gold/40"
              >
                <CameraIcon off={cameraState !== "idle"} />
              </span>
            )}
            {cameraState === "idle" ? (
              <>
                <div>
                  <p className="font-display text-title text-hero-ink">{status}</p>
                  {!crowded && (
                    <p className="mt-1 text-small text-hero-ink/80 text-pretty">
                      {t("camera.idleHint")}
                    </p>
                  )}
                </div>
                <button type="button" onClick={start} className={cameraAction}>
                  {t("camera.start")}
                </button>
              </>
            ) : (
              <p
                className={cn(
                  "text-pretty text-hero-ink",
                  cameraState === "starting" ? "text-body text-hero-ink/80" : "text-small",
                )}
              >
                {status}
              </p>
            )}
            {(cameraState === "denied" || cameraState === "error") && (
              <button type="button" onClick={retryCamera} className={cameraAction}>
                {t("camera.retry")}
              </button>
            )}
          </div>
        )}
        {flash > 0 && (
          <span
            key={flash}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-white opacity-0 motion-safe:animate-[shutter_220ms_ease-out]"
          />
        )}

        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 pb-5 pt-3">
          {batch && count > 0 && <CaptureTray batch={batch} />}
          {/* Three fixed columns: whatever arrives beside it (the tray above, "Review"), the shutter never moves. */}
          <div className="grid grid-cols-3 items-center px-5">
            <button
              type="button"
              onClick={() => libraryInput.current?.click()}
              disabled={full}
              className="grid size-12 place-items-center justify-self-start rounded-full bg-white/15 text-hero-ink backdrop-blur-md transition-transform duration-150 ease-cellr active:scale-95 disabled:opacity-40"
            >
              <PhotosIcon />
              <span className="sr-only">{bulk ? t("series.choosePhotos") : t("choosePhoto")}</span>
            </button>
            <button
              type="button"
              onClick={() => void shoot()}
              disabled={full}
              aria-label={t("takePhoto")}
              data-testid="shutter"
              className="grid size-[4.75rem] place-items-center justify-self-center rounded-full ring-[3px] ring-white/85 transition-transform duration-150 ease-cellr active:scale-95 disabled:opacity-40"
            >
              <span className="block size-[3.9rem] rounded-full bg-hero-ink shadow-raised" />
            </button>
            {batch && count > 0 ? (
              <button
                type="button"
                onClick={batch.onReview}
                data-testid="capture-review"
                className="flex h-12 items-center gap-1.5 justify-self-end rounded-full bg-hero-ink pl-3.5 pr-2.5 text-small font-semibold text-accent shadow-raised transition-transform duration-150 ease-cellr active:scale-95 dark:text-canvas"
              >
                {t("bulk.review")}
                <span
                  key={count}
                  aria-hidden="true"
                  className="pop-in grid min-w-6 place-items-center rounded-full bg-accent px-1.5 py-0.5 text-caption text-accent-ink tnum"
                >
                  {count}
                </span>
                <span className="sr-only">{t("bulk.reviewCount", { count })}</span>
              </button>
            ) : (
              <span />
            )}
          </div>
        </div>
      </div>
      {full ? (
        <p role="status" className="text-center text-caption text-ink-2">
          {t("bulk.full", { limit: batch.limit })}
        </p>
      ) : (
        <p className="text-center text-caption text-ink-3">{t("privacy")}</p>
      )}
      <CatalogScanNote />
    </div>
  );
}

/**
 * The photos of the batch so far, in a row over the viewfinder's foot: the newest slides in at the end, each shows
 * how far it is (being read, ready, to check, not read), and a tap opens it to take it out or take it again.
 */
function CaptureTray({ batch }: { batch: CaptureBatch }) {
  const t = useTranslations("scan");
  const row = useRef<HTMLUListElement>(null);
  const count = batch.items.length;
  // The newest photo is always in view: the row follows it.
  useEffect(() => {
    const el = row.current;
    if (el) el.scrollTo({ left: el.scrollWidth, behavior: "auto" });
  }, [count]);
  // One function for every photo, for as long as the tray lives: a photo whose reading has not changed is not drawn
  // again when another one's has (twenty photos, two readings at a time).
  const openNow = useRef(batch.onOpen);
  useEffect(() => {
    openNow.current = batch.onOpen;
  });
  const open = useCallback((item: QueueItem) => openNow.current(item), []);
  return (
    <div className="flex items-center gap-2 pl-5" data-testid="capture-tray">
      <p
        className="shrink-0 rounded-full bg-black/35 px-2.5 py-1 text-caption font-semibold text-hero-ink backdrop-blur-md tnum"
        aria-live="polite"
        data-testid="capture-count"
      >
        {/* the number ticks as the photo lands: one gesture from the shutter to here */}
        <span key={count} aria-hidden="true" className="pop-in inline-block">
          {count}/{batch.limit}
        </span>
        <span className="sr-only">{t("bulk.counter", { count, limit: batch.limit })}</span>
      </p>
      <ul
        ref={row}
        aria-label={t("bulk.trayLabel")}
        className="scrollbar-none flex min-w-0 flex-1 gap-2 overflow-x-auto py-1 pr-5"
      >
        <AnimatePresence initial={false}>
          {batch.items.map((item) => (
            <TrayItem
              key={item.id}
              item={item}
              label={t("bulk.trayItem", { n: item.n, state: t(`bulk.dot.${dotOf(item)}`) })}
              onOpen={open}
            />
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}

/** One photo in the tray. It drops in from the viewfinder above it and settles; nothing else in the row moves. */
const TrayItem = memo(function TrayItem({
  item,
  label,
  onOpen,
}: {
  item: QueueItem;
  label: string;
  onOpen: (item: QueueItem) => void;
}) {
  return (
    <motion.li
      initial={{ opacity: 0, scale: 0.5, y: -18 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.6 }}
      transition={spring.snap}
      className="shrink-0"
      data-status={item.status}
    >
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={label}
        className="relative block size-12 rounded-[12px] ring-1 ring-white/40 transition-transform duration-150 ease-cellr active:scale-95"
      >
        <TrayThumb item={item} />
        <TrayDot item={item} />
      </button>
    </motion.li>
  );
});

type Dot = "reading" | "ready" | "attention" | "failed" | "added" | "out";
const dotOf = (item: QueueItem): Dot => {
  if (item.status === "failed") return "failed";
  const bucket = bucketOf(item);
  return bucket === "processing"
    ? "reading"
    : bucket === "added"
      ? "added"
      : bucket === "skipped"
        ? "out"
        : bucket === "attention"
          ? "attention"
          : "ready";
};

function TrayThumb({ item }: { item: QueueItem }) {
  const className = cn(
    "size-12 rounded-[12px] object-cover",
    dotOf(item) === "out" && "opacity-40",
  );
  if (item.preview)
    // eslint-disable-next-line @next/next/no-img-element -- a local preview of a photo just taken
    return <img src={item.preview} alt="" className={className} />;
  if (item.result)
    return <LabelImage image={item.result.image} size="thumb" className={className} />;
  return <span aria-hidden="true" className={cn(className, "block bg-white/15")} />;
}

/** How far the photo is, as a small mark on its corner (said in words on the button itself). */
function TrayDot({ item }: { item: QueueItem }) {
  const dot = dotOf(item);
  if (dot === "out") return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute -right-1 -top-1 grid size-[1.125rem] place-items-center rounded-full ring-2 ring-black/30",
        dot === "reading" && "bg-white/85",
        (dot === "ready" || dot === "added") && "bg-hero-gold text-black",
        dot === "attention" && "bg-hero-ink text-accent",
        dot === "failed" && "bg-danger text-white",
      )}
    >
      {dot === "reading" && (
        <span className="size-2.5 animate-spin rounded-full border-[1.5px] border-black/60 border-t-transparent motion-reduce:animate-none" />
      )}
      {(dot === "ready" || dot === "added") && <CheckIcon size={11} />}
      {(dot === "attention" || dot === "failed") && (
        <span className="text-[0.65rem] font-bold leading-none">!</span>
      )}
    </span>
  );
}

function PhotosIcon() {
  return (
    <svg
      width={22}
      height={22}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="9" cy="10" r="1.75" />
      <path d="m21 16-5.5-5.5L6 20" />
    </svg>
  );
}

/** The one thing to tap inside the viewfinder: gold on the deep wine, the same in both themes. */
const cameraAction =
  "inline-flex h-12 items-center justify-center rounded-full bg-hero-gold px-6 text-body font-medium text-[#1a1012] shadow-raised transition-transform duration-150 ease-cellr active:scale-[0.98]";

/** A camera, or a camera that is not there (`off`: a stroke through it). */
function CameraIcon({ off = false }: { off?: boolean }) {
  return (
    <svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.2-1.8h6.2L16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" />
      <circle cx="12" cy="12.5" r="3.4" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}
