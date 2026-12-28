import type { FriendEntry } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, RefreshControl, View } from "react-native";
import { useLocale } from "use-intl";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import { Loading } from "../../ui/loading";
import { OfflineBanner } from "../../ui/offline-banner";
import { Screen } from "../../ui/screen";
import { Section } from "../../ui/section";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useAccountScope, useText } from "../account/hooks";
import { errorText } from "../places/copy";
import { BlockedCard } from "./blocked-card";
import { AFTER_REMOVAL, refreshFriends, removeAndEvict } from "./cache";
import { nameOf, sinceLine } from "./copy";
import { FindCard } from "./find-card";
import {
  useBlocks,
  useFriends,
  useFriendWrite,
  useRecommendations,
  useRespond,
  useSharing,
  type FriendScope,
} from "./hooks";
import { MeCard } from "./me-card";
import { PersonRow } from "./parts";
import { RecommendationsCard } from "./recommendations-card";
import { SafetyButton, SafetySheet, type SafetyAbout } from "./safety-sheet";
import { SharingCard } from "./sharing-card";

/**
 * FRIENDS, as the web's page (apps/web/src/features/friends/friends-screen.tsx) and in its order: who I am to them
 * (account name and code), what they recommended, finding someone, requests to answer, my friends, requests I sent,
 * what I share, and whom I block. Over the tabs, from Home and from Profile. In builds with the friends area only (switch.ts).
 */
export function FriendsScreen() {
  const scope = useAccountScope();
  if (!scope) return null;
  return <Friends key={scope.userId} scope={scope} />;
}

function Friends({ scope }: { scope: FriendScope }) {
  const t = useText();
  const styles = useStyles();
  const { colors } = useTheme();
  const friends = useFriends(scope);
  const recommendations = useRecommendations(scope);
  const sharing = useSharing(scope);
  const blocks = useBlocks(scope);
  const [safety, setSafety] = useState<SafetyAbout | null>(null);
  const refresh = () => {
    void friends.refetch();
    void recommendations.refetch();
    void sharing.refetch();
    void blocks.refetch();
  };
  const view = friends.data;
  // The first refresh that failed over an answer that is still on screen.
  // The list of blocked people says it itself, with a way to try again (blocked-card.tsx).
  const stale = [friends, recommendations, sharing].find((q) => q.data && q.error)?.error ?? null;

  return (
    <View style={styles.screen}>
      <OfflineBanner />
      <Screen
        edges={[]}
        refreshControl={
          <RefreshControl
            onRefresh={refresh}
            refreshing={friends.isRefetching}
            tintColor={colors.accentFg}
          />
        }
      >
        {view === undefined ? (
          friends.error ? (
            <LoadFailed
              error={friends.error}
              message={errorText(t, friends.error)}
              onRetry={refresh}
              retrying={friends.isFetching}
              title={t("mobile.friends.loadFailed")}
            />
          ) : (
            <Loading label={t("mobile.friends.loading")} shape="list" />
          )
        ) : !view.ready ? (
          <EmptyState body={t("friends.notReadyBody")} title={t("friends.notReadyTitle")} />
        ) : (
          <>
            <Text tone="ink2">{t("friends.subtitle")}</Text>
            {stale ? (
              <StaleNote message={errorText(t, stale)} stale={t("mobile.friends.stale")} />
            ) : null}
            <MeCard me={view.me} scope={scope} />
            {recommendations.data ? (
              <RecommendationsCard onSafety={setSafety} scope={scope} view={recommendations.data} />
            ) : recommendations.error ? (
              <Notice
                action={{
                  label: t("common.retry"),
                  onPress: () => void recommendations.refetch(),
                  busy: recommendations.isFetching,
                }}
                message={t("mobile.friends.recommendationsFailed")}
              />
            ) : null}
            <FindCard
              blocked={blocks.data?.people ?? []}
              onSafety={setSafety}
              scope={scope}
              view={view}
              viewAt={friends.dataUpdatedAt}
            />
            <IncomingCard onSafety={setSafety} requests={view.incoming} scope={scope} />
            <FriendsCard friends={view.friends} />
            <OutgoingCard onSafety={setSafety} requests={view.outgoing} scope={scope} />
            <SharingCard friends={view.friends} scope={scope} sharing={sharing} />
            <BlockedCard blocks={blocks} scope={scope} />
          </>
        )}
      </Screen>
      <SafetySheet about={safety} onClose={() => setSafety(null)} scope={scope} />
    </View>
  );
}

/** People who want to be friends: accept (and what that shows them), decline, or report or block. */
function IncomingCard({
  scope,
  requests,
  onSafety,
}: {
  scope: FriendScope;
  requests: FriendEntry[];
  onSafety: (about: SafetyAbout) => void;
}) {
  const t = useText();
  const styles = useStyles();
  const { write, said, respond } = useRespond(scope);
  const failed = write.state.status === "failed" ? write.state : null;
  const outcome = (
    <>
      {said ? <Notice message={said} tone="ok" /> : null}
      {failed ? (
        <Notice
          message={errorText(t, failed.error)}
          note={failed.uncertain ? t("mobile.friends.safeAgain") : null}
        />
      ) : null}
    </>
  );
  // The last request answered takes the card away; what came of it stays.
  if (requests.length === 0) return outcome;
  return (
    <Section title={t("friends.incomingTitle", { count: requests.length })} variant="card">
      <View style={styles.list}>
        {outcome}
        {requests.map((r) => {
          const mine = (answer: string) =>
            write.busy && write.target === `${r.friendshipId}:${answer}`;
          return (
            <PersonRow detail={t("friends.wantsToBeFriends")} key={r.friendshipId} person={r} t={t}>
              <Button
                needsConnection
                accessibilityHint={nameOf(t, r)}
                busy={mine("accept")}
                disabled={write.busy && !mine("accept")}
                label={t("friends.accept")}
                onPress={() => void respond(r, true)}
              />
              <Button
                needsConnection
                accessibilityHint={nameOf(t, r)}
                busy={mine("decline")}
                disabled={write.busy && !mine("decline")}
                kind="secondary"
                label={t("friends.decline")}
                onPress={() => void respond(r, false)}
              />
              {/* A request is reported as its sender: it holds nothing but who they are. */}
              <SafetyButton about={{ kind: "person", id: r.userId, person: r }} onOpen={onSafety} />
            </PersonRow>
          );
        })}
        {/* Accepting is consent: say what a new friend will see, and where that is changed. */}
        <Text tone="ink3" variant="small">
          {t("friends.acceptConsent")}
        </Text>
      </View>
    </Section>
  );
}

function FriendsCard({ friends }: { friends: FriendEntry[] }) {
  const t = useText();
  const locale = useLocale();
  const router = useRouter();
  return (
    <Section
      action={
        friends.length > 0 ? (
          <Text tone="ink3" variant="small">
            {friends.length}
          </Text>
        ) : null
      }
      title={t("friends.friendsTitle")}
      variant="card"
    >
      {friends.length === 0 ? (
        <Text tone="ink2">{t("friends.friendsEmpty")}</Text>
      ) : (
        friends.map((f) => (
          <PersonRow
            detail={sinceLine(t, f.since, locale)}
            hint={t("mobile.friends.openHint")}
            key={f.userId}
            onPress={() =>
              router.push({ pathname: "/friends/[userId]", params: { userId: f.userId } })
            }
            person={f}
            t={t}
          />
        ))
      )}
    </Section>
  );
}

/** Requests I sent that nobody has answered: withdraw one, after a confirmation, or report or block. */
function OutgoingCard({
  scope,
  requests,
  onSafety,
}: {
  scope: FriendScope;
  requests: FriendEntry[];
  onSafety: (about: SafetyAbout) => void;
}) {
  const t = useText();
  const client = useQueryClient();
  const styles = useStyles();
  const write = useFriendWrite<{ ok: true }>(() =>
    refreshFriends(client, scope.userId, AFTER_REMOVAL),
  );
  const withdraw = (r: FriendEntry) =>
    Alert.alert(t("friends.withdrawTitle"), t("friends.withdrawBody", { name: nameOf(t, r) }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("friends.withdraw"),
        style: "destructive",
        onPress: () =>
          void write.run(r.userId, () => removeAndEvict(scope.api, client, scope.userId, r.userId)),
      },
    ]);
  if (requests.length === 0) return null;
  return (
    <Section title={t("friends.outgoingTitle")} variant="card">
      <View style={styles.list}>
        {write.state.status === "failed" ? (
          <Notice
            message={errorText(t, write.state.error)}
            note={write.state.uncertain ? t("mobile.friends.safeAgain") : null}
          />
        ) : null}
        {requests.map((r) => (
          <PersonRow detail={t("friends.waiting")} key={r.friendshipId} person={r} t={t}>
            <Button
              needsConnection
              accessibilityHint={nameOf(t, r)}
              busy={write.busy && write.target === r.userId}
              disabled={write.busy && write.target !== r.userId}
              kind="secondary"
              label={t("friends.withdraw")}
              onPress={() => withdraw(r)}
            />
            <SafetyButton about={{ kind: "person", id: r.userId, person: r }} onOpen={onSafety} />
          </PersonRow>
        ))}
      </View>
    </Section>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  list: { gap: space.lg },
}));
