import {
  foreignProfile,
  formatDay,
  PROFILE_SCALES,
  profileAction,
  type InsightOutput,
  type VintageInsightView,
} from "@cellr/domain";
import type { UseQueryResult } from "@tanstack/react-query";
import { View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Loading } from "../../ui/loading";
import { Section } from "../../ui/section";
import { Notice, StaleNote } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { fonts, radii, space } from "../../ui/tokens";
import { AskOutcome, SourceLinks, Tags, useInsightAsk } from "./ai-ask";
import type { CellarContext } from "./hooks";
import { Facts, useErrorText } from "./parts";

/**
 * WHAT THE AI CAN TELL ABOUT THIS WINE, as the web's page (apps/web/src/features/cellar/wine-insight.tsx): the stored
 * profile, always marked as an estimate, above the plain facts; how it tastes; what to eat with it. A profile is
 * written once and only when the person asks for it; an older one can be filled in or written again, when the server
 * would do so (`profileAction`).
 */
export function WineProfile({
  context,
  vintageId,
  insight,
}: {
  context: CellarContext;
  vintageId: string;
  insight: UseQueryResult<VintageInsightView>;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const t = useTranslations("insights");
  const tCellar = useTranslations("mobile.cellar");
  const tCommon = useTranslations("common");
  const errorMessage = useErrorText();
  const view = insight.data;
  const ask = useInsightAsk(context, vintageId, "profile", view);

  if (!view)
    return insight.error ? (
      <Notice
        action={{
          label: tCommon("retry"),
          onPress: () => void insight.refetch(),
          busy: insight.isFetching,
        }}
        message={tCellar("ai.failed")}
        note={errorMessage(insight.error)}
        tone="info"
      />
    ) : (
      <Loading label={tCellar("ai.loading")} shape="lines" />
    );
  if (!view.ready) return <Text tone="ink2">{t("notReady")}</Text>;

  const stored = view.insight;
  // In another language than the person's: said, and only that can then be asked for (the rest would stay in it).
  const foreign = foreignProfile(view, locale);
  const rewriteIn = foreign ? (stored?.rewriteIn ?? null) : null;
  const again = foreign ? null : profileAction(view);
  return (
    <View style={styles.stack}>
      {insight.error ? (
        <StaleNote message={errorMessage(insight.error)} stale={tCellar("stale")} />
      ) : null}
      {stored ? (
        <>
          <Profile out={stored.output} />
          {stored.kept === false ? (
            <View style={styles.box}>
              <Text tone="ink2" variant="small">
                {t("notKept")}
              </Text>
            </View>
          ) : null}
          {foreign ? (
            <View style={styles.box}>
              <Text tone="ink2" variant="small">
                {t("writtenIn", { language: t(`languages.${foreign}`) })}
              </Text>
              {rewriteIn ? (
                <Button
                  needsConnection
                  busy={ask.busy}
                  kind="secondary"
                  label={t("rewriteIn", { language: t(`languages.${rewriteIn}`) })}
                  onPress={() => ask.rewrite(rewriteIn)}
                />
              ) : null}
            </View>
          ) : null}
          {again ? (
            <View style={styles.box}>
              <Text tone="ink2" variant="small">
                {t(`${again}Hint`)}
              </Text>
              <Button
                needsConnection
                busy={ask.busy}
                kind="secondary"
                label={t(again)}
                onPress={ask.ask}
              />
            </View>
          ) : null}
          <ProfileNote generatedAt={stored.generatedAt} out={stored.output} />
        </>
      ) : (
        <>
          <Text tone="ink2">{t("intro")}</Text>
          <Button
            needsConnection
            busy={ask.busy}
            icon="sparkles"
            kind="secondary"
            label={ask.busy ? t("thinking") : t("ask")}
            onPress={ask.ask}
          />
        </>
      )}
      <AskOutcome ask={ask} context={context} />
    </View>
  );
}

/** What a stored profile says, the taste and the dishes apart (`TasteSection`, `PairsSection`). */
export function Profile({ out }: { out: InsightOutput }) {
  const styles = useStyles();
  const t = useTranslations("insights");
  const stats: (readonly [string, string])[] = [];
  if (out.abvPercent !== null) stats.push([t("abv"), `${out.abvPercent}%`]);
  if (out.serving)
    stats.push([t("serving"), t("servingValue", { min: out.serving.minC, max: out.serving.maxC })]);
  if (out.decantMinutes !== null)
    stats.push([
      t("decant"),
      out.decantMinutes === 0 ? t("decantNone") : t("decantValue", { minutes: out.decantMinutes }),
    ]);
  return (
    <>
      <Text serif style={styles.italic} variant="title">
        {out.summary}
      </Text>
      {out.style ? (
        <Text tone="bronze" variant="small" weight="medium">
          {out.style}
        </Text>
      ) : null}
      {out.tasting ? <Text tone="ink2">{out.tasting}</Text> : null}
      {out.grapes.length > 0 ? (
        <View style={styles.group}>
          <Eyebrow>{t("grapes")}</Eyebrow>
          <Tags items={out.grapes} />
        </View>
      ) : null}
      {stats.length > 0 ? <Facts rows={stats} /> : null}
      {out.aging ? (
        <View style={styles.group}>
          <Eyebrow>{t("aging")}</Eyebrow>
          <Text>{out.aging}</Text>
        </View>
      ) : null}
    </>
  );
}

/** Where a profile comes from: its pages, and that it is an estimate, how sure, and of which day. Goes with every one. */
export function ProfileNote({ out, generatedAt }: { out: InsightOutput; generatedAt: string }) {
  const locale = useLocale();
  const t = useTranslations("insights");
  return (
    <>
      {out.sources.length > 0 ? <SourceLinks sources={out.sources} /> : null}
      <Text tone="ink2" variant="caption">
        {[
          out.evidence ? t(`evidence.${out.evidence}`) : null,
          t("estimateNote", { level: t(`confidence.${out.confidence}`) }),
          "·",
          t("writtenOn", { day: formatDay(generatedAt, locale) }),
        ]
          .filter(Boolean)
          .join(" ")}
      </Text>
    </>
  );
}

/** Four scales from light to full, then the aroma families with their notes. Only what the profile has. */
export function TasteSection({ out }: { out: InsightOutput | null }) {
  const styles = useStyles();
  const t = useTranslations("insights");
  const structure = out?.structure ?? null;
  const flavors = out?.flavors ?? [];
  if (!structure && flavors.length === 0) return null;
  return (
    <Section title={t("tasteTitle")}>
      {structure
        ? PROFILE_SCALES.map((key) => {
            const value = structure[key];
            if (value === null) return null;
            return (
              <View
                accessibilityLabel={t("scaleValue", { name: t(`scales.${key}.name`), value })}
                accessible
                key={key}
                style={styles.scale}
              >
                <View style={styles.ends}>
                  <Text style={styles.end} tone="ink2" variant="small">
                    {t(`scales.${key}.low`)}
                  </Text>
                  <Text style={[styles.end, styles.last]} tone="ink2" variant="small">
                    {t(`scales.${key}.high`)}
                  </Text>
                </View>
                <View style={styles.track}>
                  <View style={[styles.thumb, { left: `${((value - 1) / 4) * 75}%` }]} />
                </View>
              </View>
            );
          })
        : null}
      {flavors.length > 0 ? (
        <View style={styles.group}>
          <Eyebrow accessibilityRole="header">{t("aromasTitle")}</Eyebrow>
          {flavors.map((flavor) => (
            <View accessible key={flavor.group} style={styles.box}>
              <Text weight="medium">{t(`flavor.${flavor.group}`)}</Text>
              <Text tone="ink2" variant="small">
                {flavor.notes.join(", ")}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      <Text tone="ink2" variant="caption">
        {t("tasteNote")}
      </Text>
    </Section>
  );
}

/** What to eat with it: the kinds of food, then the dishes the profile named. */
export function PairsSection({ out }: { out: InsightOutput | null }) {
  const styles = useStyles();
  const t = useTranslations("insights");
  if (!out || (out.pairingKinds.length === 0 && out.pairings.length === 0)) return null;
  return (
    <Section title={t("pairsTitle")}>
      {out.pairingKinds.length > 0 ? (
        <Tags items={out.pairingKinds.map((kind) => t(`pairKind.${kind}`))} />
      ) : null}
      {out.pairings.length > 0 ? (
        <View style={styles.group}>
          <Eyebrow accessibilityRole="header">{t("pairings")}</Eyebrow>
          <Tags items={out.pairings} />
        </View>
      ) : null}
    </Section>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  stack: { gap: space.lg },
  group: { gap: space.sm },
  italic: { fontFamily: fonts.displayItalic },
  box: {
    gap: space.xs,
    padding: space.md,
    borderRadius: radii.tile,
    backgroundColor: colors.raised,
  },
  scale: { gap: space.xs },
  ends: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  end: { flexShrink: 1 },
  last: { textAlign: "right" },
  track: { height: 10, borderRadius: radii.pill, backgroundColor: colors.raised },
  thumb: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: "25%",
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
}));
