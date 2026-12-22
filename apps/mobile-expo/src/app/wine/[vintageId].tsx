import { useLocalSearchParams } from "expo-router";
import { WineScreen } from "../../features/cellar/wine-screen";

/** One wine (WP4), over the tabs: features/cellar/wine-screen.tsx. */
export default function WineRoute() {
  const { vintageId } = useLocalSearchParams<{ vintageId: string }>();
  if (typeof vintageId !== "string" || vintageId === "") return null;
  return <WineScreen vintageId={vintageId} />;
}
