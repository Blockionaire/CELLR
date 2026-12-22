import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { meKey } from "../../api/keys";
import { useSignOut } from "../../features/account/use-sign-out";
import { getRuntime, type Runtime } from "../../runtime";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";

/**
 * Signed in, but no household yet (the root layout's guard). WP7 builds the real onboarding here. Until then the
 * person is not stuck: they can make or join a household on the web, check again, or sign out.
 */
export default function OnboardingScreen() {
  const result = getRuntime();
  if (!result.ok) return null;
  return <Onboarding runtime={result.runtime} />;
}

function Onboarding({ runtime }: { runtime: Runtime }) {
  const t = useTranslations("mobile");
  const client = useQueryClient();
  const [checking, setChecking] = useState(false);
  const { signingOut, signOut } = useSignOut(runtime);
  const userId = runtime.session.getSnapshot().userId;
  const checkAgain = async () => {
    setChecking(true);
    try {
      if (userId) await client.refetchQueries({ queryKey: meKey(userId) });
    } finally {
      setChecking(false);
    }
  };
  return (
    <Screen contentStyle={{ justifyContent: "center" }}>
      <Icon name="house" size={34} />
      <Text variant="display">{t("onboarding.title")}</Text>
      <Text tone="ink2">{t("onboarding.body")}</Text>
      <Button
        busy={checking}
        label={t("onboarding.checkAgain")}
        onPress={() => void checkAgain()}
      />
      <Button
        busy={signingOut}
        kind="quiet"
        label={signingOut ? t("shell.signingOut") : t("shell.signOut")}
        onPress={() => void signOut()}
      />
    </Screen>
  );
}
