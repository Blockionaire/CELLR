import {
  sameSharing,
  SHARE_ITEMS,
  type FriendEntry,
  type ShareItem,
  type SharingView,
} from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../ui/button";
import { Segmented } from "../../ui/choice";
import { Loading } from "../../ui/loading";
import { Section } from "../../ui/section";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useText } from "../account/hooks";
import { errorText } from "../places/copy";
import { refreshFriends } from "./cache";
import { settingLine } from "./copy";
import { useFriendWrite, useSharing, type FriendScope } from "./hooks";
import {
  editConflicts,
  editSetting,
  settingOf,
  settleConflict,
  toggled,
  withEdits,
  type ShareEdits,
  type ShareSetting,
} from "./model";
import { FriendCheck } from "./parts";
import { saveShareEdits } from "./sharing";

/**
 * WHAT I SHARE: ratings, taste profile and cellar, each with all my friends, nobody, or the friends I tick, as the
 * web's SharingCard. Nothing changes until "Save", which sends only what was changed here (sharing.ts); a setting that
 * was changed somewhere else meanwhile is asked about. When the saved choice could not be read, that is said, and no
 * default is shown as if it were the choice.
 */
export function SharingCard({
  scope,
  sharing,
  friends,
}: {
  scope: FriendScope;
  sharing: ReturnType<typeof useSharing>;
  friends: FriendEntry[];
}) {
  const t = useText();
  if (sharing.data) return <Choices friends={friends} saved={sharing.data} scope={scope} />;
  return (
    <Section title={t("friends.sharingTitle")} variant="card">
      {sharing.error ? (
        <Notice
          action={{
            label: t("common.retry"),
            onPress: () => void sharing.refetch(),
            busy: sharing.isFetching,
          }}
          message={t("friends.sharingFailed")}
        />
      ) : (
        <Loading label={t("common.loading")} shape="lines" />
      )}
    </Section>
  );
}

function Choices({
  scope,
  saved,
  friends,
}: {
  scope: FriendScope;
  saved: SharingView;
  friends: FriendEntry[];
}) {
  const t = useText();
  const client = useQueryClient();
  const styles = useStyles();
  const write = useFriendWrite<{ asks: ShareItem[] }>(() =>
    refreshFriends(client, scope.userId, ["sharing"]),
  );
  const [edits, setEdits] = useState<ShareEdits>({});
  const view = withEdits(saved, edits);
  const dirty = !sameSharing(view, saved);
  const asks = editConflicts(edits, saved);

  async function save() {
    const outcome = await write.run("sharing", () =>
      saveShareEdits(scope.api, client, scope.userId, edits),
    );
    if (outcome.status === "done" && outcome.result.asks.length === 0) setEdits({});
  }
  const change = (item: ShareItem, to: ShareSetting) => {
    if (write.state.status === "done") write.reset();
    setEdits((now) => editSetting(now, saved, item, to));
  };
  const settle = (item: ShareItem, keep: "mine" | "now") => {
    write.reset();
    setEdits((now) => settleConflict(now, saved, item, keep));
  };
  const cancel = () => {
    write.reset();
    setEdits({});
  };
  const modes = [
    { value: "friends" as const, label: t("friends.modeFriends") },
    { value: "chosen" as const, label: t("friends.modeChosen") },
    { value: "none" as const, label: t("friends.modeNone") },
  ];
  return (
    <Section
      description={t("friends.sharingBody")}
      title={t("friends.sharingTitle")}
      variant="card"
    >
      <View style={styles.items}>
        {SHARE_ITEMS.map((item) => (
          <View key={item} style={styles.item}>
            <View accessible>
              <Text weight="medium">{t(`friends.share.${item}.title`)}</Text>
              <Text tone="ink3" variant="small">
                {t(`friends.share.${item}.body`)}
              </Text>
            </View>
            <Segmented
              disabled={write.busy}
              label={t(`friends.share.${item}.title`)}
              onChange={(mode) => change(item, { ...settingOf(view, item), mode })}
              options={modes}
              value={view.modes[item]}
            />
            {view.modes[item] === "chosen" ? (
              <Picks
                disabled={write.busy}
                friends={friends}
                item={item}
                onPick={(id) =>
                  change(item, {
                    ...settingOf(view, item),
                    picks: toggled(view.picks[item], id),
                  })
                }
                picked={view.picks[item]}
              />
            ) : null}
            {asks.includes(item) ? (
              <View style={styles.ask}>
                <Notice
                  message={t("mobile.friends.sharingChanged", {
                    now: settingLine(t, settingOf(saved, item), friends),
                    mine: settingLine(t, settingOf(view, item), friends),
                  })}
                />
                <View style={styles.buttons}>
                  <Button
                    needsConnection
                    accessibilityHint={t(`friends.share.${item}.title`)}
                    disabled={write.busy}
                    kind="secondary"
                    label={t("mobile.friends.sharingKeepNow")}
                    onPress={() => settle(item, "now")}
                  />
                  <Button
                    needsConnection
                    accessibilityHint={t(`friends.share.${item}.title`)}
                    disabled={write.busy}
                    kind="secondary"
                    label={t("mobile.friends.sharingUseMine")}
                    onPress={() => settle(item, "mine")}
                  />
                </View>
              </View>
            ) : null}
          </View>
        ))}
        {write.state.status === "failed" ? (
          <Notice
            message={errorText(t, write.state.error)}
            note={write.state.uncertain ? t("mobile.profile.sameAgain") : null}
          />
        ) : null}
        {write.state.status === "done" && !dirty ? (
          <Notice message={t("common.saved")} tone="ok" />
        ) : null}
        {dirty ? (
          <View style={styles.buttons}>
            <Button
              needsConnection
              busy={write.busy}
              disabled={asks.length > 0}
              label={t("common.save")}
              onPress={() => void save()}
            />
            <Button
              disabled={write.busy}
              kind="quiet"
              label={t("common.cancel")}
              onPress={cancel}
            />
          </View>
        ) : null}
      </View>
    </Section>
  );
}

function Picks({
  item,
  friends,
  picked,
  disabled,
  onPick,
}: {
  item: ShareItem;
  friends: FriendEntry[];
  picked: readonly string[];
  disabled: boolean;
  onPick: (friendId: string) => void;
}) {
  const t = useText();
  if (friends.length === 0)
    return (
      <Text tone="ink3" variant="small">
        {t("friends.chooseNoFriends")}
      </Text>
    );
  return (
    <View
      accessibilityLabel={t("friends.chooseLabel", { what: t(`friends.share.${item}.title`) })}
      role="group"
    >
      {friends.map((friend) => (
        <FriendCheck
          checked={picked.includes(friend.userId)}
          disabled={disabled}
          friend={friend}
          key={friend.userId}
          onChange={() => onPick(friend.userId)}
          t={t}
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  items: { gap: space.xl, paddingTop: space.md },
  item: { gap: space.md },
  ask: { gap: space.sm },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
}));
