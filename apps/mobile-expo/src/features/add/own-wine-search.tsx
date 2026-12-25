import type { WineSummary } from "@cellr/domain";
import { useEffect, useMemo, useRef } from "react";
import { View } from "react-native";
import { Button } from "../../ui/button";
import { Sheet } from "../../ui/sheet";
import { Eyebrow } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { TextField } from "./fields";
import { useWineSearch, type AddScope, type OwnCellar } from "./hooks";
import { ownWinesFirst } from "./own-wines";
import { SearchResults, SearchStatus } from "./which-wine";

/**
 * "WHICH OF YOUR WINES IS IT?": the search from a scan's review (scan-review.tsx), for when its suggestions are wrong
 * (the web's `searchMine`), as a sheet over the review: closing it leaves the scan exactly as and where it was, and
 * nothing can be added under it meanwhile.
 *
 * It searches as adding by hand does (search.ts: debounced, stale answers dropped, offline said), with the household's
 * own wines first and at once (own-wines.ts). It chooses nothing itself.
 */
export function OwnWineSearch({
  scope,
  own,
  start,
  onPick,
  onNew,
  onClose,
  t,
}: {
  scope: AddScope;
  own: OwnCellar;
  /** What to search for at once (own-wines.ts, `searchStart`). */
  start: string;
  onPick: (wine: WineSummary) => void;
  /** None of them: a new wine. Told what was typed. */
  onNew: (typed: string) => void;
  onClose: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const { search, state } = useWineSearch(scope);
  useEffect(() => {
    if (start) search.setInput(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only where it opens: after that the person types
  }, [search]);
  const found = useMemo(() => ownWinesFirst(state, own.wines), [state, own.wines]);
  // one answer: a second tap, before the sheet is gone, chooses (and says) nothing again
  const answered = useRef(false);
  const answer = (give: () => void) => {
    if (answered.current) return;
    answered.current = true;
    give();
  };
  return (
    <Sheet onClose={onClose} open subtitle={t("scan.searchBody")} title={t("scan.searchTitle")}>
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        // with something to search for already, the wines found are what to look at: no keyboard over them
        autoFocus={!start}
        clearButtonMode="while-editing"
        label={t("addBottle.searchLabel")}
        onChange={(text) => search.setInput(text)}
        placeholder={t("addBottle.searchPlaceholder")}
        returnKeyType="search"
        value={found.input}
      />
      <SearchStatus found={found} onRetry={() => search.retry()} t={t} />
      <View style={styles.results}>
        {found.status === "idle" && found.results.length > 0 ? (
          <Eyebrow accessibilityRole="header">{t("addBottle.matches")}</Eyebrow>
        ) : null}
        <SearchResults
          bottles={own.bottles}
          onPick={(hit) => answer(() => onPick(hit.wine))}
          results={found.results}
          t={t}
        />
      </View>
      <Button
        icon="plus"
        kind="secondary"
        label={t("scan.noneOfThese")}
        onPress={() => answer(() => onNew(found.input))}
      />
      <Button kind="quiet" label={t("scan.review.closeSearch")} onPress={onClose} />
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  results: { gap: space.xs },
}));
