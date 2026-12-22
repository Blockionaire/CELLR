import { useTranslations } from "use-intl";
import { ComingSoon } from "../../../ui/coming-soon";
import { Screen } from "../../../ui/screen";

/** Sign-in and security (WP1): signing in with a PIN, setting and removing it. */
export default function SecurityScreen() {
  const t = useTranslations("mobile.security.comingSoon");
  return (
    <Screen edges={[]}>
      <ComingSoon body={t("body")} icon="lock" title={t("title")} />
    </Screen>
  );
}
