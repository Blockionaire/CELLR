import {
  countryName,
  haveIt,
  readGrapes,
  shareWord,
  type RackUnit,
  type RackView,
  type WineSummary,
  type WineYears,
} from "@cellr/domain";
import { Image } from "expo-image";
import { Fragment, useEffect, useMemo, useRef, useState, type ComponentRef, type Ref } from "react";
import {
  AccessibilityInfo,
  Alert,
  Animated,
  findNodeHandle,
  Linking,
  StyleSheet,
  View,
} from "react-native";
import { useLocale } from "use-intl";
import { ApiError } from "../../api/client";
import {
  bottlesNowOf,
  canFillIn,
  canReadAgain,
  countOf,
  editable,
  effective,
  madeIn,
  nearOf,
  placeChangeable,
  placedCountsOf,
  placeGone,
  planItemsOf,
  quickLookOf,
  ready,
  sameWineAs,
  savable,
  sendableOf,
  stateOf,
  summaryOf,
  workedOutOf,
  checksOf,
  type AddResult,
  type Batch,
  type BatchItem,
  type ItemState,
  type QuickLook,
} from "../../scan/batch";
import { refusedHalfway, stopOver } from "../../scan/batch-item";
import {
  AUTO_PLACE,
  placesLeft,
  planPlaces,
  unitsForPicking,
  type PlaceChoice,
  type PlannedPlace,
  type PlanItem,
} from "../../scan/batch-places";
import { PermissionDeniedError } from "../../scan/flow";
import type { WineChoice } from "../../scan/store";
import { say } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Choice, ChoiceGroup } from "../../ui/choice";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { useReducedMotion } from "../../ui/motion";
import { Reveal } from "../../ui/reveal";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { useNow } from "../home/hooks";
import { chosenFrom } from "../places/chosen";
import { whereLabel } from "../places/copy";
import { useRacks } from "../places/hooks";
import { findBottle } from "../places/model";
import { PlacePicker } from "../places/place-picker";
import { LoadFailed, useOffline } from "../places/states";
import { WishesAfterAdd } from "../wishlist/wishes-after-add";
import { PART, partOf, partsOf, type Part } from "./batch-parts";
import {
  addErrorText,
  clockTime,
  haveText,
  replayText,
  savedLines,
  savedWine,
  unreadText,
  type Translate,
} from "./copy";
import { CountPriceDate } from "./count-price-date";
import { checkDetails, detailsOf, type DetailsProblem, type DetailsText } from "./details";
import { fieldCheckText } from "./check-list";
import { SourceTag } from "./fields";
import { useMounted, useOwnCellar, type AddScope } from "./hooks";
import { NotKept } from "./kept-batch";
import { ScanConsent } from "./scan-consent";
import { ScanReview } from "./scan-review";

/**
 * SEVERAL BOTTLES IN A ROW, THE LIST (scan/batch.ts has every rule; this shows the batch and passes taps on; the photos
 * are taken in the scanner's viewfinder, scanner-screen.tsx): a list with each photo's state, a photo checked and
 * corrected, counted with another of the same wine or left out, confirmed, a place for every bottle (proposed by the
 * app, changed with a tap; "Put all in…" as the shortcut), everything ready added with one button, and a summary that
 * names every bottle without a place and places it, with a way to the cellar. The batch lives outside the screen
 * (runtime.ts), so the screen can be closed and opened again, and the app too (scan/batch-kept.ts, kept-batch.tsx); it
 * ends with "End batch", a switch of person or household, or a sign-out.
 */
export function BatchList({
  scope,
  batch,
  full,
  onAdd,
  onLibrary,
  onCellar,
  onLook,
  onEnd,
  t,
}: {
  scope: AddScope;
  batch: Batch;
  /** It holds its most photos, those still on their way into it among them. */
  full: boolean;
  /** Back to the viewfinder, for more photos. */
  onAdd: () => void;
  onLibrary: () => void;
  onCellar: () => void;
  onLook: () => void;
  onEnd: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const mounted = useMounted();
  const flow = scope.runtime.batch;
  /** How many runs of the main button ended: the summary is said to VoiceOver once at the end of each. */
  const [runs, setRuns] = useState(0);
  /** The photo whose review is open, and the field it was opened at (what its card said is missing). */
  const [open, setOpen] = useState<{ key: string; focus: Focus } | null>(null);
  const items = batch.items.filter((i) => !i.dropped || i.saved || i.mayHaveSaved);
  const parts = partsOf(items);
  /** The part of a long list that is open: at first the one with the first photo to check, else the last. */
  const [openPart, setOpenPart] = useState(() => {
    const first = items.find((i) => stateOf(batch, i) === "check") ?? items.at(-1);
    return partOf(parts, first?.key);
  });
  const partShown = Math.min(openPart, parts.length - 1);
  // Where every bottle goes: planned over the places as they are (scan/batch-places.ts), the same plan `save` sends.
  const racks = useRacks(scope);
  // without a place the server said is gone, whatever the places read before that still show
  const units = useMemo(
    () => placesLeft(racks.data?.units ?? [], batch.lost, racks.dataUpdatedAt),
    [racks.data, racks.dataUpdatedAt, batch.lost],
  );
  const planItems = useMemo(
    () => planItemsOf(batch, units, racks.data?.unplaced ?? []),
    [batch, units, racks.data],
  );
  const plan = useMemo(() => planPlaces(planItems, units), [planItems, units]);
  const progressRef = useRef<ComponentRef<typeof View>>(null);
  const { wines: own, years: ownYears } = useOwnCellar(scope);
  /**
   * After a photo is confirmed. In its review: the next one that needs checking opens (earlier or later in the
   * list), and VoiceOver is told which. On its card: VoiceOver hears it is ready, and goes on at the list's next step.
   */
  const confirmed = (after: string, fromCard: boolean) => {
    const from = batch.items.findIndex((i) => i.key === after);
    const done = batch.items[from];
    const next = [...batch.items.slice(from + 1), ...batch.items.slice(0, from)].find(
      (i) => i.key !== after && stateOf(batch, i) === "check",
    );
    if (fromCard) {
      say(t("mobile.batch.confirmed", { n: done?.n ?? 0 }));
      const tag = progressRef.current ? findNodeHandle(progressRef.current) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
      return;
    }
    setOpen(next ? { key: next.key, focus: null } : null);
    if (next) setOpenPart(partOf(parts, next.key));
    say(
      next
        ? t("mobile.batch.confirmedNext", { n: done?.n ?? 0, next: next.n })
        : t("mobile.batch.confirmed", { n: done?.n ?? 0 }),
    );
  };
  const active = batch.items.filter((i) => !i.dropped).length;
  // said of photos that are in it only: one still on its way may yet not come
  const landedFull = active >= batch.limit;
  useAnnounce(landedFull ? t("mobile.batch.full", { limit: batch.limit }) : null);

  const said =
    batch.preparing > 0
      ? t("mobile.batch.preparing")
      : landedFull
        ? t("mobile.batch.full", { limit: batch.limit })
        : batch.kept === false
          ? null // the line below says otherwise
          : t("mobile.batch.closing");

  const summary = summaryOf(batch);
  const done = summary.saved > 0 || summary.unsure > 0 || summary.setAside > 0;
  return (
    <View style={styles.section}>
      {batch.stop ? <Stopped batch={batch} scope={scope} t={t} /> : null}

      <View style={styles.section}>
        <Text tone="ink2">{t("mobile.batch.counter", { count: active, limit: batch.limit })}</Text>
        <View style={styles.actions}>
          <Button
            // not before the question above is answered: until then the viewfinder gives way to this list
            disabled={full || batch.saving || asksFirst(batch)}
            icon="camera"
            kind="secondary"
            label={t("scan.bulk.addMore")}
            onPress={onAdd}
          />
          <Button
            disabled={full || batch.saving}
            icon="photo.on.rectangle"
            kind="secondary"
            label={t("mobile.batch.choose")}
            onPress={onLibrary}
          />
        </View>
        {said ? (
          <Text tone="ink2" variant="small">
            {said}
          </Text>
        ) : null}
        <NotKept batch={batch} t={t} />
      </View>

      {items.length > 0 ? <Progress batch={batch} own={own} t={t} viewRef={progressRef} /> : null}

      {parts.map((part, at) =>
        at === partShown ? (
          <Fragment key={at}>
            {parts.length > 1 ? (
              <Text accessibilityRole="header" weight="medium">
                {partTitle(t, part)}
              </Text>
            ) : null}
            {part.map((item, index) => (
              <Reveal index={index} key={item.key}>
                <Row
                  batch={batch}
                  item={item}
                  focus={open?.key === item.key ? open.focus : null}
                  onClose={() => setOpen(null)}
                  onConfirmed={(fromCard) => confirmed(item.key, fromCard)}
                  onLook={onLook}
                  onOpen={(focus) => setOpen({ key: item.key, focus })}
                  open={open?.key === item.key}
                  own={own}
                  ownYears={ownYears}
                  planItems={planItems}
                  // no plan shown before the places are read: "you have no places" would not be true
                  planned={racks.data ? (plan.get(item.key) ?? null) : null}
                  plan={plan}
                  racks={racks.data}
                  scope={scope}
                  t={t}
                  units={units}
                />
              </Reveal>
            ))}
          </Fragment>
        ) : (
          <ListRow
            accessibilityHint={t("mobile.batch.part.hint")}
            key={at}
            onPress={() => {
              // a review left open goes as when it is closed: the last values that read stay
              setOpen(null);
              setOpenPart(at);
            }}
            subtitle={progressLines(batch, part, t).join(" ")}
            title={partTitle(t, part)}
          />
        ),
      )}

      {items.some(placeChangeable) ? (
        <PutAllIn
          batch={batch}
          plan={plan}
          planItems={planItems}
          scope={scope}
          t={t}
          units={units}
        />
      ) : null}
      {items.length > 0 ? (
        <SaveAll
          batch={batch}
          plan={plan}
          racks={racks.data}
          racksError={racks.error}
          onRetryRacks={() => void racks.refetch()}
          onSave={async () => {
            await flow.save(racks.data ?? units, racks.dataUpdatedAt);
            if (mounted()) setRuns((n) => n + 1);
            // a spot taken meanwhile, a place that filled: the plan is made again over the places as they are now
            void racks.refetch();
          }}
          t={t}
        />
      ) : null}
      {done ? (
        <Summary
          batch={batch}
          runs={runs}
          onCellar={onCellar}
          onRefresh={() => void racks.refetch()}
          plan={plan}
          planItems={planItems}
          racks={racks.data}
          readAt={racks.dataUpdatedAt}
          scope={scope}
          t={t}
          units={units}
        />
      ) : null}
      {batch.items.length > 0 ? (
        <Button
          disabled={batch.saving || batch.preparing > 0}
          kind="danger"
          label={t("mobile.batch.end")}
          onPress={onEnd}
        />
      ) : null}
      {/* under every button: it comes once the list is read, and may not move what a finger is on its way to */}
      {done ? (
        <WishesAfterAdd
          saved={batch.items.flatMap((i) => (i.saved ? [i.saved] : []))}
          scope={scope}
          t={t}
        />
      ) : null}
    </View>
  );
}

const partTitle = (t: Translate, part: Part): string =>
  t("mobile.batch.part.title", { from: part[0]?.n ?? 0, to: part.at(-1)?.n ?? 0 });

/** How Bulk Scan works, what it allows and what is kept: behind the viewfinder's "i". */
export function BatchAbout({ limit, t }: { limit: number; t: Translate }) {
  return (
    <>
      <Text>{t("mobile.batch.intro")}</Text>
      <Text tone="ink2">{t("mobile.batch.allowance", { limit })}</Text>
      <Text tone="ink2">{t("mobile.batch.consentNote")}</Text>
      <Text tone="ink2">{t("mobile.batch.closing")}</Text>
    </>
  );
}

/** What the last photo's adding came to, when it says anything. */
export function AddNotice({
  result,
  limit,
  t,
}: {
  result: AddResult;
  limit: number;
  t: Translate;
}) {
  const denied = result.status === "failed" && result.error instanceof PermissionDeniedError;
  const text =
    result.status === "full"
      ? t("mobile.batch.full", { limit })
      : result.status === "failed"
        ? denied
          ? t("mobile.add.camera.denied")
          : t("mobile.add.camera.failed")
        : null;
  useAnnounce(text);
  if (result.status === "full") return <Text tone="danger">{text}</Text>;
  if (result.status !== "failed") return null;
  return (
    <Card>
      <Text tone="danger">{text}</Text>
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

/** What needs an answer before any photo goes on is asked on the list, which then stands in for the viewfinder. */
export const asksFirst = (batch: Batch | null): boolean =>
  batch?.stop?.reason === "consent" || batch?.stop?.reason === "refused";

/** Why the batch sends no more photos, in words; or, for a limit whose time has passed, that it can go on. */
export function stopText(
  t: Translate,
  batch: Batch,
  locale: string,
  now: number,
  offline: boolean,
): string {
  const stop = batch.stop!;
  if (stopOver(stop, now)) return t("mobile.batch.stop.over");
  if (stop.reason === "unreached" && offline) return t("mobile.batch.stop.offline");
  if (refusedHalfway(batch)) return t("mobile.batch.stop.refusedHalfway");
  switch (stop.reason) {
    case "consent":
      return t("mobile.batch.state.consent");
    case "limit":
      return stop.until !== null
        ? t("mobile.batch.stop.limitUntil", { time: clockTime(stop.until, locale) })
        : t("mobile.batch.stop.limit");
    case "budget":
      return t("mobile.batch.stop.budget", { share: shareWord(stop.share) });
    default:
      return t(`mobile.batch.stop.${stop.reason}`);
  }
}

/**
 * What can be done while a limit holds, and how long the photos wait: the month's share may come back after the batch was
 * deleted.
 */
function meanwhileText(t: Translate, { stop, kept }: Batch, now: number): string | null {
  if (!stop || (stop.reason !== "limit" && stop.reason !== "budget") || stopOver(stop, now))
    return null;
  return [
    t("mobile.batch.stop.meanwhile"),
    kept ? t("mobile.batch.stop.waits") : null,
    kept && stop.reason === "budget" && stop.share === "month"
      ? t("mobile.batch.stop.waitsMonth")
      : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Why the batch sends no more photos, and the tap that goes on. Consent is asked right here. */
function Stopped({ batch, scope, t }: { batch: Batch; scope: AddScope; t: Translate }) {
  const locale = useLocale();
  const flow = scope.runtime.batch;
  const stop = batch.stop!;
  const now = useNow().getTime();
  const text = stopText(t, batch, locale, now, useOffline());
  const meanwhile = meanwhileText(t, batch, now);
  const unread = batch.items.filter(
    (i) => !i.dropped && (i.read === "waiting" || i.read === "paused"),
  ).length;
  // the pause, a refusal of the whole batch, a connection lost: VoiceOver hears it once
  useAnnounce(text);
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
  return (
    <Card>
      <Text>{text}</Text>
      {meanwhile ? <Text tone="ink2">{meanwhile}</Text> : null}
      {stop.reason === "resumed" || stopOver(stop, now) ? (
        <Button
          needsConnection
          disabled={batch.saving}
          label={t("mobile.batch.actions.readRest", { count: unread })}
          onPress={flow.resume}
        />
      ) : stop.reason !== "refused" || refusedHalfway(batch) ? (
        <Button
          needsConnection
          disabled={batch.saving}
          kind="secondary"
          label={t("mobile.batch.actions.goOn")}
          onPress={flow.resume}
        />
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

/** The field a review opens at: what a photo's card said could not be read. */
type Focus = "producer" | "name" | "year" | null;

/** Where the review of a photo needing checking opens: at the field missing, else at the year when there is none. */
const focusOf = (quick: QuickLook): Focus =>
  quick.missing === "producer" || quick.missing === "name"
    ? quick.missing
    : quick.vintageMissing && quick.wine
      ? "year"
      : null;

/** One photo of the batch: its state, its wine, what can be done with it, and its review when open. */
function Row({
  batch,
  item,
  scope,
  open,
  focus,
  onOpen,
  onClose,
  onConfirmed,
  onLook,
  own,
  ownYears,
  planned,
  plan,
  planItems,
  racks,
  units,
  t,
}: {
  batch: Batch;
  item: BatchItem;
  scope: AddScope;
  open: boolean;
  focus: Focus;
  onOpen: (focus: Focus) => void;
  onClose: () => void;
  onConfirmed: (fromCard: boolean) => void;
  onLook: () => void;
  /** The wines in the cellar now. */
  own: readonly WineSummary[];
  /** And of which years. */
  ownYears: WineYears;
  planned: PlannedPlace | null;
  plan: ReadonlyMap<string, PlannedPlace>;
  planItems: readonly PlanItem[];
  racks: RackView | undefined;
  units: readonly RackUnit[];
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const offline = useOffline();
  const flow = scope.runtime.batch;
  const state = stateOf(batch, item);
  const quick = quickLookOf(item);
  const near = useMemo(() => nearOf(batch, item, own).length, [batch, item, own]);
  // a photo that needs checking says on its card what one tap on Confirm accepts, or what is missing
  const quickShown = state === "check" && !item.mergedInto && editable(item) && !open;
  // the card below names the wine (a match, or the label as a new wine): the line above does not repeat it
  const quickNamesWine =
    quickShown &&
    quick.wine !== null &&
    (quick.wine.source !== "chosen" || quick.wine.choice.kind === "new");
  // a wine of theirs of which only other years are there: said, never shown as this very bottle
  const now = effective(batch, item);
  const takes = quickShown ? quick.wine?.choice : now.choice;
  const have =
    takes?.kind === "existing" && !item.saved && !item.mergedInto
      ? haveIt(ownYears, takes.wine.id, now.vintageSet ? now.year : undefined)
      : null;
  const otherYears = have?.kind === "same" ? null : haveText(t, have);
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
          ? [
              addErrorText(t, item.saveError, { offline, locale }),
              // a place that is gone is not tried again: the line below says what to do
              placeGone(item.saveError) ? null : t("mobile.batch.retryNote"),
            ]
              .filter(Boolean)
              .join(" ")
          : state === "unsure" || state === "unclear"
            ? // why it was not certain, when the server said something: still perhaps in the cellar
              [
                item.saveError instanceof ApiError && item.saveError.status !== null
                  ? addErrorText(t, item.saveError, { offline, locale })
                  : null,
                t(state === "unclear" ? "mobile.batch.unclearBody" : "mobile.batch.unsureBody"),
              ]
                .filter(Boolean)
                .join(" ")
            : state === "setAside"
              ? t("mobile.batch.setAsideBody")
              : item.read === "read" && item.result?.outcome === "unread"
                ? unreadText(t, item.result)
                : null;
  const changeable = editable(item);
  const derived = workedOutOf(item);
  const workedOut = [
    derived.type && t(`wineTypes.${derived.type}`),
    derived.grapes,
    derived.region,
    derived.countryCode && (countryName(derived.countryCode, locale) ?? derived.countryCode),
  ]
    .filter(Boolean)
    .join(" · ");
  // a grape we do not know is not saved with the wine: said on the card, as nothing else shows it before one tap adds it
  const unknownGrapes =
    quick.wine?.choice.kind === "new" && !item.saved && !item.mergedInto
      ? readGrapes(item.fields.grapes ?? "").unknown
      : [];
  return (
    <Card>
      <View style={styles.row}>
        {item.thumbUri ? (
          <Thumb
            label={t("mobile.batch.photoAlt", { n: item.n })}
            reading={state === "reading"}
            uri={item.thumbUri}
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
              {item.saved
                ? // what the server added (after a repeat: the first add's, whatever this photo says now)
                  [
                    savedWine(item.saved),
                    t("mobile.batch.bottles", { count: item.saved.bottleIds.length }),
                  ].join(" · ")
                : [
                    quickNamesWine ? null : wineLine(batch, item, t),
                    !item.mergedInto
                      ? t("mobile.batch.bottles", { count: countOf(batch, item) })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
            </Text>
          ) : null}
          {otherYears && !quickShown ? <Text variant="small">{otherYears}</Text> : null}
          {workedOut ? (
            <>
              <Text variant="small">{workedOut}</Text>
              <SourceTag source="suggested" t={t} />
            </>
          ) : null}
          {unknownGrapes.length > 0 ? (
            <Text variant="small">
              {t("addBottle.grapesUnknown", {
                names: unknownGrapes.join(", "),
                count: unknownGrapes.length,
              })}
            </Text>
          ) : null}
          {item.saved && replayText(t, item.saved) ? (
            <Text variant="small">{replayText(t, item.saved)}</Text>
          ) : null}
          {note ? (
            <Text
              tone={state === "notSaved" || state === "failed" ? "danger" : "ink2"}
              variant="small"
            >
              {note}
            </Text>
          ) : null}
          {state === "counted" && into && !ready(batch, item) ? (
            <Text tone="ink2" variant="small">
              {t("mobile.batch.quick.counted", { n: into.n })}
            </Text>
          ) : null}
          {item.saved ? (
            <Text tone="ink2" variant="small">
              {savedWhere(t, item, racks)}
            </Text>
          ) : null}
        </View>
      </View>
      {quickShown ? (
        <QuickConfirm
          batch={batch}
          item={item}
          near={near}
          otherYears={otherYears}
          onConfirmed={() => onConfirmed(true)}
          onOpen={onOpen}
          quick={quick}
          scope={scope}
          t={t}
        />
      ) : null}
      {placeChangeable(item) && planned ? (
        <PlaceLine
          batch={batch}
          item={item}
          plan={plan}
          planItems={planItems}
          planned={planned}
          scope={scope}
          t={t}
          units={units}
        />
      ) : null}
      <View style={styles.actions}>
        {changeable ? (
          <Button
            // the main way on when the card cannot be confirmed as it is; Confirm is, when it can
            kind={quickShown && !quick.wine ? "primary" : "secondary"}
            label={open ? t("mobile.batch.actions.closeEditor") : t("mobile.batch.actions.check")}
            onPress={() => (open ? onClose() : onOpen(focusOf(quick)))}
          />
        ) : null}
        {changeable && same ? (
          <Button
            accessibilityHint={t("mobile.batch.actions.countWithHint", { n: same.n })}
            kind="secondary"
            disabled={batch.saving}
            label={t("mobile.batch.actions.countWith", { n: same.n })}
            onPress={() => flow.merge(item.key)}
          />
        ) : null}
        {changeable && item.mergedInto ? (
          <Button
            disabled={batch.saving}
            kind="quiet"
            label={t("mobile.batch.actions.separate")}
            onPress={() => flow.unmerge(item.key)}
          />
        ) : null}
        {canReadAgain(item) && !batch.saving ? (
          <Button
            needsConnection
            accessibilityHint={t("mobile.batch.actions.readAgainHint")}
            kind="secondary"
            label={t("mobile.batch.actions.readAgain")}
            onPress={() => flow.readAgain(item.key)}
          />
        ) : null}
        {canFillIn(batch, item) ? (
          // whatever kept it from being read, the wine can be filled in here, under its photo
          <Button
            accessibilityHint={t("mobile.add.fillInHint")}
            disabled={batch.saving}
            kind="secondary"
            label={t("mobile.add.fillIn")}
            onPress={() => {
              flow.byHand(item.key);
              onOpen("producer");
            }}
          />
        ) : null}
        {state === "lost" && item.sentIn ? (
          <Button
            needsConnection
            disabled={batch.saving}
            kind="secondary"
            label={t("mobile.batch.actions.checkAnswer")}
            onPress={() => void flow.check(item.key)}
          />
        ) : null}
        {state === "unsure" || state === "unclear" ? (
          // never a dead end: the main button tries again with the same key; the cellar shows whether it is there
          <Button
            accessibilityHint={t("mobile.batch.lookHint")}
            kind="secondary"
            label={t("mobile.batch.look")}
            onPress={onLook}
          />
        ) : null}
        {state === "unclear" ? (
          // trying again will not tell: this photo alone is put aside, once the person looked (asked first)
          <Button
            accessibilityHint={t("mobile.batch.setAside.hint")}
            disabled={batch.saving}
            kind="quiet"
            label={t("mobile.batch.setAside.action")}
            onPress={() =>
              Alert.alert(
                t("mobile.batch.setAside.title", { n: item.n }),
                t("mobile.batch.setAside.body"),
                [
                  { text: t("mobile.batch.setAside.keep"), style: "cancel" },
                  {
                    text: t("mobile.batch.setAside.confirm"),
                    onPress: () => flow.setAside(item.key),
                  },
                ],
              )
            }
          />
        ) : null}
        {!item.dropped &&
        !item.saved &&
        !item.saving &&
        !item.mayHaveSaved &&
        item.read !== "reading" ? (
          <Button
            kind="quiet"
            disabled={batch.saving}
            label={t("mobile.batch.actions.drop")}
            onPress={() => void flow.drop(item.key)}
          />
        ) : null}
      </View>
      {open && changeable && item.result ? (
        <Editor
          batch={batch}
          focus={focus}
          item={item}
          onConfirmed={() => onConfirmed(false)}
          scope={scope}
          t={t}
        />
      ) : null}
    </Card>
  );
}

/** A photo's review (the single scan's own, scan-review.tsx) and its bottles' count, price and date. */
function Editor({
  batch,
  item,
  scope,
  focus,
  onConfirmed,
  t,
}: {
  batch: Batch;
  item: BatchItem;
  scope: AddScope;
  focus: Focus;
  onConfirmed: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const flow = scope.runtime.batch;
  const [details, setDetails] = useState<DetailsText>(() => detailsOf(item));
  const [problem, setProblem] = useState<DetailsProblem | null>(null);
  const made = useMemo(() => madeIn(batch), [batch]);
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
        // nothing changes under an add on its way: what is sent is what was shown
        disabled={batch.saving || item.saving}
        onChange={change}
        problem={problem}
        t={t}
      />
    </View>
  );
  // The one plain way to say "this one is right": it is then ready, and the next photo that needs a look opens.
  const canConfirm = savable(batch, item) && detailsOk && vintageOk && !batch.saving;
  const confirm = (
    <View style={styles.section}>
      <Button
        accessibilityHint={t("mobile.batch.actions.confirmHint")}
        disabled={!canConfirm}
        icon="checkmark"
        label={t("mobile.batch.actions.confirm")}
        onPress={() => {
          flow.confirm(item.key);
          onConfirmed();
        }}
      />
      {!savable(batch, item) ? (
        <Text tone="ink2" variant="small">
          {t("mobile.batch.actions.confirmNeeds")}
        </Text>
      ) : null}
    </View>
  );
  // A photo counted with another follows that one's wine and year: only its own bottles are its to change, and it is
  // ready when that photo is (confirming it here would vouch for a reading it does not show).
  if (item.mergedInto) return fields;
  return (
    <ScanReview
      focus={focus}
      draft={{
        choice: item.choice,
        fields: item.fields,
        record: item.record,
        editingNew: item.editingNew,
        year: item.year,
        saved: item.saved,
        busy: item.saving || batch.saving ? "saving" : null,
      }}
      flow={{
        choose: (choice) => flow.choose(item.key, choice),
        editNew: (next, record) => flow.editNew(item.key, next, record),
        setYear: (year) => flow.setYear(item.key, year),
      }}
      footer={(vintageReady) => (
        <>
          <Follow onChange={setVintageOk} value={vintageReady} />
          {fields}
          {confirm}
        </>
      )}
      made={made}
      result={item.result!}
      scope={scope}
      t={t}
      // its new wine was made on an add that did not go through: the next try adds to that one, never to a second
      wineLockedNote={item.createdWine ? t("mobile.batch.wineCreated") : null}
    />
  );
}

/**
 * On the card of a photo that needs checking: the wine one tap on Confirm accepts, said before the tap (the best
 * match among the household's wines, or the label as read, as a new wine); a label without a year as a choice of
 * its own, no vintage or a year; and, when nothing can be accepted, what is missing (Check opens the review there).
 */
function QuickConfirm({
  batch,
  item,
  quick,
  near,
  otherYears,
  scope,
  onOpen,
  onConfirmed,
  t,
}: {
  batch: Batch;
  item: BatchItem;
  quick: QuickLook;
  /** How many wines of the household this new one nearly is, that came after the photo was read (`nearOf`). */
  near: number;
  /** Which years of the wine offered are there, when this one is not (yet) known to be. */
  otherYears: string | null;
  scope: AddScope;
  onOpen: (focus: Focus) => void;
  onConfirmed: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const flow = scope.runtime.batch;
  const wine = quick.wine;
  const vintage = item.vintageSet
    ? item.year !== null
      ? String(item.year)
      : t("addBottle.nv")
    : null;
  const described = (choice: WineChoice) =>
    [
      `${choice.wine.producer} · ${choice.wine.name}`,
      choice.kind === "new" ? t(`wineTypes.${choice.wine.type}`) : null,
      vintage,
    ]
      .filter(Boolean)
      .join(" · ");
  const facts = item.result?.facts ?? null;
  const hardToRead = facts !== null && Object.values(facts.confidence).includes("low");
  const checks = wine
    ? checksOf(item, wine.choice).filter((c) => c.kind !== "place" || c.issue.kind === "differs")
    : [];
  // what the label itself reads, always: a match is never shown without what it was matched from
  const reads = facts
    ? [facts.producer, facts.name, facts.appellation ?? facts.region, facts.year]
        .filter((part) => part !== null && part !== "")
        .join(" · ")
    : "";
  return (
    <View style={styles.place}>
      <View accessible>
        {reads ? (
          <Text tone="ink2" variant="small">
            {t("mobile.batch.quick.labelReads", { reads })}
          </Text>
        ) : null}
        {wine ? (
          wine.source === "match" ? (
            <Text weight="medium">
              {t("mobile.batch.quick.match", { wine: described(wine.choice) })}
            </Text>
          ) : wine.choice.kind === "new" ? (
            <Text weight="medium">
              {t(
                wine.source === "typed" || wine.source === "record"
                  ? `mobile.batch.quick.${wine.source}`
                  : "mobile.batch.quick.reading",
                { wine: described(wine.choice), provider: wine.provider ?? "" },
              )}
            </Text>
          ) : null
        ) : (
          <Text weight="medium">{t(`mobile.batch.quick.missing.${quick.missing ?? "other"}`)}</Text>
        )}
        {otherYears ? <Text variant="small">{otherYears}</Text> : null}
        {wine && wine.source === "match" && quick.others > 0 ? (
          <Text tone="ink2" variant="small">
            {t("mobile.batch.quick.others", { count: quick.others })}
          </Text>
        ) : null}
        {wine && hardToRead ? <Text variant="small">{t("scan.hardToRead")}</Text> : null}
        {checks.map((check) => (
          <Text key={"written" in check ? check.written : check.kind} variant="small">
            {fieldCheckText(check, item.fields, locale, t)}
          </Text>
        ))}
        {near > 0 ? <Text>{t("scan.chooseBody")}</Text> : null}
        {quick.vintageMissing ? <Text>{t("mobile.batch.quick.noYear")}</Text> : null}
      </View>
      {quick.vintageMissing ? (
        <View style={styles.actions}>
          <Button
            disabled={batch.saving}
            kind="secondary"
            label={t("mobile.batch.quick.noVintage")}
            onPress={() => flow.setYear(item.key, null)}
          />
          <Button
            disabled={batch.saving}
            kind="secondary"
            label={t("mobile.batch.quick.enterYear")}
            onPress={() => onOpen("year")}
          />
        </View>
      ) : null}
      {near > 0 ? (
        // nothing is confirmed unseen: the review shows the wine it may be, and confirms it as that or as a new one
        <Button
          accessibilityHint={t("mobile.batch.quick.oneOfTheseHint", { count: near })}
          disabled={batch.saving}
          label={t("mobile.batch.quick.oneOfThese")}
          onPress={() => onOpen(null)}
        />
      ) : wine ? (
        <Button
          accessibilityHint={t("mobile.batch.quick.confirmHint")}
          disabled={batch.saving || quick.vintageMissing || item.detailsHeld}
          icon="checkmark"
          label={t("mobile.batch.actions.confirm")}
          onPress={() => {
            flow.confirm(item.key, true);
            onConfirmed();
          }}
        />
      ) : null}
      {near === 0 &&
      wine &&
      wine.source !== "match" &&
      wine.source !== "chosen" &&
      quick.others > 0 ? (
        // the household has wines like it: the second choice, never the one tap
        <Button
          accessibilityHint={t("mobile.batch.quick.oneOfTheseHint", { count: quick.others })}
          disabled={batch.saving}
          kind="secondary"
          label={t("mobile.batch.quick.oneOfThese")}
          onPress={() => onOpen(null)}
        />
      ) : null}
    </View>
  );
}

/** An added photo's place, in words: as the places read say, else as the add answered. */
function savedWhere(t: Translate, item: BatchItem, racks: RackView | undefined): string {
  const now = bottlesNowOf(item, racks);
  if (!now) return savedLines(t, item.saved!).where;
  if (now.placed === 0 || !now.first) return t("addBottle.placedNone");
  if (now.unplaced > 0)
    return t("addBottle.placedSome", {
      placed: now.placed,
      place: now.first.label,
      unplaced: now.unplaced,
    });
  return t("addBottle.placedAll", {
    place:
      now.placed === 1
        ? `${now.first.label} · ${t("vintage.spot", { row: now.first.row, col: now.first.col })}`
        : now.first.label,
  });
}

/** Passes a value the child computes up to the parent, after it is drawn (never while drawing). */
function Follow({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  useEffect(() => onChange(value), [value, onChange]);
  return null;
}

/** Where a photo's bottles go, in words: the plan's proposal, the person's choice, or why it cannot be sent yet. */
function placeText(
  t: Translate,
  planned: PlannedPlace,
  quantity: number,
): { text: string; problem: boolean } {
  switch (planned.kind) {
    case "none":
      return planned.reason === "chosen"
        ? { text: t("mobile.batch.place.none"), problem: false }
        : planned.reason === "noRoom"
          ? { text: t("mobile.batch.place.noRoom", { count: quantity }), problem: true }
          : { text: t("mobile.batch.place.noPlaces"), problem: false };
    case "placed": {
      const first = planned.slots[0];
      const parts: string[] = [];
      if (first) {
        const where = whereLabel(t, { unit: planned.label, ...first });
        parts.push(planned.proposed ? t("mobile.batch.place.proposed", { where }) : where);
        if (planned.slots.length > 1)
          parts.push(t("mobile.batch.place.more", { count: planned.slots.length - 1 }));
      }
      if (planned.unplaced > 0)
        parts.push(
          t("mobile.batch.place.partial", { place: planned.label, count: planned.unplaced }),
        );
      return { text: parts.join(" "), problem: planned.unplaced > 0 };
    }
    case "clash": {
      const where = whereLabel(t, { unit: planned.label, row: planned.row, col: planned.col });
      return {
        text:
          planned.by === null
            ? t("mobile.batch.place.clashCellar", { where })
            : t("mobile.batch.place.clashPhoto", { where, n: planned.by }),
        problem: true,
      };
    }
    case "gone":
      return {
        text: planned.slot
          ? t("mobile.batch.place.spotGone", {
              where: whereLabel(t, { unit: planned.label, ...planned.slot }),
            })
          : t("mobile.batch.place.gone", { place: planned.label }),
        problem: true,
      };
  }
}

/** The bottle card's place: what is planned for it, and a tap to choose another place, a spot, or none. */
function PlaceLine({
  batch,
  item,
  planned,
  plan,
  planItems,
  units,
  scope,
  t,
}: {
  batch: Batch;
  item: BatchItem;
  planned: PlannedPlace;
  plan: ReadonlyMap<string, PlannedPlace>;
  planItems: readonly PlanItem[];
  units: readonly RackUnit[];
  scope: AddScope;
  t: Translate;
}) {
  const styles = useStyles();
  const flow = scope.runtime.batch;
  const [open, setOpen] = useState(false);
  // the plan is of this photo's own bottles (a photo counted with it has its own card and place)
  const { text, problem } = placeText(t, planned, item.quantity);
  const choose = (place: PlaceChoice) => {
    flow.setPlaceFor(item.key, place);
    // a spot that was tapped is seen where it is, and can still be changed; the other choices are said above
    if (place.kind !== "spot") setOpen(false);
  };
  const place = item.place;
  // the spots planned for the other photos read as taken ("Photo 2"), and the free counts leave them out
  const picking = unitsForPicking(
    units,
    plan,
    planItems,
    item.key,
    (n) => t("mobile.batch.place.plannedFor", { n }),
    t("mobile.batch.place.lost"),
  );
  return (
    <View style={styles.place}>
      <View accessible>
        <Text tone="ink2" variant="small" weight="medium">
          {t("mobile.batch.place.label")}
        </Text>
        <Text tone={problem ? "danger" : "ink"} variant="small">
          {text}
        </Text>
      </View>
      <Button
        accessibilityHint={t("mobile.batch.place.changeHint")}
        disabled={batch.saving}
        kind={problem ? "primary" : "secondary"}
        label={open ? t("mobile.batch.place.close") : t("mobile.batch.place.change")}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <View style={styles.section}>
          <ChoiceGroup label={t("mobile.batch.place.group")}>
            <Choice
              disabled={batch.saving}
              label={t("mobile.batch.place.auto")}
              onPress={() => choose(AUTO_PLACE)}
              selected={place.kind === "auto"}
            />
            <Choice
              disabled={batch.saving}
              label={t("mobile.batch.place.none")}
              onPress={() => choose({ kind: "none" })}
              selected={place.kind === "none"}
            />
            {picking.map((unit) => (
              <Choice
                detail={t("mobile.batch.place.unitDetail", { count: unit.free })}
                disabled={batch.saving}
                key={unit.id}
                label={t("mobile.batch.place.unit", { place: unit.label })}
                onPress={() => choose({ kind: "unit", locationId: unit.id, label: unit.label })}
                selected={place.kind === "unit" && place.locationId === unit.id}
              />
            ))}
          </ChoiceGroup>
          {units.length > 0 ? (
            <>
              <Text weight="medium">{t("mobile.batch.place.spotsTitle")}</Text>
              <PlacePicker
                // where the plan puts its bottles, also when the app chose it
                chosen={
                  planned.kind === "placed"
                    ? {
                        locationId: planned.locationId,
                        type: item.choice?.wine.type ?? item.fields.type,
                        slots: planned.slots,
                        of: planned.slots.length + planned.unplaced,
                      }
                    : null
                }
                disabled={batch.saving}
                onPick={(spot, label) =>
                  choose({
                    kind: "spot",
                    locationId: spot.locationId,
                    label,
                    row: spot.row,
                    col: spot.col,
                  })
                }
                units={picking}
              />
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** "Put all in…": the shortcut, one choice for every bottle whose place may still change. */
function PutAllIn({
  batch,
  plan,
  planItems,
  scope,
  units,
  t,
}: {
  batch: Batch;
  plan: ReadonlyMap<string, PlannedPlace>;
  planItems: readonly PlanItem[];
  scope: AddScope;
  units: readonly RackUnit[];
  t: Translate;
}) {
  const styles = useStyles();
  const flow = scope.runtime.batch;
  const open = batch.items.filter(placeChangeable);
  // free as it is for these photos: the spots held for photos added (or perhaps added) are not free
  const changing = new Set(open.map((i) => i.key));
  const free = unitsForPicking(
    units,
    plan,
    planItems.filter((i) => !changing.has(i.key)),
    "",
    () => "",
  );
  const all = (test: (place: PlaceChoice) => boolean) =>
    open.length > 0 && open.every((i) => test(i.place));
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" variant="title">
        {t("mobile.batch.putAll.title")}
      </Text>
      <Text tone="ink2" variant="small">
        {t("mobile.batch.putAll.body")}
      </Text>
      <ChoiceGroup>
        <Choice
          disabled={batch.saving}
          label={t("mobile.batch.putAll.auto")}
          onPress={() => flow.setPlaceForAll(AUTO_PLACE)}
          selected={all((p) => p.kind === "auto")}
        />
        <Choice
          disabled={batch.saving}
          label={t("mobile.batch.putAll.none")}
          onPress={() => flow.setPlaceForAll({ kind: "none" })}
          selected={all((p) => p.kind === "none")}
        />
        {free.map((unit) => (
          <Choice
            detail={t("mobile.batch.placeFree", { count: unit.free })}
            disabled={batch.saving}
            key={unit.id}
            label={unit.label}
            onPress={() =>
              flow.setPlaceForAll({ kind: "unit", locationId: unit.id, label: unit.label })
            }
            selected={all((p) => p.kind === "unit" && p.locationId === unit.id)}
          />
        ))}
      </ChoiceGroup>
    </View>
  );
}

/** Says `text` to VoiceOver once each time it changes; nothing while it stays the same or is null. */
function useAnnounce(text: string | null) {
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (text && text !== said.current) AccessibilityInfo.announceForAccessibility(text);
    said.current = text;
  }, [text]);
}

/** How many of the photos are read, as a bar that grows (the web's, 300 ms); the lines above it say it in words. */
function ReadSoFar({ share }: { share: number }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [grown] = useState(() => new Animated.Value(share));
  useEffect(() => {
    if (reduced) return grown.setValue(share);
    const grow = Animated.timing(grown, { toValue: share, duration: 300, useNativeDriver: true });
    grow.start();
    return () => grow.stop();
  }, [grown, reduced, share]);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.track}
    >
      <Animated.View style={[styles.bar, { transform: [{ scaleX: grown }] }]} />
    </View>
  );
}

/** A photo's small copy: it breathes while its label is read. */
function Thumb({ uri, label, reading }: { uri: string; label: string; reading: boolean }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!reading || reduced) return;
    const half = (toValue: number) =>
      Animated.timing(opacity, { toValue, duration: 700, useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([half(0.45), half(1)]));
    loop.start();
    return () => {
      loop.stop();
      opacity.setValue(1);
    };
  }, [opacity, reading, reduced]);
  return (
    <Animated.View style={{ opacity }}>
      <Image
        accessibilityLabel={label}
        accessible
        cachePolicy="none"
        contentFit="cover"
        source={{ uri }}
        style={styles.thumb}
      />
    </Animated.View>
  );
}

/** How many of these photos are ready, need checking, are still read, wait for a limit, or are added. */
function progressLines(batch: Batch, items: readonly BatchItem[], t: Translate): string[] {
  const states = items.map((i) => stateOf(batch, i));
  const count = (...of: ItemState[]) => states.filter((state) => of.includes(state)).length;
  const counts = {
    ready: items.filter((i) => ready(batch, i)).length,
    look: count("check"),
    reading: count("waiting", "reading"),
    paused: count("paused"),
    added: count("saved"),
  };
  return (["ready", "look", "reading", "paused", "added"] as const)
    .filter((line) => counts[line] > 0)
    .map((line) => t(`mobile.batch.progress.${line}`, { count: counts[line] }));
}

/** Which photos are ready, which need checking, which are still read or added, and the one next step. */
function Progress({
  batch,
  own,
  viewRef,
  t,
}: {
  batch: Batch;
  own: readonly WineSummary[];
  viewRef?: Ref<ComponentRef<typeof View>>;
  t: Translate;
}) {
  const styles = useStyles();
  const shown = batch.items.filter((i) => !i.dropped);
  const states = shown.map((i) => ({ item: i, state: stateOf(batch, i) }));
  const readyCount = shown.filter((i) => ready(batch, i)).length;
  const look = states.filter((s) => s.state === "check");
  const reading = states.filter((s) => s.state === "waiting" || s.state === "reading").length;
  const first = look[0]?.item;
  const unclear = states.find((s) => s.state === "unclear")?.item;
  const quick = first ? quickLookOf(first) : null;
  // the step names the button that is there on that photo's card
  const next =
    first && quick
      ? nearOf(batch, first, own).length > 0
        ? t("mobile.batch.progress.nextNear", { n: first.n })
        : quick.wine && quick.vintageMissing
          ? t("mobile.batch.progress.nextYear", { n: first.n })
          : quick.wine
            ? t("mobile.batch.progress.nextConfirm", { n: first.n })
            : t("mobile.batch.progress.nextCheck", { n: first.n })
      : unclear
        ? t("mobile.batch.progress.nextUnclear", { n: unclear.n })
        : reading > 0
          ? t("mobile.batch.progress.nextWait")
          : readyCount > 0
            ? t("mobile.batch.progress.nextAdd")
            : shown.length === 0
              ? t("mobile.batch.progress.nextNone")
              : null;
  const lines = progressLines(batch, shown, t);
  // VoiceOver hears the next step once, when it changes (a live region on a view says nothing on iOS)
  useAnnounce(next);
  return (
    <View accessible ref={viewRef} style={styles.section}>
      {lines.map((line) => (
        <Text key={line} tone="ink2">
          {line}
        </Text>
      ))}
      {shown.length > 0 ? <ReadSoFar share={(shown.length - reading) / shown.length} /> : null}
      {next ? <Text weight="medium">{next}</Text> : null}
    </View>
  );
}

/**
 * The one main button: "Add N bottles", every photo that is ready, each on its own planned place; again for those
 * that failed, with the same keys. What is left out of it, and why, is said under it.
 */
function SaveAll({
  batch,
  plan,
  racks,
  racksError,
  onRetryRacks,
  onSave,
  t,
}: {
  batch: Batch;
  plan: ReadonlyMap<string, PlannedPlace>;
  racks: RackView | undefined;
  racksError: unknown;
  onRetryRacks: () => void;
  onSave: () => Promise<void>;
  t: Translate;
}) {
  const styles = useStyles();
  const candidates = batch.items.filter((i) => ready(batch, i));
  // exactly what `save` sends when pressed now (scan/batch.ts), so the count is what is added
  const sendable = sendableOf(batch, plan);
  const heldPlace = candidates.length - sendable.length;
  const bottles = sendable.reduce(
    (sum, i) => sum + (i.mayHaveSaved && i.sent ? i.sent.quantity : i.quantity),
    0,
  );
  const reading = batch.items.some(
    (i) => !i.dropped && (i.read === "reading" || i.read === "waiting"),
  );
  const look = batch.items.filter((i) => !i.dropped && stateOf(batch, i) === "check").length;
  const again = sendable.some((i) => i.saveAttempts > 0);
  const held = batch.items.find((i) => i.detailsHeld && !i.dropped);
  const unclearCount = batch.items.filter((i) => stateOf(batch, i) === "unclear").length;
  const loaded = racks !== undefined;
  if (
    candidates.length === 0 &&
    look === 0 &&
    unclearCount === 0 &&
    !batch.saving &&
    !held &&
    !reading
  )
    return null;
  const notes = [
    batch.preparing > 0 ? t("mobile.batch.preparing") : null,
    held ? t("mobile.batch.heldNote", { n: held.n }) : null,
    reading ? t("mobile.batch.waitReading") : null,
    look > 0 ? t("mobile.batch.saveLook", { count: look }) : null,
    heldPlace > 0 ? t("mobile.batch.saveHeldPlace", { count: heldPlace }) : null,
    unclearCount > 0 ? t("mobile.batch.saveUnclear", { count: unclearCount }) : null,
    sendable.length === 0 && !batch.saving ? t("mobile.batch.saveNothing") : null,
  ].filter((line): line is string => line !== null);
  return (
    <View style={styles.section}>
      {!loaded ? (
        racksError ? (
          <>
            <Text tone="danger">{t("mobile.batch.placesFailed")}</Text>
            <LoadFailed error={racksError} onRetry={onRetryRacks} t={t} />
          </>
        ) : (
          <Loading label={t("mobile.batch.placesLoading")} shape="lines" />
        )
      ) : null}
      <Button
        needsConnection
        busy={batch.saving}
        disabled={
          batch.saving || batch.preparing > 0 || held !== undefined || bottles === 0 || !loaded
        }
        label={
          again
            ? t("mobile.batch.saveAgain", { count: bottles })
            : t("mobile.batch.save", { count: bottles })
        }
        onPress={() => void onSave()}
      />
      {notes.length > 0 ? (
        <View accessible>
          {notes.map((line) => (
            <Text key={line} tone="ink2" variant="small">
              {line}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * What the batch came to, honestly: added, placed, without a place, perhaps added, not added; every bottle that got
 * no place by name, with a way to place it now; and the cellar.
 */
function Summary({
  batch,
  runs,
  plan,
  planItems,
  racks,
  readAt,
  units,
  scope,
  onCellar,
  onRefresh,
  t,
}: {
  batch: Batch;
  /** Runs of the main button ended so far: each end is said once (not every count that changes after it). */
  runs: number;
  plan: ReadonlyMap<string, PlannedPlace>;
  planItems: readonly PlanItem[];
  racks: RackView | undefined;
  /** Which read of the places `racks` is, and its places without what the server said is gone since. */
  readAt: number;
  units: readonly RackUnit[];
  scope: AddScope;
  onCellar: () => void;
  /** Reads the places again: before a spot is picked, and after a placement (one taken meanwhile shows as taken). */
  onRefresh: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const s = summaryOf(batch);
  // placed and without a place: as the places read say when they know the bottles (a placement whose answer was
  // lost but went through counts as placed), else as the adds answered and the placements since
  const counts = batch.items
    .filter((i) => i.saved)
    .map((i) => bottlesNowOf(i, racks) ?? placedCountsOf(i));
  const placedNow = counts.reduce((sum, c) => sum + c.placed, 0);
  const unplacedNow = counts.reduce((sum, c) => sum + c.unplaced, 0);
  // added again with a key the server knew: what it added the first time, which this photo may no longer say
  const replayed = batch.items.filter((i) => i.saved?.replayedDifferent).length;
  const lines = [
    s.saved > 0 ? t("mobile.batch.summary.saved", { count: s.saved, wines: s.wines }) : null,
    replayed > 0 ? t("mobile.batch.summary.replayedDifferent", { count: replayed }) : null,
    placedNow > 0 ? t("mobile.batch.summary.placed", { count: placedNow }) : null,
    unplacedNow > 0 ? t("mobile.batch.summary.unplaced", { count: unplacedNow }) : null,
    s.unsure > 0 ? t("mobile.batch.summary.unsure", { count: s.unsure }) : null,
    s.setAside > 0 ? t("mobile.batch.summary.setAside", { count: s.setAside }) : null,
    s.notSaved > 0 ? t("mobile.batch.summary.notSaved", { count: s.notSaved }) : null,
    s.notAdded > 0 ? t("mobile.batch.summary.notAdded", { count: s.notAdded }) : null,
  ].filter((line): line is string => line !== null);
  const spoken = `${t("mobile.batch.summary.title")}. ${lines.join(" ")}`;
  const said = useRef(0);
  useEffect(() => {
    if (runs === 0 || runs === said.current) return;
    said.current = runs;
    say(spoken);
  }, [runs, spoken]);
  // every added bottle without a spot: one the server left without one (a place full, a spot taken meanwhile), one
  // added without a place, or one being placed now; read from the places as they are, and from this batch's moves
  const unplaced = batch.items.flatMap((item) =>
    (item.saved?.bottleIds ?? [])
      .filter(
        (id) =>
          item.moves[id] !== undefined ||
          (racks !== undefined && findBottle(racks, id).kind === "unplaced"),
      )
      .map((id) => ({ item, id })),
  );
  // the spots planned for photos not added yet read as taken here too, so placing a bottle never takes one
  // (`units`: without a place or spot the server said is gone, which the places as read may still show)
  const picking = unitsForPicking(
    units,
    plan,
    planItems,
    "",
    (n) => t("mobile.batch.place.plannedFor", { n }),
    t("mobile.batch.place.lost"),
  );
  return (
    <Card>
      <View accessible>
        <Text variant="title">{t("mobile.batch.summary.title")}</Text>
        {lines.map((line) => (
          <Text key={line}>{line}</Text>
        ))}
      </View>
      {unplaced.length > 0 && racks ? (
        <View style={styles.section}>
          <Text accessibilityRole="header" weight="medium">
            {t("mobile.batch.summary.unplacedTitle")}
          </Text>
          <Text tone="ink2" variant="small">
            {t("mobile.batch.summary.unplacedBody")}
          </Text>
          {unplaced.slice(0, PART).map(({ item, id }) => (
            <Unplaced
              bottleId={id}
              item={item}
              key={id}
              onRefresh={onRefresh}
              picking={picking}
              racks={racks}
              readAt={readAt}
              scope={scope}
              t={t}
            />
          ))}
          {unplaced.length > PART ? (
            <Text tone="ink2">
              {t("mobile.batch.summary.unplacedMore", { count: unplaced.length - PART })}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Button
        disabled={batch.saving || batch.preparing > 0}
        label={t("mobile.batch.openCellar")}
        onPress={onCellar}
      />
    </Card>
  );
}

/** One added bottle without a place: named, and placed with a tap on a free spot (`PATCH /bottles/:id`). */
function Unplaced({
  item,
  bottleId,
  picking,
  racks,
  readAt,
  scope,
  onRefresh,
  t,
}: {
  item: BatchItem;
  bottleId: string;
  /** The places to pick from: as read, with the spots planned for photos not added yet taken. */
  picking: readonly RackUnit[];
  racks: RackView;
  /** Which read of the places `racks` is. */
  readAt: number;
  scope: AddScope;
  onRefresh: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const offline = useOffline();
  const flow = scope.runtime.batch;
  const [open, setOpen] = useState(false);
  const move = item.moves[bottleId];
  const wine = item.saved
    ? `${item.saved.wine.producer} · ${item.saved.wine.name}`
    : t("mobile.batch.noWine");
  const unitOf = (spot: { locationId: string; row: number; col: number }) =>
    racks.units.find((u) => u.id === spot.locationId)?.label ?? "";
  // what the places read say comes first: a placement whose answer was lost, but which went through, is placed
  const now = findBottle(racks, bottleId);
  const onSpot =
    now.kind === "placed" && now.bottle.row !== null && now.bottle.col !== null
      ? { unit: now.unit.label, row: now.bottle.row, col: now.bottle.col }
      : null;
  const status =
    move?.status === "moving"
      ? t("mobile.batch.summary.placing")
      : onSpot
        ? t("mobile.batch.summary.placedOn", { where: whereLabel(t, onSpot) })
        : move?.status === "placed"
          ? t("mobile.batch.summary.placedOn", {
              where: whereLabel(t, move.spot ? { unit: unitOf(move.spot), ...move.spot } : null),
            })
          : move?.status === "failed"
            ? t("mobile.batch.summary.placeFailed", {
                reason: addErrorText(t, move.error, { offline, locale }) ?? "",
              })
            : null;
  const placed =
    move?.status !== "moving" &&
    (onSpot !== null || (move?.status === "placed" && move.spot !== null));
  useAnnounce(move ? status : null);
  return (
    <View style={styles.place}>
      <View accessible>
        <Text weight="medium">{t("mobile.batch.summary.bottle", { n: item.n, wine })}</Text>
        {status ? (
          <Text tone={move?.status === "failed" && !onSpot ? "danger" : "ink2"} variant="small">
            {status}
          </Text>
        ) : null}
      </View>
      {!placed ? (
        <Button
          accessibilityHint={t("mobile.batch.summary.choosePlaceHint")}
          busy={move?.status === "moving"}
          disabled={move?.status === "moving"}
          kind={open ? "quiet" : "secondary"}
          label={open ? t("mobile.batch.summary.cancel") : t("mobile.batch.summary.choosePlace")}
          onPress={() => {
            // the places as they are now: a spot freed or taken since the add shows as it is
            if (!open) onRefresh();
            setOpen(!open);
          }}
        />
      ) : null}
      {open && !placed ? (
        <PlacePicker
          // lit while it is on its way; it closes once the bottle is placed, and stays for another choice when not
          chosen={chosenFrom(
            picking,
            move?.status === "moving" ? move.spot : null,
            1,
            item.saved?.wine.type ?? null,
          )}
          currentBottleId={bottleId}
          disabled={move?.status === "moving"}
          onPick={(spot) => {
            void flow.placeBottle(item.key, bottleId, spot, readAt).then(onRefresh);
          }}
          units={picking}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.md },
  track: {
    height: 4,
    borderRadius: radii.pill,
    overflow: "hidden",
    backgroundColor: colors.raised,
  },
  bar: {
    flex: 1,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
    transformOrigin: "left",
  },
  row: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  rowText: { flex: 1, gap: space.xxs },
  thumb: { width: 64, height: 64, borderRadius: radii.control, backgroundColor: colors.surface },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  place: {
    gap: space.sm,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
}));
