import { RECOMMEND_FRIENDS_MAX, RECOMMENDATIONS_PER_HOUR } from "@cellr/domain";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { ApiError } from "../../api/client";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { useText } from "../account/hooks";
import { errorText } from "../places/copy";
import { namesOf } from "./copy";
import { useFriends, useFriendWrite, type FriendScope } from "./hooks";
import { toggled } from "./model";
import { FriendCheck } from "./parts";
import { newSubmission, sendToEach, underWay, type Submission } from "./recommend-send";
import { friendsOn } from "./switch";

const NOTE_MAX = 500;
/** More than an hour allows can never all be sent. */
const PICK_MAX = Math.min(RECOMMEND_FRIENDS_MAX, RECOMMENDATIONS_PER_HOUR);
const nothingToRefresh = async () => undefined;

/**
 * "RECOMMEND TO A FRIEND" on a wine's page, with its sheet, as the web's RecommendButton: only once there is a friend
 * to recommend it to, and only in builds with the friends area. All of it is here, so the wine's page has one line of
 * it. It is sent friend by friend (recommend-send.ts): after a failure the sheet says who has it and who may have it,
 * unticks those, and keeps the rest and the note. Someone who may have it is sent to again only when ticked again,
 * with the warning in sight.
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
  const write = useFriendWrite<Submission>(nothingToRefresh);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [submission, setSubmission] = useState<Submission>(() => newSubmission(randomUUID()));
  const [said, setSaid] = useState<string | null>(null);
  if (!on || !view?.ready || view.friends.length === 0) return null;

  const { delivered, unsure } = submission;
  // Someone who stopped being a friend while the sheet was open is not sent to, nor counted.
  const to = picked.filter(
    (id) => !delivered.includes(id) && view.friends.some((f) => f.userId === id),
  );
  const full = to.length >= PICK_MAX;
  const names = (ids: readonly string[]) =>
    namesOf(
      t,
      view.friends.filter((f) => ids.includes(f.userId)),
    );
  const again = names(to.filter((id) => unsure.includes(id)));
  const maybe = names(unsure.filter((id) => !to.includes(id)));
  const got = names(delivered);

  const show = () => {
    setSaid(null);
    setOpen(true);
  };
  const startOver = () => {
    write.reset();
    setPicked([]);
    setNote("");
    setSubmission(newSubmission(randomUUID()));
  };
  // Half sent, or perhaps sent: it is still there when the sheet opens again, so that nobody is sent to twice by it.
  const close = () => {
    setOpen(false);
    if (!write.busy && !underWay(submission)) startOver();
  };
  async function send() {
    const outcome = await write.run(vintageId, () =>
      sendToEach(scope.api, submission, { vintageId, note: note.trim() }, to, (next) => {
        setSubmission(next);
        // Who has it or may have it is no longer ticked: ticking them again is a choice.
        setPicked((ids) =>
          ids.filter((id) => !next.delivered.includes(id) && !next.unsure.includes(id)),
        );
      }),
    );
    if (outcome.status !== "done") return;
    setOpen(false);
    setSaid(t("friends.recommended", { count: outcome.result.delivered.length }));
    startOver();
  }
  const failed = write.state.status === "failed" ? write.state.error : null;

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
        {failed ? (
          <Notice
            message={
              failed instanceof ApiError && failed.code === "RATE_LIMITED"
                ? t("mobile.friends.recommendHour", { max: RECOMMENDATIONS_PER_HOUR })
                : errorText(t, failed)
            }
          />
        ) : null}
        {got ? (
          <Notice message={t("mobile.friends.recommendGot", { names: got })} tone="ok" />
        ) : null}
        {maybe ? <Notice message={t("mobile.friends.recommendMaybe", { names: maybe })} /> : null}
        {again ? <Notice message={t("mobile.friends.recommendAgain", { names: again })} /> : null}
        <View accessibilityLabel={t("friends.recommendTo")} role="group">
          {view.friends
            .filter((friend) => !delivered.includes(friend.userId))
            .map((friend) => {
              const checked = to.includes(friend.userId);
              return (
                <FriendCheck
                  checked={checked}
                  disabled={write.busy || (full && !checked)}
                  friend={friend}
                  key={friend.userId}
                  onChange={() => setPicked((ids) => toggled(ids, friend.userId))}
                  t={t}
                />
              );
            })}
        </View>
        {full ? (
          <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
            {t("mobile.friends.recommendMax", { max: PICK_MAX })}
          </Text>
        ) : null}
        <Field
          disabled={write.busy}
          label={t("friends.recommendNote")}
          maxLength={NOTE_MAX}
          multiline
          onChange={setNote}
          placeholder={t("friends.recommendNotePlaceholder")}
          value={note}
        />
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
