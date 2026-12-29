import type { RackUnit } from "@cellr/domain";
import { useMemo } from "react";
import { Pressable, View } from "react-native";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { spotKey } from "./arrivals";
import { orderIn, type Chosen } from "./chosen";
import { chosenLabel, spotLabel, type Translate } from "./copy";
import { WINE_TINT } from "./kinds";
import { freeButtons, runs, shelfSummaries, wineLine, type Cell } from "./model";
import { ChosenBadge, FlatBottle } from "./spot-map";

export interface SpotListProps {
  unit: RackUnit;
  t: Translate;
  /** A taken spot was tapped (the place's own screen: what to do with that bottle). Without it, taken is read only. */
  onTaken?: (cell: Cell) => void;
  /** A free spot was tapped (the picker: put the bottle there; the place's own screen: choose one for it). Without it, free spots are read as a short list. */
  onFree?: ((cell: Cell) => void) | undefined;
  currentBottleId?: string | null;
  /** What tapping a free spot does, for VoiceOver. */
  freeHint?: string;
  /** Many free spots on a shelf are one button per run ("Spots 1–4"), which stands for the first of them. */
  byRun?: boolean;
  disabled?: boolean;
  /** The spots chosen for what is being placed, as on the map (spot-map.tsx). Not with `byRun`. */
  chosen?: Chosen | null | undefined;
}

/**
 * ONE PLACE AS A LIST, shelf by shelf: the alternative to the map that reads well with VoiceOver and at the largest
 * text sizes. Each shelf says how many of its spots are free; each bottle is one row ("Spot 5: Producer · Wine
 * 2019"); free spots are one line of runs ("Free: 1–4, 6–8"), or, where a free spot is what is being chosen, one
 * button each. With `byRun` a shelf with many has one button per run: for "a bottle here", not for "exactly there".
 * A chosen spot's button has the bottle in it, a thick edge, and the map's check mark or number.
 */
export function SpotList({
  unit,
  t,
  onTaken,
  onFree,
  currentBottleId = null,
  freeHint,
  byRun = false,
  disabled = false,
  chosen,
}: SpotListProps) {
  const styles = useStyles();
  const order = orderIn(chosen, unit.id);
  const shelves = useMemo(() => shelfSummaries(unit), [unit]);
  return (
    <View style={styles.list}>
      {shelves.map((shelf) => (
        <View key={shelf.row} style={styles.shelf}>
          <Text accessibilityRole="header" weight="semibold">
            {t("mobile.places.list.shelf", { row: shelf.row })}{" "}
            <Text tone="ink2" variant="small">
              {t("rack.free", { count: shelf.free.length })}
            </Text>
          </Text>
          {shelf.taken.map((cell) => {
            const bottle = cell.bottle!;
            const current = bottle.bottleId === currentBottleId;
            const content = (
              <>
                <View style={[styles.dot, { backgroundColor: WINE_TINT[bottle.type] }]} />
                <View style={styles.rowText}>
                  <Text tone="ink2" variant="small">
                    {t("mobile.places.list.spot", { col: cell.col })}
                    {current ? ` · ${t("placement.legend.current")}` : ""}
                  </Text>
                  <Text>{wineLine(bottle)}</Text>
                </View>
              </>
            );
            return onTaken ? (
              <Pressable
                accessibilityHint={t("mobile.places.list.takenHint")}
                accessibilityLabel={spotLabel(t, cell, currentBottleId)}
                accessibilityRole="button"
                accessibilityState={{ disabled }}
                disabled={disabled}
                key={cell.col}
                onPress={() => onTaken(cell)}
                style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
              >
                {content}
              </Pressable>
            ) : (
              <View
                accessibilityLabel={spotLabel(t, cell, currentBottleId)}
                accessible
                key={cell.col}
                style={styles.row}
              >
                {content}
              </View>
            );
          })}
          {onFree ? (
            <View style={styles.freeButtons}>
              {freeButtons(shelf.free, byRun).map(({ from: col, to }) => {
                const cell: Cell = { row: shelf.row, col, bottle: null };
                const run = to > col ? { row: shelf.row, from: col, to } : null;
                const nth = run ? 0 : (order.get(spotKey(shelf.row, col)) ?? 0);
                const isChosen = nth > 0;
                return (
                  <Pressable
                    accessibilityHint={
                      run ? t("mobile.places.list.runHint", run) : isChosen ? undefined : freeHint
                    }
                    accessibilityLabel={
                      run
                        ? t("mobile.places.list.runLabel", run)
                        : isChosen
                          ? chosenLabel(t, cell, nth, order.size)
                          : spotLabel(t, cell)
                    }
                    accessibilityRole="button"
                    accessibilityState={
                      chosen === undefined ? { disabled } : { disabled, selected: isChosen }
                    }
                    // as on the map: iOS says "selected" by itself, and nothing for a spot that is not
                    accessibilityValue={
                      chosen !== undefined && !isChosen
                        ? { text: t("mobile.places.picker.notSelected") }
                        : undefined
                    }
                    disabled={disabled}
                    key={col}
                    onPress={() => onFree(cell)}
                    style={({ pressed }) => [
                      styles.freeButton,
                      isChosen ? styles.chosenButton : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    {isChosen ? (
                      <>
                        <ChosenBadge nth={nth} of={order.size} />
                        <FlatBottle height={26} type={chosen?.type ?? null} />
                      </>
                    ) : null}
                    <Text tone="accent" weight={isChosen ? "semibold" : "medium"}>
                      {run
                        ? t("mobile.places.list.run", run)
                        : t("mobile.places.list.spot", { col })}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text tone="ink2" variant="small">
              {shelf.free.length === 0
                ? t("mobile.places.list.noneFree")
                : t("mobile.places.list.free", { spots: runs(shelf.free) })}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.lg },
  shelf: { gap: space.sm },
  row: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.xs,
  },
  rowText: { flex: 1 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  pressed: { backgroundColor: colors.raised },
  freeButtons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  freeButton: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH * 2,
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.accentFg,
    flexDirection: "row",
    gap: space.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  chosenButton: {
    borderWidth: 3,
    backgroundColor: colors.raised,
    boxShadow: `0 0 8px 1px ${colors.accentFg}`,
  },
}));
