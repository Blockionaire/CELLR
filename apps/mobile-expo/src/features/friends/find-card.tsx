import type { BlockedPerson, FoundPerson, FriendsView, Relation } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { findPerson, sendRequest, type RequestResult } from "../../api/friends";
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
import { useFriendWrite, type FriendScope } from "./hooks";
import { findQuery, relationNow } from "./model";
import { PersonRow } from "./parts";
import { SafetyButton, type SafetyAbout } from "./safety-sheet";

type Found =
  | { status: "idle" | "busy" | "nobody" }
  | { status: "failed"; error: unknown }
  | { status: "found"; person: FoundPerson; at: number };

/**
 * Someone by their exact account name or code: nobody can browse the list of people. Who was found stays in this
 * card's state and never in the query cache: it goes with the screen,
 * and when I block them, here or on their page.
 */
export function FindCard({
  scope,
  view,
  viewAt,
  blocked,
  onSafety,
}: {
  scope: FriendScope;
  view: FriendsView;
  /** When the lists were last fetched (model.ts, `relationNow`). */
  viewAt: number;
  /** Whom I block: nobody among them is shown as found. */
  blocked: readonly BlockedPerson[];
  onSafety: (about: SafetyAbout) => void;
}) {
  const t = useText();
  const styles = useStyles();
  const [typed, setTyped] = useState("");
  const [short, setShort] = useState(false);
  const [found, setFound] = useState<Found>({ status: "idle" });
  // Leaving the screen, or asking again, stops the search on its way: only the last answer is shown.
  const search = useRef<AbortController | null>(null);
  useEffect(() => () => search.current?.abort(), []);

  async function find() {
    const q = findQuery(typed);
    setShort(q === null);
    if (q === null) return;
    search.current?.abort();
    const mine = new AbortController();
    search.current = mine;
    setFound({ status: "busy" });
    let next: Found;
    try {
      const { person } = await findPerson(scope.api, q, mine.signal);
      next = person ? { status: "found", person, at: Date.now() } : { status: "nobody" };
    } catch (error) {
      next = { status: "failed", error };
    }
    if (!mine.signal.aborted) setFound(next);
  }

  return (
    <Section title={t("friends.findTitle")} variant="card">
      <View style={styles.stack}>
        <Field
          autoCapitalize="none"
          autoCorrect={false}
          error={short ? t("friends.findTooShort") : null}
          hint={t("friends.findHint")}
          label={t("friends.findLabel")}
          maxLength={40}
          onChange={setTyped}
          onSubmit={() => void find()}
          placeholder={t("friends.findPlaceholder")}
          returnKeyType="search"
          spellCheck={false}
          value={typed}
        />
        <Button
          busy={found.status === "busy"}
          icon="magnifyingglass"
          kind="secondary"
          label={t("friends.findButton")}
          onPress={() => void find()}
        />
        {found.status === "nobody" ? (
          <Notice message={t("friends.findNobody")} tone="info" />
        ) : null}
        {found.status === "failed" ? <Notice message={errorText(t, found.error)} /> : null}
        {found.status === "found" &&
        !blocked.some((person) => person.userId === found.person.userId) ? (
          <FoundRow
            key={found.person.userId}
            onSafety={onSafety}
            person={found.person}
            relation={relationNow(found, view, viewAt)}
            scope={scope}
          />
        ) : null}
      </View>
    </Section>
  );
}

/** The person found, with the one thing that can be done next: ask, accept their request, or look. */
function FoundRow({
  scope,
  person,
  relation,
  onSafety,
}: {
  scope: FriendScope;
  person: FoundPerson;
  relation: Relation;
  onSafety: (about: SafetyAbout) => void;
}) {
  const t = useText();
  const client = useQueryClient();
  const router = useRouter();
  const styles = useStyles();
  const write = useFriendWrite<RequestResult>(() => refreshFriends(client, scope.userId));
  const ask = () => void write.run(person.userId, () => sendRequest(scope.api, person.userId));
  const detail =
    relation === "friends"
      ? t("friends.alreadyFriends")
      : relation === "requested"
        ? t("friends.requested")
        : relation === "incoming"
          ? t("friends.wantsToBeFriends")
          : null;
  return (
    <View style={styles.found}>
      <PersonRow detail={detail} person={person} t={t}>
        {relation === "friends" ? (
          <Button
            kind="secondary"
            label={t("friends.view")}
            onPress={() =>
              router.push({ pathname: "/friends/[userId]", params: { userId: person.userId } })
            }
          />
        ) : relation === "requested" ? null : (
          <Button
            needsConnection
            busy={write.busy}
            icon="person.badge.plus"
            label={relation === "incoming" ? t("friends.accept") : t("friends.add")}
            onPress={ask}
          />
        )}
        <SafetyButton about={{ kind: "person", id: person.userId, person }} onOpen={onSafety} />
      </PersonRow>
      {relation === "incoming" ? (
        <Text tone="ink3" variant="small">
          {t("friends.acceptConsent")}
        </Text>
      ) : null}
      {write.state.status === "failed" ? (
        <Notice
          message={errorText(t, write.state.error)}
          note={write.state.uncertain ? t("mobile.friends.safeAgain") : null}
        />
      ) : null}
      {write.state.status === "done" && relation !== "none" ? (
        <Notice
          message={relation === "friends" ? t("friends.nowFriends") : t("friends.requestSent")}
          tone="ok"
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  stack: { gap: space.md },
  found: {
    gap: space.md,
    padding: space.md,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
}));
