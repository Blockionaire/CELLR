import { type AddBottlesResult, type VintageDetail, type WishlistView } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import {
  Stack,
  useLocalSearchParams,
  usePreventRemove,
  useNavigation,
  useRouter,
} from "expo-router";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { useLocale } from "use-intl";
import { wineKey, wishlistKey } from "../../api/keys";
import { refreshAfterChange } from "../../api/query-cache";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { whereLabel } from "../places/copy";
import { spotNow, type Target } from "../places/fill-spot";
import { useRacks, useText } from "../places/hooks";
import { useNewPlace, type NewPlaceForm } from "../places/new-place-form";
import { NewPlaceSheet } from "../places/new-place-sheet";
import { PlacePicker } from "../places/place-picker";
import { LoadFailed, useOffline } from "../places/states";
import { BoughtWish } from "../wishlist/bought";
import { boughtTheWish } from "../wishlist/writes";
import { addErrorText, type Translate } from "./copy";
import { CountPriceDate } from "./count-price-date";
import {
  checkDetails,
  EMPTY_DETAILS,
  parseYear,
  type DetailsProblem,
  type DetailsText,
} from "./details";
import { AddedDone } from "./done";
import { YearField } from "./fields";
import { useAddScope, useMounted, useStore, type AddScope } from "./hooks";
import { createManualAdd, spotTaken, type ManualAddFlow, type Placement } from "./manual";
import { originOfAdd, spotOfAdd, startOf, type AddOrigin, type AddStart } from "./start";
import { useWhichWine, WhichWine } from "./which-wine";

/**
 * ADD A BOTTLE BY HAND (WP5), as the web's "Add a bottle" (apps/web/src/features/cellar/add-bottle-flow.tsx): which
 * wine (the catalogue search, or a new one typed in), how many and what they cost, where they go (the PlacePicker,
 * or not placed yet), then done, with "Add another". The rules are in features/add/manual.ts (one key per add),
 * search.ts (debounced, stale answers cancelled) and details.ts (the checks before sending). Keyed by person and
 * household: another one starts it again, empty.
 *
 * "Bought it" on the wishlist opens it with `wish`: the wish's wine is chosen already and its vintage filled in, and
 * once its bottles are saved the wish comes off the list (features/wishlist/bought.tsx), as on the web.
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
  if (origin.kind === "gone") return <WineGone waiting={scope.me.isPending} />;
  return <AddByHand origin={origin} scope={scope} spot={spotOfAdd(params)} />;
}

/** Opened for a wine that is not held here any more. Which household is active may still be on its way. */
function WineGone({ waiting }: { waiting: boolean }) {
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
}: {
  scope: AddScope;
  origin: AddOrigin;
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
  const which = useWhichWine(scope);
  const [step, setStep] = useState<Step>(start.wine ? "details" : "choose");
  const [details, setDetails] = useState<DetailsText>(start.details);
  /** The save that bought the wish: a later "Add another" is another wine's. */
  const [bought, setBought] = useState<AddBottlesResult | null>(null);
  const [problem, setProblem] = useState<DetailsProblem | null>(null);
  /** A new place made on the way (NewPlaceSheet). Kept here: it outlives a step back, so none is made twice. */
  const [madeId, setMadeId] = useState<string | null>(null);
  const newPlace = useNewPlace(scope, ({ id }) => setMadeId(id), { again: true });
  /** The spot this add is for: chosen already when it comes to where. Another wine, or a new place, is for elsewhere. */
  const [forSpot, setForSpot] = useState(spot);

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
    setForSpot(null);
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
          onChange={(next) => {
            setDetails(next);
            setProblem(null);
          }}
          onChangeWine={() => setStep("choose")}
          onContinue={() => {
            const checked = checkDetails(details);
            if (!checked.ok) return setProblem(checked.problem);
            setStep("where");
          }}
          problem={problem}
          t={t}
          wineLine={`${add.wine.wine.producer} · ${add.wine.wine.name}`}
        />
      ) : null}
      {step === "where" ? (
        <Where
          details={details}
          flow={flow}
          forSpot={madeId === null ? forSpot : null}
          madeId={madeId}
          newPlace={newPlace}
          onBack={() => setStep("details")}
          onSaved={() => {
            const { saved } = flow.get();
            if (wish && bought === null) setBought(saved);
            setStep("done");
          }}
          scope={scope}
          t={t}
        />
      ) : null}
      {step === "done" && wish && bought && add.saved === bought && boughtTheWish(wish, bought) ? (
        <BoughtWish scope={scope} t={t} wish={wish} />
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
    </Screen>
  );
}

// ---- How many, and what they cost ------------------------------------------------------------------------------

function DetailsStep({
  wineLine,
  details,
  onChange,
  onChangeWine,
  onContinue,
  problem,
  currency,
  t,
}: {
  wineLine: string;
  details: DetailsText;
  onChange: (details: DetailsText) => void;
  onChangeWine: () => void;
  onContinue: () => void;
  problem: DetailsProblem | null;
  currency: string;
  t: Translate;
}) {
  const styles = useStyles();
  const set = (patch: Partial<DetailsText>) => onChange({ ...details, ...patch });
  const yearTyped =
    !details.nv && details.year.length === 4 && parseYear(details.year, false) === undefined;
  return (
    <View style={styles.step}>
      <View style={styles.wine}>
        <Text style={styles.wineText} variant="title">
          {wineLine}
        </Text>
        <Button kind="quiet" label={t("addBottle.change")} onPress={onChangeWine} />
      </View>
      <YearField
        error={problem === "year" || yearTyped ? t("addBottle.yearError") : null}
        nv={details.nv}
        onNv={(nv) => set({ nv })}
        onYear={(year) => set({ year })}
        t={t}
        year={details.year}
      />
      <CountPriceDate
        currency={currency}
        details={details}
        onChange={onChange}
        problem={problem}
        t={t}
      />
      <Button label={t("addBottle.continue")} onPress={onContinue} />
    </View>
  );
}

// ---- Where they go, and the save -------------------------------------------------------------------------------

function Where({
  scope,
  flow,
  details,
  newPlace,
  madeId,
  forSpot,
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
  /** The spot this add was opened for: chosen at once when it is still free. */
  forSpot: Target | null;
  onSaved: () => void;
  onBack: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const offline = useOffline();
  const add = useStore(flow);
  const racks = useRacks(scope);
  /** undefined: not chosen yet; null: not placed yet. */
  const [place, setPlace] = useState<Placement | null | undefined>(undefined);
  const [reloaded, setReloaded] = useState(false);
  /** A new place is made in a sheet over this step: the wine and the details stay. */
  const [making, setMaking] = useState(false);
  const [seenMade, setSeenMade] = useState(madeId);
  if (madeId !== seenMade) {
    // Adjusted while rendering, as below: the next tap is a spot in it; what was chosen before was elsewhere.
    setSeenMade(madeId);
    setMaking(false);
    setPlace(undefined);
  }
  const [wanted, setWanted] = useState(forSpot);
  if (wanted && racks.data) {
    // Adjusted while rendering, as above, once the places are there. Taken or gone by now: the person chooses.
    setWanted(null);
    const now = spotNow(racks.data, wanted);
    if (now.kind === "free" && place === undefined)
      setPlace({
        locationId: wanted.unitId,
        slot: { row: wanted.row, col: wanted.col },
        label: now.unit.label,
      });
  }
  const checked = checkDetails(details);
  const quantity = details.quantity;
  const units = racks.data?.units ?? [];
  const unit = place ? (units.find((u) => u.id === place.locationId) ?? null) : null;

  // A spot taken meanwhile (409) is certain: nothing was added. The places are reloaded and the spot let go.
  const taken = add.error !== null && spotTaken(add.error);
  const refetch = racks.refetch;
  const [seenTaken, setSeenTaken] = useState<unknown>(null);
  if (taken && add.error !== seenTaken) {
    // Adjusted while rendering (React's pattern for state that follows a change), once per refusal.
    setSeenTaken(add.error);
    setPlace(undefined);
    setReloaded(true);
  }
  useEffect(() => {
    if (taken) void refetch();
  }, [taken, refetch]);

  async function save() {
    if (!checked.ok || place === undefined) return;
    setReloaded(false);
    const outcome = await flow.save(checked.details, place);
    if (outcome === "saved") onSaved();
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
          onPick: () => setPlace(null),
          label: t("addBottle.notPlaced"),
          selected: place === null,
        }}
        onPick={(spot, label) =>
          setPlace({ locationId: spot.locationId, slot: { row: spot.row, col: spot.col }, label })
        }
        turnTo={madeId ?? forSpot?.unitId ?? null}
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
      {place !== undefined ? (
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
