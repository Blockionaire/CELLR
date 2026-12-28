import { placeLine, type Recommendation, type RecommendationsView } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { dismissRecommendation, saveRecommendation } from "../../api/friends";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { Section } from "../../ui/section";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useText } from "../account/hooks";
import { openedWhen } from "../home/copy";
import { errorText } from "../places/copy";
import { refreshAfterSave, refreshFriends } from "./cache";
import { nameOf } from "./copy";
import { useFriendWrite, useMarkSeen, type FriendScope } from "./hooks";
import { PersonAvatar, WineRow } from "./parts";
import { SafetyButton, type SafetyAbout } from "./safety-sheet";
import { goneIsDone } from "./writes";

/**
 * Wines friends recommended to me: who, what, why, and one tap to put it on my wishlist, as the web's
 * RecommendationsCard. Showing them marks them seen; what was new when the screen opened keeps its "New" until it
 * closes. Saving twice and dismissing twice are harmless.
 */
export function RecommendationsCard({
  scope,
  view,
  onSafety,
}: {
  scope: FriendScope;
  view: RecommendationsView;
  onSafety: (about: SafetyAbout) => void;
}) {
  const t = useText();
  const client = useQueryClient();
  const styles = useStyles();
  const save = useFriendWrite<{ ok: true }>(() => refreshAfterSave(client, scope.userId));
  const dismiss = useFriendWrite<{ ok: true }>(() =>
    refreshFriends(client, scope.userId, ["recommendations"]),
  );
  const [now] = useState(() => Date.now());
  const [fresh] = useState(
    () => new Set(view.items.filter((r) => r.seenAt === null).map((r) => r.id)),
  );
  const [said, setSaid] = useState<string | null>(null);
  useMarkSeen(scope, view.ready ? view.unseen : 0);

  const busy = save.busy || dismiss.busy;
  const failed =
    save.state.status === "failed"
      ? save.state
      : dismiss.state.status === "failed"
        ? dismiss.state
        : null;

  async function onSave(r: Recommendation) {
    setSaid(null);
    dismiss.reset();
    const outcome = await save.run(r.id, () => saveRecommendation(scope.api, r.id));
    if (outcome.status === "done") setSaid(t("friends.savedToWishlist"));
  }
  async function onDismiss(r: Recommendation) {
    setSaid(null);
    save.reset();
    await dismiss.run(
      r.id,
      () => dismissRecommendation(scope.api, r.id),
      goneIsDone({ ok: true } as const),
    );
  }

  if (!view.ready || (view.items.length === 0 && !failed)) return null;
  return (
    <Section title={t("friends.recommendationsTitle")} variant="card">
      <View style={styles.list}>
        {said ? <Notice message={said} tone="ok" /> : null}
        {failed ? (
          <Notice
            message={errorText(t, failed.error)}
            note={failed.uncertain ? t("mobile.friends.safeAgain") : null}
          />
        ) : null}
        {view.items.map((r) => (
          <Item
            busy={busy}
            dismissing={dismiss.busy && dismiss.target === r.id}
            fresh={r.seenAt === null || fresh.has(r.id)}
            item={r}
            key={r.id}
            now={now}
            onDismiss={() => void onDismiss(r)}
            onSafety={onSafety}
            onSave={() => void onSave(r)}
            saving={save.busy && save.target === r.id}
          />
        ))}
      </View>
    </Section>
  );
}

function Item({
  item,
  now,
  fresh,
  busy,
  saving,
  dismissing,
  onSave,
  onDismiss,
  onSafety,
}: {
  item: Recommendation;
  now: number;
  fresh: boolean;
  busy: boolean;
  saving: boolean;
  dismissing: boolean;
  onSave: () => void;
  onDismiss: () => void;
  onSafety: (about: SafetyAbout) => void;
}) {
  const t = useText();
  const locale = useLocale();
  const styles = useStyles();
  const name = nameOf(t, item.from);
  const when = openedWhen(t, item.createdAt, now, locale);
  return (
    <View style={styles.item}>
      <View
        accessibilityLabel={[
          `${name} ${t("friends.recommendsYou")}`,
          when,
          fresh ? t("friends.new") : null,
        ]
          .filter(Boolean)
          .join(", ")}
        accessible
        style={styles.from}
      >
        <PersonAvatar person={item.from} />
        <View style={styles.fill}>
          <Text tone="ink2" variant="small">
            <Text variant="small" weight="medium">
              {name}
            </Text>{" "}
            {t("friends.recommendsYou")}
          </Text>
          <Text tone="ink3" variant="caption">
            {when}
          </Text>
        </View>
        {fresh ? (
          <View style={styles.badge}>
            <Text tone="onAccent" variant="caption" weight="semibold">
              {t("friends.new")}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.wine}>
        <WineRow under={placeLine(item.region, item.countryCode, locale)} wine={item} />
        {item.note ? <Text>{`“${item.note}”`}</Text> : null}
      </View>
      <View style={styles.actions}>
        {item.savedAt ? (
          <View accessible style={styles.saved}>
            <Icon color="readyInk" name="checkmark" size={14} weight="semibold" />
            <Text style={styles.savedInk} variant="small" weight="semibold">
              {t("friends.onWishlist")}
            </Text>
          </View>
        ) : (
          <Button
            needsConnection
            busy={saving}
            disabled={busy && !saving}
            label={t("friends.addToWishlist")}
            onPress={onSave}
          />
        )}
        <Button
          needsConnection
          busy={dismissing}
          disabled={busy && !dismissing}
          kind="quiet"
          label={t("friends.dismiss")}
          onPress={onDismiss}
        />
        <SafetyButton
          about={{ kind: "recommendation", id: item.id, person: item.from }}
          onOpen={onSafety}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.xl },
  fill: { flex: 1 },
  item: { gap: space.md },
  from: { flexDirection: "row", alignItems: "center", gap: space.md },
  badge: {
    paddingHorizontal: space.sm,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
  wine: {
    gap: space.md,
    padding: space.md,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  saved: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
    backgroundColor: colors.readyBg,
  },
  savedInk: { color: colors.readyInk },
}));
