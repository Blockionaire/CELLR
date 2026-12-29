import {
  checkListOf,
  inCellarOf,
  type AddBottlesResult,
  type DraftFields,
  type VintageDetail,
  type WineSummary,
  type WishlistView,
} from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import {
  Stack,
  useLocalSearchParams,
  usePreventRemove,
  useNavigation,
  useRouter,
} from "expo-router";
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Alert, View, type TextInputInstance } from "react-native";
import { useLocale } from "use-intl";
import { wineKey, wishlistKey } from "../../api/keys";
import { refreshAfterChange } from "../../api/query-cache";
import { nearlyOwn } from "../../scan/review";
import type { WineChoice } from "../../scan/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { ContributionNote } from "../account/contribution-note";
import { chosenFrom, spotGone } from "../places/chosen";
import { whereLabel } from "../places/copy";
import type { Target } from "../places/fill-spot";
import { useRacks, useText } from "../places/hooks";
import { useNewPlace, type NewPlaceForm } from "../places/new-place-form";
import { NewPlaceSheet } from "../places/new-place-sheet";
import { PlacePicker } from "../places/place-picker";
import { LoadFailed, useOffline } from "../places/states";
import { WishesAfterAdd } from "../wishlist/wishes-after-add";
import { boughtTheWish } from "../wishlist/writes";
import { CheckList } from "./check-list";
import { addErrorText, type Translate } from "./copy";
import { CountPriceDate } from "./count-price-date";
import {
  checkDetails,
  EMPTY_DETAILS,
  parseYear,
  typedYear,
  type DetailsProblem,
  type DetailsText,
} from "./details";
import { AddedDone } from "./done";
import { YearCheck, yearErrorText, YearField } from "./fields";
import {
  useAddScope,
  useMounted,
  useOwnCellar,
  useStore,
  type AddScope,
  type OwnCellar,
} from "./hooks";
import { createManualAdd, spotTaken, type ManualAddFlow } from "./manual";
import { nameOfAdd, originOfAdd, spotOfAdd, startOf, type AddOrigin, type AddStart } from "./start";
import { choose, LET_GO, lookUp, startWhere, type WhereChoice } from "./where";
import { NearWines } from "./near-wines";
import { useWhichWine, WhichWine } from "./which-wine";

/**
 * ADD A BOTTLE BY HAND (WP5), as the web's "Add a bottle" (apps/web/src/features/cellar/add-bottle-flow.tsx): which
 * wine (the catalogue search, or a new one typed in), how many and what they cost, where they go (the PlacePicker,
 * or not placed yet), then done, with "Add another". The rules are in features/add/manual.ts (one key per add),
 * search.ts (debounced, stale answers cancelled) and details.ts (the checks before sending). Keyed by person and
 * household: another one starts it again, empty.
 *
 * "Bought it" on the wishlist opens it with `wish`: the wish's wine is chosen already and its vintage filled in, and
 * once its bottles are saved it is asked whether the wish comes off the list or stays. The same is asked of any wine
 * that turns out to be on the wishlist (features/wishlist/wishes-after-add.tsx).
 *
 * "Add more" on a wine's page opens it with `vintage`: that wine and vintage are filled in the same way
 * (features/add/start.ts), and when the bottles are saved "Done" goes back to the wine's page.
 */
export function AddByHandScreen() {
  const scope = useAddScope();
  if (!scope) return null;
  return <Opening key={scope.key} scope={scope} />;
}

type Step = "choose" | "new" | "details" | "where" | "done";

/** What it was opened from, out of the answers of this person and household only. */
function Opening({ scope }: { scope: AddScope }) {
  const client = useQueryClient();
  const params = useLocalSearchParams<{
    wish?: string;
    vintage?: string;
    place?: string;
    row?: string;
    col?: string;
    name?: string;
  }>();
  // Read once: a wish leaves the list, and a wine's page is fetched again, as soon as its bottles are saved.
  const [origin] = useState<AddOrigin>(() => {
    const household = scope.householdId;
    return originOfAdd(params, {
      wish: (id) =>
        household
          ? client
              .getQueryData<WishlistView>(wishlistKey(scope.userId, household))
              ?.items.find((item) => item.id === id)
          : undefined,
      vintage: (id) =>
        household
          ? client.getQueryData<VintageDetail>(wineKey(scope.userId, household, id))
          : undefined,
    });
  });
  /** The wine it was opened for is gone, and the person chooses one after all. */
  const [anyway, setAnyway] = useState(false);
  if (origin.kind === "gone" && !anyway)
    return <WineGone onAnyway={() => setAnyway(true)} waiting={scope.me.isPending} />;
  return (
    <AddByHand
      origin={origin.kind === "gone" ? { kind: "plain" } : origin}
      scope={scope}
      search={nameOfAdd(params)}
      spot={spotOfAdd(params)}
    />
  );
}

/** Opened for a wine that is not held here any more. Which household is active may still be on its way. */
function WineGone({ waiting, onAnyway }: { waiting: boolean; onAnyway: () => void }) {
  const t = useText();
  const router = useRouter();
  return (
    <Screen edges={["bottom"]}>
      {waiting ? (
        <Loading label={t("common.loading")} />
      ) : (
        <Card>
          <Text variant="title">{t("mobile.add.wineGone.title")}</Text>
          <Text tone="ink2">{t("mobile.add.wineGone.body")}</Text>
          <Button
            accessibilityHint={t("mobile.add.byHandHint")}
            label={t("mobile.add.wineGone.choose")}
            onPress={onAnyway}
          />
          <Button kind="secondary" label={t("common.back")} onPress={() => router.back()} />
        </Card>
      )}
    </Screen>
  );
}

function AddByHand({
  scope,
  origin,
  spot,
  search,
}: {
  scope: AddScope;
  origin: AddOrigin;
  /** What to look for as it opens: what was searched for, and not found, where it was opened. */
  search: string;
  /** The empty spot of a place it was opened for. */
  spot: Target | null;
}) {
  const t = useText();
  const wish = origin.kind === "wish" ? origin.wish : null;
  const [start] = useState<AddStart>(() => startOf(origin));
  const router = useRouter();
  const navigation = useNavigation();
  const client = useQueryClient();
  const mounted = useMounted();
  const [flow] = useState<ManualAddFlow>(() => {
    const made = createManualAdd({
      api: scope.api,
      newKey: randomUUID,
      current: mounted,
      changed: () => void refreshAfterChange(client, scope.userId),
    });
    if (start.wine) made.chooseWine({ kind: "existing", wine: start.wine });
    return made;
  });
  const add = useStore(flow);
  const which = useWhichWine(scope, search);
  const own = useOwnCellar(scope);
  const [step, setStep] = useState<Step>(start.wine ? "details" : "choose");
  const [details, setDetails] = useState<DetailsText>(start.details);
  /** The save that bought the wish: a later "Add another" is another wine's. */
  const [bought, setBought] = useState<AddBottlesResult | null>(null);
  const [problem, setProblem] = useState<DetailsProblem | null>(null);
  /** A new place made on the way (NewPlaceSheet). Kept here: it outlives a step back, so none is made twice. */
  const [madeId, setMadeId] = useState<string | null>(null);
  /** Where they go. Kept here too: a step back and forward again keeps what was chosen. */
  const [where, setWhere] = useState(() => startWhere(spot));
  const made = ({ id }: { id: string }) => {
    setMadeId(id);
    setWhere(LET_GO); // the next tap is a spot in it; what was chosen before was elsewhere
  };
  const newPlace = useNewPlace(scope, made, { again: true });

  // Leaving while a save may have gone through: asked first, so nobody adds the bottles twice without knowing.
  const risky = add.uncertain && add.saved === null;
  usePreventRemove(risky, ({ data }) => {
    Alert.alert(t("mobile.add.leave.uncertainTitle"), t("mobile.add.leave.uncertainBody"), [
      { text: t("mobile.add.leave.stay"), style: "cancel" },
      {
        text: t("mobile.add.leave.leave"),
        style: "destructive",
        onPress: () => navigation.dispatch(data.action),
      },
    ]);
  });

  const title =
    step === "choose"
      ? t("addBottle.chooseTitle")
      : step === "new"
        ? t("addBottle.newTitle")
        : step === "details"
          ? t("addBottle.detailsTitle")
          : step === "where"
            ? t("addBottle.whereLabel")
            : t("addBottle.savedTitle");

  const another = () => {
    if (!flow.again()) return;
    which.clear();
    setDetails(EMPTY_DETAILS);
    setProblem(null);
    setMadeId(null);
    setWhere(LET_GO);
    setStep("choose");
  };

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title }} />
      {step === "choose" || step === "new" ? (
        <WhichWine
          onScan={() => router.replace("/scan")}
          onStep={setStep}
          onWine={(wine) => {
            flow.chooseWine(wine);
            setStep("details");
          }}
          step={step}
          t={t}
          which={which}
        />
      ) : null}
      {step === "details" && add.wine ? (
        <DetailsStep
          currency={scope.household?.currency ?? "EUR"}
          details={details}
          fields={add.wine.kind === "new" ? which.fields : null}
          onChange={(next) => {
            setDetails(next);
            setProblem(null);
          }}
          onChangeField={() => setStep("new")}
          onPick={(wine) => flow.chooseWine({ kind: "existing", wine })}
          onChangeWine={() => setStep("choose")}
          own={own}
          onContinue={() => {
            const checked = checkDetails(details);
            if (!checked.ok) return setProblem(checked.problem);
            setStep("where");
          }}
          problem={problem}
          t={t}
          wine={add.wine.wine}
        />
      ) : null}
      {step === "where" ? (
        <Where
          details={details}
          flow={flow}
          choice={where}
          madeId={madeId}
          newPlace={newPlace}
          onBack={() => setStep("details")}
          onChoice={setWhere}
          onSaved={() => {
            const { saved } = flow.get();
            if (wish && bought === null) setBought(saved);
            setStep("done");
          }}
          scope={scope}
          t={t}
        />
      ) : null}
      {step === "done" && add.saved ? (
        <AddedDone
          anotherLabel={t("addBottle.addAnother")}
          onAnother={another}
          onCellar={() => router.dismissTo("/cellar")}
          {...(origin.kind === "wine" ? { onClose: () => router.back() } : {})}
          saved={add.saved}
          t={t}
        />
      ) : null}
      {/* under the buttons: it comes once the list is read, and may not move what a finger is on its way to */}
      {step === "done" && add.saved ? (
        <WishesAfterAdd
          asked={
            wish && bought && add.saved === bought && boughtTheWish(wish, bought) ? wish : null
          }
          saved={[add.saved]}
          scope={scope}
          t={t}
        />
      ) : null}
    </Screen>
  );
}

// ---- How many, and what they cost ------------------------------------------------------------------------------

function DetailsStep({
  wine,
  fields,
  own,
  details,
  onChange,
  onChangeField,
  onChangeWine,
  onPick,
  onContinue,
  problem,
  currency,
  t,
}: {
  wine: WineChoice["wine"];
  /** The new wine as it was typed; null for a wine that exists. */
  fields: DraftFields | null;
  own: OwnCellar;
  details: DetailsText;
  onChange: (details: DetailsText) => void;
  /** Back to the new wine's fields, with what was typed. */
  onChangeField: () => void;
  onChangeWine: () => void;
  /** It is this wine of theirs after all, not a new one. */
  onPick: (wine: WineSummary) => void;
  onContinue: () => void;
  problem: DetailsProblem | null;
  currency: string;
  t: Translate;
}) {
  const styles = useStyles();
  const set = (patch: Partial<DetailsText>) => onChange({ ...details, ...patch });
  const yearInput = useRef<TextInputInstance>(null);
  const year = parseYear(details.year, details.nv);
  const near = useMemo(
    () => (fields ? nearlyOwn(fields, own.wines, NONE) : []),
    [fields, own.wines],
  );
  // the checks are done here and now, on the phone: there is nothing to wait for, and nothing to skip
  const lines = checkListOf({
    fields,
    label: null,
    year: typedYear(details.year, details.nv),
    inCellar: inCellarOf({ ...wine, ...("id" in wine ? { id: wine.id } : {}) }, own, near.length),
  });
  return (
    <View style={styles.step}>
      <View style={styles.wine}>
        <Text style={styles.wineText} variant="title">
          {`${wine.producer} · ${wine.name}`}
        </Text>
        <Button kind="quiet" label={t("addBottle.change")} onPress={onChangeWine} />
      </View>
      <YearField
        error={
          yearErrorText(details.year, details.nv, t) ??
          (problem === "year" ? t("addBottle.yearError") : null)
        }
        inputRef={yearInput}
        nv={details.nv}
        onNv={(nv) => set({ nv })}
        onYear={(year) => set({ year })}
        t={t}
        tag={<YearCheck t={t} year={year ?? null} />}
        year={details.year}
      />
      <CountPriceDate
        currency={currency}
        details={details}
        onChange={onChange}
        problem={problem}
        t={t}
      />
      <NearWines
        body={t("mobile.add.nearTyped")}
        beside={{ years: own.years, year: typedYear(details.year, details.nv) }}
        near={near}
        onPick={onPick}
        t={t}
      />
      <CheckList
        fields={fields}
        lines={lines}
        onGo={(field) => (field === "year" ? yearInput.current?.focus() : onChangeField())}
        t={t}
      />
      <Button label={t("addBottle.continue")} onPress={onContinue} />
    </View>
  );
}

const NONE: readonly WineSummary[] = [];

// ---- Where they go, and the save -------------------------------------------------------------------------------

function Where({
  scope,
  flow,
  details,
  newPlace,
  madeId,
  choice,
  onChoice,
  onSaved,
  onBack,
  t,
}: {
  scope: AddScope;
  flow: ManualAddFlow;
  details: DetailsText;
  newPlace: NewPlaceForm;
  /** The place that was just made from here: the picker turns to it. */
  madeId: string | null;
  /** What was chosen so far (where.ts); the spot this add was opened for is chosen once it was looked up. */
  choice: WhereChoice;
  onChoice: Dispatch<SetStateAction<WhereChoice>>;
  onSaved: () => void;
  onBack: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const offline = useOffline();
  const add = useStore(flow);
  const racks = useRacks(scope);
  const { place } = choice;
  const [reloaded, setReloaded] = useState(false);
  /** A new place is made in a sheet over this step: the wine and the details stay. */
  const [making, setMaking] = useState(false);
  const [seenMade, setSeenMade] = useState(madeId);
  if (madeId !== seenMade) {
    // Adjusted while rendering (React's pattern for state that follows a change).
    setSeenMade(madeId);
    setMaking(false);
  }
  /** The place the picker opens on: what was chosen, a place just made, or the one with the empty spot. */
  const [opened] = useState(() => ({
    madeId,
    at: place?.locationId ?? madeId ?? choice.wanted?.unitId ?? null,
  }));
  const view = racks.data;
  useEffect(() => {
    if (view) onChoice((now) => lookUp(now, view));
  }, [view, onChoice]);
  const checked = checkDetails(details);
  const quantity = details.quantity;
  const units = racks.data?.units ?? [];
  const unit = place ? (units.find((u) => u.id === place.locationId) ?? null) : null;
  const spot = place?.slot ? { locationId: place.locationId, ...place.slot } : null;
  // The places as read now have something else there: the spot is let go, and that is said. Not once a save may have
  // gone through: then it is this very bottle that lies there, and the same add is sent again.
  const settled = add.busy || add.uncertain || add.saved !== null;
  const gone = view !== undefined && !settled && spotGone(units, spot);
  const [lost, setLost] = useState(false);
  if (gone && !lost) setLost(true);
  useEffect(() => {
    if (gone) onChoice(LET_GO);
  }, [gone, onChoice]);

  const refetch = racks.refetch;

  async function save() {
    if (!checked.ok || place === undefined) return;
    setReloaded(false);
    const outcome = await flow.save(checked.details, place);
    if (outcome === "saved") return onSaved();
    const { error } = flow.get();
    if (error === null || !spotTaken(error)) return;
    // A spot taken meanwhile (409) is certain: nothing was added. The places are reloaded and the spot let go.
    onChoice(LET_GO);
    setReloaded(true);
    void refetch();
  }

  return (
    <View style={styles.step}>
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
        disabled={add.busy}
        notPlaced={{
          onPick: () => onChoice(choose(null)),
          label: t("addBottle.notPlaced"),
          selected: place === null,
        }}
        chosen={chosenFrom(units, spot, quantity, add.wine?.wine.type ?? null)}
        onPick={(spot, label) =>
          onChoice(
            choose({ locationId: spot.locationId, slot: { row: spot.row, col: spot.col }, label }),
          )
        }
        turnTo={madeId === opened.madeId ? opened.at : madeId}
        units={units}
      />
      {racks.data !== undefined ? (
        <Button
          needsConnection
          disabled={add.busy}
          icon="plus"
          kind={units.length === 0 ? "secondary" : "quiet"}
          label={t("racks.newPlace")}
          onPress={() => setMaking(true)}
        />
      ) : null}
      <NewPlaceSheet form={newPlace} onClose={() => setMaking(false)} open={making} />
      {lost && place === undefined && !(add.error && reloaded) ? (
        <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
          {t("mobile.add.where.reloaded")}
        </Text>
      ) : null}
      {place !== undefined && !gone ? (
        <View style={styles.chosen}>
          <Text accessibilityLiveRegion="polite" weight="medium">
            {t("mobile.add.where.chosen", {
              where: place
                ? whereLabel(t, { unit: place.label, row: place.slot!.row, col: place.slot!.col })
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
          {place === null ? (
            <Text tone="ink2" variant="small">
              {t("addBottle.notPlacedHint")}
            </Text>
          ) : null}
        </View>
      ) : null}
      {add.error && !add.busy ? (
        <View accessible style={styles.chosen}>
          <Text accessibilityLiveRegion="assertive" tone="danger">
            {addErrorText(t, add.error, { offline, locale })}
          </Text>
          {add.uncertain ? (
            <Text tone="ink2" variant="small">
              {t("mobile.add.saveRetryNote")}
            </Text>
          ) : null}
          {reloaded ? (
            <Text tone="ink2" variant="small">
              {t("mobile.add.where.reloaded")}
            </Text>
          ) : null}
        </View>
      ) : null}
      <ContributionNote by="hand" scope={scope} />
      <Button
        needsConnection
        busy={add.busy}
        disabled={place === undefined || !checked.ok}
        label={t("addBottle.submit", { count: quantity })}
        onPress={() => void save()}
      />
      {!add.busy ? <Button kind="quiet" label={t("addBottle.back")} onPress={onBack} /> : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  step: { gap: space.lg },
  wine: { flexDirection: "row", alignItems: "center", gap: space.md, flexWrap: "wrap" },
  wineText: { flex: 1 },
  chosen: { gap: space.xs },
}));
