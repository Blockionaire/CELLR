import type { CellarItem } from "@cellr/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { cellarKey, fetchCellar, fetchMe, meKey } from "../api/cellar";
import { dropOtherHouseholds } from "../api/query-cache";
import { getRuntime, type Runtime } from "../runtime";
import { apiMessage } from "../ui/copy";
import { colors, shared } from "../ui/theme";
import { useRefreshAfterScan } from "../ui/use-refresh-after-scan";
import { useSession } from "../ui/use-session";

/**
 * The active household's cellar: `GET /api/v1/me`, then `GET /api/v1/cellar`, both with the bearer token. Bottles
 * are added from the scanner (scan.tsx). Only reachable while signed in (the layout's guard).
 */
export default function CellarScreen() {
  const result = getRuntime();
  const session = useSession(result.ok ? result.runtime.session : null);
  if (!result.ok || !session.userId) return null; // the guard is about to take this screen away
  return <Cellar runtime={result.runtime} userId={session.userId} />;
}

function Cellar({ runtime, userId }: { runtime: Runtime; userId: string }) {
  const [signingOut, setSigningOut] = useState(false);
  const router = useRouter();
  useRefreshAfterScan(runtime.scans, userId);

  const me = useQuery({
    queryKey: meKey(userId),
    queryFn: ({ signal }) => fetchMe(runtime.api, signal),
  });
  const householdId = me.data?.activeHouseholdId ?? null;
  const household = me.data?.households.find((h) => h.id === householdId) ?? null;
  const cellar = useQuery({
    queryKey: cellarKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchCellar(runtime.api, signal),
    enabled: householdId !== null,
  });

  // The active household can change elsewhere (the web app). What was cached for the previous one goes before the
  // new one is shown (contract §3.7).
  const queryClient = useQueryClient();
  useEffect(() => {
    if (householdId !== null) dropOtherHouseholds(queryClient, userId, householdId);
  }, [queryClient, userId, householdId]);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await runtime.signOut(); // the session is gone after this; the guard shows the sign-in screen
    } catch {
      // Signed out in memory, but the Keychain item could not be removed (WipeIncompleteError).
      Alert.alert(
        "Sign-out is not complete",
        "CELLR could not remove the session from this iPhone. Delete the app to be sure it is gone.",
      );
    }
  };

  const failure = me.error ?? cellar.error;
  const loading = me.isPending || (householdId !== null && cellar.isPending);
  const refreshing = (me.isRefetching || cellar.isRefetching) && !loading;
  const refresh = () => {
    void me.refetch();
    if (householdId !== null) void cellar.refetch();
  };

  return (
    <SafeAreaView style={shared.screen}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={shared.title}>
            {household?.name ?? "Cellar"}
          </Text>
          {cellar.data ? (
            <Text style={shared.muted}>
              {cellar.data.bottleCount} {cellar.data.bottleCount === 1 ? "bottle" : "bottles"}
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: signingOut || householdId === null }}
          disabled={signingOut || householdId === null}
          hitSlop={12}
          onPress={() => router.push("/scan")}
        >
          <Text style={shared.link}>Scan</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: signingOut, disabled: signingOut }}
          disabled={signingOut}
          hitSlop={12}
          onPress={() => void signOut()}
        >
          <Text style={shared.link}>{signingOut ? "Signing out…" : "Sign out"}</Text>
        </Pressable>
      </View>

      {loading && !failure ? (
        <View style={shared.centered}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : (
        <FlatList
          contentContainerStyle={styles.list}
          data={cellar.data?.items ?? []}
          keyExtractor={(item) => item.vintageId}
          ListEmptyComponent={
            <Empty
              message={
                failure
                  ? apiMessage(failure)
                  : householdId === null
                    ? "You have no active household yet. Create or join one in the CELLR web app first."
                    : "This cellar is empty."
              }
              failed={Boolean(failure)}
            />
          }
          ListHeaderComponent={
            failure && cellar.data ? (
              <Text style={shared.error}>{apiMessage(failure)}</Text>
            ) : undefined
          }
          refreshControl={
            <RefreshControl onRefresh={refresh} refreshing={refreshing} tintColor={colors.accent} />
          }
          renderItem={({ item }) => <Row item={item} />}
        />
      )}
    </SafeAreaView>
  );
}

function Empty({ message, failed }: { message: string; failed: boolean }) {
  return (
    <View style={styles.empty}>
      <Text style={failed ? shared.error : shared.muted}>{message}</Text>
      <Text style={shared.muted}>Pull down to try again.</Text>
    </View>
  );
}

function Row({ item }: { item: CellarItem }) {
  const where = [item.region, item.places.join(", ")].filter(Boolean).join(" · ");
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={shared.body}>
          {item.wineName}
          {item.year ? ` ${item.year}` : ""}
        </Text>
        <Text numberOfLines={1} style={shared.muted}>
          {item.producer}
        </Text>
        {where ? (
          <Text numberOfLines={1} style={shared.muted}>
            {where}
          </Text>
        ) : null}
      </View>
      <Text accessibilityLabel={`${item.count} in the cellar`} style={styles.count}>
        ×{item.count}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerText: { flex: 1 },
  list: { flexGrow: 1, paddingHorizontal: 20, paddingVertical: 8 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowText: { flex: 1, gap: 2 },
  count: { color: colors.accent, fontSize: 18, fontWeight: "600" },
});
