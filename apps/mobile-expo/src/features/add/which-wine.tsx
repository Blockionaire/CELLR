import { draftOrigins, placeLine, type DraftFields } from "@cellr/domain";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { EMPTY_FIELDS, fieldsProblem, newWineOf } from "../../scan/review";
import type { WineChoice } from "../../scan/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ListRow } from "../../ui/list-row";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { NewWineFields, TextField } from "./fields";
import { useWineSearch, type AddScope } from "./hooks";
import { fieldsOfRecord, type SearchHit, type SearchState } from "./search";

/**
 * WHICH WINE: the first steps of adding a bottle by hand and of adding a wish (the web's ChooseWine and NewWineForm,
 * which its two flows share too): find it in the catalogue search, or type it in as a new one, started from an
 * external record when one was picked. The flow keeps the step and gets the chosen wine; nothing is sent from here
 * but the search.
 */
export type WhichStep = "choose" | "new";

/**
 * What was searched and typed, kept by the flow while its later steps are on screen. `start`: what to search for as it
 * opens.
 */
export function useWhichWine(scope: AddScope, start = "") {
  const { search, state: found } = useWineSearch(scope);
  useEffect(() => {
    if (start) search.setInput(start);
  }, [search, start]);
  const [fields, setFields] = useState<DraftFields>(EMPTY_FIELDS);
  /** A record of an external source the new wine was started from: named above the fields, and sent along. */
  const [record, setRecord] = useState<{
    recordId: string;
    provider: string;
    start: DraftFields;
  } | null>(null);
  return {
    search,
    found,
    fields,
    setFields,
    record,
    startNew(start: DraftFields, from: typeof record) {
      setFields(start);
      setRecord(from);
    },
    /** For another wine: nothing searched or typed. */
    clear() {
      search.setInput("");
      setFields(EMPTY_FIELDS);
      setRecord(null);
    },
  };
}

export function WhichWine({
  which,
  step,
  onStep,
  onWine,
  onScan,
  t,
}: {
  which: ReturnType<typeof useWhichWine>;
  step: WhichStep;
  onStep: (step: WhichStep) => void;
  onWine: (wine: WineChoice) => void;
  onScan?: () => void;
  t: Translate;
}) {
  const { search, found, fields, record } = which;
  const pick = (hit: SearchHit) => {
    if (hit.kind === "wine") return onWine({ kind: "existing", wine: hit.wine });
    const start = fieldsOfRecord(hit.hit);
    which.startNew(start.fields, {
      recordId: start.recordId,
      provider: hit.hit.provider?.name ?? "",
      start: start.fields,
    });
    onStep("new");
  };
  if (step === "choose")
    return (
      <Choose
        found={found}
        onInput={(text) => search.setInput(text)}
        onNew={() => {
          which.startNew({ ...EMPTY_FIELDS, name: found.input.trim() }, null);
          onStep("new");
        }}
        onPick={pick}
        onRetry={() => search.retry()}
        onScan={onScan}
        t={t}
      />
    );
  return (
    <NewWine
      fields={fields}
      onBack={() => onStep("choose")}
      onChange={which.setFields}
      onContinue={(wine) =>
        onWine({
          kind: "new",
          wine: record?.recordId ? { ...wine, sourceRecordId: record.recordId } : wine,
        })
      }
      record={record}
      t={t}
    />
  );
}

/** The catalogue search: the household's wines and the catalogue's, or a new one typed in. */
function Choose({
  found,
  onInput,
  onPick,
  onNew,
  onRetry,
  onScan,
  t,
}: {
  found: SearchState;
  onInput: (text: string) => void;
  onPick: (hit: SearchHit) => void;
  onNew: () => void;
  onRetry: () => void;
  /** Leads to the scanner; left out where a label is no way in. */
  onScan: (() => void) | undefined;
  t: Translate;
}) {
  const styles = useStyles();
  const typed = found.input.trim();
  return (
    <View style={styles.step}>
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        autoFocus
        clearButtonMode="while-editing"
        label={t("addBottle.searchLabel")}
        onChange={onInput}
        placeholder={t("addBottle.searchPlaceholder")}
        returnKeyType="search"
        value={found.input}
      />
      <SearchStatus found={found} onRetry={onRetry} t={t} />
      <SearchResults onPick={onPick} results={found.results} t={t} />
      <Button
        icon="plus"
        kind="secondary"
        label={typed ? t("addBottle.newWineFromQuery", { name: typed }) : t("addBottle.newWine")}
        onPress={onNew}
      />
      {onScan ? (
        <Button
          accessibilityHint={t("addBottle.scanBody")}
          icon="camera.viewfinder"
          kind="quiet"
          label={t("addBottle.scanTitle")}
          onPress={onScan}
        />
      ) : null}
    </View>
  );
}

/** What was found, a row each: also for "Search my wines" of a scan (own-wine-search.tsx). */
export function SearchResults<Hit extends SearchHit>({
  results,
  bottles: inCellar,
  onPick,
  t,
}: {
  results: readonly Hit[];
  /** Bottles per wine in the cellar, for wines the search did not count. */
  bottles?: ReadonlyMap<string, number>;
  onPick: (hit: Hit) => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const sourceOf = (hit: SearchHit) =>
    hit.kind === "record"
      ? t("mobile.add.search.record", { provider: hit.hit.provider?.name ?? "" })
      : hit.hit
        ? t(`wineSearch.source.${hit.hit.source}`)
        : null;
  if (results.length === 0) return null;
  return (
    <View accessibilityLabel={t("wineSearch.resultsTitle")} style={styles.results}>
      {results.map((hit) => {
        const wine = hit.kind === "wine" ? hit.wine : hit.hit;
        const detail = [
          sourceOf(hit),
          wine.type ? t(`wineTypes.${wine.type}`) : null,
          placeLine(wine.region, wine.countryCode, locale) || null,
        ]
          .filter(Boolean)
          .join(" · ");
        const bottles =
          hit.hit?.bottles ?? (hit.kind === "wine" ? inCellar?.get(hit.wine.id) : undefined) ?? 0;
        return (
          <ListRow
            key={hit.kind === "wine" ? `w:${hit.wine.id}` : `r:${hit.hit.recordId ?? hit.hit.name}`}
            onPress={() => onPick(hit)}
            subtitle={detail}
            title={`${wine.producer} ${wine.name}`}
            {...(bottles > 0 ? { value: t("addBottle.inCellar", { count: bottles }) } : {})}
          />
        );
      })}
    </View>
  );
}

/** Searching, how many were found, or why not, with "Try again". */
export function SearchStatus({
  found,
  onRetry,
  t,
}: {
  found: SearchState;
  onRetry: () => void;
  t: Translate;
}) {
  const text =
    found.status === "loading"
      ? t("wineSearch.searching")
      : found.status === "ready"
        ? found.results.length === 0
          ? t("wineSearch.none", { query: found.input.trim() })
          : `${t("wineSearch.count", { count: found.results.length })}${found.local ? ` · ${t("mobile.add.search.local")}` : ""}`
        : found.status === "limited"
          ? t("mobile.add.search.limited")
          : found.status === "offline"
            ? t("mobile.add.search.offline")
            : found.status === "error"
              ? t("mobile.add.search.error")
              : null;
  if (!text) return null;
  const failed = found.status === "offline" || found.status === "error";
  return (
    <View>
      <Text accessibilityLiveRegion="polite" tone={failed ? "danger" : "ink2"} variant="small">
        {text}
      </Text>
      {failed ? <Button kind="quiet" label={t("wineSearch.retry")} onPress={onRetry} /> : null}
    </View>
  );
}

function NewWine({
  fields,
  record,
  onChange,
  onContinue,
  onBack,
  t,
}: {
  fields: DraftFields;
  record: { provider: string; start: DraftFields } | null;
  onChange: (fields: DraftFields) => void;
  onContinue: (wine: NonNullable<ReturnType<typeof newWineOf>>) => void;
  onBack: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const [tried, setTried] = useState(false);
  const wine = newWineOf(fields);
  const problem = fieldsProblem(fields);
  return (
    <View style={styles.step}>
      {record ? (
        <Card>
          <Text accessibilityRole="text" variant="small">
            {t("addBottle.recordNotice", { provider: record.provider })}
          </Text>
        </Card>
      ) : null}
      <NewWineFields
        fields={fields}
        onChange={onChange}
        origins={record ? draftOrigins(fields, record.start, "record") : null}
        t={t}
      />
      {tried && problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger" variant="small">
          {problem === "producer"
            ? t("errors.known.producer")
            : problem === "name"
              ? t("errors.known.wineName")
              : problem === "type"
                ? t("addBottle.typeRequired")
                : t("errors.VALIDATION")}
        </Text>
      ) : null}
      <Button
        label={t("addBottle.continue")}
        onPress={() => {
          setTried(true);
          if (wine) onContinue(wine);
        }}
      />
      <Button kind="quiet" label={t("addBottle.back")} onPress={onBack} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  step: { gap: space.lg },
  results: { gap: space.xxs },
}));
