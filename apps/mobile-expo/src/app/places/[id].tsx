import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PlaceScreen } from "../../features/places/place-screen";
import { AboveTabBar } from "../../ui/tab-bar";
import { TabBarSpace } from "../../ui/tab-bar-space";

/**
 * One place as a flat map of its shelves and spots (WP6). It ends above the home indicator: a dragged bottle scrolls the
 * page at its foot, and what became of a drop is said there.
 */
export default function PlaceRoute() {
  return (
    <TabBarSpace.Provider value={useSafeAreaInsets().bottom}>
      <AboveTabBar>
        <PlaceScreen />
      </AboveTabBar>
    </TabBarSpace.Provider>
  );
}
