import type { RackUnit } from "@cellr/domain";
import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useLocaleChoice } from "../../i18n/provider";
import type { Translate } from "./copy";
import { FrontPicture } from "./floor-plan";
import { frontDrawing, frontLayout, type CoolerShape, type SpotFill } from "./front-model";
import { fitScale } from "./preview-size";
import { TONES, zoneWords } from "./templates";
import { layoutOf, type FridgeEdit } from "./zones-edit";

/**
 * THE FRIDGE AS IT WILL BE while its zones are changed: the front view of Racks (front-model.ts) in its own colour,
 * door and light, with its bottles where they are, drawn again for each change. A fridge nobody said the type of yet
 * is drawn as it is now, a plain one. The box keeps its height, so a tap on "+" never moves the controls under it.
 * For VoiceOver it is one image that says its size and each zone.
 */
export function ZonesPreview({
  edit,
  unit,
  width,
  height,
  t,
}: {
  edit: FridgeEdit;
  unit: Pick<RackUnit, "label" | "bottles">;
  width: number;
  height: number;
  t: Translate;
}) {
  const { locale } = useLocaleChoice();
  const { typeChosen, design } = edit.draft;
  const cooler = useMemo((): CoolerShape | null => {
    if (!typeChosen) return null;
    const look = layoutOf(edit).appearance;
    return {
      builtIn: design.type === "cooler_undercounter",
      tone: TONES[look.color],
      door: look.door,
      light: look.lighting,
      zones: design.zones,
    };
  }, [edit, typeChosen, design]);
  const drawing = useMemo(() => {
    const layout = frontLayout("fridge", design.rows, design.cols, width, cooler);
    const types = new Map(unit.bottles.map((b) => [`${b.row}:${b.col}`, b.type]));
    const spots: SpotFill[] = [];
    for (let row = 1; row <= design.rows; row += 1)
      for (let col = 1; col <= design.cols; col += 1)
        spots.push({ row, col, type: types.get(`${row}:${col}`) ?? null, lit: null });
    return frontDrawing("fridge", layout, spots, cooler);
  }, [design.rows, design.cols, width, cooler, unit.bottles]);
  const scale = fitScale(drawing, { width, height });
  const zones = cooler
    ? zoneWords(t, { zones: design.zones.map((z, i) => ({ ...z, number: i + 1 })) }, locale)
    : [];
  const label = t("mobile.places.zones.preview", {
    name: unit.label,
    rows: design.rows,
    cols: design.cols,
  });
  return (
    <View style={[styles.box, { height }]}>
      <View
        accessibilityLabel={[label, ...zones].join(". ")}
        accessibilityRole="image"
        accessible
        style={{ width: drawing.width * scale, height: drawing.height * scale }}
      >
        <FrontPicture drawing={drawing} locale={locale} scale={scale} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
