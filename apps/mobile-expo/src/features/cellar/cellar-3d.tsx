import type { RackView } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState, type ReactElement, type ReactNode } from "react";
import { ScrollView, View, type RefreshControlProps } from "react-native";
import { Button } from "../../ui/button";
import { Chip } from "../../ui/chip";
import { EmptyState } from "../../ui/empty-state";
import { Loading } from "../../ui/loading";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import { usePlacesScope, useRacks, useText, type PlacesScope } from "../places/hooks";
import { Rack3D } from "../places/rack3d/lazy-3d";
import type { Pictures } from "../places/rack3d/rack-3d-view";
import { LoadFailed } from "../places/states";

/** How many bottles of one vintage the places hold, placed or not: the card's "In your cellar". */
export function bottlesOfVintage(view: RackView, vintageId: string): number {
  let n = view.unplaced.filter((b) => b.vintageId === vintageId).length;
  for (const unit of view.units) n += unit.bottles.filter((b) => b.vintageId === vintageId).length;
  return n;
}

/**
 * THE CELLAR IN 3D, the fourth way to see the cellar, as on the website: the places as chips (the rack, the shelving,
 * the wall rack, the wine fridge), how full the chosen one is with a way to add a bottle, the place itself in 3D
 * (places/rack3d), and a way to put a bottle in it. Read from the same places as the Places tab.
 */
export function Cellar3DPage(props: {
  viewSwitch: ReactNode;
  header: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
  onFailed: () => void;
  /** Where the label photos come from, and the token they are fetched with. */
  pictures: Pictures;
}) {
  const scope = usePlacesScope();
  if (!scope) return null;
  return <Page {...props} key={scope.key} scope={scope} />;
}

function Page({
  scope,
  viewSwitch,
  header,
  refreshControl,
  onFailed,
  pictures,
}: {
  scope: PlacesScope;
  viewSwitch: ReactNode;
  header: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
  onFailed: () => void;
  pictures: Pictures;
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const racks = useRacks(scope);
  const [chosen, setChosen] = useState<string | null>(null);
  // a finger on the 3D view holds the page still
  const [touching, setTouching] = useState(false);
  const view = racks.data;
  const units = view?.units ?? [];
  const unit = units.find((u) => u.id === chosen) ?? units[0] ?? null;

  let body: ReactNode;
  if (!view)
    body = racks.error ? (
      <LoadFailed
        error={racks.error}
        onRetry={() => void racks.refetch()}
        retrying={racks.isFetching}
        t={t}
      />
    ) : (
      <Loading label={t("cellar3d.loading")} />
    );
  else if (!unit)
    body = (
      <EmptyState
        action={
          <Button label={t("mobile.places.new.title")} onPress={() => router.push("/places/new")} />
        }
        body={t("mobile.places.rack3d.noPlaces")}
        illustration={false}
        title={t("cellar3d.emptyTitle")}
      />
    );
  else
    body = (
      <>
        <ScrollView
          accessibilityLabel={t("mobile.places.rack3d.places")}
          contentContainerStyle={styles.chips}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipStrip}
        >
          {units.map((u) => (
            <Chip
              key={u.id}
              label={u.label}
              onPress={() => setChosen(u.id)}
              role="radio"
              selected={u.id === unit.id}
            />
          ))}
        </ScrollView>
        <View style={styles.line}>
          <Text style={styles.fill} tone="ink2" variant="small">
            {t(`storageKinds.${unit.kind}`)} ·{" "}
            {t("racks.unitMeta", { used: unit.used, capacity: unit.capacity, free: unit.free })}
          </Text>
          <Button
            icon="plus"
            kind="secondary"
            label={t("racks.addBottle")}
            onPress={() => router.push("/add")}
          />
        </View>
        <Rack3D
          key={unit.id}
          loading={t("cellar3d.loading")}
          ofVintage={(vintageId) => bottlesOfVintage(view, vintageId)}
          onDetails={(bottle) =>
            router.push({ pathname: "/wine/[vintageId]", params: { vintageId: bottle.vintageId } })
          }
          onFailed={onFailed}
          pictures={pictures}
          onMove={(bottle) =>
            router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } })
          }
          onTouching={setTouching}
          t={t}
          unit={unit}
        />
        {unit.free > 0 ? (
          <View style={styles.place}>
            <Button
              kind="quiet"
              label={t("placement.placeHere")}
              onPress={() => router.push({ pathname: "/places/[id]", params: { id: unit.id } })}
            />
          </View>
        ) : null}
      </>
    );

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      refreshControl={refreshControl}
      scrollEnabled={!touching}
    >
      {header}
      <View style={styles.body}>
        {viewSwitch}
        {body}
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles(() => ({
  page: { paddingBottom: space.xl },
  // the header has the screen's gutter of its own
  body: { paddingHorizontal: spacing.gutter, paddingTop: space.sm, gap: space.md },
  chipStrip: { flexGrow: 0, marginHorizontal: -spacing.gutter },
  chips: { gap: space.sm, paddingHorizontal: spacing.gutter },
  line: { flexDirection: "row", alignItems: "center", gap: space.md },
  fill: { flex: 1 },
  place: { alignItems: "flex-start" },
}));
