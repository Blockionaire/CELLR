import {
  currentValueCents,
  currentValueCurrency,
  formatDay,
  formatOwnDay,
  formatMoney,
  formatRoughMoney,
  missingForPrice,
  myValueText,
  parseMoneyToCents,
  sizeUnsure,
  valueBasisOf,
  valueSizeUnsure,
  valueWordsOf,
  type PriceMiss,
  type PriceMissing,
  type VintageInsightView,
  type WineSummary,
  worthAgainstPaid,
  yearsText,
} from "@cellr/domain";
import { useState, type ComponentRef, type Ref } from "react";
import { View, type Text as NativeText } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { linksOf } from "../../offline/copy-format";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Section } from "../../ui/section";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { makerText } from "../add/check-list";
import { useText } from "../places/hooks";
import { UntilFetched } from "../../ui/until-fetched";
import { AskOutcome, SourceLinks, useInsightAsk } from "./ai-ask";
import { useWrite, type CellarContext } from "./hooks";
import { useErrorText } from "./parts";
import { trustWords } from "./value-trust";

/** Said of which vintage, and what: "Look it up anyway" is remembered until the app is closed, not asked each time. */
const lookedAnyway = new Set<string>();

/**
 * WHAT A BOTTLE IS WORTH NOW, as the web's page: the household's own number if it gave one, else the latest value
 * looked up on the web with the pages it came from, and how it moved. Looked up only for a tap, and at most once a
 * month, and two weeks after a lookup that found no price (the server's rule: `nextValuationAt`). One's own value needs
 * no AI and no consent.
 */
export function WorthSection({
  context,
  vintageId,
  title,
  view,
  fetching,
  averageCents,
  wine,
  year,
  onFill,
  onSaid,
  headingRef,
}: {
  context: CellarContext;
  vintageId: string;
  /** The wine and its vintage, over the sheets. */
  title: string;
  view: VintageInsightView | undefined;
  /** Whether that is being fetched. */
  fetching: boolean;
  /** What the household paid per bottle on average. */
  averageCents: number | null;
  wine: Pick<WineSummary, "producer" | "type">;
  year: number | null;
  onFill: MissingFill;
  onSaid: (message: string) => void;
  /** Its title, for moving VoiceOver's focus there when the page jumps to it. */
  headingRef?: Ref<ComponentRef<typeof NativeText>> | undefined;
}) {
  const t = useTranslations("insights");
  const tCellar = useTranslations("mobile.cellar");
  const locale = useLocale();
  const ask = useInsightAsk(context, vintageId, "value", view);
  const [sheet, setSheet] = useState<"own" | "about" | null>(null);
  const missing = missingForPrice(wine, year);
  /** The first tap says what is missing, the next one looks up. */
  const [told, setTold] = useState(false);
  const saying = missing !== null && told;
  const known = missing && `${vintageId} ${missing.maker} ${missing.year}`;
  const lookup = () => {
    if (known && !told && !lookedAnyway.has(known)) return setTold(true);
    if (known) lookedAnyway.add(known);
    ask.ask();
  };
  if (!view?.ready) return null;
  const looked = view.valuation !== null;
  return (
    <Section headingRef={headingRef} title={t("valueTitle")}>
      <WorthFacts view={view} />
      {view.priceMiss ? <Missed miss={view.priceMiss} /> : null}
      {currentValueCents(view) !== null ? (
        <Button kind="quiet" label={tCellar("ai.aboutValue")} onPress={() => setSheet("about")} />
      ) : null}
      {!view.valuationsReady ? null : view.nextValuationAt === null ? (
        <>
          {saying ? (
            <PriceMissingNote missing={missing} onFill={onFill} producer={wine.producer} />
          ) : null}
          <Button
            needsConnection
            busy={ask.busy}
            icon="magnifyingglass"
            kind={looked ? "quiet" : "secondary"}
            label={
              ask.busy
                ? t("valueLooking")
                : t(saying ? "valueAnyway" : looked ? "valueAgain" : "valueLookup")
            }
            onPress={lookup}
          />
        </>
      ) : (
        <Text tone="ink2" variant="caption">
          {t("valueAgainFrom", { day: formatDay(view.nextValuationAt, locale) })}
        </Text>
      )}
      <AskOutcome ask={ask} context={context} />
      <UntilFetched fetching={fetching} part="insight" vintageId={vintageId}>
        {(off) => (
          <Button
            needsConnection
            disabled={off}
            kind="secondary"
            label={t(view.myValueCents === null ? "valueSet" : "valueChange")}
            onPress={() => setSheet("own")}
          />
        )}
      </UntilFetched>
      {sheet === "own" ? (
        <OwnValueSheet
          context={context}
          onClose={() => setSheet(null)}
          onSaved={() => {
            setSheet(null);
            onSaid(t("valueSaved"));
          }}
          title={title}
          view={view}
          vintageId={vintageId}
        />
      ) : null}
      {sheet === "about" ? (
        <ValueSheet
          averageCents={averageCents}
          onClose={() => setSheet(null)}
          title={title}
          view={view}
        />
      ) : null}
    </Section>
  );
}

/** Where what a look-up would miss is put right. */
interface MissingFill {
  /** Null without a bottle: there is no vintage to fill in then. */
  year: (() => void) | null;
  maker: () => void;
  /** Whether `maker` leads to a field for the producer; else to the sheet that moves the bottles to another wine. */
  correct: boolean;
}

/** Before a look-up: what is missing, what that does to the price, and where to put it right. */
export function PriceMissingNote({
  missing,
  producer,
  onFill,
}: {
  missing: PriceMissing;
  producer: string;
  onFill: MissingFill;
}) {
  const t = useText();
  const says = [
    ...(missing.maker
      ? [
          makerText(producer, missing.maker, t),
          onFill.correct ? t("insights.valueWrongMaker") : t("insights.valueNoMaker"),
        ]
      : []),
    ...(missing.year ? [t("insights.valueNoYear")] : []),
  ];
  return (
    <>
      <Notice message={says.join(" ")} tone="info" />
      {missing.maker ? (
        <Button
          needsConnection
          kind="secondary"
          label={onFill.correct ? t("insights.valueFixMaker") : t("insights.valueFillMaker")}
          onPress={onFill.maker}
        />
      ) : null}
      {missing.year && onFill.year ? (
        <Button
          needsConnection
          kind="secondary"
          label={t("insights.valueFillYear")}
          onPress={onFill.year}
        />
      ) : null}
    </>
  );
}

/** The value, what it rests on, how sure it is, its pages, when it was looked up and how it went. Looks nothing up. */
function WorthFacts({ view }: { view: VintageInsightView }) {
  const styles = useStyles();
  const tAny = useText();
  const [now] = useState(() => Date.now());
  const t = useTranslations("insights");
  const locale = useLocale();
  // The value, its range and its history in the currency they were made in, never relabelled (money.ts).
  const money = (cents: number) => formatMoney(cents, currentValueCurrency(view), locale);
  const historyMoney = (cents: number) =>
    formatMoney(cents, view.valuation?.currency ?? view.currency, locale);
  const worth = currentValueCents(view);
  if (worth === null) return view.priceMiss ? null : <Text tone="ink2">{t("valueNone")}</Text>;
  const words = valueWordsOf(view);
  const estimated = view.myValueCents === null;
  const looked = estimated ? view.valuation : null;
  const links = linksOf(looked?.sources ?? []);
  const trust = trustWords(tAny, view, { locale, now });
  const basis = looked ? looked.basis : estimated ? view.insight?.output.value?.basis : null;
  return (
    <>
      <View accessible style={styles.worth}>
        <Text variant="display">{money(worth)}</Text>
        <Text tone="ink2">{t("perBottle")}</Text>
      </View>
      {words ? (
        <Text tone="ink2" variant="small">
          {words.key === "valueMine"
            ? t("valueMine")
            : "priceCents" in words
              ? t(words.key, { price: money(words.priceCents) })
              : t(words.key, { low: money(words.lowCents), high: money(words.highCents) })}
        </Text>
      ) : null}
      {valueSizeUnsure(view) ? <Text variant="small">{t("valueSizeUnsure")}</Text> : null}
      {trust.length > 0 ? (
        <Text tone="ink2" variant="small">
          {trust.join(" ")}
        </Text>
      ) : null}
      {basis ? <Text variant="small">{basis}</Text> : null}
      {looked ? (
        <View style={styles.group}>
          {links.length > 0 ? (
            <>
              <Eyebrow accessibilityRole="header">{t("valueSources")}</Eyebrow>
              <Text tone="ink2" variant="caption">
                {t("valueSourcesNote")}
              </Text>
              <SourceLinks sources={links} />
            </>
          ) : looked.sources.length > 0 ? null : ( // there are pages, but a saved copy leaves the links out
            <Text tone="ink2" variant="caption">
              {t("valueNoSources")}
            </Text>
          )}
          <Text tone="ink2" variant="caption">
            {t("valueAsOf", { day: formatOwnDay(looked.valuedAt, locale) })}
          </Text>
        </View>
      ) : null}
      {view.valueHistory.length > 1 ? (
        <View style={styles.group}>
          <Eyebrow accessibilityRole="header">{t("valueHistory")}</Eyebrow>
          {[...view.valueHistory].reverse().map((point) => (
            <View accessible key={point.valuedAt} style={styles.point}>
              <Text tone="ink2" variant="small">
                {formatOwnDay(point.valuedAt, locale)}
              </Text>
              <Text variant="small">{historyMoney(point.cents)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

/**
 * The latest lookup found no price: when that was, and what OTHER vintages cost when the pages said so, with those pages.
 * Never where the value stands, and never counted.
 */
function Missed({ miss }: { miss: PriceMiss }) {
  const styles = useStyles();
  const t = useTranslations("insights");
  const locale = useLocale();
  const other = miss.otherVintages;
  return (
    <View style={styles.group}>
      <Text tone="ink2">{t("valueMissed", { day: formatOwnDay(miss.lookedUpAt, locale) })}</Text>
      {other ? (
        <>
          <Text variant="small">
            {t("valueOtherVintages", {
              price: formatRoughMoney(other.cents, other.currency, locale),
            })}
            {sizeUnsure(other.sources) ? ` ${t("valueSizeUnsure")}` : ""}
          </Text>
          <Text tone="ink2" variant="caption">
            {t("valueOtherVintagesNote", { years: yearsText(other) })}
          </Text>
          <SourceLinks sources={linksOf(other.sources)} />
        </>
      ) : null}
    </View>
  );
}

function OwnValueSheet({
  context,
  vintageId,
  title,
  view,
  onClose,
  onSaved,
}: {
  context: CellarContext;
  vintageId: string;
  title: string;
  view: VintageInsightView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("insights");
  const tCellar = useTranslations("mobile.cellar");
  const locale = useLocale();
  const errorMessage = useErrorText();
  const [text, setText] = useState(() => myValueText(view.myValueCents, locale));
  const [problem, setProblem] = useState<string | null>(null);
  const save = useWrite<VintageInsightView>();
  const busy = save.state.status === "pending";
  const send = async (cents: number | null) => {
    const outcome = await save.run(() => context.writes.saveMyValue(vintageId, cents));
    if (outcome.status === "done") onSaved();
  };
  const submit = () => {
    if (busy) return;
    const cents = parseMoneyToCents(text);
    if (cents === undefined) {
      setProblem(t("valueError"));
      return;
    }
    setProblem(null);
    void send(cents);
  };
  return (
    <Sheet
      footer={
        <>
          <Button needsConnection busy={busy} label={t("valueSave")} onPress={submit} />
          {view.myValueCents !== null ? (
            <Button
              needsConnection
              disabled={busy}
              kind="quiet"
              label={t("valueClear")}
              onPress={() => void send(null)}
            />
          ) : null}
        </>
      }
      locked={busy}
      onClose={onClose}
      open
      subtitle={title}
      title={t("valueTitle")}
    >
      <Field
        autoComplete="off"
        error={problem}
        hint={t("myValueHint")}
        keyboardType="decimal-pad"
        label={t("myValueLabel", { currency: view.currency })}
        onChange={setText}
        value={text}
      />
      {save.state.status === "failed" ? (
        <Notice
          message={errorMessage(save.state.error)}
          note={save.state.uncertain ? tCellar("save.uncertain") : null}
        />
      ) : null}
    </Sheet>
  );
}

/**
 * The web's own screen of the value (apps/web/src/features/cellar/value-sheet.tsx), opened from "About this value"
 * and from the worth tile at a glance: its kind as a chip, the value with its range, what it rests on, its pages as
 * chips that open the shop, when it was looked up and how it went; then what was paid, kept apart, what a value
 * depends on, and (with `onManage`) the way to the page's own part, where it is changed or looked up. Looks nothing
 * up.
 */
export function ValueSheet({
  view,
  title,
  averageCents,
  onClose,
  onManage,
}: {
  view: VintageInsightView | undefined;
  title: string;
  averageCents: number | null;
  onClose: () => void;
  onManage?: (() => void) | undefined;
}) {
  const styles = useStyles();
  const tInsights = useTranslations("insights");
  const t = useTranslations("valueDetail");
  return (
    <Sheet onClose={onClose} open subtitle={title} title={tInsights("valueTitle")}>
      {view?.ready ? (
        <ValueBody averageCents={averageCents} onManage={onManage} view={view} />
      ) : (
        <Text style={styles.center} tone="ink2" variant="small">
          {t("loading")}
        </Text>
      )}
    </Sheet>
  );
}

function ValueBody({
  view,
  averageCents,
  onManage,
}: {
  view: VintageInsightView;
  averageCents: number | null;
  onManage: (() => void) | undefined;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const t = useTranslations("valueDetail");
  const tInsights = useTranslations("insights");
  const kind = valueBasisOf(view);
  const worth = currentValueCents(view);
  // What was paid is in the household's currency, the worth in its own: compared only when they are the same.
  const money = (cents: number) => formatMoney(cents, view.currency, locale);
  const delta = worthAgainstPaid(
    { cents: worth, currency: currentValueCurrency(view) },
    { cents: averageCents, currency: view.currency },
  );
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    signDisplay: "exceptZero",
    maximumFractionDigits: 0,
  });
  return (
    <View style={styles.sheetBody}>
      <View style={styles.group}>
        {kind ? (
          <View style={styles.kind}>
            <Text tone={kind === "own" ? "ink2" : "bronze"} variant="caption" weight="medium">
              {t(`kind.${kind}`)}
            </Text>
          </View>
        ) : null}
        <WorthFacts view={view} />
        {kind && worth !== null ? <Text tone="ink2">{t(`method.${kind}`)}</Text> : null}
      </View>
      {averageCents !== null ? (
        <View style={styles.group}>
          <Eyebrow accessibilityRole="header">{t("paidTitle")}</Eyebrow>
          <Text>{t("paidAverage", { price: money(averageCents) })}</Text>
          {delta !== null && Math.round(delta * 100) !== 0 ? (
            <Text tone="ink2" variant="small">
              {`${percent.format(delta)} ${t(kind === "own" ? "diffOwn" : "diffEstimate")}`}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={styles.group}>
        <Eyebrow accessibilityRole="header">{t("factorsTitle")}</Eyebrow>
        {(["producer", "vintage", "rarity", "condition", "channel"] as const).map((key) => (
          <Text key={key}>{`•  ${t(`factors.${key}`)}`}</Text>
        ))}
        <Text tone="ink2" variant="small">
          {t("notAnOffer")}
        </Text>
      </View>
      {onManage ? (
        <Button
          kind="secondary"
          label={worth === null ? tInsights("valueSet") : t("manage")}
          onPress={onManage}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  sheetBody: { gap: space.xl },
  center: { textAlign: "center" },
  // the web's chip: "Your own value" or how the estimate was reached
  kind: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radii.pill,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 2,
    marginBottom: space.xs,
  },
  group: { gap: space.sm },
  worth: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: space.sm },
  point: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: space.md },
}));
