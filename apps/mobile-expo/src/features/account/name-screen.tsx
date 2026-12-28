import type { Me } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo } from "react-native";
import { meKey } from "../../api/keys";
import { updateProfile } from "../../api/me";
import { Button } from "../../ui/button";
import { Screen } from "../../ui/screen";
import { useAccountScope, useAccountWrite, useText, type AccountScope } from "./hooks";
import { checkName } from "./model";
import { Field } from "../../ui/field";
import { problemText, WriteFailed } from "./parts";

/** MY NAME, as the web's Profile has it: what the household sees, `PATCH /me { displayName }`. */
export function NameScreen() {
  const scope = useAccountScope();
  if (!scope?.me.data) return null;
  return <NameForm key={scope.key} me={scope.me.data} scope={scope} />;
}

function NameForm({ scope, me }: { scope: AccountScope; me: Me }) {
  const t = useText();
  const router = useRouter();
  const write = useAccountWrite(scope);
  const [name, setName] = useState(me.displayName ?? "");
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    if (write.busy) return;
    setProblem(null);
    const checked = checkName(name);
    if (!checked.ok) return setProblem(problemText(t, checked.problem));
    if (checked.value === (me.displayName ?? "")) return router.back();
    const result = await write.run(async () => {
      const next = await updateProfile(scope.api, { displayName: checked.value });
      write.client.setQueryData(meKey(scope.userId), next);
      return next;
    });
    if (result.status !== "done") return;
    AccessibilityInfo.announceForAccessibility(t("common.saved"));
    router.back();
  }

  return (
    <Screen edges={[]}>
      <Field
        autoComplete="given-name"
        autoFocus
        disabled={write.busy}
        label={t("profile.nameLabel")}
        maxLength={40}
        onChange={setName}
        onSubmitEditing={() => void save()}
        error={problem}
        returnKeyType="done"
        textContentType="givenName"
        value={name}
      />
      {write.error ? (
        <WriteFailed
          error={write.error}
          note={write.uncertain ? t("mobile.profile.sameAgain") : null}
          t={t}
        />
      ) : null}
      <Button
        needsConnection
        busy={write.busy}
        label={t("common.save")}
        onPress={() => void save()}
      />
    </Screen>
  );
}
