import { useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { getRuntime } from "../../runtime";
import { useSession } from "../../ui/use-session";
import { listWish } from "./list-wish";

/**
 * Opens the import after onboarding, for someone who said there is a list to bring over (list-wish.ts). Over the tabs,
 * so that Back leads to Home. The offer of a PIN waits by itself: it comes up over the tabs only.
 */
export function BringList() {
  const result = getRuntime();
  const { userId } = useSession(result.ok ? result.runtime.session : null);
  const router = useRouter();
  const onTabs = useSegments()[0] === "(tabs)";
  useEffect(() => {
    if (userId && onTabs && listWish.take(userId)) router.push("/import");
  }, [userId, onTabs, router]);
  return null;
}
