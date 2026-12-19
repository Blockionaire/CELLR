import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { queryClient } from "../api/query-cache";
import { getRuntime } from "../runtime";
import { colors } from "../ui/theme";
import { useSession } from "../ui/use-session";

/**
 * The root: one stack with guarded screens (Expo Router's protected routes). Signed in, only the cellar and the
 * scanner exist; otherwise only the sign-in screen does, which also shows the restoring state and a configuration
 * problem. Signing out takes the scanner away with everything on it.
 */
export default function RootLayout() {
  const result = getRuntime();
  const session = result.ok ? result.runtime.session : null;
  const { status } = useSession(session);

  useEffect(() => {
    void session?.restore();
  }, [session]);

  const signedIn = status === "signedIn";
  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="index" />
          <Stack.Screen name="scan" options={{ presentation: "modal" }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
    </QueryClientProvider>
  );
}
