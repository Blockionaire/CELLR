import { useTranslations } from "use-intl";
import { ComingSoon } from "../../../ui/coming-soon";
import { Screen } from "../../../ui/screen";

/** Places (WP6): the list, the flat map, creating, renaming and deleting a place. */
export default function PlacesScreen() {
  const t = useTranslations("mobile.places.comingSoon");
  return (
    <Screen edges={[]}>
      <ComingSoon body={t("body")} icon="square.grid.3x3" title={t("title")} />
    </Screen>
  );
}
