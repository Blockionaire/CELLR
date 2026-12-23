import type { RackView } from "@cellr/domain";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Linking, ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocale } from "use-intl";
import type { WriteFaults } from "../../api/faults";
import { leaveWhenGone, uncertain, type PhotoSource, type StartResult } from "../../scan/flow";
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
import { moveFailure, spotTakenMeanwhile } from "../places/writes";
import {
  addErrorText,
  cameraDenied,
  leaveLabel,
  savedWine,
  startNotice,
  type Translate,
} from "./copy";
import { AddedDone } from "./done";
import { useAddScope, useMounted, type AddScope } from "./hooks";
import { ScanReview } from "./scan-review";
import { ConsentPanel } from "../consent/consent-panel";
import { useWineConsent } from "../consent/hooks";
import type { Runtime } from "../../runtime";

/**
 * SCAN A LABEL, SAVE ONE BOTTLE, PLACE IT (WP5; the proof's flow, unchanged in what it does: scan/flow.ts). The
 * steps and their failures live in scan/flow.ts and scan/review.ts; this screen shows the draft and passes taps on.
 * One bottle per scan: its key, its lost answers and its cancelled uploads are the flow's. Only reachable while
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
            onAnother={() => void start("camera")}
            onCellar={() => void toCellar()}
            onClose={() => void done()}
            scope={scope}
            t={t}
          />
        ) : scope.me.data === undefined && scope.me.isPending ? (
          <Loading label={t("common.loading")} />
        ) : (
          <Start
            disabled={householdId === null}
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
  disabled,
  t,
}: {
  onStart: (source: PhotoSource) => void;
  onByHand: () => void;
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
        accessibilityHint={t("mobile.add.byHandHint")}
        kind="quiet"
        label={t("mobile.add.byHand")}
        onPress={onByHand}
      />
    </View>
  );
}

/** The consent prompt of a scan (features/consent): for the person the photo is for. */
function ScanConsent(props: {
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
  // "Not placed yet" was chosen after the save: the done state, without a place.
  const [unplaced, setUnplaced] = useState(false);
  const errorOf = (error: unknown) => addErrorText(t, error, { offline, locale });

  if (draft.saved && (draft.placed || unplaced))
    return (
      <AddedDone
        anotherLabel={t("scan.another")}
        onAnother={props.onAnother}
        onCellar={props.onCellar}
        onClose={props.onClose}
        saved={draft.saved}
        t={t}
        where={
          draft.placed
            ? t("addBottle.placedAll", {
                place: `${draft.placed.label} · ${t("vintage.spot", { row: draft.placed.spot.row, col: draft.placed.spot.col })}`,
              })
            : t("addBottle.placedNone")
        }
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

      {draft.busy === "reading" ? <Loading label={t("scan.reading")} /> : null}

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
              <Button
                busy={draft.busy === "saving"}
                disabled={!draft.choice || !vintageReady || draft.busy !== null}
                label={
                  draft.attempts > 0
                    ? t("mobile.add.scan.saveAgain")
                    : t("addBottle.submit", { count: 1 })
                }
                onPress={() => void flow.save()}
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

      {draft.saved ? (
        <>
          <View accessible style={styles.saved}>
            <Text variant="title">{t("common.saved")}</Text>
            <Text>{savedWine(draft.saved)}</Text>
          </View>
          <Placement draft={draft} onUnplaced={() => setUnplaced(true)} scope={scope} t={t} />
        </>
      ) : null}
    </View>
  );
}

/** After the save: where the bottle goes, on the real PlacePicker, or "Not placed yet". */
function Placement({
  draft,
  scope,
  t,
  onUnplaced,
}: {
  draft: ScanDraft;
  scope: AddScope;
  t: Translate;
  onUnplaced: () => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const racks = useRacks(scope);
  const failure = draft.error && draft.busy === null ? moveFailure(draft.error) : null;
  // A 409 is certain: someone else took the spot, nothing moved. Reload the places so it shows as taken.
  const reload = failure === "reload";
  const refetch = racks.refetch;
  useEffect(() => {
    if (reload) void refetch();
  }, [reload, refetch]);

  const units: RackView["units"] = racks.data?.units ?? [];
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" variant="title">
        {t("addBottle.whereLabel")}
      </Text>
      {racks.data === undefined ? (
        racks.error ? (
          <LoadFailed error={racks.error} onRetry={() => void refetch()} t={t} />
        ) : (
          <Loading label={t("mobile.add.where.loading")} />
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
        disabled={draft.busy !== null}
        notPlaced={{ onPick: onUnplaced, label: t("addBottle.notPlaced") }}
        onPick={(spot, label) => void scope.runtime.scan.place(spot, label)}
        units={units}
      />
      {draft.busy === "placing" ? <Loading label={t("mobile.add.where.placing")} /> : null}
      {failure ? (
        <View accessible style={styles.section}>
          <Text accessibilityLiveRegion="assertive" tone="danger">
            {addErrorText(t, draft.error)}
          </Text>
          <Text tone="ink2" variant="small">
            {failure === "uncertain"
              ? t("mobile.add.where.placeUncertain")
              : spotTakenMeanwhile(draft.error) || reload
                ? t("mobile.add.where.reloaded")
                : null}
          </Text>
        </View>
      ) : null}
      {draft.placed ? (
        <Text>
          {t("mobile.add.where.placed", {
            where: whereLabel(t, { unit: draft.placed.label, ...draft.placed.spot }),
          })}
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
