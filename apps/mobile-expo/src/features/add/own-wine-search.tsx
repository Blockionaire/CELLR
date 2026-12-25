import type { WineSummary } from "@cellr/domain";
import { useEffect } from "react";
import { View } from "react-native";
import { Button } from "../../ui/button";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { TextField } from "./fields";
import { useWineSearch, type AddScope } from "./hooks";
import { ownWinesFirst } from "./own-wines";
import { SearchResults, SearchStatus } from "./which-wine";

/**
 * "WHICH OF YOUR WINES IS IT?": the search under a scan's review, for when its suggestions are wrong (the web's
 * `searchMine` in scan-review.tsx). The shared part only: no screen shows it yet. For the review it takes the place of
 * the wine card while it is open:
 *
 *   <OwnWineSearch scope={scope} t={t} start={searchStart(draft.fields)}
 *     onPick={(wine) => { flow.choose({ kind: "existing", wine }); close(); }}
 *     onNew={(name) => { flow.editNew({ ...draft.fields, name: name || draft.fields.name }); close(); }}
 *     onClose={close} />
 *
 * It searches as adding by hand does (search.ts: debounced, stale answers dropped, offline said), with the household's
 * own wines first (own-wines.ts). It chooses nothing itself, and closing it leaves the scan as it was.
 */
export function OwnWineSearch({
  scope,
  start = "",
  onPick,
  onNew,
  onClose,
  t,
}: {
  scope: AddScope;
  /** What to search for at once (own-wines.ts, `searchStart`). */
  start?: string;
  onPick: (wine: WineSummary) => void;
  /** None of them: a new wine, with what was typed. */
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
  const found = ownWinesFirst(state);
  const typed = found.input.trim();
  return (
    <View style={styles.search}>
      <View style={styles.title}>
        <Text accessibilityRole="header" variant="title">
          {t("scan.searchTitle")}
        </Text>
        <Text tone="ink2" variant="small">
          {t("scan.searchBody")}
        </Text>
      </View>
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        autoFocus
        clearButtonMode="while-editing"
        label={t("addBottle.searchLabel")}
        onChange={(text) => search.setInput(text)}
        placeholder={t("addBottle.searchPlaceholder")}
        returnKeyType="search"
        value={found.input}
      />
      <SearchStatus found={found} onRetry={() => search.retry()} t={t} />
      <SearchResults onPick={(hit) => onPick(hit.wine)} results={found.results} t={t} />
      <Button
        icon="plus"
        kind="secondary"
        label={typed ? t("addBottle.newWineFromQuery", { name: typed }) : t("addBottle.newWine")}
        onPress={() => onNew(typed)}
      />
      <Button kind="quiet" label={t("scan.review.closeSearch")} onPress={onClose} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  search: { gap: space.lg },
  title: { gap: space.xs },
}));
