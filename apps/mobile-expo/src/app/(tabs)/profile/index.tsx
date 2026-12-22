import { useRouter } from "expo-router";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { useSignOut } from "../../../features/account/use-sign-out";
import { getRuntime, type Runtime } from "../../../runtime";
import { Button } from "../../../ui/button";
import { Card } from "../../../ui/card";
import { ComingSoon } from "../../../ui/coming-soon";
import { ListRow } from "../../../ui/list-row";
import { Screen } from "../../../ui/screen";

/**
 * Profile (WP8): households, language, the WP2 pages, feedback and deleting the account. Until then: the rows that
 * lead to PIN sign-in (WP1) and label reading (WP3), and signing out, which works.
 */
export default function ProfileScreen() {
  const result = getRuntime();
  if (!result.ok) return null; // signed out: the guard is about to take this screen away
  return <Profile runtime={result.runtime} />;
}

function Profile({ runtime }: { runtime: Runtime }) {
  const t = useTranslations("mobile");
  const router = useRouter();
  const { signingOut, signOut } = useSignOut(runtime);
  return (
    <Screen edges={[]}>
      <Card>
        <ListRow
          icon="lock"
          onPress={() => router.push("/profile/security")}
          title={t("profile.security")}
        />
        <ListRow
          icon="text.viewfinder"
          onPress={() => router.push("/consent")}
          title={t("profile.labelReading")}
        />
      </Card>
      <ComingSoon
        body={t("profile.comingSoon.body")}
        icon="person.crop.circle"
        title={t("profile.comingSoon.title")}
      />
      <View>
        <Button
          busy={signingOut}
          kind="secondary"
          label={signingOut ? t("shell.signingOut") : t("shell.signOut")}
          onPress={() => void signOut()}
        />
      </View>
    </Screen>
  );
}
