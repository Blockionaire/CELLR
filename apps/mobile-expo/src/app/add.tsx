import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { Button } from "../ui/button";
import { ComingSoon } from "../ui/coming-soon";
import { Screen } from "../ui/screen";

/** Add a bottle by hand (WP5): catalogue search, then the place picker. Until then, the way to the scanner. */
export default function AddScreen() {
  const t = useTranslations("mobile");
  const router = useRouter();
  return (
    <Screen edges={["bottom"]}>
      <ComingSoon body={t("add.comingSoon.body")} icon="plus" title={t("add.comingSoon.title")}>
        <Button
          icon="camera.viewfinder"
          label={t("home.scan")}
          onPress={() => router.replace("/scan")}
        />
      </ComingSoon>
    </Screen>
  );
}
