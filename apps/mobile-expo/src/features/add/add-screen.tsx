import {
  MAX_BOTTLES_PER_ADD,
  todayLocal,
  type AddBottlesResult,
  type WishlistItem,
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
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { useLocale } from "use-intl";
import { wishlistKey } from "../../api/keys";
import { refreshAfterChange } from "../../api/query-cache";
import { Button } from "../../ui/button";
import { Stepper } from "../../ui/stepper";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { whereLabel } from "../places/copy";
import { useRacks, useText } from "../places/hooks";
import { PlacePicker } from "../places/place-picker";
import { LoadFailed, useOffline } from "../places/states";
import { BoughtWish } from "../wishlist/bought";
import { boughtTheWish, wineOfWish } from "../wishlist/writes";
import { addErrorText, currencySymbol, type Translate } from "./copy";
import {
  checkDetails,
  currencySymbol,
  EMPTY_DETAILS,
  parseYear,
  type DetailsProblem,
  type DetailsText,
} from "./details";
import { AddedDone } from "./done";
import { TextField, YearField } from "./fields";
import { useAddScope, useMounted, useStore, type AddScope } from "./hooks";
import { createManualAdd, spotTaken, type ManualAddFlow, type Placement } from "./manual";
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
 */
export function AddByHandScreen() {
  const scope = useAddScope();
  if (!scope) return null;
  return <AddByHand key={scope.key} scope={scope} />;
}

type Step = "choose" | "new" | "details" | "where" | "done";

/** The wish "Bought it" was tapped on, from the wishlist this person was just looking at; null: a plain add. */
function useBoughtWish(scope: AddScope): WishlistItem | null {
  const client = useQueryClient();
  const { wish } = useLocalSearchParams<{ wish?: string }>();
  // Read once: the wish leaves the list as soon as its bottles are saved.
  const [found] = useState(() =>
    wish && scope.householdId
      ? (client
          .getQueryData<WishlistView>(wishlistKey(scope.userId, scope.householdId))
          ?.items.find((item) => item.id === wish) ?? null)
      : null,
  );
  return found;
}

function AddByHand({ scope }: { scope: AddScope }) {
  const t = useText();
  const wish = useBoughtWish(scope);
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
    if (wish) made.chooseWine({ kind: "existing", wine: wineOfWish(wish) });
    return made;
  });
  const add = useStore(flow);
  const which = useWhichWine(scope);
  const [step, setStep] = useState<Step>(wish ? "details" : "choose");
  const [details, setDetails] = useState<DetailsText>(
    wish && wish.year !== null ? { ...EMPTY_DETAILS, year: String(wish.year) } : EMPTY_DETAILS,
  );
  /** The save that bought the wish: a later "Add another" is another wine's. */
  const [bought, setBought] = useState<AddBottlesResult | null>(null);
  const [problem, setProblem] = useState<DetailsProblem | null>(null);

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
  const locale = useLocale();
  const [more, setMore] = useState(details.date !== "");
  const set = (patch: Partial<DetailsText>) => onChange({ ...details, ...patch });
  const today = todayLocal();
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
      <Stepper
        label={t("addBottle.quantityLabel")}
        max={MAX_BOTTLES_PER_ADD}
        onChange={(quantity) => set({ quantity })}
        value={details.quantity}
      />
      {problem === "quantity" ? (
        <Text tone="danger" variant="small">
          {t("mobile.add.fields.quantityError", { max: MAX_BOTTLES_PER_ADD })}
        </Text>
      ) : null}
      <TextField
        error={problem === "price" ? t("addBottle.priceError") : null}
        hint={t("addBottle.priceHint")}
        inputMode="decimal"
        keyboardType="decimal-pad"
        label={t("addBottle.priceLabel", { symbol: currencySymbol(currency, locale) })}
        onChange={(price) => set({ price })}
        returnKeyType="done"
        value={details.price}
      />
      {more ? (
        <View style={styles.step}>
          <TextField
            autoCorrect={false}
            error={problem === "date" ? t("mobile.add.fields.dateError", { example: today }) : null}
            hint={t("mobile.add.fields.dateHint", { example: today })}
            inputMode="numeric"
            keyboardType="numbers-and-punctuation"
            label={t("addBottle.dateLabel")}
            maxLength={10}
            onChange={(date) => set({ date })}
            placeholder={today}
            returnKeyType="done"
            value={details.date}
          />
          <Button
            kind="quiet"
            label={t("mobile.add.fields.today")}
            onPress={() => set({ date: today })}
          />
        </View>
      ) : (
        <Button kind="quiet" label={t("addBottle.moreDetails")} onPress={() => setMore(true)} />
      )}
      <Button label={t("addBottle.continue")} onPress={onContinue} />
    </View>
  );
}

// ---- Where they go, and the save -------------------------------------------------------------------------------

function Where({
  scope,
  flow,
  details,
  onSaved,
  onBack,
  t,
}: {
  scope: AddScope;
  flow: ManualAddFlow;
  details: DetailsText;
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
          <Loading label={t("mobile.add.where.loading")} />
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
        units={units}
      />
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
