import { formatDay, type TastingView } from "@cellr/domain";
import { View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useStarsNumber } from "../../i18n/stars";
import { Button } from "../../ui/button";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { ReportButton } from "../report/report-button";
import type { CellarContext } from "./hooks";
import { Stars } from "./parts";

/**
 * One person's verdict: who, the stars, the words, the note. Someone else's can be reported. `about`: which vintage it
 * was, where that does not speak for itself (a wish's card, which shows those of every vintage).
 */
export function TastingItem({
  context,
  tasting,
  onEdit,
  about,
}: {
  context: CellarContext;
  tasting: TastingView;
  onEdit?: (() => void) | undefined;
  about?: string | undefined;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const t = useTranslations("tasting");
  const number = useStarsNumber();
  const who = tasting.mine ? t("you") : (tasting.userName ?? t("someone"));
  const words = tasting.descriptors.map((d) => t(`descriptors.${d}`));
  const when = [about, formatDay(tasting.tastedAt, locale)].filter(Boolean);
  return (
    <View style={styles.tasting}>
      <View
        accessibilityLabel={[
          who,
          tasting.score === null ? null : t("rated", { stars: number.score(tasting.score) }),
          when.join(", "),
          words.join(", "),
          tasting.note,
        ]
          .filter(Boolean)
          .join(". ")}
        accessible
        style={styles.group}
      >
        <View style={styles.between}>
          <View style={styles.inline}>
            <Text variant="small" weight="medium">
              {who}
            </Text>
            {tasting.score !== null ? <Stars score={tasting.score} size={14} withNumber /> : null}
          </View>
          <Text tone="ink2" variant="caption">
            {when.join(" · ")}
          </Text>
        </View>
        {words.length > 0 ? (
          <Text tone="ink2" variant="small">
            {words.join(" · ")}
          </Text>
        ) : null}
        {tasting.note ? <Text>{tasting.note}</Text> : null}
      </View>
      {onEdit ? (
        <Button needsConnection kind="quiet" label={t("edit")} onPress={onEdit} />
      ) : (
        <ReportButton
          api={context.runtime.api}
          target={{
            kind: "tasting",
            id: tasting.id,
            written: Boolean(tasting.note?.trim()),
            authorId: tasting.mine ? context.userId : tasting.userId,
            householdId: context.householdId,
            refs: { vintage: tasting.vintageId, bottle: tasting.bottleId },
          }}
          userId={context.userId}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  tasting: {
    gap: space.xs,
    padding: space.lg,
    borderRadius: radii.tile,
    backgroundColor: colors.raised,
  },
  group: { gap: space.sm },
  inline: { flexDirection: "row", alignItems: "center", gap: space.xs + 2 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: space.md,
  },
}));
