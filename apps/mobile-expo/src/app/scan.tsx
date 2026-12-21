import type { RackUnit, ScanResult } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { bottleAt, fetchRacks, type Spot } from "../api/bottles";
import { ApiError } from "../api/client";
import { fetchMe, meKey, racksKey } from "../api/cellar";
import type { WriteFaults } from "../api/faults";
import { getRuntime, type Runtime } from "../runtime";
import {
  leaveWhenGone,
  proposalOf,
  uncertain,
  type PhotoSource,
  type StartResult,
} from "../scan/flow";
import type { ScanDraft, WineChoice } from "../scan/store";
import {
  apiMessage,
  leaveLabel,
  SAVE_RETRY_NOTE,
  savedMessage,
  savedWine,
  unreadMessage,
} from "../ui/copy";
import { colors, shared } from "../ui/theme";
import { useSession } from "../ui/use-session";

/**
 * Scan a label, save one bottle, place it (Phase 0, step 2). The steps and their failures live in scan/flow.ts; this
 * screen only shows the draft and passes taps on. Only reachable while signed in (the layout's guard).
 */
export default function ScanScreen() {
  const result = getRuntime();
  const session = useSession(result.ok ? result.runtime.session : null);
  if (!result.ok || !session.userId) return null;
  return <Scan runtime={result.runtime} userId={session.userId} />;
}

function Scan({ runtime, userId }: { runtime: Runtime; userId: string }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const stored = useSyncExternalStore(runtime.scans.subscribe, runtime.scans.get);
  const draft = stored && stored.userId === userId ? stored : null; // never anyone else's

  const me = useQuery({
    queryKey: meKey(userId),
    queryFn: ({ signal }) => fetchMe(runtime.api, signal),
  });
  const householdId = me.data?.activeHouseholdId ?? null;

  // The swipe that dismisses this modal presses no button: leaving is tied to the screen going away instead.
  useEffect(() => leaveWhenGone(runtime.scan), [runtime.scan]);

  const start = async (source: PhotoSource) => {
    setNotice(null);
    const result = await runtime.scan.start(userId, source);
    setNotice(startNotice(result));
  };

  // Leaving keeps a scan whose save may have gone through (scan/flow.ts, `leave`): coming back and trying again
  // then cannot add a second bottle.
  const done = async () => {
    await runtime.scan.leave();
    router.back();
  };

  return (
    <SafeAreaView style={shared.screen}>
      <View style={styles.header}>
        <Text style={shared.title}>Scan a label</Text>
        <Pressable accessibilityRole="button" hitSlop={12} onPress={() => void done()}>
          <Text style={shared.link}>{leaveLabel(draft)}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {runtime.faults ? <DebugSwitch faults={runtime.faults} /> : null}
        {notice ? <Text style={shared.error}>{notice}</Text> : null}
        {draft ? (
          <Draft
            draft={draft}
            runtime={runtime}
            userId={userId}
            householdId={householdId}
            onAnother={() => void start("camera")}
          />
        ) : (
          <Start onStart={(source) => void start(source)} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function startNotice(result: StartResult): string | null {
  if (result.status === "failed") return "The photo could not be prepared. Try again.";
  if (result.status === "pending")
    return "The last bottle may already be saved. Finish or discard that scan first.";
  return null;
}

function Start({ onStart }: { onStart: (source: PhotoSource) => void }) {
  return (
    <View style={styles.section}>
      <Text style={shared.muted}>
        Photograph the front label. CELLR reads it and finds the wine; you then save one bottle.
      </Text>
      <Button label="Take a photo" onPress={() => onStart("camera")} />
      <Button label="Choose a photo" onPress={() => onStart("library")} secondary />
    </View>
  );
}

const READ_UNCERTAIN_NOTE =
  "The photo may have reached CELLR already. Reading it again can count as another scan and keep the photo twice.";

/** A reading that may have reached the server is read again only after the person confirms (it may count twice). */
function confirmReadAgain(runtime: Runtime) {
  Alert.alert("Read this photo again?", READ_UNCERTAIN_NOTE, [
    { text: "Not now", style: "cancel" },
    { text: "Read again", onPress: () => void runtime.scan.read({ again: true }) },
  ]);
}

/** Discarding a scan whose save may have gone through drops its key: only after the person confirms. */
function confirmDiscard(runtime: Runtime) {
  Alert.alert(
    "Discard this scan?",
    "The bottle may already be saved: check the cellar. If you scan it again, CELLR cannot tell that it is the same bottle.",
    [
      { text: "Keep it", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => void runtime.scan.discard() },
    ],
  );
}

function Draft(props: {
  draft: ScanDraft;
  runtime: Runtime;
  userId: string;
  householdId: string | null;
  onAnother: () => void;
}) {
  const { draft, runtime } = props;
  const { result } = draft;
  return (
    <View style={styles.section}>
      <Image
        accessibilityLabel="The label photo"
        cachePolicy="none"
        contentFit="contain"
        source={{ uri: draft.photo.uri }}
        style={styles.photo}
      />

      {draft.busy === "reading" ? <Busy label="Reading the label…" /> : null}

      {!result && !draft.busy && draft.error ? (
        <>
          <Text style={shared.error}>{apiMessage(draft.error)}</Text>
          {draft.readUncertain ? (
            <>
              <Text style={shared.muted}>{READ_UNCERTAIN_NOTE}</Text>
              <Button label="Read it again" onPress={() => confirmReadAgain(runtime)} secondary />
            </>
          ) : (
            <Button label="Try again" onPress={() => void runtime.scan.read()} />
          )}
        </>
      ) : null}

      {result ? <Recognised draft={draft} result={result} runtime={runtime} /> : null}

      {result && !draft.saved && (draft.choice || draft.attempts > 0) ? (
        <>
          <Button
            busy={draft.busy === "saving"}
            disabled={!draft.choice || draft.busy !== null}
            label={draft.attempts > 0 ? "Try saving again" : "Save one bottle"}
            onPress={() => void runtime.scan.save()}
          />
          {draft.error && draft.attempts > 0 && draft.busy === null ? (
            <>
              <Text style={shared.error}>{apiMessage(draft.error)}</Text>
              <Text style={shared.muted}>{SAVE_RETRY_NOTE}</Text>
            </>
          ) : null}
        </>
      ) : null}

      {uncertain(draft) && draft.busy === null ? (
        <Button label="Discard this scan" onPress={() => confirmDiscard(runtime)} secondary />
      ) : null}

      {draft.saved ? (
        <>
          <Text style={shared.muted}>Saved</Text>
          <Text style={shared.body}>{savedWine(draft.saved)}</Text>
          <Text style={shared.body}>{savedMessage(draft.saved)}</Text>
          <Placement
            draft={draft}
            householdId={props.householdId}
            runtime={runtime}
            userId={props.userId}
          />
        </>
      ) : null}

      {/* Not once a save was tried: a new photo is a new add with a new key, and the first may have gone through. */}
      {result && !draft.saved && draft.busy === null && draft.attempts === 0 ? (
        <Button label="Take another photo" onPress={props.onAnother} secondary />
      ) : null}
    </View>
  );
}

const describeWine = (choice: WineChoice) => `${choice.wine.producer} · ${choice.wine.name}`;

function Recognised({
  draft,
  result,
  runtime,
}: {
  draft: ScanDraft;
  result: ScanResult;
  runtime: Runtime;
}) {
  const locked = draft.saved !== null || draft.busy !== null;
  const proposal = proposalOf(result.facts);
  const year = draft.year === null ? "Non-vintage or no year read" : String(draft.year);

  if (result.outcome === "unread")
    return <Text style={shared.error}>{unreadMessage(result.reason)}</Text>;
  // Once saved, what was saved is shown instead (the server's answer, which may differ from the last choice).
  if (draft.saved) return null;

  const options: WineChoice[] =
    result.outcome === "choose"
      ? [
          ...result.matches.map((m): WineChoice => ({ kind: "existing", wine: m.wine })),
          ...(proposal ? [{ kind: "new", wine: proposal } satisfies WineChoice] : []),
        ]
      : [];

  return (
    <View style={styles.section}>
      {result.outcome === "found" && draft.choice ? (
        <>
          <Text style={shared.muted}>Recognised</Text>
          <Text style={shared.body}>{describeWine(draft.choice)}</Text>
        </>
      ) : null}
      {result.outcome === "new" ? (
        draft.choice ? (
          <>
            <Text style={shared.muted}>A wine you do not have yet</Text>
            <Text style={shared.body}>{describeWine(draft.choice)}</Text>
          </>
        ) : (
          <Text style={shared.error}>
            Too little of the label was read to add it. Try another photo.
          </Text>
        )
      ) : null}
      {options.length > 0 ? (
        <>
          <Text style={shared.muted}>Which wine is it?</Text>
          {options.map((option) => {
            const id = option.kind === "existing" ? option.wine.id : "new";
            const selected =
              draft.choice !== null &&
              (draft.choice.kind === "existing" ? draft.choice.wine.id : "new") === id;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: locked }}
                disabled={locked}
                key={id}
                onPress={() => runtime.scan.choose(option)}
                style={[styles.option, selected ? styles.optionSelected : null]}
              >
                <Text style={shared.body}>{describeWine(option)}</Text>
                {option.kind === "new" ? (
                  <Text style={shared.muted}>None of these: add it as a new wine</Text>
                ) : null}
              </Pressable>
            );
          })}
        </>
      ) : null}
      <Text style={shared.muted}>Vintage: {year}</Text>
    </View>
  );
}

function Placement(props: {
  draft: ScanDraft;
  runtime: Runtime;
  userId: string;
  householdId: string | null;
}) {
  const { draft, runtime } = props;
  const racks = useQuery({
    queryKey: racksKey(props.userId, props.householdId ?? "none"),
    queryFn: ({ signal }) => fetchRacks(runtime.api, signal),
    enabled: props.householdId !== null,
  });
  // A 409 is certain: someone else took the spot, nothing moved. Reload the places so it shows as taken.
  const spotTaken = draft.error instanceof ApiError && draft.error.code === "CONFLICT";
  const refetch = racks.refetch;
  useEffect(() => {
    if (spotTaken) void refetch();
  }, [spotTaken, refetch]);

  if (draft.placed)
    return (
      <Text style={shared.body}>
        Placed in {draft.placed.label}, shelf {draft.placed.spot.row}, spot {draft.placed.spot.col}.
      </Text>
    );

  const units = racks.data?.units ?? [];
  return (
    <View style={styles.section}>
      <Text style={shared.muted}>Put it in a place: tap a free spot.</Text>
      {racks.isPending ? <Busy label="Loading your places…" /> : null}
      {racks.error ? <Text style={shared.error}>{apiMessage(racks.error)}</Text> : null}
      {racks.data && units.length === 0 ? (
        <Text style={shared.muted}>
          This household has no places yet. Add one in the CELLR web app, or leave the bottle
          without a place.
        </Text>
      ) : null}
      {units.map((unit) => (
        <Rack
          disabled={draft.busy !== null}
          key={unit.id}
          onPlace={(spot) => void runtime.scan.place(spot, unit.label)}
          unit={unit}
        />
      ))}
      {draft.busy === "placing" ? <Busy label="Placing…" /> : null}
      {draft.error && draft.busy === null ? (
        <>
          <Text style={shared.error}>{apiMessage(draft.error)}</Text>
          {spotTaken ? (
            <Text style={shared.muted}>The places were reloaded: pick another free spot.</Text>
          ) : (
            <>
              <Text style={shared.muted}>
                It may have been placed already. Tap the same spot again: placing a bottle twice is
                harmless.
              </Text>
              <Button label="Reload the places" onPress={() => void racks.refetch()} secondary />
            </>
          )}
        </>
      ) : null}
    </View>
  );
}

function Rack({
  unit,
  disabled,
  onPlace,
}: {
  unit: RackUnit;
  disabled: boolean;
  onPlace: (spot: Spot) => void;
}) {
  const rows = Array.from({ length: unit.rows }, (_, i) => i + 1);
  const cols = Array.from({ length: unit.cols }, (_, i) => i + 1);
  return (
    <View style={styles.rack}>
      <Text style={shared.body}>
        {unit.label} <Text style={shared.muted}>({unit.free} free)</Text>
      </Text>
      <ScrollView horizontal>
        <View style={styles.grid}>
          {rows.map((row) => (
            <View key={row} style={styles.gridRow}>
              {cols.map((col) => {
                const taken = bottleAt(unit, row, col) !== null;
                return (
                  <Pressable
                    accessibilityLabel={`Shelf ${row}, spot ${col}${taken ? ", taken" : ", free"}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: disabled || taken }}
                    disabled={disabled || taken}
                    hitSlop={2}
                    key={col}
                    onPress={() => onPlace({ locationId: unit.id, row, col })}
                    style={[styles.spot, taken ? styles.spotTaken : null]}
                  />
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const DEBUG_TITLE = "Drop the next write's answer";
const DEBUG_NOTE =
  'Debug (development builds only): the server does the next save or move, the phone hears "offline".';

function DebugSwitch({ faults }: { faults: WriteFaults }) {
  const armed = useSyncExternalStore(faults.subscribe, faults.isArmed);
  return (
    <View style={styles.debug}>
      <View style={styles.debugText}>
        <Text style={shared.body}>{DEBUG_TITLE}</Text>
        <Text style={shared.muted}>{DEBUG_NOTE}</Text>
      </View>
      <Switch
        accessibilityLabel={DEBUG_TITLE}
        onValueChange={(on) => {
          if (on) faults.dropNextWriteResponse();
        }}
        value={armed}
      />
    </View>
  );
}

function Busy({ label }: { label: string }) {
  return (
    <View style={styles.busy}>
      <ActivityIndicator color={colors.accent} />
      <Text style={shared.muted}>{label}</Text>
    </View>
  );
}

function Button(props: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  secondary?: boolean;
}) {
  const disabled = Boolean(props.disabled || props.busy);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: Boolean(props.busy) }}
      disabled={disabled}
      onPress={props.onPress}
      style={[
        props.secondary ? styles.secondary : shared.button,
        disabled ? shared.buttonDisabled : null,
      ]}
    >
      {props.busy ? (
        <ActivityIndicator color={colors.background} />
      ) : (
        <Text style={props.secondary ? shared.link : shared.buttonText}>{props.label}</Text>
      )}
    </Pressable>
  );
}

const SPOT = 28;

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  content: { padding: 20, gap: 16 },
  section: { gap: 12 },
  photo: { width: "100%", height: 240, borderRadius: 10, backgroundColor: colors.surface },
  busy: { flexDirection: "row", alignItems: "center", gap: 10 },
  option: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 12,
    gap: 2,
  },
  optionSelected: { borderColor: colors.accent, backgroundColor: colors.surface },
  secondary: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  rack: { gap: 8 },
  grid: { gap: 4 },
  gridRow: { flexDirection: "row", gap: 4 },
  spot: {
    width: SPOT,
    height: SPOT,
    borderRadius: SPOT / 2,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  spotTaken: { backgroundColor: colors.border, borderColor: colors.border },
  debug: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.danger,
  },
  debugText: { flex: 1, gap: 2 },
});
