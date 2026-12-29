import {
  checkListOf,
  countryName,
  inCellarOf,
  placeLine,
  recordDifferences,
  type ResolveReason,
  type ScanResult,
  type WineSummary,
} from "@cellr/domain";
import type { ReactNode, RefObject } from "react";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import { View, type TextInputInstance } from "react-native";
import { useLocale } from "use-intl";
import type { ScanFlow } from "../../scan/flow";
import {
  conflictsOf,
  creditOf,
  existingOrigins,
  fieldsProblem,
  groupedSources,
  nearlyOwn,
  newWineOrigins,
  offeredBy,
  recordOf,
  recordsOf,
  reviewOf,
  takeFromRecord,
  vintageSource,
  whyOf,
  withoutRecord,
  withRecord,
  type Review,
} from "../../scan/review";
import type { ScanDraft } from "../../scan/store";
import { say } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Icon } from "../../ui/icon";
import { Reveal } from "../../ui/reveal";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { CheckList } from "./check-list";
import { unreadText, type Translate } from "./copy";
import { parseYear, typedYear } from "./details";
import {
  NewWineFields,
  WineOption,
  YearCheck,
  yearErrorText,
  YearField,
  type GoTo,
} from "./fields";
import { useOwnCellar, type AddScope } from "./hooks";
import { OwnWineSearch } from "./own-wine-search";
import { fieldsAfterSearch, searchStart } from "./own-wines";
import { RecordSuggestions, RecordUsed } from "./record-suggestions";

/**
 * THE REVIEW AFTER A SCAN (the web's `ScanReview`, for one bottle): what the label says, and how sure each part is.
 * The rules are in scan/review.ts; this only shows them and passes the person's changes to the flow (scan/flow.ts:
 * `choose`, `editNew`, `setYear`), so the draft, its key and its save stay the flow's. A photo of a batch scan
 * (scan/batch.ts) is reviewed the same way, through the same three changes bound to that photo.
 *
 * A wine the household has already stays one wine: every wine offered says how many there are in the cellar and why it
 * is offered; a new wine that is nearly one of theirs says so under its fields; and they can search their own wines.
 *
 * Above the wine stands what was checked of it (check-list.tsx), as soon as there is a wine: a line that asks for a look
 * leads to its field. It is worked out from what is in the form, so there is nothing to wait for and nothing to skip.
 */

/** What the review reads of a scan: the single scan's draft, or one photo of a batch. */
export type ReviewDraft = Pick<
  ScanDraft,
  "choice" | "fields" | "record" | "editingNew" | "year" | "saved"
> & {
  /** Something of it is on its way (a reading, a save): nothing can be changed meanwhile. */
  busy: string | null;
};

/** The changes the review passes on. */
export type ReviewActions = Pick<ScanFlow, "choose" | "editNew" | "setYear">;

const NONE: readonly WineSummary[] = [];

/* The three blocks (what was found, the wine, what is still asked) rise one after another, as on the web. */
export function ScanReview({
  draft,
  result,
  flow,
  scope,
  t,
  footer,
  focus = null,
  wineLockedNote = null,
  made = NONE,
  nonVintage,
}: {
  draft: ReviewDraft;
  result: ScanResult;
  flow: ReviewActions;
  scope: AddScope;
  t: Translate;
  /** Under the review: the save, its failures and the ways out. Told whether the vintage is one yet. */
  footer: (vintageReady: boolean) => ReactNode;
  /** Opened for one field (a batch photo's card named what is missing): the keyboard comes up on it. */
  focus?: "producer" | "name" | "year" | null;
  /**
   * The wine can no longer be changed, only the vintage and what is under it (a batch photo whose new wine was made
   * already, on an add that did not go through): said in this note.
   */
  wineLockedNote?: string | null;
  /** Wines this batch made: the household's too, also before the cellar was read again. */
  made?: readonly WineSummary[];
  /** Whether no year means non-vintage; left out, the label says so. */
  nonVintage?: boolean | undefined;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const review = useMemo(() => reviewOf(result), [result]);
  const own = useOwnCellar(scope);
  /** Theirs, those this batch just made included. */
  const known = useMemo(() => {
    const ids = new Set(own.wines.map((w) => w.id));
    return [...own.wines, ...made.filter((w) => !ids.has(w.id))];
  }, [made, own.wines]);
  const [searching, setSearching] = useState(false);
  // The vintage as typed: a year that is not one yet keeps the save off (the flow holds only a real year or NV).
  const [yearText, setYearText] = useState(() => (draft.year === null ? "" : String(draft.year)));
  const [nv, setNv] = useState(
    () => draft.year === null && (nonVintage ?? Boolean(result.facts?.nonVintage)),
  );
  // As on the web: a vintage, or NV. A year the label did not give is typed or set to NV first.
  const vintageReady = parseYear(yearText, nv) !== undefined;
  // a vintage that was hard to read is asked about until the person says it is right, or changes it
  const [yearSure, setYearSure] = useState(() => vintageSource(result) !== "labelCheck");
  // a label that was hard to read: until the person says they looked
  const [labelSeen, setLabelSeen] = useState(false);
  const [goTo, setGoTo] = useState<GoTo | null>(null);
  const yearInput = useRef<TextInputInstance>(null);
  const locked = draft.busy !== null || draft.saved !== null;
  const wineLocked = locked || wineLockedNote !== null;
  const status = statusText(t, review, result);
  const chosen = draft.choice?.kind === "existing" ? draft.choice.wine : null;
  // an external source's record used for the new wine: what it filled in, and where the label says something else
  const used = draft.record;
  const record = recordOf(result, used);
  const origins = newWineOrigins(review, draft.fields, used);
  const wineLine = (w: WineSummary) => `${w.producer} · ${w.name}`;
  // what it is; whether it is in the cellar already; and why it is offered
  const detailOf = (w: WineSummary, why: ResolveReason[] = whyOf(result, w.id)) => {
    const bottles = own.bottles.get(w.id) ?? 0;
    return [
      [t(`wineTypes.${w.type}`), placeLine(w.region, w.countryCode, locale)]
        .filter(Boolean)
        .join(" · "),
      bottles > 0 ? t("addBottle.inCellar", { count: bottles }) : "",
      why.map((reason) => t(`scan.why.${reason}`)).join(" · "),
    ]
      .filter(Boolean)
      .join("\n");
  };
  // compared with the whole cellar: after the key is drawn, never before it
  const typed = useDeferredValue(draft.fields);
  const near = useMemo(
    () => (draft.editingNew && !wineLocked ? nearlyOwn(typed, known, offeredBy(review)) : []),
    [draft.editingNew, known, review, typed, wineLocked],
  );
  const lines =
    chosen || draft.editingNew
      ? checkListOf({
          fields: draft.editingNew ? draft.fields : null,
          label:
            review.status === "unread"
              ? "unread"
              : review.hardToRead && !labelSeen
                ? "hard"
                : "read",
          year: typedYear(yearText, nv),
          yearUnsure: !yearSure,
          inCellar: inCellarOf(
            draft.editingNew ? draft.fields : chosen!,
            { ...own, wines: known },
            near.length,
          ),
        })
      : [];
  // there as it opens (a photo's card led here for it): the first thing to answer. Otherwise it comes and goes with
  // what is typed, and stands under the fields, so that they do not move under the finger.
  const [nearFirst] = useState(near.length > 0);
  const nearly =
    near.length > 0 ? (
      <View style={styles.list}>
        <View style={styles.near}>
          <Text accessibilityLiveRegion="polite" variant="title">
            {t("scan.chooseTitle")}
          </Text>
          <Text tone="ink2" variant="small">
            {t("scan.chooseBody")}
          </Text>
        </View>
        {near.map(({ wine, reasons }) => (
          <WineOption
            detail={detailOf(wine, reasons)}
            key={wine.id}
            onPress={() => flow.choose({ kind: "existing", wine })}
            selected={false}
            title={wineLine(wine)}
          />
        ))}
      </View>
    ) : null;

  return (
    <View style={styles.review}>
      <Reveal>
        <View accessible style={styles.status}>
          {review.status === "found" ? <Icon name="checkmark.circle.fill" size={26} /> : null}
          <View style={styles.statusText}>
            <Text accessibilityLiveRegion="polite" variant="headline">
              {status.title}
            </Text>
            <Text tone="ink2">{status.body}</Text>
            {review.hardToRead && lines.length === 0 ? (
              <Text variant="small">{t("scan.hardToRead")}</Text>
            ) : null}
          </View>
        </View>
      </Reveal>

      {lines.length > 0 && draft.saved === null ? (
        <Reveal index={1}>
          <CheckList
            disabled={locked}
            fields={draft.editingNew ? draft.fields : null}
            lines={lines}
            onFix={(patch) => flow.editNew({ ...draft.fields, ...patch })}
            onSeen={() => setLabelSeen(true)}
            onGo={(field) => {
              if (field === "year") yearInput.current?.focus();
              else setGoTo((was) => ({ field, n: (was?.n ?? 0) + 1 }));
            }}
            t={t}
            wineDisabled={wineLocked}
          />
        </Reveal>
      ) : null}

      <Reveal index={1}>
        <Card>
          <Eyebrow accessibilityRole="header">{t("scan.review.wineTitle")}</Eyebrow>
          {wineLockedNote ? <Text variant="small">{wineLockedNote}</Text> : null}

          {review.offered.length > 0 ? (
            <View accessibilityRole="radiogroup" style={styles.list}>
              {review.offered.map((wine) => (
                <WineOption
                  detail={detailOf(wine)}
                  disabled={wineLocked}
                  key={wine.id}
                  onPress={() => flow.choose({ kind: "existing", wine })}
                  selected={!draft.editingNew && chosen?.id === wine.id}
                  title={wineLine(wine)}
                />
              ))}
            </View>
          ) : null}

          {chosen && !review.offered.some((w) => w.id === chosen.id) && !draft.editingNew ? (
            <View accessible style={styles.chosen}>
              <Text variant="title">{wineLine(chosen)}</Text>
              <Text tone="ink2" variant="small">
                {detailOf(chosen)}
              </Text>
            </View>
          ) : null}

          {chosen && !draft.editingNew ? <Sources result={result} t={t} wine={chosen} /> : null}
          {!chosen && !draft.editingNew && review.match && !review.reliable ? (
            <Sources conflictsOnly result={result} t={t} wine={review.match} />
          ) : null}

          {draft.editingNew ? (
            <View style={styles.list}>
              {nearFirst ? nearly : null}
              {review.status !== "new" && review.status !== "unread" ? (
                <Text variant="title">{t("scan.newTitle")}</Text>
              ) : null}
              {record && used ? (
                <RecordUsed
                  disabled={wineLocked}
                  filled={creditOf(used) !== null}
                  hit={record}
                  onWithout={() => flow.editNew(withoutRecord(draft.fields, used), null)}
                  t={t}
                />
              ) : !wineLocked ? (
                <RecordSuggestions
                  onUse={(hit) => {
                    const next = withRecord(review, result, draft.fields, hit);
                    flow.editNew(next.fields, next.record);
                  }}
                  records={recordsOf(result)}
                  t={t}
                />
              ) : null}
              {review.typeNote && origins.type.source !== "record" ? (
                <Text variant="small">
                  {review.typeNote.kind === "suggested"
                    ? t(
                        review.typeNote.from === "grape"
                          ? "scan.typeSuggested"
                          : "scan.typeSuggestedPlace",
                        { type: t(`wineTypes.${review.typeNote.type}`) },
                      )
                    : t("scan.typeUnclear")}
                </Text>
              ) : null}
              <NewWineFields
                disabled={wineLocked}
                fields={draft.fields}
                focus={focus === "producer" || focus === "name" ? focus : null}
                goTo={goTo}
                onChange={(fields) => flow.editNew(fields)}
                origins={origins}
                producerDoubt={review.producerDoubt}
                record={
                  record && used
                    ? {
                        provider: record.provider!.name,
                        differs: recordDifferences(draft.fields, record),
                        onTake: (field) => {
                          const next = takeFromRecord(draft.fields, used, field, record);
                          flow.editNew(next.fields, next.record);
                        },
                      }
                    : null
                }
                t={t}
              />
              <FieldsProblem draft={draft} t={t} />
              {nearFirst ? null : nearly}
            </View>
          ) : null}

          {!wineLocked ? (
            <View style={styles.list}>
              {review.match && review.reliable && chosen?.id !== review.match.id ? (
                <Button
                  kind="secondary"
                  label={t("scan.review.useMatch", {
                    wine: `${review.match.producer} ${review.match.name}`,
                  })}
                  onPress={() => flow.choose({ kind: "existing", wine: review.match! })}
                />
              ) : null}
              {!draft.editingNew ? (
                <Button
                  kind={review.status === "choose" ? "secondary" : "quiet"}
                  label={review.status === "choose" ? t("scan.noneOfThese") : t("scan.notThisOne")}
                  onPress={() => flow.editNew(draft.fields)}
                />
              ) : null}
              <Button
                icon="magnifyingglass"
                // the way out of making a wine twice: plainer to see where a new one is about to be made
                kind={draft.editingNew ? "secondary" : "quiet"}
                label={t("scan.searchMine")}
                onPress={() => setSearching(true)}
              />
            </View>
          ) : null}
        </Card>
      </Reveal>
      {searching && !wineLocked ? (
        <OwnWineSearch
          onClose={() => setSearching(false)}
          onNew={(typed) => {
            flow.editNew(fieldsAfterSearch(draft.fields, typed));
            setSearching(false);
          }}
          onPick={(wine) => {
            flow.choose({ kind: "existing", wine });
            setSearching(false);
            say(`${t("wineSearch.chosen")}: ${wineLine(wine)}`);
          }}
          own={{ ...own, wines: known }}
          scope={scope}
          start={searchStart(draft.fields)}
          t={t}
        />
      ) : null}

      <Reveal index={2} style={styles.review}>
        <Vintage
          autoFocus={focus === "year"}
          draft={draft}
          flow={flow}
          inputRef={yearInput}
          nv={nv}
          onChange={(text, next) => {
            setYearText(text);
            setNv(next);
            setYearSure(true);
          }}
          onSure={() => setYearSure(true)}
          result={result}
          sure={yearSure}
          t={t}
          text={yearText}
        />
        {footer(vintageReady)}
      </Reveal>
    </View>
  );
}

function statusText(t: Translate, review: Review, result: ScanResult) {
  switch (review.status) {
    case "unread":
      return { title: t("scan.unreadTitle"), body: unreadText(t, result) };
    case "found":
      return {
        title: t("scan.foundTitle"),
        body: t(
          result.remembered
            ? "scan.rememberedBody"
            : result.fromText
              ? result.facts?.year === null
                ? "scan.fromTextNoYearBody"
                : "scan.fromTextBody"
              : "scan.foundBody",
        ),
      };
    case "check":
      return { title: t("scan.review.checkTitle"), body: t("scan.review.checkBody") };
    case "choose":
      return { title: t("scan.chooseTitle"), body: t("scan.chooseBody") };
    default:
      return { title: t("scan.newTitle"), body: t("scan.newBody") };
  }
}

/** Under the wine chosen: where each part of it comes from, and what the label says that differs. */
function Sources({
  wine,
  result,
  t,
  conflictsOnly = false,
}: {
  wine: WineSummary;
  result: ScanResult;
  t: Translate;
  conflictsOnly?: boolean;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const origins = existingOrigins(wine, result);
  const said = (field: string, value: string) =>
    field === "type"
      ? t(`wineTypes.${value}`)
      : field === "countryCode"
        ? (countryName(value, locale) ?? value)
        : value;
  return (
    <View style={styles.sources}>
      {!conflictsOnly ? (
        <Text tone="ink3" variant="caption">
          {groupedSources(origins)
            .map(({ source, fields }) =>
              t("scan.source.group", {
                source: t(`scan.source.${source}`),
                fields: fields.map((f) => t(`scan.field.${f}`)).join(", "),
              }),
            )
            .join(" · ")}
        </Text>
      ) : null}
      {conflictsOf(origins).map(({ field, value }) => (
        <Text key={field} variant="small">
          {t("scan.source.conflict", {
            field: t(`scan.field.${field}`),
            value: said(field, value),
          })}
        </Text>
      ))}
    </View>
  );
}

function FieldsProblem({ draft, t }: { draft: ReviewDraft; t: Translate }) {
  const problem = fieldsProblem(draft.fields);
  if (!problem || draft.choice) return null;
  const text =
    problem === "producer"
      ? t("errors.known.producer")
      : problem === "name"
        ? t("errors.known.wineName")
        : problem === "type"
          ? t("addBottle.typeRequired")
          : t("errors.VALIDATION");
  return (
    <Text tone="ink2" variant="small">
      {text}
    </Text>
  );
}

/** The vintage, editable, with where it comes from. */
function Vintage({
  draft,
  result,
  flow,
  t,
  text,
  nv,
  onChange,
  onSure,
  sure,
  inputRef,
  autoFocus,
}: {
  autoFocus: boolean;
  inputRef: RefObject<TextInputInstance | null>;
  /** Whether a vintage that was hard to read was said to be right. */
  sure: boolean;
  onSure: () => void;
  draft: ReviewDraft;
  result: ScanResult;
  flow: ReviewActions;
  t: Translate;
  text: string;
  nv: boolean;
  onChange: (text: string, nv: boolean) => void;
}) {
  const typed = parseYear(text, nv);
  const locked = draft.busy !== null || draft.saved !== null;
  const changed = (nextText: string, nextNv: boolean) => {
    onChange(nextText, nextNv);
    const year = parseYear(nextText, nextNv);
    if (year !== undefined) flow.setYear(year);
  };
  const source = vintageSource(result);
  return (
    <YearField
      autoFocus={autoFocus}
      disabled={locked}
      error={yearErrorText(text, nv, t)}
      inputRef={inputRef}
      nv={nv}
      onNv={(next) => changed(text, next)}
      onYear={(next) => changed(next, nv)}
      t={t}
      tag={
        <>
          <Text tone={source === "labelCheck" ? "accent" : "ink3"} variant="caption">
            {t(`scan.vintageSource.${source}`)}
          </Text>
          <YearCheck disabled={locked} onSure={onSure} sure={sure} t={t} year={typed ?? null} />
        </>
      }
      year={text}
    />
  );
}

const useStyles = makeStyles(() => ({
  review: { gap: space.lg },
  status: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  statusText: { flex: 1, gap: space.xs },
  list: { gap: space.md },
  chosen: { gap: space.xxs },
  near: { gap: space.xxs },
  sources: { gap: space.xs },
}));
