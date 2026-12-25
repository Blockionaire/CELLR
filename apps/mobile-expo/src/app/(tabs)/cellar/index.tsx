import { CellarScreen } from "../../../features/cellar/cellar-screen";
import { LoadingAs } from "../../../ui/skeleton";

/** The Cellar tab (WP4): the list, its search and filters (features/cellar/cellar-screen.tsx). */
export default function CellarRoute() {
  return (
    <LoadingAs shape="wines">
      <CellarScreen />
    </LoadingAs>
  );
}
