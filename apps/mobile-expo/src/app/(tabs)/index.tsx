import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { ComingSoon } from "../../ui/coming-soon";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";

/** Home (WP7): `GET /home` and `GET /reminders`. Until then, what will be here, and the ways to add a bottle. */
export default function HomeScreen() {
  const t = useTranslations("mobile.home");
  const router = useRouter();
  return (
    <Screen>
      <Text variant="display">{t("title")}</Text>
      <ComingSoon body={t("comingSoon.body")} icon="house" title={t("comingSoon.title")}>
        <Button icon="camera.viewfinder" label={t("scan")} onPress={() => router.push("/scan")} />
        <Button kind="secondary" label={t("addByHand")} onPress={() => router.push("/add")} />
      </ComingSoon>
    </Screen>
  );
}
