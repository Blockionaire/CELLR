import { PlaceScreen } from "../../../features/places/place-screen";
import { AboveTabBar } from "../../../ui/tab-bar";

/**
 * One place as a flat map of its shelves and spots (WP6). It ends above the tab bar: a dragged bottle scrolls the page
 * at its foot, and what became of a drop is said there.
 */
export default function PlaceRoute() {
  return (
    <AboveTabBar>
      <PlaceScreen />
    </AboveTabBar>
  );
}
