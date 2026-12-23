import { SecurityScreen } from "../../../features/security/security-screen";
import { getRuntime } from "../../../runtime";
import { useSession } from "../../../ui/use-session";

/** Sign-in and security (WP1): the sign-in PIN, set, changed or switched off (features/security). */
export default function SecurityRoute() {
  const result = getRuntime();
  const session = useSession(result.ok ? result.runtime.session : null);
  if (!result.ok || !session.userId) return null; // signed out: the guard is about to take this screen away
  return <SecurityScreen runtime={result.runtime} userId={session.userId} />;
}
