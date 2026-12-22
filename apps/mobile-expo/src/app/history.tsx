import { useTranslations } from "use-intl";
import { ComingSoon } from "../ui/coming-soon";
import { Screen } from "../ui/screen";

/** History (WP4): `GET /cellar/history`, the bottles that were opened. */
export default function HistoryScreen() {
  const t = useTranslations("mobile.cellar.historyComingSoon");
  return (
    <Screen edges={["bottom"]}>
      <ComingSoon body={t("body")} icon="clock.arrow.circlepath" title={t("title")} />
    </Screen>
  );
}
