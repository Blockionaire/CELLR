import { spacedCode, type FriendsView } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Share, View } from "react-native";
import { setHandle } from "../../api/friends";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Section } from "../../ui/section";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { useText } from "../account/hooks";
import { errorText } from "../places/copy";
import { refreshFriends } from "./cache";
import { shareWords } from "./copy";
import { useFriendWrite, type FriendScope } from "./hooks";
import { handleFrom } from "./model";

/** My account name (to change here) and my friend code, to read out, select and copy, or send with the share sheet. */
export function MeCard({ scope, me }: { scope: FriendScope; me: FriendsView["me"] }) {
  const t = useText();
  const client = useQueryClient();
  const styles = useStyles();
  const write = useFriendWrite<{ handle: string }>(() => refreshFriends(client, scope.userId));
  const [editing, setEditing] = useState(me.handle === null);
  const [typed, setTyped] = useState(me.handle ?? "");
  const [invalid, setInvalid] = useState(false);
  const code = me.friendCode ?? "";

  async function save() {
    const handle = handleFrom(typed);
    setInvalid(handle === null);
    if (handle === null) return;
    if (handle === me.handle) return setEditing(false);
    const outcome = await write.run("handle", () => setHandle(scope.api, handle));
    if (outcome.status === "done") setEditing(false);
  }
  function edit() {
    write.reset();
    setTyped(me.handle ?? "");
    setInvalid(false);
    setEditing(true);
  }
  function cancel() {
    write.reset();
    setInvalid(false);
    setEditing(false);
  }
  async function share() {
    try {
      await Share.share({ message: shareWords(t, { handle: me.handle, code }) });
    } catch {
      // dismissed, or sharing failed: the code stays on screen to read out or copy
    }
  }

  return (
    <Section title={t("friends.meTitle")} variant="card">
      <View style={styles.stack}>
        {editing ? (
          <>
            <Field
              autoCapitalize="none"
              autoCorrect={false}
              disabled={write.busy}
              error={invalid ? t("friends.handleInvalid") : null}
              hint={t("friends.handleHint")}
              label={t("friends.handleLabel")}
              maxLength={21}
              onChange={setTyped}
              onSubmit={() => void save()}
              placeholder="@"
              spellCheck={false}
              value={typed}
            />
            {write.state.status === "failed" ? (
              <Notice
                message={errorText(t, write.state.error)}
                note={write.state.uncertain ? t("mobile.profile.sameAgain") : null}
              />
            ) : null}
            <View style={styles.buttons}>
              <Button
                needsConnection
                busy={write.busy}
                label={t("common.save")}
                onPress={() => void save()}
              />
              {me.handle !== null ? (
                <Button
                  disabled={write.busy}
                  kind="quiet"
                  label={t("common.cancel")}
                  onPress={cancel}
                />
              ) : null}
            </View>
          </>
        ) : (
          <View style={styles.between}>
            <View accessible style={styles.fill}>
              <Text tone="ink2" variant="small">
                {t("friends.handleLabel")}
              </Text>
              <Text variant="headline">@{me.handle}</Text>
            </View>
            <Button needsConnection kind="secondary" label={t("friends.change")} onPress={edit} />
          </View>
        )}
        {write.state.status === "done" && !editing ? (
          <Notice message={t("friends.handleSaved")} tone="ok" />
        ) : null}
        {code ? (
          <>
            <View style={styles.code}>
              <Text tone="ink2" variant="small">
                {t("friends.codeLabel")}
              </Text>
              <Text
                accessibilityLabel={t("friends.codeSpoken", { code: code.split("").join(" ") })}
                accessibilityRole="text"
                selectable
                style={styles.codeText}
                variant="display"
              >
                {spacedCode(code)}
              </Text>
              <Text style={styles.centre} tone="ink3" variant="caption">
                {t("friends.codeHint")}
              </Text>
            </View>
            <Button
              icon="square.and.arrow.up"
              kind="secondary"
              label={t("common.share")}
              onPress={() => void share()}
            />
          </>
        ) : null}
      </View>
    </Section>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  stack: { gap: space.md },
  fill: { flex: 1 },
  between: { flexDirection: "row", alignItems: "center", gap: space.md },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  code: {
    alignItems: "center",
    gap: space.xs,
    padding: space.lg,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
  codeText: { textAlign: "center", letterSpacing: 3 },
  centre: { textAlign: "center" },
}));
