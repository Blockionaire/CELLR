import { useLocalSearchParams } from "expo-router";
import { WhereScreen } from "../../features/cellar/where-screen";

/** Where a wine lies, over the tabs: features/cellar/where-screen.tsx. `bottle`: one of its bottles, lit alone. */
export default function WhereRoute() {
  const { vintageId, bottle } = useLocalSearchParams<{ vintageId: string; bottle?: string }>();
  if (typeof vintageId !== "string" || vintageId === "") return null;
  return (
    <WhereScreen
      bottleId={typeof bottle === "string" && bottle !== "" ? bottle : null}
      vintageId={vintageId}
    />
  );
}
