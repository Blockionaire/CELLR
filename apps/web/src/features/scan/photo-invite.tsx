"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import {
  BOTTLE_PHOTO_MAX,
  contributionView,
  ERROR_MESSAGES,
  type AddBottlesResult,
  type BottlePhotoResult,
  type ContributionState,
} from "@cellr/domain";
import {
  contributionKey,
  PhotoPicker,
  RewardPill,
  TooSmallPhotoError,
  useRefusalText,
  useSendBottlePhoto,
  type PickedPhoto,
} from "@/features/cellar/bottle-photo";
import { track } from "@/lib/analytics";
import { api, ApiError, errorMessage, limitOf } from "@/lib/api";
import { limitMessage } from "@/lib/limit-message";
import { UnreadablePhotoError } from "@/lib/photo";
import { Button } from "@/ui/button";
import { CloseIcon } from "@/ui/icons";
import { spring } from "@/ui/motion";
import { Sheet } from "@/ui/sheet";
import { BottleOutline, FramedBottle } from "./bottle-guide";
import { inRoleOrder, sendable } from "./photo-slots";

/**
 * "Make your bottle visible in CELLR" (Unified Scan, PR 3; Scanner 2.0): while the scan is reviewed, an optional
 * invitation to photograph the whole bottle for the 2D bottle library: the front is enough, the back and an extra
 * view are welcome. Never a step: the bottles are added whatever is done with it. The photos chosen stay on the
 * device (their previews are local) until the bottles are saved, and are then sent with the explicit yes given here,
 * to the vintage just added (see `useSendKeptPhotos`). Nothing is sent for a wine that has a picture already, or
 * that the person sent photos of before. The whole lifecycle: docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md.
 */

/** Steps of the invitation, for the analytics event (words only: never a wine, a photo or a person). */
export type InviteStep = "shown" | "accepted" | "later" | "kept" | "sent" | "failed" | "not_needed";

export const trackInvite = (
  step: InviteStep,
  props: { photos?: number; wine?: "existing" | "new"; mode?: string } = {},
) =>
  track("bottle_photo_invite", {
    step,
    ...(props.photos !== undefined ? { photos: props.photos } : {}),
    ...(props.wine ? { wine: props.wine } : {}),
    ...(props.mode ? { mode: props.mode } : {}),
  });

/** Where I stand with a wine's bottle photos, asked only when there is a wine to ask about. */
function useStatusOf(wineId: string | null) {
  return useQuery({
    queryKey: contributionKey(wineId ?? "none"),
    queryFn: async (): Promise<ContributionState | null> => {
      const { items } = await api.get<{ items: ContributionState[] | null }>(
        `/bottle-photos/status?wine=${encodeURIComponent(wineId!)}`,
      );
      return items?.find((s) => s.wineId === wineId) ?? null;
    },
    enabled: wineId !== null,
    staleTime: 60_000,
  });
}

/** The name of each place of a contribution, as the picker shows it. */
const SLOT_LABEL = { front: "slotFront", back: "slotBack", extra: "slotExtra" } as const;

/**
 * The invitation on the review. `wine`: the wine chosen ("new": one that will be created with the bottles; null: not
 * chosen yet, nothing shown). `hasArt`: the wine found already has a published picture. `open`: this scan flow has not
 * answered the invitation yet ("Maybe later", or photos sent): once answered it is not asked again in the flow.
 *
 * Shown only for a wine that still needs photos from this person: never for one with a picture (`hasArt`, or the
 * status `published`), one they sent photos of (`submitted`), or one they were rewarded for (`contributionView`);
 * and for an existing wine only once that status is known, so it never appears and disappears.
 *
 * Until it is answered it is one compact block in either variant (about 100 px: it has to be seen on the review's
 * first screen, above the "Add" bar): the bottle in its frame, a title, one line on what a photo becomes, "Add
 * photos" and a button to skip. Skipping is one tap; it only reports the step ("later"): whoever renders this decides
 * what `open` is next. The fuller explanation, the three places, the framing guide and the checks are in the sheet.
 *
 * `variant` decides the wording, and what is shown once photos are kept: "card" (the default) shows the photos with
 * their places; "compact" stays one quiet row, for a review that comes round many times (a bulk scan's items). Both
 * open the same sheet, keep the same photos and report the same steps.
 *
 * Points are shown only when the status says they are still to be earned; nothing is promised for a wine that does
 * not exist yet.
 */
export function ScanPhotoInvite({
  wine,
  hasArt,
  open,
  kept,
  onKeep,
  onStep,
  variant = "card",
}: {
  wine: { id: string } | "new" | null;
  hasArt: boolean;
  open: boolean;
  /** Photos chosen here and kept for after the save (with the yes), in sending order: front, back, extra. */
  kept: PickedPhoto[];
  onKeep: (photos: PickedPhoto[]) => void;
  /** A step of the invitation, with how many photos are kept by it. */
  onStep: (step: InviteStep, photos: number) => void;
  variant?: "card" | "compact";
}) {
  const t = useTranslations("scanPhotoInvite");
  const tp = useTranslations("bottlePhoto");
  const heading = useId();
  const status = useStatusOf(wine && wine !== "new" ? wine.id : null);
  const [sheet, setSheet] = useState(false);
  const view = contributionView(status.data ?? null);
  const eligible = wine === "new" || (wine !== null && !hasArt && status.isSuccess && view.invite);
  const visible = kept.length > 0 || (open && eligible);
  const has = kept.length > 0;

  const shown = useRef(false);
  useEffect(() => {
    if (visible && !shown.current && kept.length === 0) {
      shown.current = true;
      onStep("shown", 0);
    }
  }, [visible, kept.length, onStep]);

  // After keeping, the button that opened the sheet may be gone ("Add photos" became "Change photos"): focus goes to
  // what took its place rather than to the top of the page.
  const section = useRef<HTMLElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current || sheet) return;
    refocus.current = false;
    section.current?.querySelector<HTMLButtonElement>("[data-refocus]")?.focus();
  }, [sheet, has]);

  if (!visible && !sheet) return null;

  const choose = () => {
    if (!has) onStep("accepted", 0);
    setSheet(true);
  };
  const skip = () => {
    if (has) onKeep([]);
    onStep("later", 0);
  };
  const keepSheet = (
    <KeepPhotosSheet
      open={sheet}
      initial={kept}
      onClose={() => setSheet(false)}
      onKeep={(photos) => {
        onKeep(photos);
        onStep("kept", photos.length);
        setSheet(false);
        refocus.current = true;
      }}
    />
  );
  const common = {
    "aria-labelledby": heading,
    "data-testid": "scan-photo-invite",
    "data-variant": variant,
    "data-state": has ? "kept" : "ask",
  } as const;

  // One element in every state, with the sheet always its second child: keeping photos must not unmount the open
  // sheet (it has to close properly) and focus must have somewhere to return to.
  //
  // Not answered yet: one compact block for both variants, small enough to sit on the review's first screen above the
  // "Add" bar. The drawing says what is asked (the whole bottle in the frame), the line what it becomes; everything
  // else (the three places, the framing guide, the checks) is in the sheet.
  return (
    <motion.section
      ref={section}
      {...common}
      // arrives once, quietly; under reduced motion the app-wide MotionConfig leaves only the fade
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring.glide}
      className={
        !has
          ? "flex items-stretch gap-3 rounded-card bg-raised/60 p-1.5 ring-1 ring-hairline"
          : variant === "compact"
            ? "flex items-center gap-2 rounded-card bg-raised/60 py-1 pl-3 pr-1 ring-1 ring-hairline"
            : "flex flex-col gap-3 rounded-card bg-raised/60 p-4 ring-1 ring-hairline"
      }
    >
      <div className="contents">
        {!has ? (
          <>
            <span
              aria-hidden="true"
              className="grid w-12 shrink-0 place-items-center rounded-[16px] bg-hero"
            >
              <FramedBottle className="h-14" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-start gap-1">
                <h3
                  id={heading}
                  className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 py-1 text-small font-medium text-ink text-pretty"
                >
                  {t(variant === "compact" ? "compactTitle" : "title")}
                  {wine !== "new" && view.reward !== null && <RewardPill points={view.reward} />}
                </h3>
                <button
                  type="button"
                  aria-label={t(variant === "compact" ? "compactDismiss" : "later")}
                  onClick={skip}
                  className="grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition-colors duration-150 hover:text-ink"
                >
                  <CloseIcon className="size-4" />
                </button>
              </div>
              <div className="flex items-center gap-2 pb-0.5 pr-1.5">
                <p className="min-w-0 flex-1 text-caption text-ink-2 text-pretty">{t("pitch")}</p>
                <Button size="sm" variant="secondary" className="h-11 shrink-0" onClick={choose}>
                  {t("compactAdd")}
                </Button>
              </div>
            </div>
          </>
        ) : variant === "compact" ? (
          <>
            <span aria-hidden="true" className="grid h-9 w-5 shrink-0 place-items-center">
              <BottleOutline className="h-9 text-accent-fg" />
            </span>
            <h3
              id={heading}
              className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-ink text-pretty"
            >
              {t("compactKept", { count: kept.length })}
            </h3>
            <Button
              data-refocus=""
              size="sm"
              variant="secondary"
              className="h-11 shrink-0"
              onClick={choose}
            >
              {t("compactChange")}
            </Button>
            <button
              type="button"
              aria-label={t("compactRemove")}
              onClick={skip}
              className="grid size-11 shrink-0 place-items-center rounded-full text-ink-3 transition-colors duration-150 hover:text-ink"
            >
              <CloseIcon className="size-4" />
            </button>
          </>
        ) : (
          <>
            <div>
              <h3 id={heading} className="font-display text-title text-ink text-balance">
                {t("title")}
              </h3>
              <p className="mt-1 text-small text-ink-2 text-pretty">
                {t("keptBody", { count: kept.length })}
              </p>
            </div>
            <ul className="grid grid-cols-3 gap-2" data-testid="scan-photo-kept">
              {inRoleOrder(kept).map((p) => {
                const slot = tp(SLOT_LABEL[p.role]);
                return (
                  <li key={p.url} data-slot={p.role}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local preview, not sent yet */}
                    <img
                      src={p.url}
                      alt={t("previewAlt", { slot })}
                      className="aspect-[3/4] w-full rounded-[14px] bg-raised object-cover ring-1 ring-hairline"
                    />
                    <p
                      aria-hidden="true"
                      className="mt-1 text-center text-caption font-medium text-ink"
                    >
                      {slot}
                    </p>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button
                data-refocus=""
                size="sm"
                variant="secondary"
                className="h-11"
                onClick={choose}
              >
                {t("change")}
              </Button>
              <Button size="sm" variant="ghost" className="h-11" onClick={skip}>
                {t("removeAll")}
              </Button>
            </div>
          </>
        )}
      </div>
      {keepSheet}
    </motion.section>
  );
}

/** The same choosing as the wine page's sheet, but nothing is sent: the photos are kept for after the save. */
function KeepPhotosSheet({
  open,
  initial,
  onClose,
  onKeep,
}: {
  open: boolean;
  initial: PickedPhoto[];
  onClose: () => void;
  onKeep: (photos: PickedPhoto[]) => void;
}) {
  const t = useTranslations("scanPhotoInvite");
  return (
    <Sheet open={open} onClose={onClose} title={t("sheetTitle")}>
      {open && <KeepPhotosBody initial={initial} onKeep={onKeep} />}
    </Sheet>
  );
}

function KeepPhotosBody({
  initial,
  onKeep,
}: {
  initial: PickedPhoto[];
  onKeep: (photos: PickedPhoto[]) => void;
}) {
  const t = useTranslations("scanPhotoInvite");
  const [picked, setPicked] = useState<PickedPhoto[]>(initial);
  // photos kept before are already agreed to; new ones are agreed to again with them
  const [consent, setConsent] = useState(initial.length > 0);

  // Previews made in this sheet and not kept by it (the sheet closed without "keep", or the photo taken out again)
  // are released when the sheet goes. Photos that were kept before belong to the review, which releases them itself.
  const made = useRef(new Map<string, PickedPhoto>());
  const keeping = useRef<PickedPhoto[]>([]);
  useEffect(() => {
    const previews = made.current;
    return () => {
      const stay = new Set(keeping.current.map((p) => p.url));
      for (const url of previews.keys()) if (!stay.has(url)) URL.revokeObjectURL(url);
      previews.clear();
    };
  }, []);

  return (
    <div className="flex flex-col gap-4" data-testid="scan-photo-sheet">
      {/* what the photo is for, in full: the invitation itself has room for one line only */}
      <p className="text-body text-ink text-pretty">{t("body")}</p>
      <p className="text-small text-ink-2 text-pretty">{t("sheetBody")}</p>
      <PhotoPicker
        picked={picked}
        onPicked={(next) => {
          const before = new Set(initial.map((p) => p.url));
          for (const p of next) if (!before.has(p.url)) made.current.set(p.url, p);
          setPicked(next);
        }}
        // a removed photo's preview is released when the sheet or the review goes (it may still be the one kept)
        onDrop={() => undefined}
        consent={consent}
        onConsent={setConsent}
      />
      <Button
        block
        disabled={!sendable(picked) || picked.length > BOTTLE_PHOTO_MAX || !consent}
        onClick={() => {
          const ordered = inRoleOrder(picked);
          keeping.current = ordered;
          onKeep(ordered);
        }}
      >
        {t("keep", { count: Math.max(1, picked.length) })}
      </Button>
    </div>
  );
}

/** What became of the photos kept with a scan, once the bottles were added. */
export type SendOutcome =
  | { state: "sending" }
  | { state: "sent"; result: BottlePhotoResult }
  | { state: "not_needed" }
  | { state: "failed"; message: string };

/** What a send ended in (never still "sending"). */
export type SendResult = Exclude<SendOutcome, { state: "sending" }>;

/**
 * The vintages this page has already started an upload for. A try whose answer was lost (the connection dropped
 * after the server had recorded the photos) looks like a failure here; when the person tries again, the status says
 * "submitted", and this is how that is told apart from photos they sent some other day. Kept for the page's life.
 */
const tried = new Set<string>();

/** For tests: forget which uploads were started. */
export const forgetTries = () => tried.clear();

/**
 * What a send ended in, from what the server says now. `tried`: this page started an upload for the vintage before.
 *  - a picture is published: nothing was needed;
 *  - photos are there and this page tried before: the earlier try did arrive, so they are SENT, with what that
 *    contribution earned when the server says (`mine.points`; without it, no points are claimed);
 *  - photos are there and this page never tried: they were sent some other time, nothing is needed now;
 *  - anything else: not decided here (null), the photos are to be sent.
 */
export function arrivedOutcome(
  now: ContributionState | null,
  wasTried: boolean,
): SendResult | null {
  if (!now) return null;
  if (now.status === "published") return { state: "not_needed" };
  if (now.status !== "submitted") return null;
  if (!wasTried) return { state: "not_needed" };
  return {
    state: "sent",
    result: { id: now.mine?.id ?? "", points: now.mine?.points ?? 0, total: null },
  };
}

/**
 * Sends the photos kept with a scan, now that its bottles are saved: to the vintage just added, with the yes given on
 * the review. First asks where the person stands with the wine (the wine may turn out to be one with a picture, or
 * one they sent photos of before: the server keeps one wine per identity), and then sends nothing. A failure leaves
 * the bottles as they are and the photos on the device, to try again; a try again after an upload that did arrive
 * (only its answer was lost) says "sent", with the points it earned, not "not needed".
 */
export function useSendKeptPhotos() {
  const send = useSendBottlePhoto();
  const te = useTranslations();
  const locale = useLocale();
  const limitText = (e: unknown) => {
    const limit = limitOf(e);
    return limit ? limitMessage(limit, te, locale) : null;
  };
  const t = useTranslations("bottlePhoto");
  const refusal = useRefusalText();
  return async (added: AddBottlesResult, files: File[]): Promise<SendResult> => {
    const standing = async () => {
      const { items } = await api.get<{ items: ContributionState[] | null }>(
        `/bottle-photos/status?wine=${encodeURIComponent(added.wine.id)}`,
      );
      return items?.find((s) => s.wineId === added.wine.id) ?? null;
    };
    const wasTried = tried.has(added.vintageId);
    try {
      const decided = arrivedOutcome(await standing(), wasTried);
      if (decided) return decided;
      tried.add(added.vintageId);
      return {
        state: "sent",
        result: await send.mutateAsync({ vintageId: added.vintageId, files }),
      };
    } catch (e) {
      // Refused because photos of this wine are already there. If this page started an upload before (now, or a
      // moment ago in another tap), that upload arrived: say so, with its points. Otherwise nothing more to do.
      if (e instanceof ApiError && e.code === "CONFLICT") {
        const now = await standing().catch(() => null);
        return arrivedOutcome(now, wasTried) ?? { state: "not_needed" };
      }
      return {
        state: "failed",
        message:
          e instanceof UnreadablePhotoError
            ? t("unreadable")
            : e instanceof TooSmallPhotoError
              ? t("tooSmall")
              : (refusal(e) ?? limitText(e) ?? errorMessage(e, (k) => te(k), ERROR_MESSAGES)),
      };
    }
  };
}

/** On the "added" screen: the photos are on their way, sent (with the points, if earned), or can be tried again. */
export function KeptPhotosResult({
  outcome,
  onRetry,
}: {
  outcome: SendOutcome;
  onRetry: () => void;
}) {
  const t = useTranslations("scanPhotoInvite");
  const tp = useTranslations("bottlePhoto");
  return (
    <div
      role="status"
      data-testid="scan-photo-result"
      data-state={outcome.state}
      className="w-full max-w-sm rounded-card bg-raised/60 p-4 text-left"
    >
      {outcome.state === "sending" && <p className="text-body text-ink">{t("sending")}</p>}
      {outcome.state === "sent" && (
        <>
          <p className="text-body font-medium text-ink">{tp("thanks")}</p>
          <p className="mt-0.5 text-small text-ink-2" data-testid="scan-photo-sent">
            {outcome.result.points > 0
              ? tp("earned", { points: outcome.result.points })
              : t("sentNoPoints")}
          </p>
        </>
      )}
      {outcome.state === "not_needed" && <p className="text-small text-ink-2">{t("notNeeded")}</p>}
      {outcome.state === "failed" && (
        <>
          <p className="text-body text-ink">{t("failed")}</p>
          <p className="mt-0.5 text-small text-ink-2">{outcome.message}</p>
          <Button className="mt-3" size="sm" variant="secondary" onClick={onRetry}>
            {t("retry")}
          </Button>
        </>
      )}
    </div>
  );
}

/** Bottle photos of a batch that could not be sent, each with its own wine, until sent or let go. */
export interface PhotoRetry {
  key: string;
  added: AddBottlesResult;
  files: File[];
  wine: string;
}

export function KeptPhotoRetries({
  items,
  onChange,
  mode,
}: {
  items: PhotoRetry[];
  onChange: (update: (list: PhotoRetry[]) => PhotoRetry[]) => void;
  mode: string;
}) {
  const t = useTranslations("scanPhotoInvite");
  const sendKept = useSendKeptPhotos();
  const [busy, setBusy] = useState<string | null>(null);
  if (items.length === 0) return null;
  return (
    <ul className="mb-4 flex flex-col gap-2" data-testid="scan-photo-retries">
      {items.map((item) => (
        <li
          key={item.key}
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-raised p-3 ring-1 ring-hairline"
        >
          <p className="min-w-0 text-small text-ink">{t("retryFor", { wine: item.wine })}</p>
          <span className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={busy === item.key}
              onClick={async () => {
                if (busy) return;
                setBusy(item.key);
                const outcome = await sendKept(item.added, item.files);
                setBusy(null);
                if (outcome.state === "failed") return trackInvite("failed", { mode });
                trackInvite(outcome.state, { photos: item.files.length, mode });
                onChange((list) => list.filter((x) => x.key !== item.key));
              }}
            >
              {t("retry")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onChange((list) => list.filter((x) => x.key !== item.key))}
            >
              {t("dismiss")}
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
