import type { RackUnit } from "@cellr/domain";
import { Stack, useRouter } from "expo-router";
import { Pressable, RefreshControl, View } from "react-native";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { EmptyState } from "../../ui/empty-state";
import { Icon } from "../../ui/icon";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { usePlacesScope, useRacks, useText, type PlacesScope } from "./hooks";
import { KIND_SYMBOL } from "./kinds";
import { fillShare, wineLine } from "./model";
import { LoadFailed, StaleNote } from "./states";

/**
 * PLACES: the household's fridges, racks and cabinets, each with its kind, its name and how full it is; the bottles
 * that have no place yet; and a new place. From `GET /racks`, pulled down to refresh.
 */
export function PlacesListScreen() {
  const scope = usePlacesScope();
  if (!scope) return null;
  return <PlacesList key={scope.key} scope={scope} />;
}

function PlacesList({ scope }: { scope: PlacesScope }) {
  const t = useText();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const racks = useRacks(scope);
  const newPlace = () => router.push("/places/new");

  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Pressable
            accessibilityLabel={t("racks.newPlace")}
            accessibilityRole="button"
            hitSlop={8}
            onPress={newPlace}
            style={styles.headerButton}
          >
            <Icon name="plus" size={22} weight="medium" />
          </Pressable>
        ),
      }}
    />
  );

  const failure = scope.me.error ?? racks.error;
  if (racks.data === undefined) {
    const loading = failure === null && (scope.me.isPending || racks.isPending);
    return (
      <Screen edges={[]}>
        {header}
        {loading ? (
          <Loading label={t("mobile.places.loading")} />
        ) : (
          <LoadFailed
            error={failure}
            onRetry={() => {
              void scope.me.refetch();
              void racks.refetch();
            }}
            retrying={racks.isFetching || scope.me.isFetching}
            t={t}
          />
        )}
      </Screen>
    );
  }

  const { units, unplaced } = racks.data;
  const refreshing = racks.isRefetching;
  return (
    <Screen
      edges={[]}
      refreshControl={
        <RefreshControl
          onRefresh={() => void racks.refetch()}
          refreshing={refreshing}
          tintColor={colors.accentFg}
        />
      }
    >
      {header}
      {racks.error ? <StaleNote error={racks.error} t={t} /> : null}

      {units.length === 0 ? (
        <EmptyState
          action={<Button icon="plus" label={t("racks.newPlace")} onPress={newPlace} />}
          body={t("racks.emptyBody")}
          title={t("racks.emptyTitle")}
        />
      ) : (
        <View style={styles.places}>
          {units.map((unit) => (
            <PlaceCard
              key={unit.id}
              onPress={() => router.push({ pathname: "/places/[id]", params: { id: unit.id } })}
              t={t}
              unit={unit}
            />
          ))}
        </View>
      )}

      {unplaced.length > 0 ? (
        <Card>
          <Text accessibilityRole="header" variant="title">
            {t("racks.unplacedTitle")}{" "}
            <Text tone="ink2" variant="title">
              · {unplaced.length}
            </Text>
          </Text>
          <Text tone="ink2" variant="small">
            {units.length > 0 ? t("mobile.places.unplacedHint") : t("moveBottle.noPlaces")}
          </Text>
          {units.length > 0
            ? unplaced.map((bottle) => (
                <ListRow
                  accessibilityHint={t("mobile.places.unplacedRowHint")}
                  key={bottle.bottleId}
                  onPress={() =>
                    router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } })
                  }
                  title={wineLine(bottle)}
                />
              ))
            : null}
        </Card>
      ) : null}

      {units.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={newPlace}
          style={({ pressed }) => [styles.add, pressed ? styles.pressed : null]}
        >
          <Icon color="ink2" name="plus" size={18} weight="medium" />
          <Text tone="ink2" weight="medium">
            {t("racks.newPlace")}
          </Text>
        </Pressable>
      ) : null}
    </Screen>
  );
}

/** One place: its kind as an icon, its name, its kind in words (unless the name says it), and how full it is. */
function PlaceCard({ unit, onPress, t }: { unit: RackUnit; onPress: () => void; t: Translate }) {
  const styles = useStyles();
  const kind = t(`storageKinds.${unit.kind}`);
  const meta = t("racks.unitMeta", { used: unit.used, capacity: unit.capacity, free: unit.free });
  const line = unit.label === kind ? meta : `${kind} · ${meta}`;
  return (
    <Pressable
      accessibilityHint={t("mobile.places.openHint")}
      accessibilityLabel={`${unit.label}, ${line}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
    >
      <View style={styles.badge}>
        <Icon name={KIND_SYMBOL[unit.kind]} size={22} />
      </View>
      <View style={styles.cardText}>
        <Text variant="title">{unit.label}</Text>
        <Text tone="ink2" variant="small">
          {line}
        </Text>
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${Math.round(fillShare(unit) * 100)}%` }]} />
        </View>
      </View>
      <Icon color="ink3" name="chevron.right" size={14} weight="semibold" />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  headerButton: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
  },
  places: { gap: space.md },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: MIN_TOUCH + 28,
    padding: space.lg,
    borderRadius: radii.card,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
    borderWidth: scheme === "dark" ? 1 : 0,
    borderColor: colors.hairline,
  },
  pressed: { opacity: 0.75 },
  badge: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.raised,
  },
  cardText: { flex: 1, gap: space.xs },
  bar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.hairline,
    overflow: "hidden",
    marginTop: space.xs,
  },
  barFill: { height: 6, borderRadius: 3, backgroundColor: colors.accentFg },
  add: {
    minHeight: MIN_TOUCH + 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    borderRadius: radii.card,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.ink3,
  },
}));
