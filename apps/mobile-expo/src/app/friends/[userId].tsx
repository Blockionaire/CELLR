import { useLocalSearchParams } from "expo-router";
import { FriendScreen } from "../../features/friends/friend-screen";

/** One friend, over the tabs: features/friends/friend-screen.tsx. */
export default function FriendRoute() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  if (typeof userId !== "string" || userId === "") return null;
  return <FriendScreen friendId={userId} />;
}
