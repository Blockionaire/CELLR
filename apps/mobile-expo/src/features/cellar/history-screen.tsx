import { formatVintage, type BottleActionResult, type HistoryItem } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, RefreshControl, SectionList, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { fetchHistory } from "../../api/cellar";
import { historyKey } from "../../api/keys";
import { Button } from "../../ui/button";
import { Loading } from "../../ui/loading";
import { OfflineBanner } from "../../ui/offline-banner";
import { usePageLight } from "../../ui/page-light";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, space, spacing } from "../../ui/tokens";
import { byMonth, dayLabel } from "./history";
import { useCellarContext, useWrite, type CellarContext } from "./hooks";
import { tintOf } from "../../ui/bottle";
import { EmptyState } from "../../ui/empty-state";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { useErrorText } from "./parts";
import { useStarsNumber } from "../../i18n/stars";

/**
 * HISTORY (WP4): `GET /api/v1/cellar/history`, every bottle that left the cellar (opened, given away, removed), by
 * month, newest first, as the web's page (apps/web/src/features/history/history-screen.tsx). An opened bottle leads
 * to its wine. "Put back" asks once more, then restores the bottle (`PATCH /bottles/:id { action: "restore" }`, which
 * answers a bottle already back as it is), and the cellar is fetched again.
 */
export function HistoryScreen() {
  const context = useCellarContext();
  if (!context) return null;
  return <History context={context} key={context.scope} />;
}

function History({ context }: { context: CellarContext }) {
  const { runtime, userId, householdId, writes } = context;
  const styles = useStyles();
  const { colors } = useTheme();
  const locale = useLocale();
  const t = useTranslations("history");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const router = useRouter();

  const history = useQuery({
    queryKey: historyKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchHistory(runtime.api, signal),
    enabled: householdId !== null,
  });
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    try {
      await history.refetch();
    } finally {
      setPulling(false);
    }
  };

  const light = usePageLight("bar");
  // One put-back at a time; the first tap asks, the second (within a few seconds) puts it back.
  const putBack = useWrite<BottleActionResult>();
  const [target, setTarget] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(null), 4000);
    return () => clearTimeout(timer);
  }, [asking]);
  const restore = async (item: HistoryItem) => {
    setAsking(null);
    if (target !== item.bottleId) putBack.reset();
    setTarget(item.bottleId);
    const outcome = await putBack.run(() => writes.restore(item.bottleId));
    if (outcome.status === "done") AccessibilityInfo.announceForAccessibility(t("restored"));
  };

  if (!history.data) {
    return (
      <View style={[styles.screen, light]}>
        <OfflineBanner />
        {history.error ? (
          <View style={styles.centered}>
            <LoadFailed
              error={history.error}
              message={errorMessage(history.error)}
              onRetry={() => void refresh()}
              retrying={pulling}
              title={tCellar("historyFailed")}
            />
          </View>
        ) : (
          <Loading label={tCellar("loadingHistory")} />
        )}
      </View>
    );
  }

  const sections = byMonth(history.data.items, locale).map((group) => ({
    title: group.title,
    data: group.items,
  }));

  return (
    <View style={[styles.screen, light]}>
      <OfflineBanner />
      <SectionList
        contentContainerStyle={styles.content}
        keyExtractor={(item) => item.bottleId}
        ListEmptyComponent={
          <EmptyState
            action={
              <Button
                kind="secondary"
                label={tCellar("historyEmptyAction")}
                onPress={() => router.dismissTo("/cellar")}
              />
            }
            body={t("emptyBody")}
            title={t("emptyTitle")}
          />
        }
        ListHeaderComponent={
          <View style={styles.intro}>
            <Text tone="ink2">{t("subtitle")}</Text>
            {history.error ? (
              <StaleNote message={errorMessage(history.error)} stale={tCellar("stale")} />
            ) : null}
          </View>
        }
        refreshControl={
          <RefreshControl
            onRefresh={() => void refresh()}
            refreshing={pulling}
            tintColor={colors.accentFg}
          />
        }
        renderItem={({ item }) => (
          <Item
            asking={asking === item.bottleId}
            failure={
              target === item.bottleId && putBack.state.status === "failed"
                ? {
                    message: errorMessage(putBack.state.error),
                    uncertain: putBack.state.uncertain,
                  }
                : null
            }
            item={item}
            locale={locale}
            onAsk={() => setAsking(item.bottleId)}
            onOpen={() => router.push(`/wine/${encodeURIComponent(item.vintageId)}`)}
            onPutBack={() => void restore(item)}
            pending={target === item.bottleId && putBack.state.status === "pending"}
          />
        )}
        renderSectionHeader={({ section }) => (
          <View accessibilityRole="header" style={styles.month}>
            <Eyebrow>{section.title}</Eyebrow>
          </View>
        )}
        sections={sections}
        stickySectionHeadersEnabled={false}
      />
    </View>
  );
}

function Item({
  item,
  locale,
  asking,
  pending,
  failure,
  onAsk,
  onPutBack,
  onOpen,
}: {
  item: HistoryItem;
  locale: string;
  asking: boolean;
  pending: boolean;
  failure: { message: string; uncertain: boolean } | null;
  onAsk: () => void;
  onPutBack: () => void;
  onOpen: () => void;
}) {
  const styles = useStyles();
  const t = useTranslations("history");
  const tTypes = useTranslations("wineTypes");
  const tCellar = useTranslations("mobile.cellar");
  const tCommon = useTranslations("common");
  const number = useStarsNumber();
  const status = t(`status.${item.status}`, { day: dayLabel(item.at, locale) });
  const line = `${formatVintage(item.year)} · ${tTypes(item.type)} · ${status}`;
  const rated = item.myScore === null ? null : t("rated", { stars: number.score(item.myScore) });
  const body = (
    <View style={styles.itemText}>
      <Eyebrow>{item.producer}</Eyebrow>
      <Text variant="title" serif>
        {item.wineName}
      </Text>
      <Text tone="ink2" variant="small">
        {line}
      </Text>
      {rated ? (
        <Text tone="ink2" variant="small" weight="medium">
          {rated}
        </Text>
      ) : null}
    </View>
  );
  const label = [item.wineName, item.producer, line, rated].filter(Boolean).join(", ");
  return (
    <View style={styles.item}>
      <View style={styles.itemTop}>
        <View style={[styles.swatch, { backgroundColor: tintOf(item.type) }]} />
        {item.status === "opened" ? (
          <Pressable
            accessibilityLabel={label}
            accessibilityRole="link"
            onPress={onOpen}
            style={({ pressed }) => [styles.fill, pressed ? styles.pressed : null]}
          >
            {body}
          </Pressable>
        ) : (
          <View accessibilityLabel={label} accessible style={styles.fill}>
            {body}
          </View>
        )}
      </View>
      <View style={styles.itemEnd}>
        {asking ? (
          <Button
            needsConnection
            accessibilityHint={t("putBackConfirmLabel", { wine: item.wineName })}
            busy={pending}
            kind="secondary"
            label={t("putBackConfirm")}
            onPress={onPutBack}
          />
        ) : (
          <Button
            needsConnection
            accessibilityHint={t("putBackLabel", { wine: item.wineName })}
            busy={pending}
            kind="quiet"
            label={failure ? tCommon("retry") : t("putBack")}
            onPress={failure ? onPutBack : onAsk}
          />
        )}
      </View>
      {failure ? (
        <Notice
          message={failure.message}
          note={failure.uncertain ? tCellar("putBack.uncertain") : null}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  centered: { flex: 1, justifyContent: "center", padding: spacing.gutter },
  content: { flexGrow: 1, paddingHorizontal: spacing.gutter, paddingBottom: space.xxl },
  intro: { gap: space.md, paddingVertical: space.lg },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
    padding: space.xl,
  },
  center: { textAlign: "center" },
  month: { paddingTop: space.xl, paddingBottom: space.sm },
  item: {
    gap: space.sm,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  itemTop: { flexDirection: "row", gap: space.md, minHeight: MIN_TOUCH },
  swatch: { width: 8, borderRadius: 4 },
  fill: { flex: 1 },
  pressed: { opacity: 0.7 },
  itemText: { gap: space.xxs },
  itemEnd: { alignItems: "flex-end" },
}));
