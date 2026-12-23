import { useLocalSearchParams } from "expo-router";
import { WineScreen } from "../../features/cellar/wine-screen";

/** One wine (WP4), over the tabs: features/cellar/wine-screen.tsx. `merged`: how many bottles a merge just moved here. */
export default function WineRoute() {
  const { vintageId, merged } = useLocalSearchParams<{ vintageId: string; merged?: string }>();
  if (typeof vintageId !== "string" || vintageId === "") return null;
  const moved = typeof merged === "string" && /^\d{1,6}$/.test(merged) ? Number(merged) : null;
  return <WineScreen merged={moved} vintageId={vintageId} />;
}
