import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useLocaleChoice } from "../../i18n/provider";
import { Text } from "../../ui/text";
import type { Translate } from "./copy";
import { FrontPicture } from "./floor-plan";
import { frontDrawing, frontLayout, type SpotFill } from "./front-model";
import { isDesigned, kindOf, previewCooler, type PlaceDesign } from "./place-design";
import { zoneWords } from "./templates";

/**
 * THE NEW PLACE AS IT WILL BE MADE, while it is designed: the same front view as Racks (front-model.ts), with every
 * spot empty, drawn again at once for each change (shelves, positions, zones, set temperatures), with no motion, so
 * Reduce Motion has nothing to take away. It draws what will be saved: a wine cooler with its zones and their
 * settings where this server saves designs, otherwise the plain place it will be made as.
 *
 * For VoiceOver the picture is one image whose label says what it shows, and the zones are read out under it in
 * words, which grow with the text size.
 */
export function PlacePreview({
  design,
  writes,
  name,
  width,
  t,
}: {
  design: PlaceDesign;
  /** This server saves designs: the cooler is drawn as one. */
  writes: boolean;
  name: string;
  /** How wide the picture may be, in points. */
  width: number;
  t: Translate;
}) {
  const { locale } = useLocaleChoice();
  const cooler = useMemo(() => previewCooler(design, writes), [design, writes]);
  const kind = kindOf(design.type);
  const layout = useMemo(
    () => frontLayout(kind, design.rows, design.cols, width, cooler),
    [kind, design.rows, design.cols, width, cooler],
  );
  const drawing = useMemo(() => {
    const spots: SpotFill[] = [];
    for (let row = 1; row <= design.rows; row += 1)
      for (let col = 1; col <= design.cols; col += 1)
        spots.push({ row, col, type: null, lit: null });
    return frontDrawing(kind, layout, spots, cooler);
  }, [kind, layout, design.rows, design.cols, cooler]);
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
    <View style={styles.preview}>
      <View
        accessibilityLabel={[label, ...zones].join(". ")}
        accessibilityRole="image"
        accessible
        style={[styles.frame, { width: drawing.width, height: drawing.height }]}
      >
        <FrontPicture drawing={drawing} locale={locale} />
      </View>
      {zones.length > 0 ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {zones.map((line) => (
            <Text key={line} tone="ink2" variant="small">
              {line}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { alignItems: "center", gap: 6 },
  frame: { alignSelf: "center" },
});
