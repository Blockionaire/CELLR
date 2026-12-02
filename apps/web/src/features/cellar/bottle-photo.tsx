"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BOTTLE_PHOTO_LIMITS,
  bottlePhotoRefusal,
  contributionView,
  ERROR_MESSAGES,
  parsePhotoRoles,
  type BottlePhotoResult,
  type BottlePhotoWithdrawal,
  type ContributionState,
} from "@cellr/domain";
import { BottleGuide, BottleOutline } from "@/features/scan/bottle-guide";
import {
  inspectPhoto,
  mainIssue,
  type PhotoQuality,
  type QualityIssue,
} from "@/features/scan/photo-quality";
import {
  bySlot,
  canFill,
  duplicateOf,
  fingerprint,
  inRoleOrder,
  nextRole,
  PHOTO_ROLES,
  place,
  sendable,
  type PhotoRole,
} from "@/features/scan/photo-slots";
import { api, ApiError, errorMessage } from "@/lib/api";
import { preparePhoto, UnreadablePhotoError } from "@/lib/photo";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { Sheet } from "@/ui/sheet";

/**
 * A photo chosen, with its local preview address (released when it goes), the place it has in the contribution
 * (front, back or extra view) and a fingerprint of its bytes (so the same file is not chosen twice). The last two
 * are set by `PhotoPicker`; neither is sent.
 */
export interface PickedPhoto {
  file: File;
  url: string;
  role?: PhotoRole;
  hash?: string;
}
type Picked = PickedPhoto;

/**
 * A photo that, made ready for sending, is under the server's smallest size. The server would refuse it and the whole
 * contribution with it, so it is stopped before anything is uploaded. The picker normally refuses such a photo when
 * it is chosen; this is the same rule on the exact size that is sent, for where the picker could not look.
 */
export class TooSmallPhotoError extends Error {
  constructor() {
    super("photo too small");
    this.name = "TooSmallPhotoError";
  }
}

/** Where I stand with a wine's bottle photos (any vintage), read from the server: the same on every device. */
export const contributionKey = (wineId: string) => ["bottle-photo-status", wineId] as const;

export function useContributionStatus(wineId: string) {
  return useQuery({
    queryKey: contributionKey(wineId),
    queryFn: async (): Promise<ContributionState | null> => {
      const { items } = await api.get<{ items: ContributionState[] | null }>(
        `/bottle-photos/status?wine=${encodeURIComponent(wineId)}`,
      );
      return items?.find((s) => s.wineId === wineId) ?? null;
    },
    staleTime: 60_000,
  });
}

/**
 * The place each chosen file was given in the picker (front, back, extra), remembered beside the file itself so it
 * is still known when only the files are handed on (the scan keeps `File`s until the bottles are saved). Held only
 * as long as the file.
 */
const placed = new WeakMap<File, PhotoRole>();

/** Remembers the place of each of these photos (the picker does, whenever a photo is placed). */
export function notePlaces(photos: readonly { file: File; role?: PhotoRole }[]) {
  for (const photo of photos) if (photo.role) placed.set(photo.file, photo.role);
}

/**
 * The roles to send with these files: one per file, as the picker placed them, when every file has one and together
 * they make a contribution (one front, nothing twice). Otherwise none are sent, and the server reads the order as it
 * always did; a role is never made up here.
 */
export function rolesOf(files: readonly File[]): PhotoRole[] | null {
  const roles = files.map((f) => placed.get(f));
  const checked = parsePhotoRoles(roles, files.length);
  return checked === "invalid" ? null : checked;
}

/** The sentence for a refusal the server explains (the same photo twice, a photo it could not use before…). */
export function useRefusalText() {
  const t = useTranslations("bottlePhoto");
  return (e: unknown): string | null => {
    const known = e instanceof ApiError ? bottlePhotoRefusal(e.serverMessage) : null;
    return known ? t(`refusal.${known}`) : null;
  };
}

/**
 * Sends one contribution of 1 to 3 bottle photos with the explicit yes, in the order given (front first:
 * `inRoleOrder`), each with the place it was given (`rolesOf`): the server stores the role, and still numbers the
 * photos as they arrive. Afterwards (sent, or refused because one was already sent) my points and every contribution
 * status are read again, and Home's invitation with them.
 */
export function useSendBottlePhoto() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: ["points"] });
    void queryClient.invalidateQueries({ queryKey: ["bottle-photo-status"] });
    router.refresh();
  };
  return useMutation({
    mutationFn: async ({ vintageId, files }: { vintageId: string; files: File[] }) => {
      const prepared = await Promise.all(files.map((f) => preparePhoto(f)));
      if (prepared.some((p) => Math.min(p.width, p.height) < BOTTLE_PHOTO_LIMITS.minEdge))
        throw new TooSmallPhotoError();
      const form = new FormData();
      prepared.forEach((p, i) => form.append("photo", p.photo, `bottle-${i + 1}.jpg`));
      // one role per photo, in the same order; none when they are not all known
      for (const role of rolesOf(files) ?? []) form.append("role", role);
      form.set("vintageId", vintageId);
      form.set("consent", "true");
      return api.upload<BottlePhotoResult>("/bottle-photos", form);
    },
    onSuccess: settle,
    onError: (e) => {
      if (e instanceof ApiError && e.code === "CONFLICT") settle();
    },
  });
}

/**
 * The sheet itself: 1 to 3 photos (the whole bottle, the labels close up), sent together with one explicit yes that
 * CELLR may use them to make and show a 2D bottle picture of this wine. The photos themselves are never shown in the
 * app. Opened by the wine page, Home's invitation and the bottle-added screen alike.
 */
export function BottlePhotoSheet({
  open,
  onClose,
  vintageId,
  wine,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  vintageId: string;
  wine: string;
  /** Called once the photos are sent and recorded. */
  onSent?: () => void;
}) {
  const t = useTranslations("bottlePhoto");
  const te = useTranslations();
  const refusal = useRefusalText();
  const send = useSendBottlePhoto();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<BottlePhotoResult | null>(null);

  // each preview's local address goes when its photo does (removed, sent, the sheet closed or the page left)
  const urls = useRef<Picked[]>([]);
  useEffect(() => {
    urls.current = picked;
  }, [picked]);
  useEffect(() => () => urls.current.forEach((p) => URL.revokeObjectURL(p.url)), []);
  const drop = (gone: Picked[]) => gone.forEach((p) => URL.revokeObjectURL(p.url));

  const close = () => {
    onClose();
    drop(picked);
    setPicked([]);
    setConsent(false);
    setError(null);
    setDone(null);
  };

  async function submit() {
    if (!sendable(picked) || !consent || send.isPending) return;
    setError(null);
    try {
      // front, back, extra: the order is all the server keeps of a photo's role
      const files = inRoleOrder(picked).map((p) => p.file);
      setDone(await send.mutateAsync({ vintageId, files }));
      onSent?.();
      drop(picked);
      setPicked([]);
    } catch (e) {
      // the photos and the yes stay, so sending can simply be tried again
      setError(
        e instanceof UnreadablePhotoError
          ? t("unreadable")
          : e instanceof TooSmallPhotoError
            ? t("tooSmall")
            : (refusal(e) ??
              (e instanceof ApiError && e.code === "CONFLICT"
                ? t("alreadySent")
                : errorMessage(e, (k) => te(k), ERROR_MESSAGES))),
      );
    }
  }

  return (
    <Sheet open={open} onClose={close} title={t("sheetTitle")}>
      {done ? (
        <div
          className="flex flex-col items-center gap-3 text-center"
          data-testid="bottle-photo-done"
        >
          <span
            aria-hidden="true"
            className="grid size-14 place-items-center rounded-full bg-accent font-display text-headline text-accent-ink motion-safe:animate-[pop-in_520ms_var(--ease-spring)_both]"
          >
            ✓
          </span>
          <p className="font-display text-headline text-ink">{t("thanks")}</p>
          <p className="text-body text-ink-2 text-pretty">
            {done.points > 0 ? t("earned", { points: done.points }) : t("alreadyEarned")}
          </p>
          {done.total !== null && (
            <p className="text-small text-ink-3" data-testid="points-total">
              {t("total", { points: done.total })}
            </p>
          )}
          <Button block onClick={close}>
            {t("close")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-body text-ink-2 text-pretty">{t("body", { wine })}</p>
          <PhotoPicker
            picked={picked}
            onPicked={(next) => {
              setError(null);
              setPicked(next);
            }}
            onDrop={drop}
            consent={consent}
            onConsent={setConsent}
          />
          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
          <Button
            block
            disabled={!sendable(picked) || !consent}
            loading={send.isPending}
            onClick={() => void submit()}
          >
            {t("send", { count: Math.max(1, picked.length) })}
          </Button>
        </div>
      )}
    </Sheet>
  );
}

/** "+10 points", only for someone the ledger has not rewarded for this wine yet. */
export function RewardPill({ points }: { points: number }) {
  const t = useTranslations("bottlePhoto");
  return (
    <span className="inline-flex items-center rounded-full bg-accent/15 px-2.5 py-0.5 text-caption font-semibold text-accent-fg tnum">
      {t("reward", { points })}
    </span>
  );
}

/**
 * Helping CELLR picture a wine, on the wine's page, by where I stand with it: the request (with the one-time reward
 * when it is still to be earned), a quiet "photos received" once I sent some (with what I actually earned), a renewed
 * request after a rejection, nothing once the wine has a picture.
 */
export function BottlePhotoContribution({
  vintageId,
  wineId,
  wine,
}: {
  vintageId: string;
  wineId: string;
  wine: string;
}) {
  const t = useTranslations("bottlePhoto");
  const status = useContributionStatus(wineId);
  const [open, setOpen] = useState(false);
  // while the status is read, nothing: a request that disappears a moment later would be worse
  if (status.isPending) return null;
  const view = contributionView(status.data ?? null);
  const sheet = (
    <BottlePhotoSheet
      open={open}
      onClose={() => setOpen(false)}
      vintageId={vintageId}
      wine={wine}
    />
  );
  // Always in the same place beside what is shown, so it keeps its state (and its thank-you) when that changes.
  const content =
    view.show === "none" ? null : view.show === "received" ? (
      <div data-testid="bottle-photo-received">
        <p className="text-body text-ink">{t("receivedTitle")}</p>
        <p className="text-small text-ink-2">
          {t("receivedBody")}
          {view.earned > 0 && <> {t("receivedPoints", { points: view.earned })}</>}
        </p>
        {status.data?.mine?.withdrawable && (
          <WithdrawPhotos wineId={wineId} mine={status.data.mine} />
        )}
      </div>
    ) : (
      <div data-testid="bottle-photo-ask" data-state={view.show}>
        <p className="flex flex-wrap items-center gap-2 text-body text-ink">
          {view.show === "again" ? t("againTitle") : t("title")}
          {view.reward !== null && <RewardPill points={view.reward} />}
        </p>
        <p className="text-small text-ink-2">
          {view.show === "again" ? t("againBody") : t("teaser")}
          {view.show === "again" && view.earned > 0 && <> {t("againNoPoints")}</>}
        </p>
        <Button className="mt-2" size="sm" variant="secondary" onClick={() => setOpen(true)}>
          {t("open")}
        </Button>
      </div>
    );
  return (
    <>
      {content}
      {sheet}
    </>
  );
}

/**
 * "Withdraw my photos": quiet, under the thank-you, only while the contribution is still waiting (the server says
 * so: `mine.withdrawable`). One tap opens a confirmation that says what goes (the photos, and the points they
 * earned) and what does not (a picture CELLR already published). Nothing is removed without the second tap.
 */
function WithdrawPhotos({
  wineId,
  mine,
}: {
  wineId: string;
  mine: NonNullable<ContributionState["mine"]>;
}) {
  const t = useTranslations("bottlePhoto");
  const te = useTranslations();
  const refusal = useRefusalText();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState<BottlePhotoWithdrawal | null>(null);
  const withdraw = useMutation({
    mutationFn: () => api.delete<BottlePhotoWithdrawal>(`/bottle-photos/${mine.id}`),
    onSuccess: setGone,
  });
  // The status is read again only when the sheet closes: this component lives inside "photos received", which
  // disappears with the new status, and the confirmation of what happened would disappear with it.
  const close = () => {
    setOpen(false);
    withdraw.reset();
    if (gone || withdraw.isError) {
      void queryClient.invalidateQueries({ queryKey: ["points"] });
      void queryClient.invalidateQueries({ queryKey: contributionKey(wineId) });
      void queryClient.invalidateQueries({ queryKey: ["bottle-photo-status"] });
      router.refresh();
    }
    setGone(null);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="-mx-1 mt-1 inline-flex min-h-11 items-center rounded-control px-1 text-small text-ink-3 underline underline-offset-4 transition-colors duration-150 hover:text-ink"
        data-testid="bottle-photo-withdraw"
      >
        {t("withdraw")}
      </button>
      <Sheet open={open} onClose={close} title={t("withdrawTitle")}>
        {gone ? (
          <div className="flex flex-col gap-3" data-testid="bottle-photo-withdrawn" role="status">
            <p className="text-body text-ink">{t("withdrawn")}</p>
            {gone.points > 0 && (
              <p className="text-small text-ink-2">
                {t("withdrawnPoints", { points: gone.points })}
              </p>
            )}
            <Button block onClick={close}>
              {t("close")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3" data-testid="bottle-photo-withdraw-confirm">
            <p className="text-body text-ink-2 text-pretty">{t("withdrawBody")}</p>
            {mine.points > 0 && (
              <p className="text-small text-ink-2">
                {t("withdrawPoints", { points: mine.points })}
              </p>
            )}
            <p className="text-small text-ink-3 text-pretty">{t("withdrawKeeps")}</p>
            {withdraw.isError && (
              <p role="alert" className="text-small text-danger">
                {refusal(withdraw.error) ??
                  errorMessage(withdraw.error, (k) => te(k), ERROR_MESSAGES)}
              </p>
            )}
            <Button
              block
              variant="secondary"
              loading={withdraw.isPending}
              onClick={() => withdraw.mutate()}
            >
              {t("withdrawConfirm")}
            </Button>
            <Button block variant="ghost" onClick={close}>
              {t("withdrawCancel")}
            </Button>
          </div>
        )}
      </Sheet>
    </>
  );
}

/**
 * After bottles were added: an optional, clearly separate offer to send whole-bottle photos (not the label photo of a
 * scan), only to someone who has sent nothing for this wine and was never rewarded for it, and only once the status
 * is known (it never holds the screen up). Gone once sent.
 */
export function BottlePhotoOffer({
  vintageId,
  wineId,
  wine,
}: {
  vintageId: string;
  wineId: string;
  wine: string;
}) {
  const t = useTranslations("bottlePhoto");
  const status = useContributionStatus(wineId);
  const [open, setOpen] = useState(false);
  const view = contributionView(status.data ?? null);
  // the sheet stays while open, so its thank-you is seen even though the status changes underneath it
  if (!open && (!status.isSuccess || !view.invite)) return null;
  return (
    <div
      className="reveal w-full max-w-sm rounded-card bg-raised/60 p-4 text-left [--i:7]"
      data-testid="bottle-photo-offer"
    >
      <p className="flex flex-wrap items-center gap-2 text-body font-medium text-ink">
        {t("addedTitle")}
        {view.reward !== null && <RewardPill points={view.reward} />}
      </p>
      <p className="mt-0.5 text-small text-ink-2">{t("addedBody")}</p>
      <Button className="mt-3" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t("addedCta")}
      </Button>
      <BottlePhotoSheet
        open={open}
        onClose={() => setOpen(false)}
        vintageId={vintageId}
        wine={wine}
      />
    </div>
  );
}

/** The words of each place: its name, the button that fills it, and the one line under that button. */
const SLOT = {
  front: { label: "slotFront", choose: "chooseFront", hint: "hintFront" },
  back: { label: "slotBack", choose: "chooseBack", hint: "hintBack" },
  extra: { label: "slotExtra", choose: "chooseExtra", hint: "hintExtra" },
} as const satisfies Record<PhotoRole, unknown>;

/** Once the browser has nothing better to do (the preview is on screen by then), or shortly after where it cannot say. */
function whenIdle(work: () => void) {
  if (typeof requestIdleCallback === "function") requestIdleCallback(work, { timeout: 1500 });
  else setTimeout(work, 200);
}

/**
 * What was found when a file was looked at as it was chosen (`PhotoPicker`), so it is not opened a second time for
 * its advice. Held only as long as the file itself.
 */
const looked = new WeakMap<File, PhotoQuality | null>();

/**
 * The advice for each chosen photo, by its preview address. A photo chosen in this picker was looked at when it was
 * chosen; one that arrives another way (kept earlier, the sheet opened again) is looked at once here, one photo at a
 * time (a phone photo is large while it is open), when the browser is idle. No advice where it cannot be looked at.
 */
function usePhotoAdvice(picked: PickedPhoto[]) {
  const [advice, setAdvice] = useState<Record<string, QualityIssue | null>>({});
  const started = useRef(new Set<string>());
  const line = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    for (const photo of picked) {
      if (started.current.has(photo.url)) continue;
      started.current.add(photo.url);
      if (looked.has(photo.file)) {
        const quality = looked.get(photo.file);
        line.current = line.current.then(() => {
          if (mounted.current)
            setAdvice((known) => ({ ...known, [photo.url]: mainIssue(quality) }));
        });
        continue;
      }
      line.current = line.current.then(
        () =>
          new Promise<void>((next) =>
            whenIdle(() => {
              if (!mounted.current) return next();
              void inspectPhoto(photo.file)
                .then((quality) => {
                  if (mounted.current)
                    setAdvice((known) => ({ ...known, [photo.url]: mainIssue(quality) }));
                })
                .finally(next);
            }),
          ),
      );
    }
  }, [picked]);
  return advice;
}

/**
 * What choosing bottle photos is made of, wherever it happens: how to frame the bottle (drawn, with three short
 * tips), the three places of a contribution (front, back, extra view: front first, one is enough), each chosen photo
 * with a local preview and a way to remove it, advice about a photo that looks dark, blurred or cut off, and the
 * explicit yes. Nothing is sent from here.
 *
 * Two plain actions fill the place that is next (or the empty place the person tapped): "Take a photo", which opens
 * the phone's camera directly, and "Choose from library". Both use ONE file input for pictures; taking a photo only
 * sets `capture` on it for that one opening. The camera action is shown where the pointer is a finger (a phone or a
 * tablet); a computer shows the one action that makes sense there. There is no live viewfinder: the framing guide is
 * the drawing above.
 *
 * Two things are refused, each with a sentence that says why: the same file chosen twice (with the place that already
 * holds it), and a photo too small for the server to accept (the one hard rule about a photo's quality: it would
 * fail the whole contribution later, when nothing can be done about it). Everything else is advice and refuses
 * nothing.
 * `picked` always comes back in sending order (front, back, extra), each photo with its place.
 */
export function PhotoPicker({
  picked,
  onPicked,
  onDrop,
  consent,
  onConsent,
}: {
  picked: PickedPhoto[];
  onPicked: (next: PickedPhoto[]) => void;
  /** Photos let go: their previews' local addresses are released. */
  onDrop: (gone: PickedPhoto[]) => void;
  consent: boolean;
  onConsent: (yes: boolean) => void;
}) {
  const t = useTranslations("bottlePhoto");
  const slots = bySlot(picked);
  // the empty place the person tapped, while it can still take a photo; otherwise the first one free
  const [target, setTarget] = useState<PhotoRole | null>(null);
  const active = target && canFill(picked, target) ? target : nextRole(picked);
  /** Why the file just chosen was not taken: it is already in a place, or it is too small to be accepted. */
  const [refused, setRefused] = useState<{ twin: PhotoRole } | "small" | null>(null);
  const advice = usePhotoAdvice(picked);
  const tiles = useRef<Partial<Record<PhotoRole, HTMLButtonElement | null>>>({});
  // The one file input. "Take a photo" asks the phone for its camera for this one opening; "Choose from library"
  // opens it plainly. `capture` is taken off again as soon as a file arrives, so the input is always found as it
  // was: one `input[type="file"]` in the sheet, without `capture`.
  const input = useRef<HTMLInputElement>(null);
  const openInput = (from: "camera" | "library") => {
    const el = input.current;
    if (!el) return;
    if (from === "camera") el.setAttribute("capture", "environment");
    else el.removeAttribute("capture");
    el.click();
  };

  // A file is fingerprinted before it is placed, which takes a moment: by then the photos may have changed, and a
  // second file may be waiting. So files are placed one after another, each against the photos as they are then.
  const latest = useRef({ picked, active });
  useEffect(() => {
    latest.current = { picked, active };
  }, [picked, active]);
  const adding = useRef<Promise<void>>(Promise.resolve());
  const add = useCallback(
    (file: File) => {
      adding.current = adding.current.then(async () => {
        let hash: string | undefined;
        try {
          hash = await fingerprint(await file.arrayBuffer());
        } catch {
          // a file that cannot be read here is still offered to the server, which decides
        }
        const now = latest.current;
        if (!now.active) return;
        const same = hash ? duplicateOf(now.picked, hash) : null;
        if (same) return setRefused({ twin: same });
        // One look at the photo (it is opened once, here, and its advice is kept for below). Too small for the
        // server: not taken. A photo that cannot be looked at here is taken; the size is checked again when sending.
        const quality = await inspectPhoto(file);
        if (quality?.issues.includes("small")) return setRefused("small");
        looked.set(file, quality);
        if (!latest.current.active) return;
        const next = place<PickedPhoto>(
          latest.current.picked,
          { file, url: URL.createObjectURL(file), ...(hash ? { hash } : {}) },
          latest.current.active,
        );
        if (!next) return;
        // the place of each file, for when only the files are handed on (see `rolesOf`)
        notePlaces(next);
        latest.current = { picked: next, active: nextRole(next) };
        setRefused(null);
        setTarget(null);
        onPicked(next);
      });
    },
    [onPicked],
  );

  const remove = (photo: PickedPhoto & { role: PhotoRole }) => {
    onDrop([photo]);
    setRefused(null);
    setTarget(null);
    onPicked(picked.filter((x) => x.url !== photo.url));
    // the button that was pressed is gone: focus goes to the place it left empty
    requestAnimationFrame(() => tiles.current[photo.role]?.focus());
  };

  const advised = PHOTO_ROLES.flatMap((role) => {
    const photo = slots[role];
    const issue = photo ? advice[photo.url] : null;
    return issue ? [{ role, issue }] : [];
  });

  return (
    <>
      <BottleGuide>
        <ul className="flex flex-col gap-1.5 text-small">
          {[t("tipWhole"), t("tipLight"), t("tipBackground")].map((tip) => (
            <li key={tip} className="flex gap-2">
              <span
                aria-hidden="true"
                className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-hero-gold"
              />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
      </BottleGuide>

      <ul
        aria-label={t("slotsLabel")}
        className="grid grid-cols-3 gap-2"
        data-testid="bottle-photo-previews"
      >
        {PHOTO_ROLES.map((role) => {
          const photo = slots[role];
          const label = t(SLOT[role].label);
          const open = canFill(picked, role);
          const next = active === role;
          return (
            <li
              key={role}
              className="relative"
              data-slot={role}
              data-state={photo ? "filled" : next ? "next" : open ? "open" : "locked"}
            >
              {photo ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local preview, not sent yet */}
                  <img
                    src={photo.url}
                    alt={t("previewAlt", { slot: label })}
                    className="aspect-[3/4] w-full rounded-[14px] bg-raised object-cover ring-1 ring-hairline motion-safe:animate-[pop-in_420ms_var(--ease-spring)_both]"
                  />
                  {advice[photo.url] && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-7 left-1 grid size-5 place-items-center rounded-full bg-canvas/90 text-caption font-semibold text-ink ring-1 ring-hairline"
                    >
                      !
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={t("remove", { slot: label })}
                    onClick={() => remove(photo)}
                    className="group absolute right-0 top-0 grid size-11 place-items-center rounded-full"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-7 place-items-center rounded-full bg-canvas/90 text-small text-ink ring-1 ring-hairline group-active:scale-95"
                    >
                      ×
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  ref={(el) => {
                    tiles.current[role] = el;
                  }}
                  disabled={!open}
                  aria-pressed={next}
                  aria-label={t(open ? "slotEmpty" : "slotLocked", { slot: label })}
                  onClick={() => setTarget(role)}
                  className={cn(
                    "grid aspect-[3/4] w-full place-items-center rounded-[14px] border border-dashed transition-colors duration-150",
                    next
                      ? "border-accent-fg bg-accent/5 text-accent-fg"
                      : "border-ink-3/60 text-ink-3",
                    !open && "opacity-50",
                  )}
                >
                  <BottleOutline role={role} className="h-[62%]" />
                </button>
              )}
              <p
                aria-hidden="true"
                className={cn(
                  "mt-1 text-center text-caption font-medium",
                  photo || next ? "text-ink" : "text-ink-3",
                )}
              >
                {label}
              </p>
            </li>
          );
        })}
      </ul>

      {active && (
        <div className="flex flex-col gap-2" data-testid="bottle-photo-actions">
          <p className="text-center text-small font-medium text-ink">{t(SLOT[active].choose)}</p>
          {/* Opened by the two buttons below (which a keyboard and a screen reader use), never focused itself. */}
          <input
            ref={input}
            type="file"
            accept="image/*"
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = ""; // choosing the same file again must work (and be refused in words)
              event.target.removeAttribute("capture");
              if (file) add(file);
            }}
          />
          <div className="grid gap-2 pointer-coarse:grid-cols-2">
            <Button
              variant={picked.length ? "ghost" : "secondary"}
              className="hidden px-3 pointer-coarse:inline-flex"
              onClick={() => openInput("camera")}
              data-testid="bottle-photo-camera"
            >
              {t("takePhoto")}
            </Button>
            <Button
              variant={picked.length ? "ghost" : "secondary"}
              className="px-3"
              onClick={() => openInput("library")}
              data-testid="bottle-photo-library"
            >
              {t("chooseLibrary")}
            </Button>
          </div>
          <p className="text-center text-caption text-ink-3">{t(SLOT[active].hint)}</p>
        </div>
      )}

      {/* Always there, so what appears in it is read out: the refusal of a file chosen twice, and advice. */}
      <div
        role="status"
        className="flex flex-col gap-1 empty:-mt-4"
        data-testid="bottle-photo-notes"
      >
        {refused === "small" && (
          <p className="text-small text-danger" data-testid="bottle-photo-too-small">
            {t("tooSmall")}
          </p>
        )}
        {refused && refused !== "small" && (
          <p className="text-small text-danger" data-testid="bottle-photo-duplicate">
            {t("duplicate", { slot: refused.twin })}
          </p>
        )}
        {picked.length > 0 && !slots.front && (
          <p className="text-small text-ink-2" data-testid="bottle-photo-front-first">
            {t("frontFirst")}
          </p>
        )}
        {advised.map(({ role, issue }) => (
          <p
            key={role}
            className="text-small text-ink-2"
            data-testid="bottle-photo-advice"
            data-slot={role}
            data-issue={issue}
          >
            <span className="font-medium text-ink">{t(SLOT[role].label)}:</span>{" "}
            {t(`advice.${issue}`)}
          </p>
        ))}
        {advised.length > 0 && <p className="text-caption text-ink-3">{t("adviceKeep")}</p>}
      </div>

      <label className="flex items-start gap-3 rounded-[14px] bg-raised p-3 text-small text-ink">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => onConsent(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]"
        />
        <span>{t("consent")}</span>
      </label>
      <p className="text-caption text-ink-3">{t("privacy")}</p>
    </>
  );
}
