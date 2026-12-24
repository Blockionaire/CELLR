import type { ScanAccess } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocale } from "use-intl";
import { scanAccessKey } from "../../api/keys";
import { fetchScanAccess } from "../../api/scan-sessions";
import {
  canReadAgain,
  countOf,
  editable,
  effective,
  sameWineAs,
  savable,
  stateOf,
  summaryOf,
  type AddResult,
  type Batch,
  type BatchItem,
} from "../../scan/batch";
import { PermissionDeniedError, type PhotoSource } from "../../scan/flow";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Choice } from "../../ui/choice";
import { Loading } from "../../ui/loading";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space, spacing } from "../../ui/tokens";
import { useRacks, useText } from "../places/hooks";
import { LoadFailed, useOffline } from "../places/states";
import { addErrorText, clockTime, unreadText, type Translate } from "./copy";
import { CountPriceDate } from "./count-price-date";
import { checkDetails, type DetailsProblem, type DetailsText } from "./details";
import { useAddScope, useMounted, type AddScope } from "./hooks";
import { ScanConsent } from "./scanner-screen";
import { ScanReview } from "./scan-review";

/**
 * SEVERAL BOTTLES IN A ROW (scan/batch.ts has every rule; this screen shows the batch and passes taps on): photos
 * taken one after another and read in turn, a list with each photo's state, a photo checked and corrected, counted
 * with another of the same wine or left out, one place for all, everything added at once, and a summary with a way
 * to the cellar. The batch lives outside the screen (runtime.ts), so the screen can be closed and opened again; it
 * ends with "End batch", a switch of person or household, a sign-out, or closing the app (the screen says so). Only
 * reachable while signed in with a household (the layout's guard), and keyed by person and household.
 */
export function BatchScanScreen() {
  const scope = useAddScope();
  if (!scope) return null;
  return <BatchScan key={scope.key} scope={scope} />;
}

function BatchScan({ scope }: { scope: AddScope }) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const { runtime, userId, householdId } = scope;
  const stored = useSyncExternalStore(runtime.batches.subscribe, runtime.batches.get);
  // Never anyone else's, nor another household's (scan/scope.ts drops those; this keeps them off screen meanwhile).
  const batch =
    stored && stored.userId === userId && stored.householdId === householdId ? stored : null;
  const access = useQuery({
    queryKey: scanAccessKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchScanAccess(scope.api, signal),
    enabled: householdId !== null,
  });

  const ending = (then: () => void) => {
    if (!batch) return then();
    const s = summaryOf(batch);
    // asked whenever a photo is left that was not added: unread, not chosen, refused or perhaps added
    if (!batch.items.some((i) => !i.saved && !i.dropped))
      return void runtime.batch.end().then(then);
    Alert.alert(
      t("mobile.batch.endTitle"),
      [t("mobile.batch.endBody"), s.unsure > 0 ? t("mobile.batch.endUnsure") : null]
        .filter(Boolean)
        .join("\n\n"),
      [
        { text: t("mobile.batch.keep"), style: "cancel" },
        {
          text: t("mobile.batch.endConfirm"),
          style: "destructive",
          onPress: () => void runtime.batch.end().then(then),
        },
      ],
    );
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title} variant="title" weight="semibold">
          {t("mobile.batch.title")}
        </Text>
        {/* Closing the screen keeps the batch (it is the runtime's): "End batch" below ends it. */}
        <Button kind="quiet" label={t("common.close")} onPress={() => router.back()} />
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        {householdId === null || access.isPending ? (
          <Loading label={t("common.loading")} />
        ) : access.data === undefined ? (
          <View style={styles.section}>
            <Text tone="danger">{t("mobile.batch.accessFailed")}</Text>
            <LoadFailed error={access.error} onRetry={() => void access.refetch()} t={t} />
          </View>
        ) : !access.data.bulk.allowed && !batch ? (
          <NotAllowed onSingle={() => router.replace("/scan")} t={t} />
        ) : (
          <Workspace
            access={access.data}
            batch={batch}
            onCellar={() => ending(() => router.dismissTo("/cellar"))}
            onEnd={() => ending(() => router.back())}
            scope={scope}
            t={t}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Not for this household now: said plainly, with the single scan as the way on (no plan or upgrade wording). */
function NotAllowed({ onSingle, t }: { onSingle: () => void; t: Translate }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text>{t("mobile.batch.notAllowed")}</Text>
      <Button icon="camera" label={t("mobile.batch.single")} onPress={onSingle} />
    </View>
  );
}

function Workspace({
  scope,
  batch,
  access,
  onCellar,
  onEnd,
  t,
}: {
  scope: AddScope;
  batch: Batch | null;
  access: ScanAccess;
  onCellar: () => void;
  onEnd: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const mounted = useMounted();
  const flow = scope.runtime.batch;
  const [notice, setNotice] = useState<AddResult | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const items = batch?.items.filter((i) => !i.dropped || i.saved || i.mayHaveSaved) ?? [];
  const active = batch?.items.filter((i) => !i.dropped).length ?? 0;
  const limit = batch?.limit ?? access.batchLimit;
  const full = active >= limit;

  const add = async (source: PhotoSource) => {
    setNotice(null);
    // The batch of this person and household: made on the first photo, never before the person asks for one.
    if (!flow.begin(scope.userId)) return;
    const result = await flow.add(source);
    if (mounted()) setNotice(result);
  };

  const summary = batch ? summaryOf(batch) : null;
  const done = summary !== null && (summary.saved > 0 || summary.unsure > 0);
  return (
    <View style={styles.section}>
      <Card>
        <Text>{t("mobile.batch.intro")}</Text>
        <Text tone="ink2" variant="small">
          {t("mobile.batch.allowance", { limit: access.batchLimit })}
        </Text>
        <Text tone="ink2" variant="small">
          {t("mobile.batch.consentNote")}
        </Text>
        <Text tone="ink2" variant="small">
          {t("mobile.batch.closing")}
        </Text>
      </Card>

      {batch?.stop ? <Stopped batch={batch} scope={scope} t={t} /> : null}

      <View style={styles.section}>
        <Text accessibilityLiveRegion="polite" tone="ink2">
          {t("mobile.batch.counter", { count: active, limit })}
        </Text>
        <Button
          disabled={full || batch?.saving === true}
          icon="camera"
          label={t("mobile.batch.take")}
          onPress={() => void add("camera")}
        />
        <Button
          disabled={full || batch?.saving === true}
          icon="photo.on.rectangle"
          kind="secondary"
          label={t("mobile.batch.choose")}
          onPress={() => void add("library")}
        />
        {full ? (
          <Text tone="ink2" variant="small">
            {t("mobile.batch.full", { limit })}
          </Text>
        ) : null}
        {notice ? <AddNotice limit={limit} result={notice} t={t} /> : null}
      </View>

      {batch
        ? items.map((item) => (
            <Row
              batch={batch}
              item={item}
              key={item.key}
              onToggle={() => setOpen(open === item.key ? null : item.key)}
              open={open === item.key}
              scope={scope}
              t={t}
            />
          ))
        : null}

      {batch && items.length > 0 ? <PlaceForAll batch={batch} scope={scope} t={t} /> : null}
      {batch && items.length > 0 ? <SaveAll batch={batch} scope={scope} t={t} /> : null}
      {batch && done ? <Summary batch={batch} onCellar={onCellar} t={t} /> : null}
      {batch && batch.items.length > 0 ? (
        <Button
          disabled={batch.saving}
          kind="danger"
          label={t("mobile.batch.end")}
          onPress={onEnd}
        />
      ) : null}
    </View>
  );
}

function AddNotice({ result, limit, t }: { result: AddResult; limit: number; t: Translate }) {
  if (result.status === "full")
    return (
      <Text accessibilityLiveRegion="assertive" tone="danger">
        {t("mobile.batch.full", { limit })}
      </Text>
    );
  if (result.status !== "failed") return null;
  const denied = result.error instanceof PermissionDeniedError;
  return (
    <Card>
      <Text accessibilityLiveRegion="assertive" tone="danger">
        {denied ? t("mobile.add.camera.denied") : t("mobile.add.camera.failed")}
      </Text>
      {denied ? (
        <Button
          kind="secondary"
          label={t("mobile.add.camera.settings")}
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
    </Card>
  );
}

/** Why the batch sends no more photos, and the tap that goes on. Consent is asked right here. */
function Stopped({ batch, scope, t }: { batch: Batch; scope: AddScope; t: Translate }) {
  const locale = useLocale();
  const flow = scope.runtime.batch;
  const stop = batch.stop!;
  if (stop.reason === "consent")
    return (
      <ScanConsent
        onAllowed={() => flow.resume()}
        onDecline={() => undefined}
        runtime={scope.runtime}
        t={t}
        userId={batch.userId}
      />
    );
  const text =
    stop.reason === "limit"
      ? stop.until !== null
        ? t("mobile.batch.stop.limitUntil", { time: clockTime(stop.until, locale) })
        : t("mobile.batch.stop.limit")
      : t(`mobile.batch.stop.${stop.reason}`);
  return (
    <Card>
      <Text accessibilityLiveRegion="assertive">{text}</Text>
      {stop.reason !== "refused" ? (
        <Button kind="secondary" label={t("mobile.batch.actions.goOn")} onPress={flow.resume} />
      ) : null}
    </Card>
  );
}

const wineLine = (batch: Batch, item: BatchItem, t: Translate): string => {
  const { choice, year, vintageSet } = effective(batch, item);
  if (!choice) return t("mobile.batch.noWine");
  const vintage = year !== null ? String(year) : vintageSet ? t("addBottle.nv") : "";
  return [`${choice.wine.producer} · ${choice.wine.name}`, vintage].filter(Boolean).join(" · ");
};

/** One photo of the batch: its state, its wine, what can be done with it, and its review when open. */
function Row({
  batch,
  item,
  scope,
  open,
  onToggle,
  t,
}: {
  batch: Batch;
  item: BatchItem;
  scope: AddScope;
  open: boolean;
  onToggle: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const offline = useOffline();
  const flow = scope.runtime.batch;
  const state = stateOf(batch, item);
  const into = item.mergedInto ? batch.items.find((i) => i.key === item.mergedInto) : null;
  const same = sameWineAs(batch, item);
  const stateText =
    state === "counted"
      ? t("mobile.batch.state.counted", { n: into?.n ?? 0 })
      : t(`mobile.batch.state.${state}`);
  const note =
    state === "failed"
      ? addErrorText(t, item.readError, { offline, locale })
      : state === "lost"
        ? item.sentIn
          ? t("mobile.batch.lostBody")
          : t("mobile.batch.lostNoBatch")
        : state === "notSaved"
          ? `${addErrorText(t, item.saveError, { offline, locale }) ?? ""} ${t("mobile.batch.retryNote")}`
          : state === "unsure"
            ? t("mobile.batch.unsureBody")
            : item.read === "read" && item.result?.outcome === "unread"
              ? unreadText(t, item.result.reason)
              : null;
  const changeable = editable(item);
  return (
    <Card>
      <View style={styles.row}>
        {item.thumbUri ? (
          <Image
            accessibilityLabel={t("mobile.batch.photoAlt", { n: item.n })}
            cachePolicy="none"
            contentFit="cover"
            source={{ uri: item.thumbUri }}
            style={styles.thumb}
          />
        ) : (
          <View style={styles.thumb} />
        )}
        <View accessible style={styles.rowText}>
          <Text weight="medium">
            {t("mobile.batch.photo", { n: item.n })} · {stateText}
          </Text>
          {item.read === "read" ? (
            <Text tone="ink2" variant="small">
              {wineLine(batch, item, t)}
              {!item.mergedInto
                ? ` · ${t("mobile.batch.bottles", { count: countOf(batch, item) })}`
                : ""}
            </Text>
          ) : null}
          {note ? (
            <Text
              accessibilityLiveRegion="polite"
              tone={state === "notSaved" || state === "failed" ? "danger" : "ink2"}
              variant="small"
            >
              {note}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.actions}>
        {changeable ? (
          <Button
            kind="secondary"
            label={open ? t("mobile.batch.actions.closeEditor") : t("mobile.batch.actions.check")}
            onPress={onToggle}
          />
        ) : null}
        {changeable && same ? (
          <Button
            accessibilityHint={t("mobile.batch.actions.countWithHint", { n: same.n })}
            kind="secondary"
            label={t("mobile.batch.actions.countWith", { n: same.n })}
            onPress={() => flow.merge(item.key)}
          />
        ) : null}
        {changeable && item.mergedInto ? (
          <Button
            kind="quiet"
            label={t("mobile.batch.actions.separate")}
            onPress={() => flow.unmerge(item.key)}
          />
        ) : null}
        {canReadAgain(item) && !batch.saving ? (
          <Button
            accessibilityHint={t("mobile.batch.actions.readAgainHint")}
            kind="secondary"
            label={t("mobile.batch.actions.readAgain")}
            onPress={() => flow.readAgain(item.key)}
          />
        ) : null}
        {state === "lost" && item.sentIn ? (
          <Button
            kind="secondary"
            label={t("mobile.batch.actions.checkAnswer")}
            onPress={() => void flow.check(item.key)}
          />
        ) : null}
        {!item.dropped &&
        !item.saved &&
        !item.saving &&
        !item.mayHaveSaved &&
        item.read !== "reading" ? (
          <Button
            kind="quiet"
            label={t("mobile.batch.actions.drop")}
            onPress={() => void flow.drop(item.key)}
          />
        ) : null}
      </View>
      {open && changeable && item.result ? (
        <Editor batch={batch} item={item} scope={scope} t={t} />
      ) : null}
    </Card>
  );
}

const priceText = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

/** A photo's review (the single scan's own, scan-review.tsx) and its bottles' count, price and date. */
function Editor({
  batch,
  item,
  scope,
  t,
}: {
  batch: Batch;
  item: BatchItem;
  scope: AddScope;
  t: Translate;
}) {
  const styles = useStyles();
  const flow = scope.runtime.batch;
  const [details, setDetails] = useState<DetailsText>(() => ({
    year: "",
    nv: true,
    quantity: item.quantity,
    price: priceText(item.priceCents),
    date: item.purchasedAt ?? "",
  }));
  const [problem, setProblem] = useState<DetailsProblem | null>(null);
  /** The count, price and date read; the vintage as typed reads (ScanReview's `vintageReady`). */
  const [detailsOk, setDetailsOk] = useState(true);
  const [vintageOk, setVintageOk] = useState(true);
  const change = (next: DetailsText) => {
    setDetails(next);
    const checked = checkDetails({ ...next, year: "", nv: true });
    setProblem(checked.ok ? null : checked.problem);
    setDetailsOk(checked.ok);
    if (checked.ok)
      flow.setDetails(item.key, {
        quantity: checked.details.quantity,
        priceCents: checked.details.priceCents,
        purchasedAt: checked.details.purchasedAt,
      });
  };
  // A value that does not read (yet), a half-typed year included, keeps the photo out of "Add all" until it does: the
  // last values that did read are never saved while the person is still changing them.
  useEffect(() => {
    flow.holdDetails(item.key, !detailsOk || !vintageOk);
  }, [flow, item.key, detailsOk, vintageOk]);
  // closed with a value that does not read: the last values that did stay, and the photo may be added again
  useEffect(() => () => flow.holdDetails(item.key, false), [flow, item.key]);
  const fields = (
    <View style={styles.section}>
      <Text accessibilityRole="header" weight="medium">
        {t("mobile.batch.details")}
      </Text>
      <CountPriceDate
        currency={scope.household?.currency ?? "EUR"}
        details={details}
        onChange={change}
        problem={problem}
        t={t}
      />
    </View>
  );
  // A photo counted with another follows that one's wine and year: only its own bottles are its to change.
  if (item.mergedInto) return fields;
  return (
    <ScanReview
      draft={{
        choice: item.choice,
        fields: item.fields,
        editingNew: item.editingNew,
        year: item.year,
        saved: item.saved,
        busy: item.saving || batch.saving ? "saving" : null,
      }}
      flow={{
        choose: (choice) => flow.choose(item.key, choice),
        editNew: (next) => flow.editNew(item.key, next),
        setYear: (year) => flow.setYear(item.key, year),
      }}
      footer={(vintageReady) => (
        <>
          <Follow onChange={setVintageOk} value={vintageReady} />
          {fields}
        </>
      )}
      result={item.result!}
      t={t}
    />
  );
}

/** Passes a value the child computes up to the parent, after it is drawn (never while drawing). */
function Follow({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  useEffect(() => onChange(value), [value, onChange]);
  return null;
}

/** One place for all bottles of the batch, or none; fixed once adding began. */
function PlaceForAll({ batch, scope, t }: { batch: Batch; scope: AddScope; t: Translate }) {
  const styles = useStyles();
  const racks = useRacks(scope);
  const flow = scope.runtime.batch;
  const fixed = batch.saving || batch.items.some((i) => i.saveAttempts > 0);
  const units = racks.data?.units ?? [];
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" variant="title">
        {t("mobile.batch.placeTitle")}
      </Text>
      <Text tone="ink2" variant="small">
        {fixed ? t("mobile.batch.placeFixed") : t("mobile.batch.placeBody")}
      </Text>
      {racks.data === undefined ? (
        racks.error ? (
          <LoadFailed error={racks.error} onRetry={() => void racks.refetch()} t={t} />
        ) : (
          <Loading label={t("mobile.add.where.loading")} />
        )
      ) : null}
      <Choice
        disabled={fixed}
        label={t("addBottle.notPlaced")}
        onPress={() => flow.setPlace(null)}
        selected={batch.place === null}
      />
      {units.map((unit) => (
        <Choice
          detail={t("mobile.batch.placeFree", { count: unit.free })}
          disabled={fixed}
          key={unit.id}
          label={unit.label}
          onPress={() => flow.setPlace({ locationId: unit.id, label: unit.label })}
          selected={batch.place?.locationId === unit.id}
        />
      ))}
    </View>
  );
}

/** "Add N bottles": every photo that can be added, at once; again for those that failed, with the same keys. */
function SaveAll({ batch, scope, t }: { batch: Batch; scope: AddScope; t: Translate }) {
  const styles = useStyles();
  const flow = scope.runtime.batch;
  const ready = batch.items.filter((i) => savable(batch, i));
  const bottles = ready.reduce((sum, i) => sum + i.quantity, 0);
  const reading = batch.items.some((i) => !i.dropped && i.read === "reading");
  const again = ready.some((i) => i.saveAttempts > 0);
  const held = batch.items.find((i) => i.detailsHeld && !i.dropped);
  if (ready.length === 0 && !batch.saving && !held) return null;
  return (
    <View style={styles.section}>
      <Button
        busy={batch.saving}
        disabled={batch.saving || reading || held !== undefined || bottles === 0}
        label={again ? t("mobile.batch.saveAgain") : t("mobile.batch.save", { count: bottles })}
        onPress={() => void flow.save()}
      />
      <Text tone="ink2" variant="small">
        {held
          ? t("mobile.batch.heldNote", { n: held.n })
          : reading
            ? t("mobile.batch.waitReading")
            : t("mobile.batch.saveNote")}
      </Text>
    </View>
  );
}

/** What the batch came to, honestly: added, placed, without a place, perhaps added, not added; and the cellar. */
function Summary({ batch, onCellar, t }: { batch: Batch; onCellar: () => void; t: Translate }) {
  const s = summaryOf(batch);
  const lines = [
    t("mobile.batch.summary.saved", { count: s.saved, wines: s.wines }),
    s.placed > 0 && batch.place
      ? t("mobile.batch.summary.placed", { count: s.placed, place: batch.place.label })
      : null,
    s.unplaced > 0 ? t("mobile.batch.summary.unplaced", { count: s.unplaced }) : null,
    s.unsure > 0 ? t("mobile.batch.summary.unsure", { count: s.unsure }) : null,
    s.notSaved > 0 ? t("mobile.batch.summary.notSaved", { count: s.notSaved }) : null,
    s.notAdded > 0 ? t("mobile.batch.summary.notAdded", { count: s.notAdded }) : null,
  ].filter((line): line is string => line !== null);
  return (
    <Card>
      <View accessible accessibilityLiveRegion="polite">
        <Text variant="title">{t("mobile.batch.summary.title")}</Text>
        {lines.map((line) => (
          <Text key={line}>{line}</Text>
        ))}
      </View>
      <Button disabled={batch.saving} label={t("mobile.batch.openCellar")} onPress={onCellar} />
    </Card>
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
  row: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  rowText: { flex: 1, gap: space.xxs },
  thumb: { width: 64, height: 64, borderRadius: radii.control, backgroundColor: colors.surface },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
}));
