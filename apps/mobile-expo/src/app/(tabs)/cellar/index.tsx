import type { CellarItem } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { fetchCellar, fetchMe } from "../../../api/cellar";
import { cellarKey, meKey } from "../../../api/keys";
import { getRuntime, type Runtime } from "../../../runtime";
import { apiMessage } from "../../../ui/copy";
import { Icon } from "../../../ui/icon";
import { Text } from "../../../ui/text";
import { makeStyles, useTheme } from "../../../ui/theme";
import { MIN_TOUCH, space, spacing } from "../../../ui/tokens";
import { useSession } from "../../../ui/use-session";

/**
 * The active household's cellar, as the proof built it (WP4 replaces it): `GET /api/v1/me`, then
 * `GET /api/v1/cellar`, both with the bearer token. Bottles are added from the scanner (the Scan tab). Only
 * reachable while signed in (the root layout's guard). Signing out is in Profile.
 */
export default function CellarScreen() {
  const result = getRuntime();
  const session = useSession(result.ok ? result.runtime.session : null);
  if (!result.ok || !session.userId) return null; // the guard is about to take this screen away
  return <Cellar runtime={result.runtime} userId={session.userId} />;
}

function Cellar({ runtime, userId }: { runtime: Runtime; userId: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const t = useTranslations("mobile.cellar");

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

  const failure = me.error ?? cellar.error;
  const loading = me.isPending || (householdId !== null && cellar.isPending);
  const refreshing = (me.isRefetching || cellar.isRefetching) && !loading;
  const refresh = () => {
    void me.refetch();
    if (householdId !== null) void cellar.refetch();
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text numberOfLines={2} variant="display">
            {household?.name ?? "Cellar"}
          </Text>
          {cellar.data ? (
            <Text tone="ink2" variant="small">
              {cellar.data.bottleCount} {cellar.data.bottleCount === 1 ? "bottle" : "bottles"}
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityLabel={t("history")}
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.push("/history")}
          style={styles.headerButton}
        >
          <Icon name="clock.arrow.circlepath" size={22} />
        </Pressable>
      </View>

      {loading && !failure ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.accentFg} />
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
              <Text tone="danger" variant="small">
                {apiMessage(failure)}
              </Text>
            ) : undefined
          }
          refreshControl={
            <RefreshControl
              onRefresh={refresh}
              refreshing={refreshing}
              tintColor={colors.accentFg}
            />
          }
          renderItem={({ item }) => (
            <Row item={item} onPress={() => router.push(`/wine/${item.vintageId}`)} />
          )}
        />
      )}
    </SafeAreaView>
  );
}

function Empty({ message, failed }: { message: string; failed: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      <Text tone={failed ? "danger" : "ink2"} variant="small">
        {message}
      </Text>
      <Text tone="ink2" variant="small">
        Pull down to try again.
      </Text>
    </View>
  );
}

function Row({ item, onPress }: { item: CellarItem; onPress: () => void }) {
  const styles = useStyles();
  const where = [item.region, item.places.join(", ")].filter(Boolean).join(" · ");
  const name = `${item.wineName}${item.year ? ` ${item.year}` : ""}`;
  return (
    <Pressable
      accessibilityLabel={[name, item.producer, where, `${item.count} in the cellar`]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.rowText}>
        <Text numberOfLines={1}>{name}</Text>
        <Text numberOfLines={1} tone="ink2" variant="small">
          {item.producer}
        </Text>
        {where ? (
          <Text numberOfLines={1} tone="ink2" variant="small">
            {where}
          </Text>
        ) : null}
      </View>
      <Text tone="accent" variant="title" weight="semibold">
        ×{item.count}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: space.lg,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.lg,
    paddingBottom: space.md,
  },
  headerText: { flex: 1, gap: space.xxs },
  headerButton: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
  },
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { flexGrow: 1, paddingHorizontal: spacing.gutter, paddingBottom: space.xl },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    padding: space.xl,
  },
  row: {
    minHeight: MIN_TOUCH + 16,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  rowPressed: { opacity: 0.7 },
  rowText: { flex: 1, gap: space.xxs },
}));
