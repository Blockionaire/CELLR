import { useRouter } from "expo-router";
import { getRuntime, type Runtime } from "../../runtime";
import { Screen } from "../../ui/screen";
import { useSession } from "../../ui/use-session";
import { useText } from "../places/hooks";
import { ConsentPanel } from "./consent-panel";
import { useWineConsent } from "./hooks";

/**
 * LABEL READING (WP3), from Profile: where the person's consent to send label photos to the AI stands, the whole
 * text, and the choice: Allow or Not now while it is not current, Withdraw while it is. Keyed by the person: another
 * sign-in starts it again, and nothing chosen here is sent for anyone else.
 */
export function ConsentScreen() {
  const result = getRuntime();
  const runtime = result.ok ? result.runtime : null;
  const session = useSession(runtime ? runtime.session : null);
  const userId = session.status === "signedIn" ? session.userId : null;
  if (!runtime || !userId) return null; // the root layout's guard is about to take this screen away
  return <Consent key={userId} runtime={runtime} userId={userId} />;
}

function Consent({ runtime, userId }: { runtime: Runtime; userId: string }) {
  const t = useText();
  const router = useRouter();
  const control = useWineConsent(runtime, userId, t);
  return (
    <Screen edges={["bottom"]}>
      <ConsentPanel control={control} mode="settings" onDecline={() => router.back()} t={t} />
    </Screen>
  );
}
