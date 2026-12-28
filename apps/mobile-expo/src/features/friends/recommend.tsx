import { RECOMMEND_FRIENDS_MAX, RECOMMENDATIONS_PER_HOUR } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { ApiError } from "../../api/client";
import { stillInHousehold } from "../../api/query-cache";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { useText } from "../account/hooks";
import { errorText } from "../places/copy";
import { refreshFriends } from "./cache";
import { nameOf, namesOf } from "./copy";
import { useFriends, type FriendScope } from "./hooks";
import { noLongerFriends, toggled } from "./model";
import { FriendCheck } from "./parts";
import { tried, underWay } from "./recommend-send";
import { noteFrozen, recommendKey, type Recommendings } from "./recommend-store";
import { friendsOn } from "./switch";

const NOTE_MAX = 500;
/** More than an hour allows can never all be sent. */
const PICK_MAX = Math.min(RECOMMEND_FRIENDS_MAX, RECOMMENDATIONS_PER_HOUR);

/**
 * "RECOMMEND TO A FRIEND" on a wine's page, with its sheet, as the web's RecommendButton: only once there is a friend
 * to recommend it to, and only in builds with the friends area. All of it is here, so the wine's page has one line of
 * it. It is sent friend by friend (recommend-send.ts): after a failure the sheet says who has it and who may have it, and
 * keeps the rest and the note. Everyone who may have it has a warning of their own: a friend gets the same again only
 * by the button in it, and someone who is no friend any more is not sent to, but can be left at that. Until all of
 * that is clear the note cannot be changed. What is not finished is held outside the page (recommend-store.ts),
 * which says so when it opens again.
 */
export function RecommendButton({
  scope,
  householdId,
  recommendings,
  vintageId,
  wine,
}: {
  scope: FriendScope;
  /** The household whose page this is: named on every request. */
  householdId: string | null;
  recommendings: Recommendings;
  vintageId: string;
  /** "Domaine X Chablis 2019", for the sheet's title. */
  wine: string;
}) {
  const t = useText();
  const router = useRouter();
  const on = friendsOn();
  const view = useFriends(scope, on).data;
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const id = recommendKey({ userId: scope.userId, householdId, vintageId });
  const subscribe = useCallback(
    (listener: () => void) => recommendings.subscribe(id, listener),
    [recommendings, id],
  );
  const now = useSyncExternalStore(subscribe, () => recommendings.state(id));
  const { submission, picked, note, finished } = now;
  const { delivered, unsure } = submission;
  const unfinished = underWay(submission) || now.write.status === "failed";
  const busy = now.write.status === "pending";
  // Whoever is gone from a newly read list is not waited for: also after "not there" for the last one ticked.
  const list = view?.friends;
  useEffect(() => {
    if (list && !busy)
      recommendings.settle(
        id,
        list.map((f) => f.userId),
      );
  }, [recommendings, id, list, busy]);
  if (!on || !view?.ready || !householdId) return null;
  // Without friends there is nobody to start one for, but what is unfinished is still told.
  if (view.friends.length === 0 && !unfinished) return null;

  const friends = view.friends.map((f) => f.userId);
  const had = tried(submission);
  // Someone who stopped being a friend while the sheet was open is not sent to, nor counted.
  const to = picked.filter((id) => !had.includes(id) && friends.includes(id));
  const full = to.length >= PICK_MAX;
  const names = (ids: readonly string[]) =>
    ids.length === 0
      ? ""
      : namesOf(
          t,
          view.friends.filter((f) => ids.includes(f.userId)),
        ) || t("mobile.friends.recommendSomeone");
  const got = names(delivered);

  const show = () => {
    if (finished !== null) recommendings.giveUp(id); // told; the next one starts afresh
    setOpen(true);
  };
  const stop = () => {
    setOpen(false);
    recommendings.giveUp(id);
  };
  // Half sent, or perhaps sent: it is still there when the sheet opens again, so that nobody is sent to twice by it.
  const close = () => {
    if (underWay(submission)) setOpen(false);
    else stop();
  };
  const send = (friendIds: readonly string[]) => {
    const { userId } = scope;
    void recommendings
      .send(id, {
        api: scope.api,
        householdId,
        vintageId,
        stillHere: () => stillInHousehold(client, userId, householdId),
        to: friendIds,
        friends,
      })
      .then(() => {
        const { finished, write } = recommendings.state(id);
        if (finished !== null) setOpen(false);
        // "Not there": someone removed me since the list was read. The new list says who (settle, above).
        if (write.status === "failed" && noLongerFriends(write.error))
          void refreshFriends(client, userId, ["friends"]).catch(() => undefined);
      });
  };
  const dismiss = (friendId: string) => {
    recommendings.dismiss(id, friendId, friends);
    if (recommendings.state(id).finished !== null) setOpen(false);
  };
  const failed = now.write.status === "failed" ? now.write.error : null;
  const shown = open && finished === null;

  return (
    <>
      <Button
        needsConnection
        icon="paperplane"
        kind="secondary"
        label={t("friends.recommend")}
        onPress={show}
      />
      {finished ? (
        <Notice message={t("friends.recommended", { count: finished })} tone="ok" />
      ) : null}
      {unfinished && !busy && !shown ? (
        <Notice message={t("mobile.friends.recommendOpen")} tone="info" />
      ) : null}
      <Sheet
        footer={
          <Button
            needsConnection
            busy={busy}
            disabled={to.length === 0}
            label={
              to.length === 0
                ? t("friends.recommendPick")
                : t("friends.recommendSend", { count: to.length })
            }
            onPress={() => send(to)}
          />
        }
        onClose={close}
        open={shown}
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
        {unsure.map((friendId, i) => {
          const friend = view.friends.find((f) => f.userId === friendId);
          const name = friend && nameOf(t, friend);
          return (
            <Notice
              action={
                name
                  ? {
                      label: t("mobile.friends.recommendAgain", { name }),
                      onPress: () => send([friendId]),
                      busy,
                    }
                  : {
                      label: t("mobile.friends.recommendDismiss"),
                      onPress: () => dismiss(friendId),
                      busy,
                    }
              }
              key={friendId}
              message={
                name
                  ? t("mobile.friends.recommendMaybe", { name })
                  : t("mobile.friends.recommendGone")
              }
              note={i === 0 ? t("mobile.friends.recommendFrozen") : null}
            />
          );
        })}
        <View accessibilityLabel={t("friends.recommendTo")} role="group">
          {view.friends
            .filter((f) => !had.includes(f.userId))
            .map((friend) => {
              const checked = to.includes(friend.userId);
              return (
                <FriendCheck
                  checked={checked}
                  disabled={busy || (full && !checked)}
                  friend={friend}
                  key={friend.userId}
                  onChange={() =>
                    recommendings.edit(id, { picked: toggled(picked, friend.userId) })
                  }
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
          disabled={busy || noteFrozen(now)}
          label={t("friends.recommendNote")}
          maxLength={NOTE_MAX}
          multiline
          onChange={(next) => recommendings.edit(id, { note: next })}
          placeholder={t("friends.recommendNotePlaceholder")}
          value={note}
        />
        {underWay(submission) ? (
          <Button
            disabled={busy}
            kind="quiet"
            label={t("mobile.friends.recommendStop")}
            onPress={stop}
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
