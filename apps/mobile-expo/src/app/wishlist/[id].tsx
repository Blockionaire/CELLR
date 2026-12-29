import { useLocalSearchParams } from "expo-router";
import { WishScreen } from "../../features/wishlist/wish-screen";
import { LoadingAs } from "../../ui/skeleton";

/** One wish as a full wine card, over the tabs: features/wishlist/wish-screen.tsx. */
export default function WishRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (typeof id !== "string" || id === "") return null;
  return (
    <LoadingAs shape="wine">
      <WishScreen wishId={id} />
    </LoadingAs>
  );
}
