import { useState } from "react";
import { Alert } from "react-native";
import { useTranslations } from "use-intl";
import type { Runtime } from "../../runtime";

/**
 * Sign out: the server session is ended and everything of the person is wiped (auth/sign-out.ts). The guard in the
 * root layout then shows the sign-in screen. When the Keychain item could not be removed, the person is told.
 */
export function useSignOut(runtime: Runtime): {
  signingOut: boolean;
  signOut: () => Promise<void>;
} {
  const t = useTranslations("mobile.shell.signOutIncomplete");
  const [signingOut, setSigningOut] = useState(false);
  const signOut = async () => {
    setSigningOut(true);
    try {
      await runtime.signOut(); // the session is gone after this; this screen goes with it
    } catch {
      // Signed out in memory, but the Keychain item could not be removed (WipeIncompleteError).
      setSigningOut(false);
      Alert.alert(t("title"), t("body"));
    }
  };
  return { signingOut, signOut };
}
