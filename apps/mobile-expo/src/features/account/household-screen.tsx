import type { HouseholdDetail, HouseholdMemberView } from "@cellr/domain";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, Alert, RefreshControl, Share, View } from "react-native";
import { ApiError } from "../../api/client";
import { createInvite, deleteHousehold, removeMember, updateHousehold } from "../../api/households";
import { AFTER_BOTTLE_CHANGE } from "../../api/keys";
import { refreshKinds } from "../../api/query-cache";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { useLargeText } from "../../ui/large-text";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useBatchWarning } from "./batch-warning";
import { settleActive } from "./cache";
import { useAccessToken } from "../cellar/hooks";
import { PersonAvatar } from "./avatar";
import {
  useAccountScope,
  useAccountWrite,
  useHousehold,
  useText,
  type AccountScope,
} from "./hooks";
import type { LeavingBatch } from "./leaving-batch";
import { CurrencyChoice } from "./currency-choice";
import { householdChanges, householdNameMatches, leaveBlock, needsSettling } from "./model";
import { Field } from "../../ui/field";
import { Section } from "../../ui/section";
import { LoadFailed, problemText, WriteFailed } from "./parts";
import { createRemovals } from "./writes";

/**
 * ONE HOUSEHOLD (`?id=`), as the web's household part of Profile: its name and currency (changed by an owner, seen
 * by everyone, `Settings`), its members (owners first), and for its owner an
 * invite code to share with the iOS share sheet, removing someone, and deleting the household with everything in
 * it (its name typed to confirm). Anyone can leave, unless that would strand it (model.ts `leaveBlock`). It works
 * for any of my households, not only the active one, so deleting the account can lead here to sort one out.
 *
 * Every write is the person's: never sent twice by the app. After I left or deleted one, the active household is
 * settled (cache.ts `settleActive`): another of mine becomes active, or none is left and onboarding follows. A
 * removal that went through is remembered, so "Try again" after a failed settling only settles; one that may have
 * gone through and is answered 404 the second time is done (writes.ts `createRemovals`). An unfinished Bulk Scan of that
 * household is named in the question, and goes once I am out (batch-warning.ts).
 */
export function HouseholdScreen() {
  const scope = useAccountScope();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!scope || typeof id !== "string") return null;
  return <Household id={id} key={`${scope.key}:${id}`} scope={scope} />;
}

const gone = (error: unknown) => error instanceof ApiError && error.code === "NOT_FOUND";

function Household({ scope, id }: { scope: AccountScope; id: string }) {
  const t = useText();
  const router = useRouter();
  const detail = useHousehold(scope, id);
  const settle = useAccountWrite(scope);

  /** A removal went through but settling the active household did not, and this screen started again since. */
  async function finishSettling() {
    const result = await settle.run(() =>
      settleActive({ api: scope.api, client: settle.client, userId: scope.userId }),
    );
    if (result.status === "done" && settle.current()) router.back();
  }

  if (detail.data === undefined)
    return (
      <Screen edges={[]}>
        {detail.error && !gone(detail.error) ? (
          <LoadFailed
            error={detail.error}
            onRetry={() => void detail.refetch()}
            retrying={detail.isFetching}
            t={t}
          />
        ) : detail.error ? (
          <Card>
            <Text variant="title">{t("mobile.profile.household.goneTitle")}</Text>
            <Text tone="ink2">{t("mobile.profile.household.goneBody")}</Text>
            {needsSettling(scope.me.data, id) ? (
              <>
                <Text tone="ink2">{t("mobile.profile.household.settleBody")}</Text>
                {settle.error ? <WriteFailed error={settle.error} t={t} /> : null}
                <Button
                  busy={settle.busy}
                  label={t("common.retry")}
                  onPress={() => void finishSettling()}
                />
              </>
            ) : null}
            <Button kind="secondary" label={t("common.back")} onPress={() => router.back()} />
          </Card>
        ) : (
          <Loading label={t("common.loading")} />
        )}
      </Screen>
    );
  return (
    <Details
      detail={detail.data}
      refetch={() => void detail.refetch()}
      refreshing={detail.isRefetching}
      scope={scope}
    />
  );
}

function Details({
  scope,
  detail,
  refetch,
  refreshing,
}: {
  scope: AccountScope;
  detail: HouseholdDetail;
  refetch: () => void;
  refreshing: boolean;
}) {
  const t = useText();
  const styles = useStyles();
  const large = useLargeText();
  const router = useRouter();
  const owner = detail.role === "owner";
  const invite = useAccountWrite(scope);
  const members = useAccountWrite(scope);
  const removal = useAccountWrite(scope);
  const warn = useBatchWarning(scope, removal.current);
  const [code, setCode] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [removals] = useState(createRemovals);
  const anyBusy = invite.busy || members.busy || removal.busy;
  const block = leaveBlock(detail);
  const unnamed = t("profile.unnamed");
  const accessToken = useAccessToken(scope.runtime.session, scope.userId);

  async function share() {
    if (anyBusy) return;
    const result = await invite.run(() => createInvite(scope.api, detail.id));
    if (result.status !== "done") return;
    setCode(result.value.formattedCode);
    try {
      await Share.share({
        message: t("profile.inviteShareText", { code: result.value.formattedCode }),
      });
    } catch {
      // dismissed, or sharing failed: the code stays on screen to read out or copy
    }
  }

  /** Remove someone, or leave (my own id). A second try answered 404 is done. */
  async function remove(member: HouseholdMemberView, batch?: LeavingBatch) {
    const result = await members.run(() =>
      removals.run(
        `member:${member.userId}`,
        () => removeMember(scope.api, detail.id, member.userId),
        member.isYou
          ? async () => {
              await batch?.gone();
              await scope.runtime.scan.householdGone(detail.id);
              await settleActive({ api: scope.api, client: members.client, userId: scope.userId });
            }
          : undefined,
      ),
    );
    if (result.status !== "done") return;
    if (member.isYou) {
      AccessibilityInfo.announceForAccessibility(
        t("mobile.profile.household.left", { household: detail.name }),
      );
      if (members.current()) router.back();
    } else
      AccessibilityInfo.announceForAccessibility(
        t("mobile.profile.household.removed", { name: member.displayName ?? unnamed }),
      );
  }

  const confirmRemove = (member: HouseholdMemberView) =>
    Alert.alert(
      t("profile.remove"),
      t("profile.removeConfirm", { name: member.displayName ?? unnamed }),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("profile.remove"), style: "destructive", onPress: () => void remove(member) },
      ],
    );
  const confirmLeave = (you: HouseholdMemberView) =>
    warn(detail.id, (batch) => void remove(you, batch), {
      own: {
        title: t("profile.leave"),
        body: t("profile.leaveConfirm", { household: detail.name }),
        confirm: t("profile.leave"),
      },
    });

  /** The name typed is the confirmation; only an unfinished batch is asked about apart. */
  const askDestroy = () => {
    if (anyBusy || !householdNameMatches(typed, detail)) return;
    void warn(detail.id, (batch) => void destroy(batch), { deletes: true });
  };
  async function destroy(batch: LeavingBatch) {
    if (anyBusy) return;
    const result = await removal.run(() =>
      removals.run(
        "household",
        () => deleteHousehold(scope.api, detail.id),
        async () => {
          await batch.gone();
          await scope.runtime.scan.householdGone(detail.id);
          await settleActive({ api: scope.api, client: removal.client, userId: scope.userId });
        },
      ),
    );
    if (result.status !== "done") return;
    AccessibilityInfo.announceForAccessibility(
      t("mobile.profile.household.deleted", { household: detail.name }),
    );
    if (removal.current()) router.back();
  }

  const me = detail.members.find((m) => m.isYou) ?? null;
  const base = scope.runtime.config.apiBaseUrl;
  return (
    <Screen
      edges={[]}
      refreshControl={<RefreshControl onRefresh={refetch} refreshing={refreshing} />}
    >
      <View accessible style={styles.head}>
        <Text variant="headline">{detail.name}</Text>
        <Text tone="ink2">
          {`${owner ? t("profile.roleOwner") : t("profile.roleMember")} · ${t("profile.memberCount", { count: detail.memberCount })}`}
        </Text>
      </View>

      <Settings anyBusy={anyBusy} detail={detail} owner={owner} scope={scope} />

      <Section variant="group" title={t("profile.members")}>
        {detail.members.map((m) => (
          <View key={m.userId} style={[styles.member, large ? styles.memberUnder : null]}>
            <PersonAvatar
              accessToken={accessToken}
              base={base}
              name={m.displayName ?? unnamed}
              size={40}
              url={m.avatarUrl}
            />
            <View style={[styles.grow, large ? styles.nameWide : null]}>
              <ListRow
                subtitle={m.role === "owner" ? t("profile.roleOwner") : t("profile.roleMember")}
                title={`${m.displayName ?? unnamed}${m.isYou ? ` (${t("profile.you")})` : ""}`}
              />
            </View>
            {owner && !m.isYou ? (
              <Button
                needsConnection
                accessibilityHint={t("mobile.profile.household.removeHint", {
                  name: m.displayName ?? unnamed,
                })}
                disabled={anyBusy}
                kind="quiet"
                label={t("profile.remove")}
                onPress={() => confirmRemove(m)}
              />
            ) : null}
          </View>
        ))}
        {members.error ? (
          <WriteFailed
            error={members.error}
            note={members.uncertain ? t("mobile.profile.sameAgain") : null}
            t={t}
          />
        ) : null}
      </Section>

      {owner ? (
        <Section variant="group" title={t("profile.invite")}>
          <Text tone="ink2">{t("profile.inviteBody")}</Text>
          {code ? (
            <Text
              accessibilityLabel={`${t("profile.inviteCodeLabel")}: ${code}`}
              selectable
              style={styles.code}
              variant="headline"
            >
              {code}
            </Text>
          ) : null}
          {invite.error ? <WriteFailed error={invite.error} t={t} /> : null}
          <Button
            needsConnection
            busy={invite.busy}
            disabled={anyBusy && !invite.busy}
            icon="square.and.arrow.up"
            label={code ? t("mobile.profile.household.shareAgain") : t("profile.invite")}
            onPress={() => void share()}
          />
        </Section>
      ) : null}

      <Section variant="group" title={t("profile.leave")}>
        {block === "alone" ? (
          <Text tone="ink2">{t("profile.leaveAlone")}</Text>
        ) : block === "lastOwner" ? (
          <Text tone="ink2">{t("profile.leaveLastOwner")}</Text>
        ) : (
          <>
            <Text tone="ink2">{t("profile.leaveConfirm", { household: detail.name })}</Text>
            <Button
              needsConnection
              disabled={anyBusy || !me}
              kind="danger"
              label={t("profile.leave")}
              onPress={() => me && void confirmLeave(me)}
            />
          </>
        )}
      </Section>

      {owner ? (
        <Section
          variant="group"
          title={t("profile.deleteHouseholdTitle", { household: detail.name })}
          tone="danger"
        >
          <Text tone="ink2">
            {t("mobile.profile.household.deleteBody", { household: detail.name })}
          </Text>
          <Field
            autoCapitalize="none"
            autoCorrect={false}
            disabled={anyBusy}
            label={t("profile.deleteHouseholdConfirmLabel")}
            onChange={setTyped}
            value={typed}
          />
          {removal.error ? (
            <WriteFailed
              error={removal.error}
              note={removal.uncertain ? t("mobile.profile.household.deleteUncertain") : null}
              t={t}
            />
          ) : null}
          <Button
            needsConnection
            busy={removal.busy}
            disabled={!householdNameMatches(typed, detail) || (anyBusy && !removal.busy)}
            kind="danger"
            label={
              removal.error && removal.uncertain
                ? t("mobile.profile.tryAgain")
                : t("profile.deleteHouseholdConfirm")
            }
            onPress={askDestroy}
          />
        </Section>
      ) : null}
    </Screen>
  );
}

/**
 * The household's name and currency, as the web's household settings (`PATCH /households/:id`): the owner changes
 * them, anyone else sees them. Before a new currency is saved, the screen says what it does: nothing is converted
 * (model.ts `householdChanges`; the server only relabels). Once saved, the answers that show amounts are fetched
 * again, so every price on the phone follows the household's currency.
 */
function Settings({
  scope,
  detail,
  owner,
  anyBusy,
}: {
  scope: AccountScope;
  detail: HouseholdDetail;
  owner: boolean;
  anyBusy: boolean;
}) {
  const t = useText();
  const save = useAccountWrite(scope);
  const [name, setName] = useState(detail.name);
  const [currency, setCurrency] = useState(detail.currency);
  const [problem, setProblem] = useState<string | null>(null);

  if (!owner)
    return (
      <Section variant="group" title={t("profile.householdSettings")}>
        <Text>{`${t("profile.householdNameLabel")}: ${detail.name}`}</Text>
        <Text>{`${t("profile.currencyLabel")}: ${detail.currency}`}</Text>
        <Text tone="ink2" variant="small">
          {t("mobile.profile.household.ownerOnly", { household: detail.name })}
        </Text>
      </Section>
    );

  const changes = householdChanges(detail, name, currency);
  const changed = !changes.ok || changes.value !== null;

  async function submit() {
    if (save.busy || anyBusy) return;
    setProblem(null);
    if (!changes.ok) return setProblem(problemText(t, changes.problem));
    const patch = changes.value;
    if (!patch) return;
    const result = await save.run(() => updateHousehold(scope.api, detail.id, patch));
    if (result.status !== "done") return;
    AccessibilityInfo.announceForAccessibility(t("profile.householdSaved"));
    // Amounts are shown in the household's currency: the answers that carry it are fetched again.
    if (patch.currency) void refreshKinds(save.client, scope.userId, AFTER_BOTTLE_CHANGE);
  }

  const busy = save.busy;
  return (
    <Section variant="group" title={t("profile.householdSettings")}>
      <Field
        autoCapitalize="words"
        disabled={busy}
        error={problem}
        label={t("profile.householdNameLabel")}
        maxLength={80}
        onChange={(next) => {
          setName(next);
          setProblem(null);
        }}
        value={name}
      />
      <CurrencyChoice
        disabled={busy}
        label={t("profile.currencyLabel")}
        onChange={setCurrency}
        value={currency}
      />
      {currency !== detail.currency ? (
        <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
          {t("mobile.profile.household.currencyChange", { currency })}
        </Text>
      ) : null}
      {save.error ? <WriteFailed error={save.error} t={t} /> : null}
      {changed ? (
        <Button
          needsConnection
          busy={busy}
          disabled={anyBusy && !busy}
          label={t("profile.saveHousehold")}
          onPress={() => void submit()}
        />
      ) : null}
    </Section>
  );
}

const useStyles = makeStyles(() => ({
  head: { gap: space.xs },
  member: { flexDirection: "row", alignItems: "center", gap: space.sm },
  // large text: Remove goes under the name
  memberUnder: { flexWrap: "wrap" },
  nameWide: { flexBasis: 200 },
  grow: { flex: 1 },
  code: { textAlign: "center", letterSpacing: 2 },
}));
