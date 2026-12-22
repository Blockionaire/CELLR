import { useTranslations } from "use-intl";
import { ComingSoon } from "../../ui/coming-soon";
import { Screen } from "../../ui/screen";

/** One wine (WP4): `GET /cellar/:vintageId`, its bottles, drink window, tasting notes and actions. */
export default function WineScreen() {
  const t = useTranslations("mobile.cellar.wineComingSoon");
  return (
    <Screen edges={["bottom"]}>
      <ComingSoon body={t("body")} icon="wineglass" title={t("title")} />
    </Screen>
  );
}
