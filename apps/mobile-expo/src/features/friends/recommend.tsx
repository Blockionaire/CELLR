import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { recommendWine } from "../../api/friends";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { useText } from "../account/hooks";
import { errorText } from "../places/copy";
import { useFriends, useFriendWrite, type FriendScope } from "./hooks";
import { toggled } from "./model";
import { FriendCheck } from "./parts";
import { friendsOn } from "./switch";

const NOTE_MAX = 500;
const nothingToRefresh = async () => undefined;

/**
 * "RECOMMEND TO A FRIEND" on a wine's page, with its sheet, as the web's RecommendButton: only once there is a friend
 * to recommend it to, and only in builds with the friends area. All of it is here, so the wine's page has one line of
 * it. Sending is the one write of this area that a repeat does twice: after a lost answer the sheet says so and keeps
 * what was typed and ticked.
 */
export function RecommendButton({
  scope,
  vintageId,
  wine,
}: {
  scope: FriendScope;
  vintageId: string;
  /** "Domaine X Chablis 2019", for the sheet's title. */
  wine: string;
}) {
  const t = useText();
  const router = useRouter();
  const on = friendsOn();
  const view = useFriends(scope, on).data;
  const write = useFriendWrite<{ sent: number }>(nothingToRefresh);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  if (!on || !view?.ready || view.friends.length === 0) return null;

  // Someone who stopped being a friend while the sheet was open is not sent to, nor counted.
  const to = picked.filter((id) => view.friends.some((f) => f.userId === id));
  const show = () => {
    write.reset();
    setSaid(null);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setPicked([]);
    setNote("");
  };
  async function send() {
    const outcome = await write.run(vintageId, () =>
      recommendWine(scope.api, { vintageId, friendIds: to, note: note.trim() }),
    );
    if (outcome.status !== "done") return;
    close();
    setSaid(t("friends.recommended", { count: outcome.result.sent }));
  }

  return (
    <>
      <Button icon="paperplane" kind="secondary" label={t("friends.recommend")} onPress={show} />
      {said ? <Notice message={said} tone="ok" /> : null}
      <Sheet
        footer={
          <Button
            busy={write.busy}
            disabled={to.length === 0}
            label={
              to.length === 0
                ? t("friends.recommendPick")
                : t("friends.recommendSend", { count: to.length })
            }
            onPress={() => void send()}
          />
        }
        onClose={close}
        open={open}
        subtitle={t("friends.recommendBody", { wine })}
        title={t("friends.recommendTitle")}
      >
        <View accessibilityLabel={t("friends.recommendTo")} role="group">
          {view.friends.map((friend) => (
            <FriendCheck
              checked={to.includes(friend.userId)}
              disabled={write.busy}
              friend={friend}
              key={friend.userId}
              onChange={() => setPicked((ids) => toggled(ids, friend.userId))}
              t={t}
            />
          ))}
        </View>
        <Field
          disabled={write.busy}
          label={t("friends.recommendNote")}
          maxLength={NOTE_MAX}
          multiline
          onChange={setNote}
          placeholder={t("friends.recommendNotePlaceholder")}
          value={note}
        />
        {write.state.status === "failed" ? (
          <Notice
            message={errorText(t, write.state.error)}
            note={write.state.uncertain ? t("mobile.friends.recommendAgain") : null}
          />
        ) : null}
        <Button
          kind="quiet"
          label={t("friends.manageFriends")}
          onPress={() => {
            close();
            router.push("/friends");
          }}
        />
      </Sheet>
    </>
  );
}
