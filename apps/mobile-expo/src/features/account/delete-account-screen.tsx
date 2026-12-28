import type { HouseholdSummary, Me } from "@cellr/domain";
import { Stack, useRouter } from "expo-router";
import { useState, useSyncExternalStore } from "react";
import { Alert, View } from "react-native";
import { deleteAccount } from "../../api/me";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { deletionMessage, deletionOutcome } from "./copy";
import { createAccountDeletion, type AccountDeletion, type DeletionState } from "./delete-account";
import { useAccountScope, useAllHouseholds, useText, type AccountScope } from "./hooks";
import { deletionPlan, emailMatches, type DeletionPlan } from "./model";
import { Field } from "../../ui/field";
import { Section } from "../../ui/section";
import { HOUSEHOLD_ROUTE } from "./routes";
import { useSignOut } from "./use-sign-out";

/**
 * DELETE MY ACCOUNT, complete inside the app (App Store guideline 5.1.1(v)). Reached from Profile in one tap, under
 * "Danger zone". It says what goes and what stays, for each household by the server's own rule (model.ts
 * `deletionPlan`), and that it happens at once and cannot be undone; it is confirmed by typing the account's e-mail
 * address, as the API asks. A household that blocks it (I am its only owner and others are still in it) is named,
 * with a way to the screen that sorts it out. What a lost answer means, and how the device is wiped, is
 * features/account/delete-account.ts.
 *
 * Also reachable from onboarding (routes.ts), for someone with no active household: before the 18+ step, having
 * stopped halfway, or after losing their last household. There the household screens are not open (the root
 * layout's guard), so a blocking household is named without its button: opening it from onboarding comes first.
 */
export function DeleteAccountScreen({ sortOut = true }: { sortOut?: boolean } = {}) {
  const scope = useAccountScope();
  if (!scope) return null;
  return <DeleteAccount key={scope.key} scope={scope} sortOut={sortOut} />;
}

/** Leaving the screen is not offered while the request or its check is on its way. */
const locked = (state: DeletionState) => state.step === "sending" || state.step === "checking";

function DeleteAccount({ scope, sortOut }: { scope: AccountScope; sortOut: boolean }) {
  const t = useText();
  // One per screen (the screen is keyed by person and household).
  const [machine] = useState(() =>
    createAccountDeletion({
      send: (email) => deleteAccount(scope.api, email),
      session: scope.runtime.session,
    }),
  );
  const state = useSyncExternalStore(machine.subscribe, machine.state);
  const me = scope.me.data;

  return (
    <>
      <Stack.Screen
        options={{ gestureEnabled: !locked(state), headerBackVisible: !locked(state) }}
      />
      {me ? (
        <Form machine={machine} me={me} scope={scope} sortOut={sortOut} state={state} />
      ) : (
        <Screen edges={[]}>
          <Loading label={t("common.loading")} shape="page" />
        </Screen>
      )}
    </>
  );
}

function Form({
  scope,
  me,
  machine,
  state,
  sortOut,
}: {
  scope: AccountScope;
  me: Me;
  machine: AccountDeletion;
  state: DeletionState;
  sortOut: boolean;
}) {
  const t = useText();
  const styles = useStyles();
  const { signingOut, signOut } = useSignOut(scope.runtime);
  const details = useAllHouseholds(scope);
  const plan = deletionPlan(scope.userId, me.households, (id) => {
    const index = me.households.findIndex((h) => h.id === id);
    return details[index]?.data;
  });
  const [typed, setTyped] = useState("");
  const matches = emailMatches(typed, me.email);
  const busy = locked(state);

  async function confirm() {
    if (!matches || busy) return;
    const outcome = await machine.delete(typed.trim());
    tell(t, outcome);
    // A refusal that names households: read them again, so that the list below is the server's.
    if (outcome.step === "refused") for (const d of details) void d.refetch();
  }

  async function checkAgain() {
    tell(t, await machine.check());
  }

  const message = deletionMessage(t, state, plan.blocking);
  return (
    <Screen edges={[]}>
      <View style={styles.gap}>
        <Text variant="headline">{t("profile.deleteAccountTitle")}</Text>
        <Text>{t("mobile.profile.deleteAccount.intro")}</Text>
      </View>

      <Section variant="group" title={t("mobile.profile.deleteAccount.goesTitle")}>
        <Text>{t("mobile.profile.deleteAccount.goes")}</Text>
        <PlanLines plan={plan} t={t} />
      </Section>

      <Section variant="group" title={t("mobile.profile.deleteAccount.staysTitle")}>
        <Text>{t("mobile.profile.deleteAccount.stays")}</Text>
      </Section>

      {plan.blocking.length > 0 ? (
        <Blocking households={plan.blocking} sortOut={sortOut} t={t} />
      ) : null}

      <Section variant="group" title={t("profile.dangerSection")} tone="danger">
        <Text tone="ink2">{t("mobile.profile.deleteAccount.when")}</Text>
        {me.email ? (
          <>
            <Field
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect={false}
              disabled={busy || state.step === "uncertain"}
              hint={t("mobile.profile.deleteAccount.yourAddress", { email: me.email })}
              inputMode="email"
              keyboardType="email-address"
              label={t("profile.deleteAccountConfirmLabel")}
              onChange={setTyped}
              spellCheck={false}
              value={typed}
            />
            {message ? (
              <View accessible style={styles.gap}>
                <Text
                  accessibilityLiveRegion="assertive"
                  tone={state.step === "stillThere" ? "ink" : "danger"}
                >
                  {message}
                </Text>
              </View>
            ) : null}
            {state.step === "uncertain" ? (
              <>
                <Button
                  needsConnection
                  busy={false}
                  kind="secondary"
                  label={t("mobile.profile.deleteAccount.checkAgain")}
                  onPress={() => void checkAgain()}
                />
                <Button
                  busy={signingOut}
                  kind="secondary"
                  label={t("mobile.profile.deleteAccount.signOutHere")}
                  onPress={() => void signOut()}
                />
              </>
            ) : (
              <Button
                needsConnection
                busy={busy}
                disabled={!matches}
                kind="danger"
                label={
                  state.step === "refused" || state.step === "stillThere"
                    ? t("mobile.profile.tryAgain")
                    : t("profile.deleteAccountConfirm")
                }
                onPress={() => void confirm()}
              />
            )}
            {state.step === "checking" ? (
              <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
                {t("mobile.profile.deleteAccount.checking")}
              </Text>
            ) : null}
          </>
        ) : (
          <Text tone="ink2">{t("mobile.profile.deleteAccount.noEmail")}</Text>
        )}
      </Section>
    </Screen>
  );
}

/** Per household, what deleting the account does to it. */
function PlanLines({ plan, t }: { plan: DeletionPlan; t: Translate }) {
  const styles = useStyles();
  const lines = [
    ...plan.deleted.map((h) =>
      t("mobile.profile.deleteAccount.plan.deleted", { household: h.name }),
    ),
    ...plan.left.map((h) => t("mobile.profile.deleteAccount.plan.left", { household: h.name })),
    ...plan.blocking.map((h) =>
      t("mobile.profile.deleteAccount.plan.blocking", { household: h.name }),
    ),
    ...plan.unknown.map((h) =>
      t("mobile.profile.deleteAccount.plan.unknown", { household: h.name }),
    ),
  ];
  if (lines.length === 0) return null;
  return (
    <View style={styles.gap}>
      {lines.map((line) => (
        <Text key={line} tone="ink2">
          {`• ${line}`}
        </Text>
      ))}
    </View>
  );
}

/** The households that block the deletion, each a tap away from the screen that sorts it out (where it is open). */
function Blocking({
  households,
  sortOut,
  t,
}: {
  households: readonly HouseholdSummary[];
  sortOut: boolean;
  t: Translate;
}) {
  const router = useRouter();
  const styles = useStyles();
  return (
    <Card>
      <View accessible style={styles.gap}>
        <Text variant="title">{t("mobile.profile.deleteAccount.blockingTitle")}</Text>
        <Text tone="ink2">{t("mobile.profile.deleteAccount.blockingBody")}</Text>
      </View>
      {(sortOut ? households : []).map((h) => (
        <Button
          accessibilityHint={t("mobile.profile.deleteAccount.sortOutHint", { household: h.name })}
          key={h.id}
          kind="secondary"
          label={t("mobile.profile.deleteAccount.sortOut", { household: h.name })}
          onPress={() => router.push({ pathname: HOUSEHOLD_ROUTE, params: { id: h.id } })}
        />
      ))}
    </Card>
  );
}

/**
 * Deleted, or signed out because the sign-in stopped working: the device is wiped and the guard shows the sign-in
 * screen, so the word comes as an alert over it (this screen is gone by then).
 */
function tell(t: Translate, state: DeletionState) {
  const outcome = deletionOutcome(t, state);
  if (outcome) Alert.alert(outcome.title, outcome.body);
}

const useStyles = makeStyles(() => ({
  gap: { gap: space.sm },
}));
