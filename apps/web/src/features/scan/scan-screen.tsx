"use client";

import { useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ERROR_MESSAGES,
  formatVintage,
  MAX_BOTTLES_PER_ADD,
  SCAN_BATCH_LIMIT,
  SCAN_ITEM_READINGS,
  type AddBottlesResult,
  type ScanAccess,
  type ScanSessionStart,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";
import { WineConsentCard } from "@/features/ai-consent/wine";
import { AddedDone } from "@/features/cellar/added-done";
import { back3dHref, type AddOrigin, type PreferredSpot } from "@/features/cellar/add-spot";
import {
  attachBackLabel,
  useAddBottles,
  useStorage,
  useWines,
  winesKey,
  type BackLabelAttempt,
} from "@/features/cellar/hooks";
import { track } from "@/lib/analytics";
import { api, ApiError, errorMessage, limitOf } from "@/lib/api";
import { limitMessage } from "@/lib/limit-message";
import { UnreadablePhotoError, type PreparedPhoto } from "@/lib/photo";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { fade } from "@/ui/motion";
import { PageHeader } from "@/ui/page-header";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { useCamera } from "./camera";
import { BackLabelPicker, BackLabelResult, BackLabelRetries, type BackRetry } from "./back-label";
import { BulkComplete, BulkGateSheet, TrayPhotoSheet } from "./bulk-complete";
import { AddReviewedSheet, BulkWorkspace } from "./bulk-workspace";
import { Capture, FramingGuide } from "./capture";
import { readLabel as readLabelPhoto, useScan } from "./hooks";
import { rematchScan } from "./rematch";
import { warmOcr } from "./ocr";
import { type ScanMode } from "./modes";
import {
  KeptPhotoRetries,
  KeptPhotosResult,
  trackInvite,
  useSendKeptPhotos,
  type PhotoRetry,
  type SendOutcome,
} from "./photo-invite";
import {
  BATCH_LIMIT,
  bottlesOf,
  mergedBottlesOf,
  overview,
  photosOf,
  PhotoLostError,
  resultApprovable,
  sameWine,
  totals,
  type AddedSummary,
  type QueueItem,
} from "./queue";
import { usePhotoStorage, usedPercent, useRefreshPhotoStorage } from "./photo-storage";
import { ScanReview } from "./scan-review";
import { NotWriterError, useBulkSession } from "./use-series";

type SeriesItem = QueueItem;

/**
 * What the server answers about a Bulk Scan session (server/scan-sessions/service.ts): starting one that the plan
 * does not include is FORBIDDEN; a photo sent for a session that is over (closed, expired, not this person's) is
 * NOT_FOUND, which no other scan answers.
 */
const SESSION_GONE = "NOT_FOUND";
const PREMIUM_REQUIRED = "FORBIDDEN";

/** What an add contributed to its batch, as the server answered it: the completion screen's totals come from this. */
const addedOf = (result: AddBottlesResult, photos: number): AddedSummary => ({
  wineId: result.wine.id,
  vintageId: result.vintageId,
  wine: `${result.wine.producer} ${result.wine.name}`,
  year: result.year,
  bottles: result.bottleIds.length,
  placeLabel: result.placeLabel,
  unplaced: result.unplaced,
  photos,
  // kept with the wine, also across a reload: the batch's profile queue never pays for one the server writes itself
  serverProfiles: result.autoProfile === true,
  // only when a run was really started: then the batch says it is being written
  ...(result.profileWriting === true ? { serverWriting: true } : {}),
});

type Stage =
  | { name: "capture"; error: string | null; retry: File | null }
  | { name: "reading"; preview: string }
  // `itemId`: the photo is one of a Bulk Scan batch (see queue.ts)
  | { name: "review"; result: ScanResult; itemId?: string | undefined }
  /** The batch workspace: every photo of a Bulk Scan, and what is left to do. */
  | { name: "batch" }
  /** A batch, finished: what went in and where. */
  | { name: "complete" }
  | {
      name: "done";
      result: AddBottlesResult;
      /** The place the bottles went to (null: none), for the way back to the 3D cellar. */
      placeId?: string | null | undefined;
      /** A back label taken with this scan, and what became of it. */
      back?: { photo: PreparedPhoto; outcome: BackLabelAttempt | "saving" } | undefined;
      /** Bottle photos kept on the review for the 2D library, and what became of them. */
      photos?: { files: File[]; outcome: SendOutcome } | undefined;
    };

/**
 * Scan a label: take a photo, we read it, you check it, the bottles are added with the photo on them. The
 * photo is kept the moment it is taken, so whatever goes wrong afterwards (no AI, no connection, a label that
 * cannot be read) never costs the person their picture: the wine can always be filled in by hand beside it.
 */
export function ScanScreen({
  currency,
  initialSpot,
  catalogSearch = false,
  catalogRatings = false,
  origin,
  scope,
  access,
}: {
  currency: string;
  /** `<userId>:<householdId>`: whose Bulk Scan batch this device keeps (never shown to another account). */
  scope: string;
  /** What this household may do with the scanner (decided by the server; the server enforces it again). */
  access: ScanAccess;
  /** Started from a spot in the 3D cellar (sprint 7): the last screen offers to go back there. */
  origin?: AddOrigin | undefined;
  /** From "add a bottle here" in a rack: the first bottle scanned goes on that spot (unless changed). */
  initialSpot?: PreferredSpot | undefined;
  /** The `wine_search` feature: correcting a reading searches the database, not only the fetched list. */
  catalogSearch?: boolean | undefined;
  /** `catalog_ratings`: a suggested record links to its catalogue page (ratings, reviews). */
  catalogRatings?: boolean | undefined;
}) {
  const t = useTranslations("scan");
  const tAdd = useTranslations("addBottle");
  const t3 = useTranslations("quickAdd");
  const te = useTranslations();
  const ta = useTranslations("scanAccess");
  const tv = useTranslations("vintage");
  const scan = useScan();
  const wines = useWines();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState<ScanMode>("single");
  // In a series the place chosen for one bottle is offered for the next.
  const [lastPlace, setLastPlace] = useState<string | null | undefined>(undefined);
  // The rack spot this scan was started from; used once, by the first bottle added.
  const [spot, setSpot] = useState<PreferredSpot | null>(initialSpot ?? null);
  // A spot chosen by hand on a review belongs to that review alone: leaving it without adding (back to the batch,
  // skip, another scan) must not hand the spot to the next wine or to "Add reviewed".
  const [picked, setPicked] = useState<{ key: string; spot: PreferredSpot } | null>(null);
  const [stage, setStage] = useState<Stage>({ name: "capture", error: null, retry: null });
  // The stage as it is now, for work that ends after the person may have moved on (sending bottle photos).
  const stageNow = useRef(stage);
  useEffect(() => {
    stageNow.current = stage;
  }, [stage]);
  // An optional back label, tied to the front photo it was taken with: it can never go on to another wine.
  const [back, setBack] = useState<{ imageId: string; photo: PreparedPhoto } | null>(null);
  const backFor = (imageId: string) => (back?.imageId === imageId ? back.photo : null);
  // The back label last chosen for a front photo, as a promise: it is made ready in the background (opened, resized),
  // which takes a phone a moment. This, not `back` (which is for showing it), is what "Add" goes by: tapped while the
  // photo is still being made ready, or just before it is, the bottles go in at once and the label follows, instead
  // of being left out without a word.
  const backChoice = useRef<{ imageId: string; ready: Promise<PreparedPhoto | null> } | null>(null);
  // Back labels of a series that could not be saved, each tied to its own wine, until retried or dismissed.
  const [backRetries, setBackRetries] = useState<BackRetry[]>([]);
  // The invitation to send bottle photos is made once per scan flow: once it has been on a review that is finished
  // (added, wished, skipped), or answered, it is not made again here.
  const [inviteOpen, setInviteOpen] = useState(true);
  const [inviteShown, setInviteShown] = useState(false);
  const closeInvite = () => {
    // In a batch the invitation is a quiet line on each wine that can use a picture; it stops for the rest of the
    // batch only when the person says "not now". In a single scan it is made once.
    if (inviteShown && stageNow.current.name === "review" && !stageNow.current.itemId)
      setInviteOpen(false);
  };
  const [photoRetries, setPhotoRetries] = useState<PhotoRetry[]>([]);
  const sendKept = useSendKeptPhotos();
  const flowMode = (itemId?: string) => (itemId ? "batch" : mode);

  /** Sends the photos kept on a review now that its bottles are in; the outcome is said where the person is. */
  async function sendPhotos(result: AddBottlesResult, files: File[], itemId?: string) {
    const outcome = await sendKept(result, files);
    trackInvite(outcome.state, {
      photos: files.length,
      mode: flowMode(itemId),
    });
    // Still on its "added" screen: said there. Moved on (a series, or "Scan another" before the photos were
    // through): said where the person is, and a failure is listed to try again, never dropped.
    if (itemId && outcome.state === "sent") setContributions((n) => n + 1);
    const now = stageNow.current;
    if (!itemId && now.name === "done" && now.result === result && now.photos) {
      setStage((s) =>
        s.name === "done" && s.result === result && s.photos
          ? { ...s, photos: { files, outcome } }
          : s,
      );
      return;
    }
    const wine = `${result.wine.producer} ${result.wine.name}`;
    // (not on the batch's last screen: its "bottle photos sent" line counts it, and a toast there covers the ways on)
    if (outcome.state === "sent" && now.name !== "complete")
      toast.show(t("photoSentFor", { wine }));
    if (outcome.state === "failed")
      setPhotoRetries((list) => [
        ...list,
        { key: `${result.vintageId}:${Date.now()}`, added: result, files, wine },
      ]);
  }
  const heading = useRef<HTMLDivElement>(null);
  const reviewKey = stage.name === "review" ? stage.result.image.id : null;
  useEffect(() => {
    // A step that puts the cursor in its first field (search, producer) keeps it: that is where the keyboard
    // belongs on a phone. Otherwise the heading takes focus.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
    heading.current?.focus();
    // also from one photo of a batch to the next: the button that was tapped is gone with its review
  }, [stage.name, reviewKey]);

  // The local preview of the photo lives only while it is being read.
  const preview = stage.name === "reading" ? stage.preview : null;
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  const locale = useLocale();
  const describe = useCallback(
    (e: unknown) => {
      // An hourly limit says which one, and when the person can go on.
      const limit = limitOf(e);
      if (limit) return limitMessage(limit, te, locale);
      return e instanceof UnreadablePhotoError
        ? te("photo.unreadable")
        : e instanceof ApiError && e.code === "NETWORK"
          ? t("noConnection")
          : errorMessage(e, (k) => te(k), ERROR_MESSAGES);
    },
    [t, te, locale],
  );
  const { mutateAsync: readLabel } = scan;

  // ---- Bulk Scan: the batch on this device, and its session on the server --------------------------------------
  const [gate, setGate] = useState<"premium_required" | "unavailable" | null>(null);
  // One start at a time: every photo of the batch waits for the same answer.
  const sessionStart = useRef<Promise<string | null> | null>(null);
  const sessionNow = useRef<{ id: string | null; set: (id: string | null) => void }>({
    id: null,
    set: () => undefined,
  });
  /**
   * The server's session of this batch, started with its first photo. The server decides whether this household may
   * (and counts the batch); refused, the photo is not sent and the reason is said. A server that does not know
   * sessions yet (its database step is not taken) or cannot be reached answers nothing: the batch then runs on this
   * device only, each photo an ordinary scan, as before Scanner 2.0.
   */
  const ensureSession = useCallback(async (): Promise<string | null> => {
    if (sessionNow.current.id) return sessionNow.current.id;
    sessionStart.current ??= (async () => {
      try {
        // `session: null`: this server does not keep sessions (yet); the batch runs on this device only
        const started = await api.post<{ session: ScanSessionStart | null }>("/scan-sessions", {});
        const id = started.session?.id ?? null;
        sessionNow.current.set(id);
        return id;
      } catch (e) {
        // Refused: said why. Not answered at all (no connection, a server error): the photo is not sent without its
        // session, where the plan could not be checked; it stays in the batch and is read when the person tries again.
        if (e instanceof ApiError && e.code === PREMIUM_REQUIRED)
          setGate(access.bulk.reason ?? "premium_required");
        throw e;
      } finally {
        sessionStart.current = null;
      }
    })();
    return sessionStart.current;
  }, [access.bulk.reason]);
  const readInBatch = useCallback(
    async (file: File, item?: { addKey: string }) => {
      const sessionId = await ensureSession();
      const send = (id: string | null) =>
        // not through the screen's own mutation: a reading of a batch belongs to the batch, and its answer is kept
        // even when it arrives after this screen was left
        readLabelPhoto({ file, sessionId: id, sessionItem: item?.addKey ?? null });
      try {
        return await send(sessionId);
      } catch (e) {
        // The session ended meanwhile (a batch picked up again after days): a new one, and this photo once more.
        if (!sessionId || !(e instanceof ApiError) || e.code !== SESSION_GONE) throw e;
        sessionNow.current.set(null);
        return send(await ensureSession());
      }
    },
    [ensureSession],
  );
  const describeInBatch = useCallback(
    (e: unknown) => {
      if (e instanceof PhotoLostError) return t("bulk.photoLost");
      if (e instanceof NotWriterError) return t("bulk.notWriter");
      // What the server says about a photo of a session, in the batch's own words (scan-sessions/service.ts).
      if (e instanceof ApiError && e.code === "FORBIDDEN") return ta("premiumRequired");
      if (e instanceof ApiError && e.code === "CONFLICT")
        return ta("batchFull", { limit: SCAN_BATCH_LIMIT });
      // RATE_LIMITED without a limit is the batch's own rule (this photo was read too often); an hourly limit
      // says so in `describe` (the photo is not failed then: the batch waits, see queue.ts).
      if (e instanceof ApiError && e.code === "RATE_LIMITED" && !e.limit)
        return ta("tooManyReadings", { limit: SCAN_ITEM_READINGS });
      if (e instanceof ApiError && e.code === SESSION_GONE) return ta("sessionEnded");
      return describe(e);
    },
    [describe, t, ta],
  );
  // What became of a photo found added already when a batch is picked up again (null: added, and removed since).
  const describeAdded = useCallback(
    (added: AddedSummary | null) =>
      added
        ? t("series.added", {
            count: added.bottles,
            wine: `${added.wine} ${formatVintage(added.year)}`,
          })
        : t("bulk.addedRemoved"),
    [t],
  );
  const photoStorage = usePhotoStorage();
  const refreshPhotoStorage = useRefreshPhotoStorage();
  const bulk = useBulkSession({
    read: readInBatch,
    describe: describeInBatch,
    describeAdded,
    scope,
  });
  const bulkNow = useRef(bulk);
  useEffect(() => {
    bulkNow.current = bulk;
  });
  // Taken over by another tab while a photo of the batch is open here: back to the list, which is read-only now.
  // Nothing of this batch is added from a tab that no longer holds it. (Decided while rendering, so no render
  // shows a review that may not add.)
  if (bulk.role === "reader" && stage.name === "review" && stage.itemId)
    setStage({ name: "batch" });
  // Another tab holds this batch: this one shows it and changes nothing until it is taken over here.
  const reader = bulk.role === "reader";
  useEffect(() => {
    const store = bulk.setServerSessionId;
    sessionNow.current = {
      id: bulk.serverSessionId,
      // the ref knows at once, not a render later: a photo sent in the same tick must not use the session let go
      set: (id) => {
        sessionNow.current.id = id;
        store(id);
      },
    };
  }, [bulk.serverSessionId, bulk.setServerSessionId]);
  const series = bulk;
  const storage = useStorage();
  // Wines of a batch are added without their AI profile being written at once (twenty paid calls nobody asked for).
  const addBottles = useAddBottles({ profile: false, offline: "fail" });
  const completed = useRef(false);
  /** One "Add all reviewed" at a time, from the first tap on (state would let two taps in one frame both through). */
  const addingNow = useRef(false);
  /** The photo "Add all reviewed" is adding right now. */
  const [adding, setAdding] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [trayItem, setTrayItem] = useState<string | null>(null);
  /** For how many wines of this batch bottle photos were sent. */
  const [contributions, setContributions] = useState(0);
  const bulkAllowed = access.bulk.allowed;
  // The camera belongs to the screen, not the viewfinder: going from a photo to its review and back does not
  // ask for the camera again (see camera.ts).
  const camera = useCamera(stage.name === "capture");
  // The on-device label reader loads in the background once the camera had its moment (Sprint S); the first photo
  // never waits for it longer than its budget.
  useEffect(() => {
    const timer = setTimeout(() => void warmOcr(), 300);
    return () => clearTimeout(timer);
  }, []);

  /**
   * A photo read a while ago is matched again against the wines as they are now: a wine added from an earlier
   * photo of this batch is then found, instead of being offered as a new wine a second time.
   */
  const current = (result: ScanResult): ScanResult =>
    // Read from the cache, not this render: right after a wine is added, the list is fresher there.
    rematchScan(result, queryClient.getQueryData<WineSummary[]>(winesKey) ?? wines.data);

  /** A batch photo to look at, on the same one-screen review as a single scan (matched again against the wines now). */
  function open(item: SeriesItem) {
    if (!item.result) return;
    setStage({ name: "review", result: current(item.result), itemId: item.id });
  }

  async function addToBatch(files: File[]) {
    const { refused, reason } = await bulk.add(files);
    if (reason === "not-writer") return toast.show(t("bulk.notWriter"));
    if (refused > 0) toast.show(t("series.full", { count: refused }));
  }

  /** The batch is done (nothing left to do in it): its last screen, and the server hears how it ended. */
  function complete() {
    setStage({ name: "complete" });
    // Said once per batch: coming back to this screen from the list reports nothing again.
    if (completed.current) return;
    completed.current = true;
    const o = overview(bulkNow.current.queue.items);
    const sum = totals(bulkNow.current.queue.items);
    track("bulk_scan_completed", {
      photos: o.total,
      wines: sum.wines,
      bottles: sum.bottles,
      skipped: o.skipped,
      failed: o.failed,
    });
    if (bulk.serverSessionId)
      void api
        .post(`/scan-sessions/${bulk.serverSessionId}/complete`, {
          winesAdded: sum.wines,
          bottlesAdded: sum.bottles,
          skipped: o.skipped,
          failed: o.failed,
          photosContributed: contributions,
        })
        .catch(() => undefined); // a session nobody closed expires by itself
    // That session is over: photos added to this batch afterwards start a new one.
    sessionNow.current.set(null);
  }

  /** Where to after a photo of the batch is settled: the next one that needs the person, the list, or the end. */
  function onward(afterId: string) {
    const item = bulkNow.current.queue.nextToReview(afterId);
    if (item) return open(item);
    if (overview(bulkNow.current.queue.items).finished) return complete();
    setStage({ name: "batch" });
  }

  /**
   * "Add all reviewed": the photos the person approved, one after another, each with its own idempotency key. One
   * that fails (a place that went, no connection) stays approved with what went wrong on its row; the others go on.
   */
  /**
   * An add of a batch photo came back as the answer of an EARLIER add under the same key, made with other details
   * (its first answer was lost, and something was changed before it was sent again). The bottles in the cellar are
   * the first add's. Photos merged into this one since then cannot be in it: when the first add covered no more than
   * this photo's own bottles, they are taken apart again and wait as rows of their own, so no bottle falls out of
   * the count. Said either way. Must run BEFORE the photo is finished (a finished row holds on to what is merged).
   */
  function settleReplay(item: QueueItem, result: AddBottlesResult) {
    if (!result.replayedDifferent) return;
    const queue = bulkNow.current.queue;
    const merged = queue.items.filter((i) => i.status === "merged" && i.mergedInto === item.n);
    if (merged.length > 0 && result.bottleIds.length <= item.quantity)
      for (const m of merged) queue.unmerge(m.id);
    toast.show(t("alreadyAdded"));
  }

  async function addReviewed(placeId: string | null) {
    if (addingNow.current) return;
    addingNow.current = true;
    setConfirming(false);
    let bottles = 0;
    let failed = 0;
    // A batch started from a spot in a rack: when the bottles go to that rack, the first one goes on exactly that
    // spot (said in the question before). Taken meanwhile: that photo is not added and says so; nothing is put
    // somewhere else in its place. The spot is used once.
    let slot = spot && placeId === spot.locationId ? { row: spot.row, col: spot.col } : undefined;
    // The batch as it is at each step, never a copy kept across a wait: taken over by another tab meanwhile, this
    // tab's queue is replaced by one that refuses every change, and the loop stops adding at once.
    const now = () => bulkNow.current;
    try {
      for (const { id } of now().queue.reviewedItems()) {
        // The photo as it is NOW, not as it was when the loop began (the workspace is locked meanwhile, and this
        // holds whatever happens): still approved, and with the number of bottles it stands for at this moment.
        if (now().role !== "writer") break;
        const item = now().queue.items.find((i) => i.id === id);
        if (!item || item.status !== "ready" || !item.reviewed || !item.result) continue;
        const approved = item.result.matches[0]?.wine.id;
        // Matched again against the wines as they are now: a wine made from another photo of this batch meanwhile
        // can turn "this one wine" into "one of these", or into another wine. Then nothing is added on an approval
        // given for another answer: the approval is taken back and the photo waits to be opened.
        const r = current(item.result);
        const wine = r.matches[0]?.wine;
        if (!wine || !r.facts || !resultApprovable(r) || wine.id !== approved) {
          now().queue.unapprove(item.id);
          failed += 1;
          continue;
        }
        if (!now().queue.beginAdd(item.id)) continue;
        setAdding(item.id);
        const asked = slot;
        slot = undefined;
        try {
          const result = await addBottles.mutateAsync({
            wineId: wine.id,
            year: r.facts.nonVintage ? null : r.facts.year,
            // what this row stands for: its own bottles and those of every photo merged into it
            quantity: bottlesOf(now().queue.items, item),
            locationId: placeId,
            priceCents: null,
            purchasedAt: null,
            formatMl: 750,
            imageId: r.image.id,
            idempotencyKey: item.addKey,
            ...(asked ? { slot: asked } : {}),
          });
          if (asked) setSpot(null);
          bottles += result.bottleIds.length;
          settleReplay(item, result);
          now().queue.finish(
            item.id,
            t("series.added", {
              count: result.bottleIds.length,
              wine: `${result.wine.producer} ${result.wine.name} ${formatVintage(result.year)}`,
            }),
            addedOf(result, photosOf(now().queue.items, item)),
          );
        } catch (e) {
          failed += 1;
          now().queue.failAdd(item.id, describe(e));
          if (asked) {
            // The spot was taken meanwhile: it is not asked for again (this photo says why it was left out, and
            // can be given another spot on its review). Any other failure: nothing reached the rack, so the spot
            // is still the batch's, and the next bottle added takes it rather than some photo landing on it by
            // chance.
            if (e instanceof ApiError && e.code === "CONFLICT") setSpot(null);
            else slot = asked;
          }
        }
      }
    } finally {
      addingNow.current = false;
      setAdding(null);
    }
    track("bulk_scan_added", { bottles, failed });
    navigator.vibrate?.(failed > 0 ? [10, 60, 10] : 14);
    // The batch's last screen says what was added itself; a toast there would land on its buttons.
    if (overview(now().queue.items).finished) return complete();
    toast.show(
      failed > 0
        ? t("bulk.addedSome", { count: bottles, failed })
        : t("bulk.addedAll", { count: bottles }),
    );
  }

  function newBatch() {
    if (!bulk.reset()) return;
    completed.current = false;
    sessionNow.current.set(null);
    setContributions(0);
    setInviteOpen(true);
    setInviteShown(false);
    setMode("batch");
    setStage({ name: "capture", error: null, retry: null });
  }

  async function read(file: File) {
    setStage({ name: "reading", preview: URL.createObjectURL(file) });
    try {
      setStage({ name: "review", result: await readLabel(file) });
    } catch (e) {
      setStage({ name: "capture", error: describe(e), retry: file });
    }
  }

  /**
   * One photo of a series is handled: say so (unless something already did), then straight on to the next one
   * that is ready (if any).
   */
  function handled(
    itemId: string,
    outcome: string,
    added: AddedSummary | null = null,
    said = false,
  ) {
    // Once only: a second save of the same photo (a double tap) changes nothing.
    // (the batch as it is now, not as it was when "Add" was tapped: it may have been replaced meanwhile)
    if (!bulkNow.current.queue.finish(itemId, outcome, added)) return;
    // The last photo of a batch goes straight to the batch's last screen, which says what was added: a toast there
    // would cover its buttons for a few seconds.
    const last =
      !bulkNow.current.queue.nextToReview(itemId) && overview(bulkNow.current.queue.items).finished;
    if (!said && !last) toast.show(outcome);
    navigator.vibrate?.(14);
    onward(itemId);
  }

  function skip(itemId: string) {
    closeInvite();
    // no toast: the next photo (or the batch, with this one under "left out") says it
    series.queue.skip(itemId);
    onward(itemId);
  }

  const restart = () => {
    setBack(null);
    setStage({ name: "capture", error: null, retry: null });
  };

  // ---- the household's photo storage: a notice from 80%, and when it is full (the server checks every photo) ----
  const storageNotice: ReactNode =
    photoStorage.data?.state === "full" || bulk.storageFull ? (
      <Notice testid="photo-storage-full">{t("bulk.storageFull")}</Notice>
    ) : photoStorage.data?.state === "notice" && usedPercent(photoStorage.data) !== null ? (
      <Notice testid="photo-storage-notice">
        {t("bulk.storageNotice", { percent: usedPercent(photoStorage.data)! })}
      </Notice>
    ) : null;

  // ---- what the batch says about itself, wherever it is shown ---------------------------------------------------
  const batchOverview = overview(bulk.items);
  // Photos were kept (a batch photo read, a single scan read): the notice asks for a fresh count, throttled.
  const keptInBatch = batchOverview.total - batchOverview.processing - batchOverview.paused;
  const keptAlone = stage.name === "review" && !stage.itemId ? stage.result.image.id : null;
  useEffect(() => {
    if (keptInBatch > 0 || keptAlone !== null) refreshPhotoStorage();
  }, [keptInBatch, keptAlone, refreshPhotoStorage]);
  const reviewed = bulk.items.filter((i) => i.status === "ready" && i.reviewed);
  const left = batchOverview.ready + batchOverview.attention;
  // The capture screen, the workspace and the last screen bring their own heading; a photo of a batch is headed by
  // where it is in the batch.
  const ownHeading =
    stage.name === "capture" ||
    stage.name === "batch" ||
    stage.name === "complete" ||
    (stage.name === "review" && !!stage.itemId);
  // A tab that may only look says so wherever the batch is in front of it: in the workspace and at the camera.
  const readerNotice: ReactNode = reader ? (
    <Notice
      testid="batch-reader"
      action={{
        label: t("bulk.takeOver"),
        onClick: () => void bulk.takeOver(),
      }}
    >
      {t("bulk.otherTab")}
    </Notice>
  ) : null;
  const notices: ReactNode = (
    <>
      {!bulk.online && <Notice testid="scan-offline">{t("bulk.offline")}</Notice>}
      {storageNotice}
      {readerNotice}
      {bulk.recovered && bulk.recovered.readings + bulk.recovered.adds > 0 && (
        <Notice testid="batch-recovered">
          {t("bulk.recovered", {
            readings: bulk.recovered.readings,
            adds: bulk.recovered.adds,
          })}
        </Notice>
      )}
      {/* one thing at a time: in a tab that may only look, "open in another tab" is what matters */}
      {bulk.restored && !reader && bulk.items.length > 0 && (
        <Notice
          testid="batch-restored"
          action={{ label: t("bulk.restoredOk"), onClick: bulk.dismissRestored }}
        >
          {t("bulk.restored", { count: bulk.restored.items })}
        </Notice>
      )}
    </>
  );
  const stageItem =
    stage.name === "review" && stage.itemId
      ? (bulk.items.find((i) => i.id === stage.itemId) ?? null)
      : null;
  const stageSame = stageItem ? sameWine(bulk.items, stageItem) : null;
  const spotKey =
    stage.name === "review" ? (stage.itemId ?? `single:${stage.result.image.id}`) : null;
  const pickedHere = picked && picked.key === spotKey ? picked.spot : null;
  const reviewSpot = pickedHere ?? spot;

  return (
    <>
      <div
        ref={heading}
        tabIndex={-1}
        className={cn("outline-none", ownHeading && "pt-4 lg:pt-10")}
      >
        {!ownHeading && (
          <PageHeader title={stage.name === "done" ? tAdd("savedTitle") : t("title")} />
        )}
      </div>
      <div className="mx-auto w-full max-w-xl">
        {/* Asked before the first scan; "Not now" scans on: the label text and the manual form need no AI. */}
        {stage.name === "capture" && <WineConsentCard askOnly className="mb-4" />}
        {stage.name === "capture" && (
          <Capture
            camera={camera}
            error={stage.error}
            retry={stage.retry}
            mode={mode}
            onMode={setMode}
            locked={bulkAllowed ? [] : ["batch"]}
            onLocked={() => {
              track("bulk_scan_gated", { reason: access.bulk.reason ?? "premium_required" });
              setGate(access.bulk.reason ?? "premium_required");
            }}
            onFiles={(files) =>
              mode === "batch" ? void addToBatch(files) : files[0] && void read(files[0])
            }
            batch={
              mode === "batch"
                ? {
                    items: bulk.items,
                    limit: BATCH_LIMIT,
                    onReview: () => setStage({ name: "batch" }),
                    onOpen: (item) => setTrayItem(item.id),
                  }
                : undefined
            }
            notice={
              <>
                {!bulk.online && <Notice testid="scan-offline">{t("bulk.offline")}</Notice>}
                {storageNotice}
                {mode === "batch" && readerNotice}
                {/* A batch left unfinished is one tap away, and never in the way of a single scan. */}
                {mode === "single" &&
                  bulkAllowed &&
                  bulk.items.length > 0 &&
                  !batchOverview.finished && (
                    <Notice
                      testid="batch-resume"
                      action={{
                        label: t("bulk.resume"),
                        onClick: () => {
                          setMode("batch");
                          setStage({ name: "batch" });
                        },
                      }}
                    >
                      {t("bulk.unfinished", { count: bulk.items.length })}
                    </Notice>
                  )}
              </>
            }
          />
        )}

        {stage.name === "batch" && (
          <StageIn>
            <BulkWorkspace
              items={bulk.items}
              paused={bulk.paused}
              resumeAt={bulk.resumeAt}
              storageFull={bulk.storageFull}
              notices={notices}
              adding={adding}
              actions={{
                onOpen: open,
                onApprove: (item, approved) => {
                  if (approved ? bulk.queue.approve(item.id) : bulk.queue.unapprove(item.id))
                    navigator.vibrate?.(8);
                },
                onQuantity: (item, quantity) => bulk.queue.setBottles(item.id, quantity),
                // asks the server first whether this photo was answered already (free), then reads it
                onRetry: (item) => void bulk.retry(item.id),
                onReadAnyway: (item) => bulk.queue.readAnyway(item.id),
                onSkip: (item) => bulk.queue.skip(item.id),
                onRemove: (item) => bulk.queue.remove(item.id),
                onMerge: (item, intoId) => {
                  // no toast: the photo moving to "left out" as "counted with photo N" says it
                  // refused when the two together would be more than one add takes: said, nothing changed
                  if (!bulk.queue.merge(item.id, intoId))
                    toast.show(t("bulk.mergeTooMany", { max: MAX_BOTTLES_PER_ADD }));
                },
                onUnmerge: (item) => bulk.queue.unmerge(item.id),
              }}
              onResume={() => void bulk.resume()}
              readOnly={reader}
              onAddMore={() => setStage({ name: "capture", error: null, retry: null })}
              onReviewNext={
                bulk.queue.nextToReview()
                  ? () => {
                      const item = bulk.queue.nextToReview();
                      if (item) open(item);
                    }
                  : undefined
              }
              onSummary={batchOverview.finished ? complete : undefined}
              onAddReviewed={() => setConfirming(true)}
              onDiscard={() => setDiscarding(true)}
            />
          </StageIn>
        )}

        {stage.name === "complete" && (
          <StageIn>
            <BulkComplete
              items={bulk.items}
              scope={scope}
              photoContributions={contributions}
              onNewBatch={newBatch}
              onBack={() => setStage({ name: "batch" })}
            />
          </StageIn>
        )}

        {stage.name === "reading" && (
          // The photo just taken, held still in its frame, and one hairline with light passing along it: something is
          // happening, nothing more is claimed. The only thing that moves is that line (a transform on a 64 px
          // element); under reduced motion it stands still.
          <div role="status" className="flex flex-col items-center gap-5 py-2 text-center">
            <div className="flex w-full flex-col items-center gap-5 rounded-[28px] bg-hero px-5 pb-5 pt-6 shadow-raised">
              <div className="relative mx-auto w-fit max-w-full motion-safe:animate-[pop-in_420ms_var(--ease-spring)_both]">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the photo just taken */}
                <img
                  src={stage.preview}
                  alt={t("photoAlt")}
                  className="max-h-[50vh] w-auto max-w-full rounded-[16px] object-contain"
                />
                <FramingGuide className="-inset-2.5" />
              </div>
              <span aria-hidden="true" className="reading-line" />
            </div>
            <div>
              <p className="font-display text-headline">{t("reading")}</p>
              <p className="mt-1 text-body text-ink-2">{t("readingHint")}</p>
            </div>
          </div>
        )}

        <BackLabelRetries items={backRetries} onChange={setBackRetries} />
        <KeptPhotoRetries items={photoRetries} onChange={setPhotoRetries} mode={mode} />

        {stage.name === "review" && (
          <StageIn key={stage.result.image.id} from="none">
            <ScanReview
              // A fresh review per photo: going straight on to the next one never carries its vintage over. Choosing
              // another wine on it keeps everything typed (the key is the photo, not the wine).
              key={stage.result.image.id}
              result={stage.result}
              wines={wines.data ?? []}
              catalogSearch={catalogSearch}
              catalogRatings={catalogRatings}
              currency={currency}
              mode={mode}
              inBatch={!!stage.itemId}
              initialQuantity={stageItem ? bottlesOf(bulk.items, stageItem) : 1}
              // bottles of photos merged into this one cannot be taken away here: they are un-merged in the batch
              minQuantity={stageItem ? mergedBottlesOf(bulk.items, stageItem) + 1 : 1}
              onQuantityChange={
                stage.itemId
                  ? (quantity) => void bulk.queue.setBottles(stage.itemId!, quantity)
                  : undefined
              }
              // A photo of a batch has its own key; a single scan gets one per photo, so a save sent twice (a lost
              // answer, an impatient second tap after a reload) adds its bottles once.
              addKey={stageItem?.addKey ?? singleKey(stage.result.image.id)}
              // In a batch: the place last used in it, else the one chosen for the whole batch.
              preferredPlaceId={
                reviewSpot
                  ? reviewSpot.locationId
                  : stage.itemId
                    ? lastPlace !== undefined
                      ? lastPlace
                      : bulk.defaultPlaceId
                    : undefined
              }
              spot={reviewSpot}
              onSpotChange={(next) => {
                if (next) return setPicked({ key: spotKey!, spot: next });
                // "No exact spot": what was chosen here goes; with nothing chosen here, the spot the scan was
                // started from is let go of (as before).
                if (pickedHere) setPicked(null);
                else setSpot(null);
              }}
              savedHref={
                origin === "3d" && initialSpot
                  ? back3dHref(initialSpot.locationId, null)
                  : undefined
              }
              savedLabel={origin === "3d" ? t3("back3d") : undefined}
              labels={
                <BackLabelPicker
                  frontImageId={stage.result.image.id}
                  value={backFor(stage.result.image.id)}
                  onChange={(photo) => {
                    const imageId = stage.result.image.id;
                    const current = backChoice.current?.imageId === imageId;
                    // Ready: shown, unless its bottles were added meanwhile (then it has gone with them) or another
                    // label is on screen by now. Removed: nothing follows the bottles any more.
                    if (photo && !current) return;
                    if (!photo && current) backChoice.current = null;
                    setBack(photo ? { imageId, photo } : null);
                  }}
                  onPreparing={(ready) => {
                    backChoice.current = { imageId: stage.result.image.id, ready };
                  }}
                />
              }
              photoInvite={inviteOpen}
              onInviteStep={(step, wine, photos) => {
                trackInvite(step, { wine, photos, mode: flowMode(stage.itemId) });
                if (step === "shown") setInviteShown(true);
                if (step === "later") setInviteOpen(false);
              }}
              onWished={(wine) => {
                closeInvite();
                if (stage.itemId)
                  handled(
                    stage.itemId,
                    t("series.wished", { wine: `${wine.producer} ${wine.name}` }),
                    null,
                    true, // the wishlist has said so already
                  );
                else restart();
              }}
              onAgain={restart}
              batch={
                stage.itemId
                  ? {
                      onBack: () => setStage({ name: "batch" }),
                      onSkip: () => skip(stage.itemId!),
                      n: stageItem?.n ?? 0,
                      left,
                      more: bulk.queue.nextToReview(stage.itemId) !== undefined,
                      note: stageSame
                        ? t(stageSame.added ? "bulk.sameAdded" : "bulk.sameCheck", {
                            n: stageSame.n,
                          })
                        : undefined,
                    }
                  : undefined
              }
              onDone={(result, placeId, photos) => {
                // A save sent again after its answer was lost, with something changed meanwhile: the bottles were in
                // already, as first saved. Said, so nobody adds them a second time by scanning again.
                if (result.replayedDifferent) {
                  if (stageItem) settleReplay(stageItem, result);
                  else toast.show(t("alreadyAdded"));
                }
                closeInvite();
                if (photos.length > 0) {
                  // a single scan asks once; in a batch a person who sends photos is asked again for the next wine
                  if (!stage.itemId) setInviteOpen(false);
                  void sendPhotos(result, photos, stage.itemId);
                }
                // The bottles are in. The back label (if any) follows on its own: whatever happens to it, the
                // bottles stay added, and the photo is only uploaded now, so leaving earlier left nothing behind.
                const shown = backFor(stage.result.image.id);
                const choice =
                  backChoice.current?.imageId === stage.result.image.id
                    ? backChoice.current.ready
                    : null;
                backChoice.current = null;
                setBack(null);
                // The photo to put on: the one chosen last, when it is ready (if it cannot be read, the one that was
                // shown before it).
                const coming = choice?.then((photo) => photo ?? shown) ?? null;
                setSpot(null);
                setPicked(null);
                if (!stage.itemId) {
                  setStage({
                    name: "done",
                    result,
                    placeId,
                    back: coming && shown ? { photo: shown, outcome: "saving" } : undefined,
                    photos:
                      photos.length > 0
                        ? { files: photos, outcome: { state: "sending" } }
                        : undefined,
                  });
                  void coming?.then(async (photo) => {
                    if (!photo) return;
                    if (photo !== shown)
                      setStage((s) =>
                        s.name === "done" && s.result === result
                          ? { ...s, back: { photo, outcome: "saving" } }
                          : s,
                      );
                    const outcome = await attachBackLabel(result.vintageId, photo);
                    setStage((s) =>
                      s.name === "done" && s.result === result && s.back
                        ? { ...s, back: { ...s.back, outcome } }
                        : s,
                    );
                  });
                  return;
                }
                // In a series nothing waits: an existing back label is kept; a failure stays listed with its
                // wine and "Try again" until it is saved or dismissed.
                void coming?.then(async (photo) => {
                  if (!photo) return;
                  const { outcome, imageId } = await attachBackLabel(result.vintageId, photo);
                  const wine = `${result.wine.producer} ${result.wine.name} ${formatVintage(result.year)}`;
                  if (outcome === "exists") toast.show(te("photo.backKeptFor", { wine }));
                  if (outcome === "failed")
                    setBackRetries((list) => [
                      ...list,
                      {
                        key: `${result.vintageId}:${Date.now()}`,
                        vintageId: result.vintageId,
                        wine,
                        photo,
                        imageId,
                      },
                    ]);
                });
                setLastPlace(placeId);
                // the first place chosen in a batch becomes the batch's own, until another is chosen
                if (bulk.defaultPlaceId === undefined) bulk.setDefaultPlaceId(placeId);
                handled(
                  stage.itemId,
                  t("series.added", {
                    count: result.bottleIds.length,
                    wine: `${result.wine.producer} ${result.wine.name} ${formatVintage(result.year)}`,
                  }),
                  addedOf(result, stageItem ? photosOf(bulk.items, stageItem) : 1),
                );
              }}
            />
          </StageIn>
        )}

        {stage.name === "done" && stage.back && (
          <BackLabelResult
            vintageId={stage.result.vintageId}
            photo={stage.back.photo}
            initial={stage.back.outcome}
          />
        )}
        {stage.name === "done" && stage.photos && (
          <div className="mb-4 flex justify-center">
            <KeptPhotosResult
              outcome={stage.photos.outcome}
              onRetry={() => {
                const { result, photos } = stage;
                if (!photos) return;
                setStage((s) =>
                  s.name === "done" && s.result === result
                    ? { ...s, photos: { files: photos.files, outcome: { state: "sending" } } }
                    : s,
                );
                void sendPhotos(result, photos.files);
              }}
            />
          </div>
        )}
        {stage.name === "done" && (
          <AddedDone
            result={stage.result}
            onAnother={restart}
            anotherLabel={t("another")}
            hasPhoto
            // the invitation was made on the review already: not a second time here
            photoOffer={!inviteShown}
            back3d={
              origin === "3d" && stage.placeId
                ? back3dHref(
                    stage.placeId,
                    stage.result.firstSlot ? (stage.result.bottleIds[0] ?? null) : null,
                  )
                : undefined
            }
          />
        )}
      </div>

      <AddReviewedSheet
        open={confirming}
        onClose={() => setConfirming(false)}
        wines={new Set(reviewed.map((i) => i.result?.matches[0]?.wine.id)).size}
        bottles={reviewed.reduce((sum, i) => sum + bottlesOf(bulk.items, i), 0)}
        places={storage.data ?? []}
        placeId={bulk.defaultPlaceId}
        onPlace={bulk.setDefaultPlaceId}
        note={
          spot && bulk.defaultPlaceId === spot.locationId
            ? t("bulk.confirmSpot", { spot: tv("spot", { row: spot.row, col: spot.col }) })
            : undefined
        }
        onConfirm={() => void addReviewed(bulk.defaultPlaceId ?? null)}
      />
      <TrayPhotoSheet
        item={bulk.items.find((i) => i.id === trayItem) ?? null}
        onClose={() => setTrayItem(null)}
        readOnly={reader}
        onRemove={(item) => {
          bulk.queue.remove(item.id);
          setTrayItem(null);
        }}
        onRetake={(item) => {
          bulk.queue.remove(item.id);
          setTrayItem(null);
          toast.show(t("bulk.retakeNow"));
        }}
      />
      <BulkGateSheet
        open={gate !== null}
        onClose={() => setGate(null)}
        reason={gate ?? "premium_required"}
      />
      <Sheet
        open={discarding}
        onClose={() => setDiscarding(false)}
        title={t("bulk.discardTitle")}
        description={t("bulk.discardBody", { added: batchOverview.added })}
      >
        <div className="flex flex-col gap-2" data-testid="batch-discard">
          <Button
            block
            variant="danger"
            onClick={() => {
              setDiscarding(false);
              newBatch();
            }}
          >
            {t("bulk.discardConfirm")}
          </Button>
          <Button block variant="ghost" onClick={() => setDiscarding(false)}>
            {t("bulk.discardCancel")}
          </Button>
        </div>
      </Sheet>
    </>
  );
}

/** One idempotency key per photo of a single scan, for as long as the screen lives. */
const singleKeys = new Map<string, string>();
function singleKey(imageId: string): string {
  let key = singleKeys.get(imageId);
  if (!key) {
    key = crypto.randomUUID();
    // a scan screen sees a handful of photos; the map never grows past the last few
    if (singleKeys.size > 50) singleKeys.clear();
    singleKeys.set(imageId, key);
  }
  return key;
}

/**
 * A stage of the scanner arriving: a short fade with a small move (the review only fades). Under reduced motion the app-wide MotionConfig keeps only the fade. Nothing waits for it.
 */
function StageIn({ children, from = "below" }: { children: ReactNode; from?: "below" | "none" }) {
  return (
    <motion.div
      // "none": a fade only. The review holds a bar fixed to the screen, and a parent that is being moved would be
      // what that bar is fixed to for as long as it moves.
      initial={from === "none" ? { opacity: 0 } : { opacity: 0, y: 14 }}
      animate={from === "none" ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={fade}
    >
      {children}
    </motion.div>
  );
}

/** A quiet line above the work: something to know (offline, a batch restored), with at most one thing to do. */
function Notice({
  children,
  action,
  testid,
}: {
  children: ReactNode;
  action?: { label: string; onClick: () => void };
  testid?: string;
}) {
  return (
    <div
      role="status"
      data-testid={testid}
      className="flex items-center justify-between gap-3 rounded-[18px] bg-raised py-2 pl-4 pr-2 ring-1 ring-hairline"
    >
      <p className="min-w-0 py-1 text-small text-ink text-pretty">{children}</p>
      {action && (
        <Button
          size="sm"
          variant="secondary"
          onClick={action.onClick}
          className="h-11 shrink-0 bg-surface text-accent-fg"
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}
