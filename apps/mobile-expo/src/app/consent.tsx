import { useTranslations } from "use-intl";
import { ComingSoon } from "../ui/coming-soon";
import { Screen } from "../ui/screen";

/** Label reading (WP3): what a scan sends and to whom, asked before the first scan and withdrawable here. */
export default function ConsentScreen() {
  const t = useTranslations("mobile.consent.comingSoon");
  return (
    <Screen edges={["bottom"]}>
      <ComingSoon body={t("body")} icon="text.viewfinder" title={t("title")} />
    </Screen>
  );
}
