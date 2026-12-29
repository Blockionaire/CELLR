import type { PlacedBottle } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useAnnounce } from "../../ui/announce";
import { Card } from "../../ui/card";
import { ListRow } from "../../ui/list-row";
import { Text } from "../../ui/text";
import type { Translate } from "./copy";
import { wineLine } from "./model";

/** The rows shown at once; the rest is a number until those are moved. */
const SHOWN = 8;

/** The bottles that stand in the part that would go, each a tap away from another spot. Asked, never done for them. */
export function WontFit({ bottles, t }: { bottles: readonly PlacedBottle[]; t: Translate }) {
  const router = useRouter();
  const count = bottles.length;
  const title = t("mobile.places.edit.wontFitTitle", { count });
  useAnnounce(title);
  return (
    <Card>
      <Text accessibilityRole="header" variant="title">
        {title}
      </Text>
      <Text tone="ink2" variant="small">
        {t("mobile.places.edit.wontFitBody", { count })}
      </Text>
      {bottles.slice(0, SHOWN).map((bottle) => (
        <ListRow
          accessibilityHint={t("mobile.places.edit.wontFitHint")}
          key={bottle.bottleId}
          onPress={() =>
            router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } })
          }
          subtitle={t("vintage.spot", { row: bottle.row!, col: bottle.col! })}
          title={wineLine(bottle)}
        />
      ))}
      {count > SHOWN ? (
        <Text tone="ink2" variant="small">
          {t("mobile.places.edit.wontFitMore", { count: count - SHOWN })}
        </Text>
      ) : null}
    </Card>
  );
}
