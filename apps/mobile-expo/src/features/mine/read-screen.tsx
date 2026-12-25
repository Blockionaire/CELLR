import type { UseQueryResult } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Loading } from "../../ui/loading";
import { OfflineBanner } from "../../ui/offline-banner";
import { Screen } from "../../ui/screen";
import type { SkeletonShape } from "../../ui/skeleton";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { makeStyles, useTheme } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import type { WriteState } from "../../api/write-runner";
import type { AccountScope } from "../account/hooks";
import { errorText, type Translate } from "../places/copy";

/**
 * A SCREEN OVER ONE ANSWER, with the states every area has: "You're offline" on top (the screen lies over the tabs,
 * which have their own), loading, failed with nothing to show, an older answer that could not be refreshed, and the
 * answer itself; pulled down to refresh.
 */
export function ReadScreen<T>({
  scope,
  read,
  loading,
  shape = "figures",
  failed,
  onRefresh,
  pinned,
  t,
  children,
}: {
  scope: AccountScope;
  read: UseQueryResult<T>;
  /** "Opening your wishlist…" */
  loading: string;
  /** What the page will look like, while it loads (ui/skeleton.tsx). */
  shape?: SkeletonShape;
  /** "Your wishlist couldn't be loaded" */
  failed: string;
  /** What else to fetch again with the answer itself. */
  onRefresh?: () => Promise<unknown>;
  /** Stays under the scrolling content: the outcome of what was just done. */
  pinned?: ReactNode;
  t: Translate;
  children: (data: T) => ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    try {
      if (scope.householdId === null) await scope.me.refetch();
      else await Promise.all([read.refetch(), onRefresh?.()]);
    } finally {
      setPulling(false);
    }
  };
  const failure = read.error ?? (scope.householdId === null ? scope.me.error : null);

  return (
    <View style={styles.screen}>
      <OfflineBanner />
      {read.data === undefined ? (
        <Screen edges={[]}>
          {failure ? (
            <LoadFailed
              error={failure}
              message={errorText(t, failure)}
              onRetry={() => void refresh()}
              retrying={pulling || read.isFetching}
              title={failed}
            />
          ) : (
            <Loading label={loading} shape={shape} />
          )}
        </Screen>
      ) : (
        <Screen
          edges={[]}
          refreshControl={
            <RefreshControl
              onRefresh={() => void refresh()}
              refreshing={pulling}
              tintColor={colors.accentFg}
            />
          }
        >
          {read.error ? (
            <StaleNote message={errorText(t, read.error)} stale={t("mobile.mine.stale")} />
          ) : null}
          {children(read.data)}
        </Screen>
      )}
      {pinned ? (
        <SafeAreaView edges={["bottom"]} style={styles.pinned}>
          {pinned}
        </SafeAreaView>
      ) : null}
    </View>
  );
}

/** A write that failed, with what trying again does when it may have gone through; nothing in any other state. */
export function WriteFailed<R>({
  state,
  onRetry,
  note,
  t,
}: {
  state: WriteState<R>;
  onRetry?: () => void;
  /** What trying again does, when this write knows better than "the same once more"; null: nothing to say. */
  note?: string | null;
  t: Translate;
}) {
  if (state.status !== "failed") return null;
  return (
    <Notice
      action={onRetry ? { label: t("offline.retry"), onPress: onRetry } : undefined}
      message={errorText(t, state.error)}
      note={note !== undefined ? note : state.uncertain ? t("mobile.mine.sameAgain") : null}
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  pinned: {
    paddingHorizontal: spacing.gutter,
    paddingTop: space.md,
    paddingBottom: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    backgroundColor: colors.canvas,
  },
}));
