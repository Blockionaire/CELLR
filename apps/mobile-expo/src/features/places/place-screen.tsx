import type { RackUnit } from "@cellr/domain";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Alert, RefreshControl, View } from "react-native";
import { useStage } from "../../ui/bottle";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { usePlacesScope, useRacks, useText, type PlacesScope } from "./hooks";
import { wineLine, type Cell } from "./model";
import { SpotList } from "./spot-list";
import { FlatBottle, SpotMap, useSpotLook } from "./spot-map";
import { LoadFailed, StaleNote } from "./states";
import { usePlaceView, ViewToggle } from "./view-toggle";

/**
 * ONE PLACE: its shelves and spots as a flat map (or a list), which wine sits where. A taken spot is tapped for what
 * to do with that bottle: move it, or see the wine. Renaming and deleting the place are one screen further.
 */
export function PlaceScreen() {
  const scope = usePlacesScope();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!scope || typeof id !== "string") return null;
  return <Place id={id} key={scope.key} scope={scope} />;
}

function Place({ scope, id }: { scope: PlacesScope; id: string }) {
  const t = useText();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const racks = useRacks(scope);
  const [view, setView] = usePlaceView();
  const unit = racks.data?.units.find((u) => u.id === id) ?? null;

  if (racks.data === undefined)
    return (
      <Screen edges={[]}>
        {racks.error ? (
          <LoadFailed
            error={racks.error}
            onRetry={() => void racks.refetch()}
            retrying={racks.isFetching}
            t={t}
          />
        ) : (
          <Loading label={t("mobile.places.loading")} />
        )}
      </Screen>
    );

  if (!unit)
    return (
      <Screen edges={[]}>
        <Card>
          <Text variant="title">{t("mobile.places.place.goneTitle")}</Text>
          <Text tone="ink2">{t("mobile.places.place.goneBody")}</Text>
          <Button kind="secondary" label={t("mobile.places.backToPlaces")} onPress={router.back} />
        </Card>
      </Screen>
    );

  const bottleActions = (cell: Cell) => {
    const bottle = cell.bottle;
    if (!bottle) return;
    Alert.alert(
      wineLine(bottle),
      t("placement.where.spot", { unit: unit.label, row: cell.row, col: cell.col }),
      [
        {
          text: t("racks.peekMove"),
          onPress: () =>
            router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } }),
        },
        {
          text: t("racks.peekDetails"),
          onPress: () =>
            router.push({ pathname: "/wine/[vintageId]", params: { vintageId: bottle.vintageId } }),
        },
        { text: t("common.cancel"), style: "cancel" },
      ],
    );
  };

  return (
    <Screen
      edges={[]}
      refreshControl={
        <RefreshControl
          onRefresh={() => void racks.refetch()}
          refreshing={racks.isRefetching}
          tintColor={colors.accentFg}
        />
      }
    >
      <Stack.Screen options={{ title: unit.label }} />
      {racks.error ? <StaleNote error={racks.error} t={t} /> : null}
      <Summary t={t} unit={unit} />
      <ViewToggle onChange={setView} t={t} value={view} />
      {unit.used === 0 ? (
        <Text tone="ink2" variant="small">
          {t("mobile.places.place.empty")}
        </Text>
      ) : (
        <Text tone="ink2" variant="small">
          {t("mobile.places.place.tapHint")}
        </Text>
      )}
      {view === "map" ? (
        <View style={styles.map}>
          <SpotMap
            canTap={(cell) => cell.bottle !== null}
            hint={t("mobile.places.list.takenHint")}
            onTap={bottleActions}
            t={t}
            unit={unit}
          />
          <Legend t={t} />
        </View>
      ) : (
        <SpotList onTaken={bottleActions} t={t} unit={unit} />
      )}
      <Button
        kind="secondary"
        label={t("racks.manageTitle")}
        onPress={() => router.push({ pathname: "/places/edit", params: { id: unit.id } })}
      />
    </Screen>
  );
}

function Summary({ unit, t }: { unit: RackUnit; t: Translate }) {
  const kind = t(`storageKinds.${unit.kind}`);
  return (
    <View accessible>
      <Text tone="ink2">
        {unit.label === kind ? "" : `${kind} · `}
        {t("racks.unitMeta", { used: unit.used, capacity: unit.capacity, free: unit.free })}
      </Text>
      <Text tone="ink3" variant="small">
        {t("mobile.places.place.size", { rows: unit.rows, cols: unit.cols })}
      </Text>
    </View>
  );
}

/**
 * What the spots mean, for the eye (VoiceOver reads each spot's own label): drawn small with the map's own look, a
 * free spot's dashed outline and a taken one's stage with its bottle, so that the legend says what the map shows.
 */
function Legend({ t }: { t: Translate }) {
  const styles = useStyles();
  const look = useSpotLook();
  const stage = useStage("red");
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.legend}
    >
      <View style={styles.legendItem}>
        <View style={[look.swatch, look.idle]} />
        <Text tone="ink2" variant="caption">
          {t("placement.legend.free")}
        </Text>
      </View>
      <View style={styles.legendItem}>
        <View style={[look.swatch, look.taken, { backgroundColor: stage }]}>
          <FlatBottle height={16} type="red" />
        </View>
        <Text tone="ink2" variant="caption">
          {t("placement.legend.taken")}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  map: { gap: space.md },
  legend: { flexDirection: "row", gap: space.lg },
  legendItem: { flexDirection: "row", alignItems: "center", gap: space.xs },
}));
