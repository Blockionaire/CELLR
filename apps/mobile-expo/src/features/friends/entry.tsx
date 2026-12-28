import { buildFriendActivity, type FriendActivity } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Icon } from "../../ui/icon";
import { ListRow } from "../../ui/list-row";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useText } from "../account/hooks";
import { errorText } from "../places/copy";
import { entryLine, nameOf } from "./copy";
import { useFriends, useRecommendations, useRespond, type FriendScope } from "./hooks";
import { SafetyButton, SafetySheet, type SafetyAbout } from "./safety-sheet";
import { friendsOn } from "./switch";

/**
 * THE WAYS INTO FRIENDS, as on the web (apps/web/src/features/friends/entry.tsx): a row in Profile, and a card on Home
 * when something waits. Each shows nothing, and asks the server nothing, in a build without the friends area.
 */

/** In Profile: Friends, with my account name and what waits. */
export function FriendsEntry({ scope }: { scope: FriendScope }) {
  const t = useText();
  const router = useRouter();
  const on = friendsOn();
  const friends = useFriends(scope, on).data;
  const recommendations = useRecommendations(scope, on).data;
  if (!on || friends?.ready === false) return null;
  const requests = friends?.incoming.length ?? 0;
  const unseen = recommendations?.unseen ?? 0;
  const waiting = requests + unseen;
  return (
    <ListRow
      accessibilityHint={t("mobile.friends.rowHint")}
      icon="person.2"
      onPress={() => router.push("/friends")}
      subtitle={entryLine(t, friends?.me ?? null, requests, unseen)}
      title={t("friends.entryTitle")}
      {...(waiting > 0 ? { value: String(waiting) } : {})}
    />
  );
}

export interface FriendsWaiting {
  activity: FriendActivity;
  /** Home's pull to refresh. */
  refetch: () => void;
}

/** What waits, for Home, from the same answers as the friends screen. */
export function useFriendsWaiting(scope: FriendScope): FriendsWaiting {
  const on = friendsOn();
  const friends = useFriends(scope, on);
  const recommendations = useRecommendations(scope, on);
  return {
    activity: buildFriendActivity(friends.data, recommendations.data),
    refetch: () => {
      if (!on) return; // `refetch` asks even when a query is not enabled
      void friends.refetch();
      void recommendations.refetch();
    },
  };
}

/** How many of each kind Home lists; the friends screen has the rest. */
const SHOWN = 3;

/**
 * On Home, whenever friends wait on me or sent me something: requests to answer right here, and wines recommended
 * that I have not seen, each with who sent it and with Report or block. With nothing waiting, nothing shows.
 */
export function FriendsOnHome({ scope, waiting }: { scope: FriendScope; waiting: FriendsWaiting }) {
  const t = useText();
  const router = useRouter();
  const styles = useStyles();
  const { write, said, respond } = useRespond(scope);
  const { items, requests, recommendations } = waiting.activity;
  const failed = write.state.status === "failed" ? write.state : null;
  const [safety, setSafety] = useState<SafetyAbout | null>(null);
  // Beside the card, not in it: a block takes away what the card showed, and the sheet still says what happened.
  const sheet = <SafetySheet about={safety} onClose={() => setSafety(null)} scope={scope} />;
  // In the same place either way: anywhere else React would start it again, without its outcome.
  if (items.length === 0 && !said && !failed)
    return (
      <>
        {null}
        {sheet}
      </>
    );
  const open = () => router.push("/friends");
  const invites = items.filter((i) => i.kind === "invite").slice(0, SHOWN);
  const wines = items.filter((i) => i.kind === "recommendation").slice(0, SHOWN);
  const total = requests + recommendations;
  return (
    <>
      <Card>
        <View
          accessibilityLabel={
            total > 0
              ? `${t("friends.activityTitle")}, ${t("friends.activityCount", { count: total })}`
              : t("friends.activityTitle")
          }
          accessibilityRole="header"
          accessible
          style={styles.head}
        >
          <Text serif style={styles.fill} variant="title">
            {t("friends.activityTitle")}
          </Text>
          {total > 0 ? (
            <View style={styles.badge}>
              <Text tone="onAccent" variant="caption" weight="semibold">
                {total}
              </Text>
            </View>
          ) : null}
        </View>
        {said ? <Notice message={said} tone="ok" /> : null}
        {failed ? (
          <Notice
            message={errorText(t, failed.error)}
            note={failed.uncertain ? t("mobile.friends.safeAgain") : null}
          />
        ) : null}
        {invites.length > 0 ? (
          <Lead label={t("friends.entryRequests", { count: requests })} onPress={open} />
        ) : null}
        {invites.map((item) => {
          const mine = (answer: string) =>
            write.busy && write.target === `${item.friendshipId}:${answer}`;
          const name = nameOf(t, item.from);
          return (
            <View key={item.key} style={styles.invite}>
              <Text>{t("friends.activityInvite", { name })}</Text>
              <View style={styles.actions}>
                <Button
                  needsConnection
                  accessibilityHint={name}
                  busy={mine("accept")}
                  disabled={write.busy && !mine("accept")}
                  label={t("friends.accept")}
                  onPress={() => void respond(item, true)}
                />
                <Button
                  needsConnection
                  accessibilityHint={name}
                  busy={mine("decline")}
                  disabled={write.busy && !mine("decline")}
                  kind="quiet"
                  label={t("friends.decline")}
                  onPress={() => void respond(item, false)}
                />
                <SafetyButton
                  about={{ kind: "person", id: item.from.userId, person: item.from }}
                  onOpen={setSafety}
                />
              </View>
            </View>
          );
        })}
        {invites.length > 0 ? (
          // Accepting is consent, here as on the friends screen: say what a new friend will see.
          <Text tone="ink3" variant="small">
            {t("friends.acceptConsent")}
          </Text>
        ) : null}
        {wines.length > 0 ? (
          <Lead
            label={t("friends.entryRecommendations", { count: recommendations })}
            onPress={open}
          />
        ) : null}
        {wines.map((item) => (
          <View key={item.key} style={styles.invite}>
            <Text numberOfLines={2}>
              {t("friends.activityRecommendation", { name: nameOf(t, item.from), wine: item.wine })}
            </Text>
            <View style={styles.actions}>
              <SafetyButton
                about={{ kind: "recommendation", id: item.recommendationId, person: item.from }}
                onOpen={setSafety}
              />
            </View>
          </View>
        ))}
      </Card>
      {sheet}
    </>
  );
}

/** "2 new friend requests ›": the way to the friends screen. */
function Lead({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useText();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityHint={t("mobile.friends.rowHint")}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.lead, pressed ? styles.pressed : null]}
    >
      <Text style={styles.fill} tone="accent" variant="small" weight="medium">
        {label}
      </Text>
      <Icon name="chevron.right" size={12} weight="semibold" />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  badge: {
    minWidth: 28,
    alignItems: "center",
    paddingHorizontal: space.sm,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
  lead: { minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", gap: space.sm },
  pressed: { opacity: 0.7 },
  invite: { gap: space.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
}));
