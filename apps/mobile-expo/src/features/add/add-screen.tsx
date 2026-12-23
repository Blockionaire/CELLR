import {
  draftOrigins,
  MAX_BOTTLES_PER_ADD,
  placeLine,
  todayLocal,
  type DraftFields,
} from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, usePreventRemove, useNavigation, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { useLocale } from "use-intl";
import { refreshAfterChange } from "../../api/query-cache";
import { EMPTY_FIELDS, fieldsProblem, newWineOf } from "../../scan/review";
import { Button } from "../../ui/button";
import { Stepper } from "../../ui/stepper";
import { Card } from "../../ui/card";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { whereLabel } from "../places/copy";
import { useRacks, useText } from "../places/hooks";
import { PlacePicker } from "../places/place-picker";
import { LoadFailed, useOffline } from "../places/states";
import { addErrorText, type Translate } from "./copy";
import {
  checkDetails,
  EMPTY_DETAILS,
  parseYear,
  type DetailsProblem,
  type DetailsText,
} from "./details";
import { AddedDone } from "./done";
import { NewWineFields, TextField, YearField } from "./fields";
import { useAddScope, useMounted, useStore, useWineSearch, type AddScope } from "./hooks";
import { createManualAdd, spotTaken, type ManualAddFlow, type Placement } from "./manual";
import { fieldsOfRecord, type SearchHit, type SearchState } from "./search";

/**
 * ADD A BOTTLE BY HAND (WP5), as the web's "Add a bottle" (apps/web/src/features/cellar/add-bottle-flow.tsx): which
 * wine (the catalogue search, or a new one typed in), how many and what they cost, where they go (the PlacePicker,
 * or not placed yet), then done, with "Add another". The rules are in features/add/manual.ts (one key per add),
 * search.ts (debounced, stale answers cancelled) and details.ts (the checks before sending). Keyed by person and
 * household: another one starts it again, empty.
 */
export function AddByHandScreen() {
  const scope = useAddScope();
  if (!scope) return null;
  return <AddByHand key={scope.key} scope={scope} />;
}

type Step = "choose" | "new" | "details" | "where" | "done";

function AddByHand({ scope }: { scope: AddScope }) {
  const t = useText();
  const router = useRouter();
  const navigation = useNavigation();
  const client = useQueryClient();
  const mounted = useMounted();
  const [flow] = useState<ManualAddFlow>(() =>
    createManualAdd({
      api: scope.api,
      newKey: randomUUID,
      current: mounted,
      changed: () => void refreshAfterChange(client, scope.userId),
    }),
  );
  const add = useStore(flow);
  const { search, state: found } = useWineSearch(scope);
  const [step, setStep] = useState<Step>("choose");
  const [fields, setFields] = useState<DraftFields>(EMPTY_FIELDS);
  /** A record of an external source the new wine was started from: named above the fields, and sent along. */
  const [record, setRecord] = useState<{
    recordId: string;
    provider: string;
    start: DraftFields;
  } | null>(null);
  const [details, setDetails] = useState<DetailsText>(EMPTY_DETAILS);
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

  const startNew = (start: DraftFields, from: typeof record) => {
    setFields(start);
    setRecord(from);
    setStep("new");
  };

  const pick = (hit: SearchHit) => {
    if (hit.kind === "wine") {
      flow.chooseWine({ kind: "existing", wine: hit.wine });
      return setStep("details");
    }
    const start = fieldsOfRecord(hit.hit);
    startNew(start.fields, {
      recordId: start.recordId,
      provider: hit.hit.provider?.name ?? "",
      start: start.fields,
    });
  };

  const another = () => {
    if (!flow.again()) return;
    search.setInput("");
    setFields(EMPTY_FIELDS);
    setRecord(null);
    setDetails(EMPTY_DETAILS);
    setProblem(null);
    setStep("choose");
  };

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title }} />
      {step === "choose" ? (
        <Choose
          found={found}
          onInput={(text) => search.setInput(text)}
          onNew={() => startNew({ ...EMPTY_FIELDS, name: found.input.trim() }, null)}
          onPick={pick}
          onRetry={() => search.retry()}
          onScan={() => router.replace("/scan")}
          t={t}
        />
      ) : null}
      {step === "new" ? (
        <NewWine
          fields={fields}
          onBack={() => setStep("choose")}
          onChange={setFields}
          onContinue={(wine) => {
            flow.chooseWine({
              kind: "new",
              wine: record?.recordId ? { ...wine, sourceRecordId: record.recordId } : wine,
            });
            setStep("details");
          }}
          record={record}
          t={t}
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
          onSaved={() => setStep("done")}
          scope={scope}
          t={t}
        />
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

// ---- Which wine ------------------------------------------------------------------------------------------------

function Choose({
  found,
  onInput,
  onPick,
  onNew,
  onRetry,
  onScan,
  t,
}: {
  found: SearchState;
  onInput: (text: string) => void;
  onPick: (hit: SearchHit) => void;
  onNew: () => void;
  onRetry: () => void;
  onScan: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const typed = found.input.trim();
  const sourceOf = (hit: SearchHit) =>
    hit.kind === "record"
      ? t("mobile.add.search.record", { provider: hit.hit.provider?.name ?? "" })
      : hit.hit
        ? t(`wineSearch.source.${hit.hit.source}`)
        : null;
  return (
    <View style={styles.step}>
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        autoFocus
        clearButtonMode="while-editing"
        label={t("addBottle.searchLabel")}
        onChange={onInput}
        placeholder={t("addBottle.searchPlaceholder")}
        returnKeyType="search"
        value={found.input}
      />
      <SearchStatus found={found} onRetry={onRetry} t={t} />
      {found.results.length > 0 ? (
        <View accessibilityLabel={t("wineSearch.resultsTitle")} style={styles.results}>
          {found.results.map((hit) => {
            const wine = hit.kind === "wine" ? hit.wine : hit.hit;
            const type = hit.kind === "wine" ? hit.wine.type : hit.hit.type;
            const detail = [
              sourceOf(hit),
              type ? t(`wineTypes.${type}`) : null,
              placeLine(wine.region, wine.countryCode, locale) || null,
            ]
              .filter(Boolean)
              .join(" · ");
            const bottles = hit.hit?.bottles ?? 0;
            return (
              <ListRow
                key={
                  hit.kind === "wine" ? `w:${hit.wine.id}` : `r:${hit.hit.recordId ?? hit.hit.name}`
                }
                onPress={() => onPick(hit)}
                subtitle={detail}
                title={`${wine.producer} ${wine.name}`}
                {...(bottles > 0 ? { value: t("addBottle.inCellar", { count: bottles }) } : {})}
              />
            );
          })}
        </View>
      ) : null}
      <Button
        icon="plus"
        kind="secondary"
        label={typed ? t("addBottle.newWineFromQuery", { name: typed }) : t("addBottle.newWine")}
        onPress={onNew}
      />
      <Button
        accessibilityHint={t("addBottle.scanBody")}
        icon="camera.viewfinder"
        kind="quiet"
        label={t("addBottle.scanTitle")}
        onPress={onScan}
      />
    </View>
  );
}

function SearchStatus({
  found,
  onRetry,
  t,
}: {
  found: SearchState;
  onRetry: () => void;
  t: Translate;
}) {
  const text =
    found.status === "loading"
      ? t("wineSearch.searching")
      : found.status === "ready"
        ? found.results.length === 0
          ? t("wineSearch.none", { query: found.input.trim() })
          : `${t("wineSearch.count", { count: found.results.length })}${found.local ? ` · ${t("mobile.add.search.local")}` : ""}`
        : found.status === "limited"
          ? t("mobile.add.search.limited")
          : found.status === "offline"
            ? t("mobile.add.search.offline")
            : found.status === "error"
              ? t("mobile.add.search.error")
              : null;
  if (!text) return null;
  const failed = found.status === "offline" || found.status === "error";
  return (
    <View>
      <Text accessibilityLiveRegion="polite" tone={failed ? "danger" : "ink2"} variant="small">
        {text}
      </Text>
      {failed ? <Button kind="quiet" label={t("wineSearch.retry")} onPress={onRetry} /> : null}
    </View>
  );
}

// ---- A new wine ------------------------------------------------------------------------------------------------

function NewWine({
  fields,
  record,
  onChange,
  onContinue,
  onBack,
  t,
}: {
  fields: DraftFields;
  record: { provider: string; start: DraftFields } | null;
  onChange: (fields: DraftFields) => void;
  onContinue: (wine: NonNullable<ReturnType<typeof newWineOf>>) => void;
  onBack: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const [tried, setTried] = useState(false);
  const wine = newWineOf(fields);
  const problem = fieldsProblem(fields);
  return (
    <View style={styles.step}>
      {record ? (
        <Card>
          <Text accessibilityRole="text" variant="small">
            {t("addBottle.recordNotice", { provider: record.provider })}
          </Text>
        </Card>
      ) : null}
      <NewWineFields
        fields={fields}
        onChange={onChange}
        origins={record ? draftOrigins(fields, record.start, "record") : null}
        t={t}
      />
      {tried && problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger" variant="small">
          {problem === "producer"
            ? t("errors.known.producer")
            : problem === "name"
              ? t("errors.known.wineName")
              : problem === "type"
                ? t("addBottle.typeRequired")
                : t("errors.VALIDATION")}
        </Text>
      ) : null}
      <Button
        label={t("addBottle.continue")}
        onPress={() => {
          setTried(true);
          if (wine) onContinue(wine);
        }}
      />
      <Button kind="quiet" label={t("addBottle.back")} onPress={onBack} />
    </View>
  );
}

// ---- How many, and what they cost ------------------------------------------------------------------------------

/** The currency's sign in the person's own format ("€"), or its code. */
function currencySymbol(currency: string, locale: string): string {
  try {
    return (
      new Intl.NumberFormat(locale, { style: "currency", currency })
        .formatToParts(0)
        .find((part) => part.type === "currency")?.value ?? currency
    );
  } catch {
    return currency;
  }
}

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
  results: { gap: space.xxs },
  wine: { flexDirection: "row", alignItems: "center", gap: space.md, flexWrap: "wrap" },
  wineText: { flex: 1 },
  chosen: { gap: space.xs },
}));
