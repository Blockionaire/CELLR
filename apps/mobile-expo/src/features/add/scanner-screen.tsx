import type { RackView } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Stack, useIsFocused, useNavigation, useRouter } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Linking, ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocale } from "use-intl";
import type { WriteFaults } from "../../api/faults";
import { photoStorageKey, scanAccessKey } from "../../api/keys";
import { fetchPhotoStorage, usedPercent } from "../../api/photos";
import { fetchScanAccess } from "../../api/scan-sessions";
import type { Spot } from "../../api/bottles";
import { stateOf, summaryOf, type AddResult } from "../../scan/batch";
import { BATCH_LIMIT } from "../../scan/batch-item";
import {
  filledIn,
  leaveWhenGone,
  placeOpen,
  uncertain,
  type PhotoSource,
  type StartResult,
  type Viewfinder as PhotoFinder,
} from "../../scan/flow";
import type { ScanDraft } from "../../scan/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Segmented } from "../../ui/choice";
import { useLargeText } from "../../ui/large-text";
import { Loading } from "../../ui/loading";
import { Sheet } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space, spacing } from "../../ui/tokens";
import { ContributionNote } from "../account/contribution-note";
import { useNow } from "../home/hooks";
import { chosenFrom, spotGone } from "../places/chosen";
import { whereLabel } from "../places/copy";
import { useRacks, useText } from "../places/hooks";
import { useNewPlace, type NewPlaceForm } from "../places/new-place-form";
import { NewPlaceSheet } from "../places/new-place-sheet";
import { PlacePicker } from "../places/place-picker";
import { LoadFailed, useOffline } from "../places/states";
import { AddNotice, asksFirst, BatchAbout, BatchList, stopText } from "./batch-screen";
import { addErrorText, cameraDenied, leaveLabel, startNotice, type Translate } from "./copy";
import { CountPriceDate } from "./count-price-date";
import { checkDetails, detailsOf, type DetailsProblem, type DetailsText } from "./details";
import { AddedDone } from "./done";
import { useAddScope, useMounted, type AddScope } from "./hooks";
import { spotTaken } from "./manual";
import { KeptBatchCard, KeptScanCard, NotKept, useKept } from "./kept-batch";
import { useRefreshPhotoStorage } from "./photo-storage";
import { ReadingPhoto } from "./reading";
import { ScanConsent } from "./scan-consent";
import { ScanReview } from "./scan-review";
import { WishesAfterAdd } from "../wishlist/wishes-after-add";
import { ToWishlist, useScanWish, WishedDone } from "./scan-wish";
import { TrayPhoto } from "./tray-photo";
import { dotOf } from "./tray";
import { Viewfinder } from "./viewfinder";
import { createFinder, createOnce, createWays } from "./viewfinder-model";
import { mayWish, showsReview } from "./wish-of-scan";

/** One label at a time, or Bulk Scan: a photo per wine, one after another (the web's two modes). */
export type ScanMode = "single" | "bulk";

/**
 * SCAN A LABEL, SAY HOW MANY AND WHERE, SAVE THEM (WP5, and V1-GAPS item 2: scan/flow.ts), and Bulk Scan
 * (scan/batch.ts, whose list is batch-screen.tsx). It opens on the viewfinder (viewfinder.tsx), as the web's does, with
 * the two modes in one switch: the camera stays on between them. The steps and their failures live in scan/flow.ts and
 * scan/review.ts; this screen shows the draft and passes taps on. One add per scan: its key, its lost answers and its
 * cancelled uploads are the flow's. Only reachable while signed in with a household (the layout's guard), and keyed by
 * person and household.
 */
export function ScannerScreen({ mode = "single" }: { mode?: ScanMode }) {
  const scope = useAddScope();
  if (!scope) return null;
  return <Scanner first={mode} key={scope.key} scope={scope} />;
}

function Scanner({ scope, first }: { scope: AddScope; first: ScanMode }) {
  const t = useText();
  const styles = useStyles();
  const large = useLargeText();
  const router = useRouter();
  const navigation = useNavigation();
  const mounted = useMounted();
  const locale = useLocale();
  const now = useNow().getTime();
  const { runtime, userId, householdId } = scope;
  const readOnly = useOffline();
  const [finder] = useState(() => createFinder({ camera: runtime.camera }));
  const shooting = useSyncExternalStore(finder.subscribe, () => finder.get().shooting);
  /** One single scan, or one visit to iOS's library or camera, at a time: a double tap starts one. */
  const [once] = useState(createOnce);
  /** Close, by hand and Review: one at a time, and the button that waits for the photo inside the camera shows so. */
  const [ways] = useState(() => createWays({ inFront: () => mounted() && navigation.isFocused() }));
  const waiting = useSyncExternalStore(ways.subscribe, ways.get);
  const focused = useIsFocused();
  useEffect(() => {
    if (focused) ways.back();
  }, [focused, ways]);
  const [mode, setMode] = useState(first);
  const [notice, setNotice] = useState<StartResult | null>(null);
  /** A wish, or its Undo, is on its way: the way out is held. */
  const [wishing, setWishing] = useState(false);
  const [added, setAdded] = useState<AddResult | null>(null);
  /** A single photo is on its way from the camera or the library to its draft. */
  const [preparing, setPreparing] = useState(false);
  /** iOS's photo library or camera is open over this screen. */
  const [away, setAway] = useState(false);
  const [about, setAbout] = useState(false);
  /** The photo of the tray being looked at. */
  const [looking, setLooking] = useState<string | null>(null);

  const stored = useSyncExternalStore(runtime.scans.subscribe, runtime.scans.get);
  const storedBatch = useSyncExternalStore(runtime.batches.subscribe, runtime.batches.get);
  // Never anyone else's, nor another household's (scan/scope.ts drops those; this keeps them off screen meanwhile).
  const batch =
    storedBatch && storedBatch.userId === userId && storedBatch.householdId === householdId
      ? storedBatch
      : null;
  const draft =
    stored &&
    stored.userId === userId &&
    (stored.householdId === null || stored.householdId === householdId)
      ? stored
      : null;
  const open = batch?.items.filter((i) => !i.dropped) ?? [];
  // A batch still open is come back to on its list, never on an empty viewfinder.
  const [list, setList] = useState(() => first === "bulk" && open.length > 0);
  const access = useQuery({
    queryKey: scanAccessKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchScanAccess(scope.api, signal),
    enabled: householdId !== null && mode === "bulk",
  });

  // The household's label photos: a line from 80%, and when they are full (the server checks every photo itself).
  const photoStorage = useQuery({
    queryKey: photoStorageKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchPhotoStorage(scope.api, signal),
    enabled: householdId !== null && !readOnly,
    staleTime: 5 * 60_000,
    retry: false,
  });
  // Photos were kept (a scan read, a batch photo read): the line asks for a fresh count, throttled.
  const refreshPhotoStorage = useRefreshPhotoStorage(userId, householdId);
  const keptInBatch = open.filter((i) => i.read === "read").length;
  const keptAlone = draft?.result ? draft.id : null;
  useEffect(() => {
    if (keptInBatch > 0 || keptAlone !== null) refreshPhotoStorage();
  }, [keptInBatch, keptAlone, refreshPhotoStorage]);
  const storageLine =
    photoStorage.data?.state === "full" || batch?.stop?.reason === "storage"
      ? t("mobile.add.storage.full")
      : photoStorage.data?.state === "notice" && usedPercent(photoStorage.data) !== null
        ? t("mobile.add.storage.notice", { percent: usedPercent(photoStorage.data)! })
        : null;

  // A batch this iPhone still has from before the app was closed: asked about before a new one is begun.
  const kept = useKept(runtime.batch, scope.me.data !== undefined, readOnly);
  const found = open.length === 0 && kept.answer?.status !== "none" ? kept.answer : null;
  const goOn = async () => {
    if (!(await kept.open()) || !mounted()) return;
    setMode("bulk");
    setList(true);
  };
  // They tapped "Continue" at the start (kept-question.tsx): not asked again here. Only that tap: this screen's address
  // says nothing of it, so a link that opens it still asks.
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current || kept.answer === null) return;
    checked.current = true;
    if (runtime.batchStart.mayOpen(userId, kept.answer)) queueMicrotask(() => void goOn());
  });

  // The same for one scan that was not saved when the app was closed.
  const keptScan = useKept(runtime.scan, scope.me.data !== undefined, readOnly);
  const goOnWithScan = async () => {
    setNotice(null);
    if ((await keptScan.open()) && mounted()) setMode("single");
  };
  const scanChecked = useRef(false);
  useEffect(() => {
    if (scanChecked.current || keptScan.answer === null) return;
    scanChecked.current = true;
    if (runtime.scanStart.mayOpen(userId, keptScan.answer))
      queueMicrotask(() => void goOnWithScan());
  });
  const keptScanCard =
    keptScan.answer?.status === "kept" || keptScan.answer?.status === "gone" ? (
      <KeptScanCard kept={keptScan} onOpen={() => void goOnWithScan()} t={t} />
    ) : null;

  // The swipe that dismisses this modal presses no button: leaving is tied to the screen going away instead.
  useEffect(() => leaveWhenGone(runtime.scan), [runtime.scan]);

  const start = async (source: PhotoSource | PhotoFinder) => {
    // (a second start would call off the first one's photo: scan/flow.ts)
    setNotice(null);
    setPreparing(true);
    setAway(typeof source === "string");
    const result = await runtime.scan.start(userId, source);
    if (!mounted()) return;
    setAway(false);
    setPreparing(false);
    setNotice(result);
  };
  const add = async (source: PhotoSource | PhotoFinder) => {
    setAdded(null);
    // The batch of this person and household: made on the first photo, never before the person asks for one.
    if (!runtime.batch.begin(userId)) return;
    if (typeof source === "string") setAway(true);
    const result = await runtime.batch.add(source);
    if (!mounted()) return;
    if (typeof source === "string") setAway(false);
    setAdded(result);
  };
  const take = async (source: PhotoSource | PhotoFinder) => {
    if (ways.get()) return; // on the way out: also in the moment before that is drawn
    if (mode === "single") return once(() => start(source));
    if (typeof source === "string") return once(() => add(source));
    return add(source); // the finder takes one at a time, and the next may come while the copies are made
  };

  /** Back to the viewfinder for another photo; a scan whose save may have gone through is kept, and said. */
  const another = () => {
    if (uncertain(runtime.scans.get())) return setNotice({ status: "pending" });
    setNotice(null);
    void runtime.scan.discard();
  };
  /** Leaves the scanner. A photo being taken for a batch is waited for, so that it is in it. */
  const leave = (by: "close" | "byHand", go: () => Promise<void> | void) =>
    ways.take(
      by,
      () => (mounted() ? go() : undefined),
      mode === "bulk" ? finder.settled : undefined,
    );
  // Leaving keeps a scan whose save may have gone through (scan/flow.ts, `leave`): coming back and trying again
  // then cannot add a second bottle.
  const done = () =>
    leave("close", async () => {
      await runtime.scan.leave();
      if (mounted()) router.back(); // swiped away meanwhile: "back" would leave the screen under it
    });
  const toCellar = async () => {
    await runtime.scan.leave();
    if (mounted()) router.dismissTo("/cellar");
  };
  const byHand = () => leave("byHand", () => router.replace("/add"));
  const review = () => ways.take("review", () => setList(true), finder.settled);
  const ending = (then: () => void) => {
    if (!batch) return then();
    // a photo is still on its way into it: it would be lost, and the question below would not count it
    if (batch.preparing > 0) return;
    const end = async () => {
      if ((await runtime.batch.end()) && mounted()) then();
    };
    const s = summaryOf(batch);
    // asked whenever a photo is left that was not added: unread, not chosen, refused or perhaps added
    if (!batch.items.some((i) => !i.saved && !i.dropped)) return void end();
    Alert.alert(
      t("mobile.batch.endTitle"),
      [t("mobile.batch.endBody"), s.unsure + s.setAside > 0 ? t("mobile.batch.endUnsure") : null]
        .filter(Boolean)
        .join("\n\n"),
      [
        { text: t("mobile.batch.keep"), style: "cancel" },
        {
          text: t("mobile.batch.endConfirm"),
          style: "destructive",
          onPress: () => void end(),
        },
      ],
    );
  };

  const bulk = mode === "bulk";
  const limit = batch?.limit ?? BATCH_LIMIT;
  /** Photos on their way into it, in the camera or being copied. */
  const coming = batch?.preparing ?? 0;
  const full = bulk && limit > 0 && open.length + coming >= limit;
  /** So many photos are in it: `full` counts those still on their way too, which may yet not come. */
  const landedFull = bulk && limit > 0 && open.length >= limit;
  // What needs an answer before any photo goes on is asked on the list; answered, the viewfinder is there again.
  const asks = asksFirst(batch);
  const looked = looking ? (open.find((i) => i.key === looking) ?? null) : null;

  const keptCard = found ? (
    <KeptBatchCard
      answer={found}
      onDismiss={kept.dismiss}
      onNotNow={() => setMode("single")}
      onOpen={() => void goOn()}
      onRemove={() => void kept.remove()}
      opening={kept.opening}
      t={t}
    />
  ) : null;

  /** What stands in the viewfinder's place, when something must. */
  const instead =
    householdId === null || scope.me.data === undefined ? (
      scope.me.error ? (
        <LoadFailed error={scope.me.error} onRetry={() => void scope.me.refetch()} t={t} />
      ) : (
        <Loading label={t("common.loading")} />
      )
    ) : !bulk ? (
      keptScan.answer === null ? (
        <Loading label={t("common.loading")} />
      ) : (
        keptScanCard
      )
    ) : open.length > 0 ? null : kept.answer === null ? ( // (a batch says itself how many it holds)
      <Loading label={t("common.loading")} />
    ) : keptCard ? (
      keptCard
    ) : access.isPending ? (
      <Loading label={t("common.loading")} />
    ) : access.data === undefined ? (
      <View style={styles.section}>
        <Text tone="danger">{t("mobile.batch.accessFailed")}</Text>
        <LoadFailed error={access.error} onRetry={() => void access.refetch()} t={t} />
      </View>
    ) : !access.data.bulk.allowed && !batch ? (
      // not for this household now: said plainly, with the single scan as the way on (no plan or upgrade wording)
      <View style={styles.section}>
        <Text>{t("mobile.batch.notAllowed")}</Text>
        <Button icon="camera" label={t("mobile.batch.single")} onPress={() => setMode("single")} />
      </View>
    ) : null;

  // (a photo still inside the camera is let out before the viewfinder goes: it is in the batch then)
  const listed = bulk && !instead && batch !== null && (list || (asks && !shooting));
  const capturing = !listed && !(draft && !bulk);
  const header = (
    <View style={[styles.header, large ? styles.headerUnder : null]}>
      <Text accessibilityRole="header" style={styles.title} variant="title" weight="semibold">
        {listed ? t("mobile.batch.title") : t("scan.title")}
      </Text>
      <Button
        busy={waiting === "close"}
        // held while a wish is on its way: left now, nobody would know whether it is on the list
        disabled={waiting !== null || wishing}
        kind="quiet"
        // Closing the screen, or the app, keeps the batch: "End batch" on its list ends it.
        label={bulk ? t("common.close") : leaveLabel(t, draft, filledIn(draft))}
        onPress={() => void done()}
      />
    </View>
  );

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      {/* Swiped away, the screen takes the camera with it: not while a photo is inside, or a wish is on its way. */}
      <Stack.Screen options={{ gestureEnabled: !shooting && !wishing }} />
      {header}
      <ScrollView
        contentContainerStyle={capturing ? styles.capture : styles.content}
        contentInsetAdjustmentBehavior="automatic"
        // a new view starts at its top
        key={listed ? "list" : capturing ? "capture" : "draft"}
        keyboardShouldPersistTaps="handled"
      >
        {runtime.faults ? <DebugSwitch faults={runtime.faults} t={t} /> : null}
        {storageLine && !(listed && batch?.stop?.reason === "storage") ? (
          <Text accessibilityLiveRegion="polite" tone="ink2">
            {storageLine}
          </Text>
        ) : null}
        {!bulk && notice ? <StartNotice result={notice} t={t} /> : null}
        {bulk && added ? <AddNotice limit={limit} result={added} t={t} /> : null}
        {/* said by whichever way the scanner was opened, until it was read */}
        {!bulk && found?.status === "gone" ? keptCard : null}
        {!bulk && !draft && keptScan.damaged > 0 ? (
          <Text accessibilityLiveRegion="polite" tone="danger">
            {t("mobile.add.kept.gone.unreadable")}
          </Text>
        ) : null}
        {bulk && kept.damaged > 0 ? (
          <Text accessibilityLiveRegion="polite" tone="danger">
            {t("mobile.batch.kept.damaged", { count: kept.damaged })}
          </Text>
        ) : null}
        {listed && batch ? (
          <BatchList
            batch={batch}
            full={full}
            onAdd={() => setList(false)}
            onCellar={() => ending(() => router.dismissTo("/cellar"))}
            onEnd={() => ending(() => void leave("close", () => router.back()))}
            onLibrary={() => void take("library")}
            // a look only: the batch stays (closing this screen keeps it), and Bulk goes on with it
            onLook={() => router.dismissTo("/cellar")}
            scope={scope}
            t={t}
          />
        ) : !capturing && draft ? (
          <Draft
            draft={draft}
            key={draft.id}
            onAnother={another}
            onCellar={() => void toCellar()}
            onClose={() => void done()}
            onWishing={setWishing}
            scope={scope}
            t={t}
          />
        ) : (
          <>
            <View style={styles.modes}>
              <Segmented<ScanMode>
                disabled={preparing || coming > 0 || waiting !== null}
                label={t("scan.modes.label")}
                onChange={(next) => {
                  setNotice(null);
                  setAdded(null);
                  setMode(next);
                }}
                options={[
                  { value: "single", label: t("scan.modes.single") },
                  { value: "bulk", label: t("scan.modes.batch") },
                ]}
                value={mode}
              />
            </View>
            {!bulk && open.length > 0 ? (
              <Button
                disabled={waiting !== null}
                kind="secondary"
                label={t("mobile.batch.continue", { count: open.length })}
                onPress={() => {
                  setMode("bulk");
                  setList(true);
                }}
              />
            ) : null}
            {!bulk && found?.status === "kept" ? (
              <Button
                busy={kept.opening}
                disabled={waiting !== null}
                kind="secondary"
                label={t("mobile.batch.continue", { count: found.photos })}
                onPress={() => void goOn()}
              />
            ) : null}
            {instead ?? (
              <Viewfinder
                bulk={
                  bulk
                    ? {
                        photos: open.flatMap((item) => {
                          const state = stateOf(batch!, item);
                          const dot = dotOf(state);
                          return dot
                            ? {
                                key: item.key,
                                thumbUri: item.thumbUri,
                                dot,
                                label: t("scan.bulk.trayItem", {
                                  n: item.n,
                                  state:
                                    state === "counted"
                                      ? t("scan.bulk.dot.ready")
                                      : t(`mobile.batch.state.${state}`),
                                }),
                              }
                            : [];
                        }),
                        coming,
                        limit,
                        onAbout: () => setAbout(true),
                        onOpen: setLooking,
                        onReview: () => void review(),
                        reviewing: waiting === "review",
                      }
                    : null
                }
                // one photo is read at once, which needs CELLR; a batch's wait on the phone until the person has them read
                disabled={full || batch?.saving === true || waiting !== null || (!bulk && readOnly)}
                finder={finder}
                onLibrary={() => void take("library")}
                onSettings={() => void Linking.openSettings()}
                onShoot={(source) => void take(source)}
                onSystemCamera={() => void take("camera")}
                paused={away || about || looked !== null}
                preparing={!bulk && preparing}
                t={t}
              />
            )}
            {/* The web's own notice of where the photo goes; consent itself is asked before the first photo is sent. */}
            <Text
              accessibilityLiveRegion="polite"
              style={styles.under}
              tone="ink2"
              variant="caption"
            >
              {!bulk && readOnly
                ? t("mobile.shell.scanNeedsConnection")
                : landedFull
                  ? t("mobile.batch.full", { limit })
                  : bulk && batch?.stop
                    ? stopText(t, batch, locale, now, readOnly)
                    : t("scan.privacy")}
            </Text>
            {bulk ? <NotKept batch={batch} t={t} /> : null}
            <ContributionNote by="scan" scope={scope} />
            <Button
              accessibilityHint={t("mobile.add.byHandHint")}
              busy={waiting === "byHand"}
              disabled={waiting !== null}
              kind="quiet"
              label={t("mobile.add.byHand")}
              onPress={() => void byHand()}
            />
          </>
        )}
      </ScrollView>
      <Sheet onClose={() => setAbout(false)} open={about} title={t("mobile.batch.title")}>
        <BatchAbout limit={limit} t={t} />
      </Sheet>
      <TrayPhoto
        batch={batch}
        item={looked}
        onClose={() => setLooking(null)}
        onReview={() => {
          setLooking(null);
          void review();
        }}
        onTakeOut={(key) => {
          setLooking(null);
          void runtime.batch.drop(key);
        }}
        t={t}
      />
    </SafeAreaView>
  );
}

function StartNotice({ result, t }: { result: StartResult; t: Translate }) {
  const text = startNotice(t, result);
  if (!text) return null;
  return (
    <Card>
      <Text accessibilityLiveRegion="assertive" tone="danger">
        {text}
      </Text>
      {cameraDenied(result) ? (
        <Button
          kind="secondary"
          label={t("mobile.add.camera.settings")}
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
    </Card>
  );
}

/** A reading that may have reached the server is read again only after the person confirms (it may count twice). */
function confirmReadAgain(scope: AddScope, t: Translate) {
  Alert.alert(t("mobile.add.read.confirmTitle"), t("mobile.add.read.uncertain"), [
    { text: t("mobile.add.read.notNow"), style: "cancel" },
    {
      text: t("mobile.add.read.confirm"),
      onPress: () => void scope.runtime.scan.read({ again: true }),
    },
  ]);
}

/** Discarding a scan whose save may have gone through drops its key: only after the person confirms. */
function confirmDiscard(scope: AddScope, t: Translate) {
  Alert.alert(t("mobile.add.scan.discardTitle"), t("mobile.add.scan.discardBody"), [
    { text: t("mobile.add.scan.keep"), style: "cancel" },
    {
      text: t("mobile.add.scan.discardConfirm"),
      style: "destructive",
      onPress: () => void scope.runtime.scan.discard(),
    },
  ]);
}

function Draft(props: {
  draft: ScanDraft;
  scope: AddScope;
  t: Translate;
  onAnother: () => void;
  onCellar: () => void;
  onClose: () => void;
  onWishing: (busy: boolean) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const locale = useLocale();
  const offline = useOffline();
  const { draft, scope, t } = props;
  const flow = scope.runtime.scan;
  const { result } = draft;
  // How many, their price and date, and where: chosen before the save, as add by hand has them (V1-GAPS item 2).
  // What reads is the draft's, so that it is kept with it (scan/kept-scan.ts); the text as typed is this screen's.
  const [details, setDetails] = useState<DetailsText>(() => detailsOf(draft.bottles));
  const [problem, setProblem] = useState<DetailsProblem | null>(null);
  /** undefined: not chosen yet; null: not placed yet. */
  const { place } = draft;
  // A new place made on the way, as in add by hand: a page over the scanner would be a second sheet, and end on the
  // new place instead of on this scan. The next tap is a spot in it.
  const [madeId, setMadeId] = useState<string | null>(null);
  const newPlace = useNewPlace(
    scope,
    ({ id }) => {
      setMadeId(id);
      flow.setPlace(undefined);
    },
    { again: true },
  );
  const wish = useScanWish(scope, { onWished: flow.wished, onBusy: props.onWishing });
  const errorOf = (error: unknown) => addErrorText(t, error, { offline, locale });

  const save = () => {
    // the vintage is the review's (draft.year); only how many, the price and the date are checked here
    const checked = checkDetails({ ...details, year: "", nv: true });
    if (!checked.ok) return setProblem(checked.problem);
    if (place === undefined) return;
    void flow.save({
      quantity: checked.details.quantity,
      priceCents: checked.details.priceCents,
      purchasedAt: checked.details.purchasedAt,
      place,
    });
  };

  if (draft.saved)
    return (
      <>
        <AddedDone
          anotherLabel={t("scan.another")}
          onAnother={props.onAnother}
          onCellar={props.onCellar}
          onClose={props.onClose}
          // where they went, from the server's answer: the spot only for one bottle, and honestly how many got no place
          saved={draft.saved}
          t={t}
        />
        {/* under the buttons: it comes once the list is read, and may not move what a finger is on its way to */}
        <WishesAfterAdd saved={[draft.saved]} scope={scope} t={t} />
      </>
    );

  if (draft.busy === "asking") return <Loading label={t("mobile.add.kept.asking")} shape="lines" />;

  if (draft.busy === "reading") return <ReadingPhoto t={t} uri={draft.photo.uri} />;

  const review = (
    <View style={styles.section}>
      <Image
        accessibilityLabel={t("scan.photoAlt")}
        cachePolicy="none"
        contentFit="contain"
        source={{ uri: draft.photo.uri }}
        style={styles.photo}
      />

      {draft.consentNeeded && !draft.busy ? (
        // Asked here, over the photo just taken: "Allow" reads this photo (the gate is asked again first), "Not
        // now" ends the scan and leads to adding by hand.
        <ScanConsent
          onAllowed={() => void flow.read()}
          onDecline={() => void flow.discard().then(() => router.replace("/add"))}
          runtime={scope.runtime}
          t={t}
          userId={draft.userId}
        />
      ) : null}

      {!result && !draft.busy && (draft.error || draft.interrupted) ? (
        <Card>
          <Text accessibilityLiveRegion="assertive" tone="danger">
            {draft.error ? errorOf(draft.error) : t("mobile.add.kept.interrupted")}
          </Text>
          {draft.readUncertain ? (
            <>
              <Text tone="ink2" variant="small">
                {t("mobile.add.read.uncertain")}
              </Text>
              <Button
                needsConnection
                kind="secondary"
                label={t("mobile.add.read.again")}
                onPress={() => confirmReadAgain(scope, t)}
              />
            </>
          ) : (
            <Button needsConnection label={t("scan.tryAgain")} onPress={() => void flow.read()} />
          )}
          {/* never a dead end: the same review, empty, under the photo that could not be read */}
          {offline ? (
            <Text tone="ink2" variant="small">
              {t("mobile.add.fillInOffline")}
            </Text>
          ) : null}
          <Button
            accessibilityHint={t("mobile.add.fillInHint")}
            kind="secondary"
            label={t("mobile.add.fillIn")}
            onPress={() => flow.byHand()}
          />
          <Button kind="quiet" label={t("scan.tryAnother")} onPress={props.onAnother} />
        </Card>
      ) : null}

      {result && !draft.saved ? (
        <ScanReview
          // nothing of the wine changes under a wish on its way
          draft={wish.busy ? { ...draft, busy: "wishing" } : draft}
          flow={flow}
          footer={(vintageReady) => (
            <View style={styles.section}>
              {mayWish(draft) ? (
                <ToWishlist draft={draft} t={t} vintageReady={vintageReady} wish={wish} />
              ) : null}
              <Text accessibilityRole="header" variant="title">
                {t("addBottle.detailsTitle")}
              </Text>
              <CountPriceDate
                currency={scope.household?.currency ?? "EUR"}
                details={details}
                disabled={!placeOpen(draft)}
                onChange={(next) => {
                  setDetails(next);
                  setProblem(null);
                  const checked = checkDetails({ ...next, year: "", nv: true });
                  if (!checked.ok) return;
                  const { quantity, priceCents, purchasedAt } = checked.details;
                  flow.setBottles({ quantity, priceCents, purchasedAt });
                }}
                problem={problem}
                t={t}
              />
              <SpotChoice
                draft={draft}
                madeId={madeId}
                newPlace={newPlace}
                onPlace={flow.setPlace}
                place={place}
                quantity={details.quantity}
                scope={scope}
                t={t}
              />
              <Button
                needsConnection
                busy={draft.busy === "saving"}
                disabled={
                  !draft.choice ||
                  !vintageReady ||
                  draft.busy !== null ||
                  wish.busy ||
                  place === undefined
                }
                label={
                  draft.attempts > 0
                    ? t("mobile.add.scan.saveAgain")
                    : t("addBottle.submit", { count: details.quantity })
                }
                onPress={save}
              />
              {!draft.choice && !draft.editingNew ? (
                <Text tone="ink2" variant="small">
                  {t("scan.review.pickFirst")}
                </Text>
              ) : null}
              {draft.attempts > 0 && draft.busy === null ? (
                <View accessible style={styles.section}>
                  {draft.error ? (
                    <Text accessibilityLiveRegion="assertive" tone="danger">
                      {errorOf(draft.error)}
                    </Text>
                  ) : null}
                  <Text tone="ink2" variant="small">
                    {t("mobile.add.saveRetryNote")}
                  </Text>
                </View>
              ) : null}
              {uncertain(draft) && draft.busy === null ? (
                <Button
                  kind="danger"
                  label={t("mobile.add.scan.discard")}
                  onPress={() => confirmDiscard(scope, t)}
                />
              ) : null}
              {/* Not once a save was tried: a new photo is a new add with a new key, and the first may have gone through. */}
              {draft.busy === null && draft.attempts === 0 ? (
                <Button kind="quiet" label={t("scan.tryAnother")} onPress={props.onAnother} />
              ) : null}
            </View>
          )}
          key={draft.id}
          nonVintage={draft.vintageSet}
          result={result}
          scope={scope}
          t={t}
        />
      ) : null}
    </View>
  );
  // The review stays behind the wish, out of sight and out of VoiceOver's: Undo shows it as it was left.
  return (
    <>
      {wish.stand.wished ? (
        <WishedDone item={wish.stand.wished.wish} onAnother={props.onAnother} t={t} wish={wish} />
      ) : null}
      <View style={showsReview(wish.stand) ? null : styles.hidden}>{review}</View>
    </>
  );
}

/**
 * Before the save: where the bottles go, on the real PlacePicker (the first on the spot tapped, the others on the
 * place's next free spots), or "Not placed yet", with "New place" under it. A spot taken meanwhile (409), or a place that
 * is gone: this try added nothing; the places are reloaded and the flow let the spot go, so another is picked.
 */
function SpotChoice({
  draft,
  scope,
  newPlace,
  madeId,
  place,
  onPlace,
  quantity,
  t,
}: {
  draft: ScanDraft;
  scope: AddScope;
  newPlace: NewPlaceForm;
  /** The place that was just made from here: the picker turns to it. */
  madeId: string | null;
  place: { spot: Spot; label: string } | null | undefined;
  onPlace: (place: { spot: Spot; label: string } | null | undefined) => void;
  quantity: number;
  t: Translate;
}) {
  const styles = useStyles();
  const racks = useRacks(scope);
  /** A new place is made in a sheet over the review: what was read and filled in stays. */
  const [making, setMaking] = useState(false);
  const [seenMade, setSeenMade] = useState(madeId);
  if (madeId !== seenMade) {
    // Adjusted while rendering (React's pattern for state that follows a change).
    setSeenMade(madeId);
    setMaking(false);
  }
  const taken = draft.error !== null && draft.busy === null && spotTaken(draft.error);
  const refetch = racks.refetch;
  useEffect(() => {
    if (taken) void refetch();
  }, [taken, refetch]);

  const units: RackView["units"] = racks.data?.units ?? [];
  const unit = place ? (units.find((u) => u.id === place.spot.locationId) ?? null) : null;
  // The places as read now have something else there: the spot is let go, and that is said. Not once a save may have
  // gone through (`placeOpen`): then it is this very bottle that lies there, and the same add is sent again.
  const gone =
    racks.data !== undefined &&
    placeOpen(draft) &&
    draft.saved === null &&
    spotGone(units, place?.spot);
  const [lost, setLost] = useState(false);
  if (gone && !lost) setLost(true);
  useEffect(() => {
    if (gone) onPlace(undefined);
  }, [gone, onPlace]);
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" variant="title">
        {t("addBottle.whereLabel")}
      </Text>
      {racks.data === undefined ? (
        racks.error ? (
          <LoadFailed error={racks.error} onRetry={() => void refetch()} t={t} />
        ) : (
          <Loading label={t("mobile.add.where.loading")} shape="lines" />
        )
      ) : (
        <Text tone="ink2" variant="small">
          {units.length === 0 ? t("moveBottle.noPlaces") : t("addBottle.spotPickBody")}
        </Text>
      )}
      <PlacePicker
        // locked once a save may have gone through (it is sent again as it was), not after one refused for its place
        disabled={!placeOpen(draft)}
        notPlaced={{
          onPick: () => onPlace(null),
          label: t("addBottle.notPlaced"),
          selected: place === null,
        }}
        chosen={chosenFrom(
          units,
          place?.spot,
          quantity,
          draft.choice?.wine.type ?? draft.fields.type,
        )}
        onPick={(spot, label) => onPlace({ spot, label })}
        turnTo={madeId}
        units={units}
      />
      {racks.data !== undefined ? (
        <Button
          needsConnection
          disabled={!placeOpen(draft)}
          icon="plus"
          kind={units.length === 0 ? "secondary" : "quiet"}
          label={t("racks.newPlace")}
          onPress={() => setMaking(true)}
        />
      ) : null}
      <NewPlaceSheet form={newPlace} onClose={() => setMaking(false)} open={making} />
      {place !== undefined && !gone ? (
        <View style={styles.saved}>
          <Text accessibilityLiveRegion="polite" weight="medium">
            {t("mobile.add.where.chosen", {
              where: place
                ? whereLabel(t, { unit: place.label, row: place.spot.row, col: place.spot.col })
                : t("addBottle.notPlaced"),
            })}
          </Text>
          {place && quantity > 1 ? (
            <Text tone="ink2" variant="small">
              {t("addBottle.spotFirst", { count: quantity - 1 })}
            </Text>
          ) : null}
          {place && unit && unit.free < quantity ? (
            <Text tone="ink2" variant="small">
              {t("addBottle.notEnough", { free: unit.free, rest: quantity - unit.free })}
            </Text>
          ) : null}
        </View>
      ) : null}
      {taken || (lost && place === undefined) ? (
        <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
          {t("mobile.add.where.reloaded")}
        </Text>
      ) : null}
    </View>
  );
}

function DebugSwitch({ faults, t }: { faults: WriteFaults; t: Translate }) {
  const styles = useStyles();
  const armed = useSyncExternalStore(faults.subscribe, faults.isArmed);
  return (
    <View style={styles.debug}>
      <View style={styles.debugText}>
        <Text>{t("mobile.add.debug.title")}</Text>
        <Text tone="ink2" variant="small">
          {t("mobile.add.debug.note")}
        </Text>
      </View>
      <Switch
        accessibilityLabel={t("mobile.add.debug.title")}
        onValueChange={(on) => {
          if (on) faults.dropNextWriteResponse();
        }}
        value={armed}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    paddingHorizontal: spacing.gutter,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  // large text: a long "keep" or "close" goes under the title instead of pushing it off the screen
  headerUnder: { flexWrap: "wrap" },
  title: { flexShrink: 1 },
  content: { padding: spacing.gutter, gap: space.lg, flexGrow: 1 },
  // the viewfinder fills what is left of one screen; with very large type the page scrolls instead
  capture: { flexGrow: 1, paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  modes: { alignSelf: "center", minWidth: 220 },
  under: { textAlign: "center", paddingHorizontal: space.sm },
  section: { gap: space.md },
  saved: { gap: space.xs },
  hidden: { display: "none" },
  photo: { width: "100%", height: 240, borderRadius: radii.tile, backgroundColor: colors.surface },
  debug: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radii.control,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.danger,
  },
  debugText: { flex: 1, gap: space.xxs },
}));
