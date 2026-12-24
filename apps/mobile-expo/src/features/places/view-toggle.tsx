import { useState } from "react";
import { Segmented } from "../../ui/choice";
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

/**
 * Map or list, with the same segmented switch as the cellar's Grid/List (ui/choice.tsx): one kind of view switch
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
      ]}
      value={value}
    />
  );
}
