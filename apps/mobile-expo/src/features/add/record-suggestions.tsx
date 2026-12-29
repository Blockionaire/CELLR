import {
  countryName,
  noEndorsement,
  placeLine,
  RECORD_REASONS,
  safeHttpUrl,
  type CatalogSearchHit,
  type RecordDifference,
  type RecordReason,
  type RecordSuggestion,
} from "@cellr/domain";
import * as WebBrowser from "expo-web-browser";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { Button } from "../../ui/button";
import { ListRow } from "../../ui/list-row";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "./copy";

/**
 * "COULD BE THIS WINE" (the web's `RecordSuggestions`): records of an external source that may be the wine on the
 * label, under a new wine only. A record is never a CELLR wine and never chosen for the person: using one fills in what
 * the label did not say (the domain's record-fill), and the wine is added as their own. The source is credited where
 * its records are shown and where one is used.
 */

type Provider = NonNullable<CatalogSearchHit["provider"]>;

export function RecordSuggestions({
  records,
  onUse,
  t,
}: {
  records: readonly RecordSuggestion[];
  onUse: (hit: CatalogSearchHit) => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  if (records.length === 0) return null;
  const providers = new Map(records.map(({ hit }) => [hit.provider!.id, hit.provider!]));
  return (
    <View style={styles.list}>
      <View style={styles.lines}>
        <Text accessibilityRole="header" variant="title">
          {t("scan.records.title")}
        </Text>
        <Text tone="ink2" variant="small">
          {t("scan.records.body")}
        </Text>
      </View>
      {records.map(({ hit, reasons }) => (
        <ListRow
          key={hit.recordId}
          onPress={() => onUse(hit)}
          subtitle={[
            [
              hit.type ? t(`wineTypes.${hit.type}`) : "",
              placeLine(hit.region, hit.countryCode, locale),
            ]
              .filter(Boolean)
              .join(" · "),
            reasons
              .filter((r): r is RecordReason => (RECORD_REASONS as readonly string[]).includes(r))
              .map((r) => t(`scan.records.reason.${r}`))
              .join(" · "),
          ]
            .filter(Boolean)
            .join("\n")}
          title={`${hit.producer} · ${hit.name}`}
        />
      ))}
      {[...providers.values()].map((provider) => (
        <RecordCredit key={provider.id} provider={provider} t={t} />
      ))}
    </View>
  );
}

/**
 * Above the fields once a record is used: whose details they are, and the way back to the label alone. Its source is
 * credited wherever a record is shown, also when nothing of it is in the fields and it is only compared with them.
 */
export function RecordUsed({
  hit,
  filled,
  onWithout,
  disabled,
  t,
}: {
  hit: CatalogSearchHit;
  /** Some field holds a value of the record. */
  filled: boolean;
  onWithout: () => void;
  disabled: boolean;
  t: Translate;
}) {
  const styles = useStyles();
  const provider = hit.provider!;
  return (
    <View style={styles.list}>
      <Text accessibilityLiveRegion="polite" variant="small">
        {t(filled ? "addBottle.recordNotice" : "bottleCheck.record.nothing", {
          provider: provider.name,
        })}
      </Text>
      <RecordCredit provider={provider} t={t} />
      <Button
        disabled={disabled}
        kind="quiet"
        label={t("bottleCheck.record.without", { provider: provider.name })}
        onPress={onWithout}
      />
    </View>
  );
}

/**
 * At a field where the record says something else: what it says, and one tap to take that. Not announced: several may
 * come at once, and VoiceOver finds each with its field.
 */
export function RecordDiffers({
  difference: { field, value },
  provider,
  onTake,
  disabled,
  t,
}: {
  difference: RecordDifference;
  provider: string;
  onTake: () => void;
  disabled: boolean;
  t: Translate;
}) {
  const locale = useLocale();
  const said =
    field === "type"
      ? t(`wineTypes.${value}`)
      : field === "countryCode"
        ? (countryName(value, locale) ?? value)
        : value;
  return (
    <>
      <Text variant="small">{t("bottleCheck.record.differs", { provider, value: said })}</Text>
      <Button
        disabled={disabled}
        kind="secondary"
        label={t("addBottle.placeCheck.use", { value: said })}
        onPress={onTake}
      />
    </>
  );
}

/** The credit the licence asks for: the source's own attribution, the licence, and that it does not endorse CELLR. */
function RecordCredit({ provider, t }: { provider: Provider; t: Translate }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const locale = useLocale();
  const licence = safeHttpUrl(provider.licenseUrl);
  return (
    <View style={styles.lines}>
      <Text tone="ink2" variant="caption">
        {`${t("scan.records.credit", {
          provider: provider.attribution || provider.name,
          license: provider.license || "—",
          modified: provider.modified ? "yes" : "no",
        })} ${noEndorsement(provider.name, locale === "nl" ? "nl" : "en")}`}
      </Text>
      {licence ? (
        <Button
          kind="quiet"
          label={t("scan.records.licenseLink", { license: provider.license })}
          onPress={() =>
            void WebBrowser.openBrowserAsync(licence, { controlsColor: colors.accentFg }).catch(
              () => undefined,
            )
          }
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  list: { gap: space.md },
  lines: { gap: space.xxs },
}));
