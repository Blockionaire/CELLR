import type { RackView } from "@cellr/domain";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Linking, ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocale } from "use-intl";
import type { WriteFaults } from "../../api/faults";
import {
  leaveWhenGone,
  placeOpen,
  uncertain,
  type PhotoSource,
  type StartResult,
} from "../../scan/flow";
import type { ScanDraft } from "../../scan/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space, spacing } from "../../ui/tokens";
import { whereLabel } from "../places/copy";
import { useRacks, useText } from "../places/hooks";
import { PlacePicker } from "../places/place-picker";
import { LoadFailed, useOffline } from "../places/states";
import type { Spot } from "../../api/bottles";
import { addErrorText, cameraDenied, leaveLabel, startNotice, type Translate } from "./copy";
import { CountPriceDate } from "./count-price-date";
import { checkDetails, EMPTY_DETAILS, type DetailsProblem, type DetailsText } from "./details";
import { spotTaken } from "./manual";
import { AddedDone } from "./done";
import { useAddScope, useMounted, type AddScope } from "./hooks";
import { ScanReview } from "./scan-review";
import { ConsentPanel } from "../consent/consent-panel";
import { useWineConsent } from "../consent/hooks";
import type { Runtime } from "../../runtime";

/**
 * SCAN A LABEL, SAY HOW MANY AND WHERE, SAVE THEM (WP5, and V1-GAPS item 2: scan/flow.ts). The steps and their
 * failures live in scan/flow.ts and scan/review.ts; this screen shows the draft and passes taps on. One add per scan:
 * its key, its lost answers and its cancelled uploads are the flow's. Only reachable while
 * signed in with a household (the layout's guard), and keyed by person and household.
 */
export function ScannerScreen() {
  const scope = useAddScope();
  if (!scope) return null;
  return <Scanner key={scope.key} scope={scope} />;
}

function Scanner({ scope }: { scope: AddScope }) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const mounted = useMounted();
  const { runtime, userId, householdId } = scope;
  const [notice, setNotice] = useState<StartResult | null>(null);
  const stored = useSyncExternalStore(runtime.scans.subscribe, runtime.scans.get);
  const batch = useSyncExternalStore(runtime.batches.subscribe, runtime.batches.get);
  // A batch of this person and household still open (scan/batch.ts): offered to go on with, never anyone else's.
  const batchPhotos =
    batch && batch.userId === userId && batch.householdId === householdId
      ? batch.items.filter((i) => !i.dropped).length
      : 0;
  // Never anyone else's, nor another household's (scan/scope.ts drops those; this keeps them off screen meanwhile).
  const draft =
    stored &&
    stored.userId === userId &&
    (stored.householdId === null || stored.householdId === householdId)
      ? stored
      : null;

  // The swipe that dismisses this modal presses no button: leaving is tied to the screen going away instead.
  useEffect(() => leaveWhenGone(runtime.scan), [runtime.scan]);

  const start = async (source: PhotoSource) => {
    setNotice(null);
    const result = await runtime.scan.start(userId, source);
    if (mounted()) setNotice(result);
  };

  // Leaving keeps a scan whose save may have gone through (scan/flow.ts, `leave`): coming back and trying again
  // then cannot add a second bottle.
  const done = async () => {
    await runtime.scan.leave();
    router.back();
  };
  const toCellar = async () => {
    await runtime.scan.leave();
    router.dismissTo("/cellar");
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title} variant="title" weight="semibold">
          {t("scan.title")}
        </Text>
        <Button kind="quiet" label={leaveLabel(t, draft)} onPress={() => void done()} />
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        {runtime.faults ? <DebugSwitch faults={runtime.faults} t={t} /> : null}
        {notice ? <StartNotice result={notice} t={t} /> : null}
        {draft ? (
          <Draft
            draft={draft}
            key={draft.id}
            onAnother={() => void start("camera")}
            onCellar={() => void toCellar()}
            onClose={() => void done()}
            scope={scope}
            t={t}
          />
        ) : scope.me.data === undefined && scope.me.isPending ? (
          <Loading label={t("common.loading")} shape="page" />
        ) : (
          <Start
            batchPhotos={batchPhotos}
            disabled={householdId === null}
            onBatch={() => router.replace("/scan-batch")}
            onByHand={() => router.replace("/add")}
            onStart={(source) => void start(source)}
            t={t}
          />
        )}
      </ScrollView>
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

function Start({
  onStart,
  onByHand,
  onBatch,
  batchPhotos,
  disabled,
  t,
}: {
  onStart: (source: PhotoSource) => void;
  onByHand: () => void;
  /** Scanning several bottles in a row (features/add/batch-screen.tsx). */
  onBatch: () => void;
  /** Photos of a batch still open: then it is gone on with, not started anew. */
  batchPhotos: number;
  disabled: boolean;
  t: Translate;
}) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text>{t("scan.intro")}</Text>
      <Text tone="ink2" variant="small">
        {t("scan.tips")}
      </Text>
      <Button
        disabled={disabled}
        icon="camera"
        label={t("scan.takePhoto")}
        onPress={() => onStart("camera")}
      />
      <Button
        disabled={disabled}
        icon="photo.on.rectangle"
        kind="secondary"
        label={t("scan.choosePhoto")}
        onPress={() => onStart("library")}
      />
      {/* The web's own notice of where the photo goes; consent itself is asked before the first photo is sent. */}
      <Text tone="ink2" variant="small">
        {t("scan.privacy")}
      </Text>
      <Text tone="ink2" variant="small">
        {t("mobile.add.scan.one")}
      </Text>
      <Button
        accessibilityHint={t("mobile.batch.entryHint")}
        disabled={disabled}
        icon="square.stack.3d.up"
        kind="secondary"
        label={
          batchPhotos > 0
            ? t("mobile.batch.continue", { count: batchPhotos })
            : t("mobile.batch.entry")
        }
        onPress={onBatch}
      />
      <Button
        accessibilityHint={t("mobile.add.byHandHint")}
        kind="quiet"
        label={t("mobile.add.byHand")}
        onPress={onByHand}
      />
    </View>
  );
}

/** The consent prompt of a scan (features/consent): for the person the photo is for. Also a batch's. */
export function ScanConsent(props: {
  runtime: Runtime;
  userId: string;
  t: Translate;
  onAllowed: () => void;
  onDecline: () => void;
}) {
  const control = useWineConsent(props.runtime, props.userId, props.t);
  return (
    <ConsentPanel
      control={control}
      mode="scan"
      onAllowed={props.onAllowed}
      onDecline={props.onDecline}
      t={props.t}
    />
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
}) {
  const styles = useStyles();
  const router = useRouter();
  const locale = useLocale();
  const offline = useOffline();
  const { draft, scope, t } = props;
  const flow = scope.runtime.scan;
  const { result } = draft;
  // How many, their price and date, and where: chosen before the save, as add by hand has them (V1-GAPS item 2).
  const [details, setDetails] = useState<DetailsText>(EMPTY_DETAILS);
  const [problem, setProblem] = useState<DetailsProblem | null>(null);
  /** undefined: not chosen yet; null: not placed yet. */
  const [place, setPlace] = useState<{ spot: Spot; label: string } | null | undefined>(undefined);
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
      <AddedDone
        anotherLabel={t("scan.another")}
        onAnother={props.onAnother}
        onCellar={props.onCellar}
        onClose={props.onClose}
        // where they went, from the server's answer: the spot only for one bottle, and honestly how many got no place
        saved={draft.saved}
        t={t}
      />
    );

  return (
    <View style={styles.section}>
      <Image
        accessibilityLabel={t("scan.photoAlt")}
        cachePolicy="none"
        contentFit="contain"
        source={{ uri: draft.photo.uri }}
        style={styles.photo}
      />

      {draft.busy === "reading" ? <Loading label={t("scan.reading")} shape="working" /> : null}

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

      {!result && !draft.busy && draft.error ? (
        <Card>
          <Text accessibilityLiveRegion="assertive" tone="danger">
            {errorOf(draft.error)}
          </Text>
          {draft.readUncertain ? (
            <>
              <Text tone="ink2" variant="small">
                {t("mobile.add.read.uncertain")}
              </Text>
              <Button
                kind="secondary"
                label={t("mobile.add.read.again")}
                onPress={() => confirmReadAgain(scope, t)}
              />
            </>
          ) : (
            <Button label={t("scan.tryAgain")} onPress={() => void flow.read()} />
          )}
          <Button kind="quiet" label={t("scan.tryAnother")} onPress={props.onAnother} />
        </Card>
      ) : null}

      {result && !draft.saved ? (
        <ScanReview
          draft={draft}
          flow={flow}
          footer={(vintageReady) => (
            <View style={styles.section}>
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
                }}
                problem={problem}
                t={t}
              />
              <SpotChoice
                draft={draft}
                onPlace={setPlace}
                place={place}
                quantity={details.quantity}
                scope={scope}
                t={t}
              />
              <Button
                busy={draft.busy === "saving"}
                disabled={
                  !draft.choice || !vintageReady || draft.busy !== null || place === undefined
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
              {draft.error && draft.attempts > 0 && draft.busy === null ? (
                <View accessible style={styles.section}>
                  <Text accessibilityLiveRegion="assertive" tone="danger">
                    {errorOf(draft.error)}
                  </Text>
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
          result={result}
          t={t}
        />
      ) : null}
    </View>
  );
}

/**
 * Before the save: where the bottles go, on the real PlacePicker (the first on the spot tapped, the others on the
 * place's next free spots), or "Not placed yet". A spot taken meanwhile (409) is certain: nothing was added; the
 * places are reloaded and the spot let go, so another is picked.
 */
function SpotChoice({
  draft,
  scope,
  place,
  onPlace,
  quantity,
  t,
}: {
  draft: ScanDraft;
  scope: AddScope;
  place: { spot: Spot; label: string } | null | undefined;
  onPlace: (place: { spot: Spot; label: string } | null | undefined) => void;
  quantity: number;
  t: Translate;
}) {
  const styles = useStyles();
  const router = useRouter();
  const racks = useRacks(scope);
  const taken = draft.error !== null && draft.busy === null && spotTaken(draft.error);
  const [seenTaken, setSeenTaken] = useState<unknown>(null);
  if (taken && draft.error !== seenTaken) {
    // Adjusted while rendering (React's pattern for state that follows a change), once per refusal.
    setSeenTaken(draft.error);
    onPlace(undefined);
  }
  const refetch = racks.refetch;
  useEffect(() => {
    if (taken) void refetch();
  }, [taken, refetch]);

  const units: RackView["units"] = racks.data?.units ?? [];
  const unit = place ? (units.find((u) => u.id === place.spot.locationId) ?? null) : null;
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
      ) : units.length === 0 ? (
        <Card>
          <Text tone="ink2">{t("moveBottle.noPlaces")}</Text>
          <Button
            kind="secondary"
            label={t("moveBottle.createPlace")}
            onPress={() => router.push("/places/new")}
          />
        </Card>
      ) : (
        <Text tone="ink2" variant="small">
          {t("addBottle.spotPickBody")}
        </Text>
      )}
      <PlacePicker
        // locked once a save may have gone through (it is sent again as it was); a spot taken (409) is certain:
        // nothing was added, so another place may be chosen
        disabled={!placeOpen(draft)}
        notPlaced={{
          onPick: () => onPlace(null),
          label: t("addBottle.notPlaced"),
          selected: place === null,
        }}
        onPick={(spot, label) => onPlace({ spot, label })}
        units={units}
      />
      {place !== undefined ? (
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
      {taken ? (
        <Text tone="ink2" variant="small">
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
  title: { flexShrink: 1 },
  content: { padding: spacing.gutter, gap: space.lg, flexGrow: 1 },
  section: { gap: space.md },
  saved: { gap: space.xs },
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
