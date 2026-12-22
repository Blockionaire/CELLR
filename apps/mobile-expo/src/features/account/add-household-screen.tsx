import type { HouseholdSummary, Me } from "@cellr/domain";
import { useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import { fetchMe } from "../../api/cellar";
import { createHousehold, joinHousehold, setActiveHousehold } from "../../api/households";
import { Button } from "../../ui/button";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { afterSwitch } from "./cache";
import { useAccountScope, useAccountWrite, useText, type AccountScope } from "./hooks";
import { appeared, checkHouseholdName, checkInviteCode } from "./model";
import { Choice, Field, problemText, WriteFailed } from "./parts";

type Mode = "create" | "join";

/**
 * ANOTHER HOUSEHOLD, as the web's "Start or join another household": a new one by name (`POST /households`, me as
 * its owner), or one I was invited to (`POST /households/join { code }`). Either way it becomes the active one, as on
 * the web, and the tabs start again.
 *
 * Neither write may happen twice by accident. After an attempt that may have gone through (no answer), "Try again"
 * first reads my households: one that was not there when this screen opened (and, for a new one, has its name) is
 * that attempt's, and it is opened instead of sending again (model.ts `appeared`). One that was certainly made or
 * joined but could not be made active yet (whatever the reason) is remembered, and "Try again" only opens it.
 */
export function AddHouseholdScreen() {
  const scope = useAccountScope();
  if (!scope?.me.data) return null;
  return <AddHousehold key={scope.key} me={scope.me.data} scope={scope} />;
}

function AddHousehold({ scope, me }: { scope: AccountScope; me: Me }) {
  const t = useText();
  const styles = useStyles();
  const write = useAccountWrite(scope);
  const [before] = useState(() => new Set(me.households.map((h) => h.id)));
  /** Per way in: an attempt may have gone through, so the next one looks before it sends. */
  const maybe = useRef<Record<Mode, boolean>>({ create: false, join: false });
  /** Per way in: made or joined, but not active yet. */
  const pending = useRef<Record<Mode, HouseholdSummary | null>>({ create: null, join: null });
  const [mode, setMode] = useState<Mode>("create");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    if (write.busy) return;
    setProblem(null);
    const checked = mode === "create" ? checkHouseholdName(name) : checkInviteCode(code);
    if (!checked.ok) return setProblem(problemText(t, checked.problem));
    const earlierMayHaveHappened = maybe.current[mode];
    const result = await write.run(async () => {
      let made = pending.current[mode];
      if (!made && earlierMayHaveHappened) {
        const now = await fetchMe(scope.api);
        made = appeared(before, now.households, mode === "create" ? checked.value : undefined);
      }
      made ??=
        mode === "create"
          ? await createHousehold(scope.api, checked.value)
          : await joinHousehold(scope.api, checked.value);
      pending.current[mode] = made;
      const next = await setActiveHousehold(scope.api, made.id);
      AccessibilityInfo.announceForAccessibility(
        t("mobile.profile.households.switched", { household: made.name }),
      );
      afterSwitch(write.client, scope.userId, next); // this screen goes away with the stack
      return next;
    });
    if (result.status === "failed" && result.uncertain) maybe.current[mode] = true;
  }

  const busy = write.busy;
  return (
    <Screen edges={[]}>
      <View
        accessibilityLabel={t("onboarding.modeLabel")}
        accessibilityRole="radiogroup"
        style={styles.modes}
      >
        <Choice
          disabled={busy}
          label={t("onboarding.modeCreate")}
          onPress={() => {
            setMode("create");
            setProblem(null);
            write.clear();
          }}
          selected={mode === "create"}
        />
        <Choice
          disabled={busy}
          label={t("onboarding.modeJoin")}
          onPress={() => {
            setMode("join");
            setProblem(null);
            write.clear();
          }}
          selected={mode === "join"}
        />
      </View>
      {mode === "create" ? (
        <Field
          autoFocus
          disabled={busy}
          label={t("onboarding.householdNameLabel")}
          maxLength={80}
          onChange={setName}
          onSubmitEditing={() => void submit()}
          placeholder={t("onboarding.householdNamePlaceholder")}
          problem={problem}
          returnKeyType="done"
          value={name}
        />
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
          problem={problem}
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

const useStyles = makeStyles(() => ({
  modes: { gap: space.sm },
}));
