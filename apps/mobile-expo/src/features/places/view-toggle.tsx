import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { useScreenReader } from "./hooks";

export type PlaceView = "map" | "list";

/**
 * Map or list. The list is the default while VoiceOver is on (a grid of dots reads one spot at a time); the person
 * can switch either way. The choice lives as long as the screen.
 */
export function usePlaceView(): [PlaceView, (view: PlaceView) => void] {
  const screenReader = useScreenReader();
  const [chosen, setChosen] = useState<PlaceView | null>(null);
  return [chosen ?? (screenReader ? "list" : "map"), setChosen];
}

/** Two buttons side by side, as iOS's segmented control: the selected one filled. */
export function ViewToggle({
  value,
  onChange,
  t,
}: {
  value: PlaceView;
  onChange: (view: PlaceView) => void;
  t: Translate;
}) {
  const styles = useStyles();
  return (
    <View accessibilityLabel={t("mobile.places.view.label")} style={styles.group}>
      {(["map", "list"] as const).map((view) => {
        const selected = value === view;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            key={view}
            onPress={() => onChange(view)}
            style={[styles.option, selected ? styles.selected : null]}
          >
            <Text tone={selected ? "onAccent" : "accent"} weight="medium">
              {t(`mobile.places.view.${view}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  group: {
    flexDirection: "row",
    alignSelf: "flex-start",
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.accentFg,
    overflow: "hidden",
  },
  option: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH * 2,
    paddingHorizontal: space.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  selected: { backgroundColor: colors.accent },
}));
