import { useLocalSearchParams } from "expo-router";
import { WineScreen } from "../../features/cellar/wine-screen";

/**
 * One wine (WP4), over the tabs: features/cellar/wine-screen.tsx. `merged`: how many bottles a merge just moved here;
 * `corrected`: a bottle's vintage was just corrected to this one. `open` (a bottle): the Open sheet comes up for it, as a
 * place's 3D view asks (read by the page itself, features/cellar/wine-screen.tsx).
 */
export default function WineRoute() {
  const { vintageId, merged, corrected } = useLocalSearchParams<{
    vintageId: string;
    merged?: string;
    corrected?: string;
  }>();
  if (typeof vintageId !== "string" || vintageId === "") return null;
  const moved = typeof merged === "string" && /^\d{1,6}$/.test(merged) ? Number(merged) : null;
  return <WineScreen corrected={corrected === "1"} merged={moved} vintageId={vintageId} />;
}
