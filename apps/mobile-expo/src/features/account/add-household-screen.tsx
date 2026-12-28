import { startingCurrency, type Me } from "@cellr/domain";
import { useState } from "react";
import { AccessibilityInfo } from "react-native";
import { Button } from "../../ui/button";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { useBatchWarning } from "./batch-warning";
import { afterSwitch } from "./cache";
import { CurrencyChoice, useDeviceCurrency } from "./currency-choice";
import { useAccountScope, useAccountWrite, useText, type AccountScope } from "./hooks";
import type { LeavingBatch } from "./leaving-batch";
import { checkHouseholdName, checkInviteCode } from "./model";
import { Segmented } from "../../ui/choice";
import { Field } from "../../ui/field";
import { problemText, WriteFailed } from "./parts";
import { createHouseholdAdder, type AddMode as Mode } from "./writes";

/**
 * ANOTHER HOUSEHOLD, as the web's "Start or join another household": a new one by name (`POST /households`, me as
 * its owner), or one I was invited to (`POST /households/join { code }`). Either way it becomes the active one, as on
 * the web, and the tabs start again. An unfinished Bulk Scan is warned about first (batch-warning.ts).
 *
 * Neither write may happen twice by accident (writes.ts `createHouseholdAdder`): one that was made or joined but
 * could not be made active yet is only made active by "Try again", and after an attempt that may have gone through,
 * "Try again" first looks in my households for that attempt's.
 */
export function AddHouseholdScreen() {
  const scope = useAccountScope();
  if (!scope?.me.data) return null;
  return <AddHousehold key={scope.key} me={scope.me.data} scope={scope} />;
}

function AddHousehold({ scope, me }: { scope: AccountScope; me: Me }) {
  const t = useText();
  const write = useAccountWrite(scope);
  const warn = useBatchWarning(scope, write.current);
  const [adder] = useState(() => createHouseholdAdder(scope.api, me.households));
  const [mode, setMode] = useState<Mode>("create");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const device = useDeviceCurrency();
  const [currency, setCurrency] = useState(() => startingCurrency(device));
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    if (write.busy) return;
    setProblem(null);
    const checked = mode === "create" ? checkHouseholdName(name) : checkInviteCode(code);
    if (!checked.ok) return setProblem(problemText(t, checked.problem));
    await warn(scope.householdId, (batch) => void send(checked.value, batch));
  }
  async function send(value: string, batch: LeavingBatch) {
    if (write.busy) return;
    await write.run(async () => {
      const { household, me: next } = await adder.add(mode, value, currency);
      await batch.gone();
      AccessibilityInfo.announceForAccessibility(
        t("mobile.profile.households.switched", { household: household.name }),
      );
      afterSwitch(write.client, scope.userId, next); // this screen goes away with the stack
      return next;
    });
  }

  const busy = write.busy;
  return (
    <Screen edges={[]}>
      <Segmented<Mode>
        disabled={busy}
        label={t("onboarding.modeLabel")}
        onChange={(next) => {
          setMode(next);
          setProblem(null);
          write.clear();
        }}
        options={[
          { value: "create", label: t("onboarding.modeCreate") },
          { value: "join", label: t("onboarding.modeJoin") },
        ]}
        value={mode}
      />
      {mode === "create" ? (
        <>
          <Field
            autoFocus
            disabled={busy}
            label={t("onboarding.householdNameLabel")}
            maxLength={80}
            onChange={setName}
            onSubmitEditing={() => void submit()}
            placeholder={t("onboarding.householdNamePlaceholder")}
            error={problem}
            returnKeyType="done"
            value={name}
          />
          <CurrencyChoice
            disabled={busy}
            label={t("profile.currencyLabel")}
            onChange={setCurrency}
            value={currency}
          />
          <Text tone="ink2" variant="small">
            {t("mobile.profile.household.currencyNew")}
          </Text>
        </>
      ) : (
        <Field
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          disabled={busy}
          hint={t("onboarding.codeHint")}
          label={t("onboarding.codeLabel")}
          onChange={setCode}
          onSubmitEditing={() => void submit()}
          placeholder={t("onboarding.codePlaceholder")}
          error={problem}
          returnKeyType="done"
          spellCheck={false}
          value={code}
        />
      )}
      {write.error ? (
        <WriteFailed
          error={write.error}
          note={write.uncertain ? t("mobile.profile.households.addUncertain") : null}
          t={t}
        />
      ) : null}
      <Button
        needsConnection
        busy={busy}
        label={
          write.error && write.uncertain
            ? t("mobile.profile.tryAgain")
            : mode === "create"
              ? t("onboarding.createHousehold")
              : t("onboarding.joinHousehold")
        }
        onPress={() => void submit()}
      />
      <Text tone="ink2" variant="small">
        {t("mobile.profile.households.addNote")}
      </Text>
    </Screen>
  );
}
