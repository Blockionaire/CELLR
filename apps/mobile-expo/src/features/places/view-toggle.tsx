import { useState } from "react";
import { Segmented } from "../../ui/choice";
import type { Translate } from "./copy";
import { useScreenReader } from "./hooks";

export type PlaceView = "map" | "list" | "3d";

/**
 * Map, list or 3D. The list is the default while VoiceOver is on (a grid of dots reads one spot at a time); the person
 * can switch any way. The choice lives as long as the screen. 3D is never the default: it is the one to look at, the
 * map and the list are the ones to read.
 */
export function usePlaceView(): [PlaceView, (view: PlaceView) => void] {
  const screenReader = useScreenReader();
  const [chosen, setChosen] = useState<PlaceView | null>(null);
  return [chosen ?? (screenReader ? "list" : "map"), setChosen];
}

/**
 * Map, list or 3D, with the same segmented switch as the cellar's Grid/List (ui/choice.tsx): one kind of view switch
 * in the app, a radio group for VoiceOver.
 */
export function ViewToggle({
  value,
  onChange,
  t,
}: {
  value: PlaceView;
  onChange: (view: PlaceView) => void;
  t: Translate;
}) {
  return (
    <Segmented
      label={t("mobile.places.view.label")}
      onChange={onChange}
      options={[
        { value: "map", label: t("mobile.places.view.map") },
        { value: "list", label: t("mobile.places.view.list") },
        { value: "3d", label: t("cellar.view3d") },
      ]}
      value={value}
    />
  );
}
