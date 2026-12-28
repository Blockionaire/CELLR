import type { BlockedPerson, BlocksView } from "@cellr/domain";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, View } from "react-native";
import { Button } from "../../ui/button";
import { Section } from "../../ui/section";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useText } from "../account/hooks";
import { safetyErrorText } from "../report/report";
import { refreshFriends, unblockAndForget } from "./cache";
import { nameOf } from "./copy";
import { useFriendWrite, type FriendScope } from "./hooks";
import { PersonRow } from "./parts";

/**
 * Whom I block, with the way back, which says that a friendship does not come back with it. Not there while there is
 * nobody. Who blocks me is never told, here or anywhere.
 */
export function BlockedCard({
  scope,
  blocks,
}: {
  scope: FriendScope;
  blocks: UseQueryResult<BlocksView>;
}) {
  const t = useText();
  const styles = useStyles();
  const client = useQueryClient();
  const write = useFriendWrite<{ ok: true }>(() =>
    refreshFriends(client, scope.userId, ["blocks", "friends"]),
  );
  const [said, setSaid] = useState(false);
  const failed = write.state.status === "failed" ? write.state : null;
  const people = blocks.data?.people ?? [];

  const unblock = async (person: BlockedPerson) => {
    setSaid(false);
    const outcome = await write.run(person.userId, () =>
      unblockAndForget(scope.api, client, scope.userId, person.userId),
    );
    setSaid(outcome.status === "done");
  };
  const ask = (person: BlockedPerson) =>
    Alert.alert(
      t("mobile.report.unblockTitle", { name: nameOf(t, person) }),
      t("safety.listNote"),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("safety.unblock"), onPress: () => void unblock(person) },
      ],
    );

  const outcome = (
    <>
      {said ? <Notice message={t("safety.unblocked")} tone="ok" /> : null}
      {failed ? (
        <Notice
          message={safetyErrorText(t, failed.error)}
          note={failed.uncertain ? t("mobile.friends.safeAgain") : null}
        />
      ) : null}
    </>
  );
  // What is shown may be a part of the list (someone just blocked, before it was ever read), or nobody: say so, because
  // without the list there is no way to unblock.
  const unread = blocks.error ? (
    <Notice
      action={{
        label: t("common.retry"),
        onPress: () => void blocks.refetch(),
        busy: blocks.isFetching,
      }}
      message={t("mobile.report.blockedFailed")}
    />
  ) : null;
  if (people.length === 0)
    return (
      <>
        {outcome}
        {unread}
      </>
    );
  return (
    <Section title={t("safety.listTitle")} variant="card">
      <View style={styles.list}>
        {outcome}
        {unread}
        {people.map((person) => (
          <PersonRow key={person.userId} person={person} t={t}>
            <Button
              needsConnection
              accessibilityHint={nameOf(t, person)}
              busy={write.busy && write.target === person.userId}
              disabled={write.busy && write.target !== person.userId}
              kind="secondary"
              label={t("safety.unblock")}
              onPress={() => ask(person)}
            />
          </PersonRow>
        ))}
        <Text tone="ink3" variant="small">
          {t("safety.listNote")}
        </Text>
      </View>
    </Section>
  );
}

const useStyles = makeStyles(() => ({ list: { gap: space.lg } }));
