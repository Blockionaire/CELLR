import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useLocaleChoice } from "../../i18n/provider";
import type { Translate } from "./copy";
import { FrontPicture } from "./floor-plan";
import { frontDrawing, frontLayout, type SpotFill } from "./front-model";
import { isDesigned, kindOf, previewCooler, type PlaceDesign } from "./place-design";
import { zoneWords } from "./templates";

/** The share of the window the preview takes, at most: the controls that change it stay in reach under it. */
export const PREVIEW_SHARE = 0.36;

/**
 * How much smaller a drawing is shown to fit its box: never larger than drawn, every part alike (spots, shelves, the
 * cooler's head and bars), so a cooler of 20 shelves is as whole as one of 4.
 */
export const fitScale = (
  drawing: { width: number; height: number },
  box: { width: number; height: number },
): number => Math.min(1, box.width / drawing.width, box.height / drawing.height);

/**
 * THE NEW PLACE AS IT WILL BE MADE, while it is designed: the same front view as Racks (front-model.ts), every spot
 * empty, drawn again at once for each change (shelves, positions, zones, set temperatures). It draws what will be
 * saved: a wine cooler with its zones and their settings where this server saves designs, otherwise the plain place
 * it will be made as.
 *
 * Its box never changes size: `height` points tall (PREVIEW_SHARE of the window), and the drawing is scaled down to fit
 * it, so a tap on "+" never moves the controls under it. No motion, so Reduce Motion has nothing to take away. For
 * VoiceOver it is one image whose label says what it shows, with each zone and its setting; the zones are also in
 * words in the controls under it, which grow with the text size.
 */
export function PlacePreview({
  design,
  writes,
  name,
  width,
  height,
  t,
}: {
  design: PlaceDesign;
  /** This server saves designs: the cooler is drawn as one. */
  writes: boolean;
  name: string;
  /** The box, in points. */
  width: number;
  height: number;
  t: Translate;
}) {
  const { locale } = useLocaleChoice();
  const cooler = useMemo(() => previewCooler(design, writes), [design, writes]);
  const kind = kindOf(design.type);
  const drawing = useMemo(() => {
    const layout = frontLayout(kind, design.rows, design.cols, width, cooler);
    const spots: SpotFill[] = [];
    for (let row = 1; row <= design.rows; row += 1)
      for (let col = 1; col <= design.cols; col += 1)
        spots.push({ row, col, type: null, lit: null });
    return frontDrawing(kind, layout, spots, cooler);
  }, [kind, design.rows, design.cols, width, cooler]);
  const scale = fitScale(drawing, { width, height });
  const zones = cooler
    ? zoneWords(t, { zones: design.zones.map((z, i) => ({ ...z, number: i + 1 })) }, locale)
    : [];
  const type =
    isDesigned(design.type) && (writes || design.type === "rack_classic")
      ? t(`storageTemplates.${design.type}.name`)
      : t(`storageKinds.${kind}`);
  const label = t("mobile.places.new.preview", {
    name,
    type,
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
