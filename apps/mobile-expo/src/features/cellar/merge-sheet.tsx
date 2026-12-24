import {
  mergeCandidates,
  type MergeWineResult,
  type VintageDetail,
  type WineSummary,
} from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslations } from "use-intl";
import { fetchWines } from "../../api/catalog";
import { winesKey } from "../../api/keys";
import { unsettled } from "../../api/write-runner";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Loading } from "../../ui/loading";
import { Sheet } from "../../ui/sheet";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useWrite, type CellarContext, type Write } from "./hooks";
import { createMerger, type Merger, type MergeOutcome } from "./merge";
import { useErrorText } from "./parts";

/** The merge as the page holds it, so that a try that may have gone through outlives the sheet. */
export interface Merging {
  merger: Merger;
  write: Write<MergeOutcome>;
  target: WineSummary | null;
  setTarget: (target: WineSummary | null) => void;
  /** For a sheet that is opened: a merge that is on its way, may be done or was found done goes on where it was. */
  start: () => void;
}

export function useMerging(context: CellarContext, detail: VintageDetail): Merging {
  const { api } = context.runtime;
  const [merger] = useState(() => createMerger(api, detail.wine.id, detail.year));
  const write = useWrite<MergeOutcome>();
  const [target, setTarget] = useState<WineSummary | null>(null);
  return {
    merger,
    write,
    target,
    setTarget,
    start() {
      if (write.state.status === "done" || unsettled(write.state)) return;
      write.reset();
      setTarget(null);
    },
  };
}

/**
 * "IN YOUR CELLAR TWICE?", as the web's sheet (`POST /wines/:id/merge`): choose the wine this one really is, read
 * exactly what will move and that it cannot be undone, and only then do it. After a try whose answer was lost the choice
 * is held, by the page (`useMerging`), so also when the sheet is closed and opened again: trying again is for the same
 * wine, and merge.ts finds out whether the first try went through. While it is on its way the sheet stays open.
 */
export function MergeSheet({
  context,
  detail,
  merging,
  onClose,
  onMerged,
  onGone,
}: {
  context: CellarContext;
  detail: VintageDetail;
  merging: Merging;
  onClose: () => void;
  /** The bottles are with the other wine now: this page is of a wine that no longer exists. */
  onMerged: (result: MergeWineResult) => void;
  /** It had been merged already (a first try whose answer was lost): the way back to the cellar was chosen. */
  onGone: () => void;
}) {
  const t = useTranslations("merge");
  const tCommon = useTranslations("common");
  const tCellar = useTranslations("mobile.cellar");
  const styles = useStyles();
  const errorMessage = useErrorText();
  const { runtime, userId, householdId, writes } = context;
  const { wine } = detail;
  const wines = useQuery({
    queryKey: winesKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchWines(runtime.api, signal),
    enabled: householdId !== null,
  });
  const [query, setQuery] = useState("");
  const { merger, write, target, setTarget } = merging;
  const { state } = write;
  const busy = state.status === "pending";
  const uncertain = state.status === "failed" && state.uncertain;
  const already = state.status === "done" && state.result.kind === "already";

  const go = async (into: WineSummary) => {
    const outcome = await write.run(() => merger.merge(into.id));
    if (outcome.status === "done" && outcome.result.kind === "merged")
      onMerged(outcome.result.result);
  };
  const close = () => {
    if (busy) return; // its answer decides where this page goes
    if (already) {
      onGone();
      return;
    }
    // It may have gone through after all: what the page shows is asked again.
    if (uncertain) void writes.refresh().catch(() => undefined);
    onClose();
  };

  const targetName = target ? `${target.producer} ${target.name}` : "";
  return (
    <Sheet
      footer={
        already ? (
          <Button label={tCellar("historyEmptyAction")} onPress={onGone} />
        ) : target ? (
          <>
            <Button
              busy={busy}
              label={t("go", { target: target.name })}
              onPress={() => void go(target)}
            />
            <Button
              disabled={busy || uncertain}
              kind="quiet"
              label={tCommon("back")}
              onPress={() => {
                write.reset();
                setTarget(null);
              }}
            />
          </>
        ) : undefined
      }
      onClose={close}
      open
      subtitle={wine.name}
      title={t("title")}
    >
      {already ? (
        <Notice message={tCellar("merge.already", { target: targetName })} tone="ok" />
      ) : target ? (
        <>
          <Text>
            {t("confirm", {
              wine: `${wine.producer} ${wine.name}`,
              target: targetName,
            })}
          </Text>
          <Text tone="ink2" weight="medium">
            {t("permanent")}
          </Text>
          {state.status === "failed" ? (
            <Notice
              message={errorMessage(state.error)}
              note={uncertain ? tCellar("merge.uncertain") : null}
            />
          ) : null}
        </>
      ) : (
        <>
          <Text tone="ink2">{t("body")}</Text>
          <Field
            autoComplete="off"
            autoCorrect={false}
            label={t("searchLabel")}
            onChange={setQuery}
            placeholder={t("searchPlaceholder")}
            value={query}
          />
          {wines.data ? (
            <>
              {wines.error ? (
                <StaleNote message={errorMessage(wines.error)} stale={tCellar("stale")} />
              ) : null}
              <Candidates onPick={setTarget} wines={mergeCandidates(wines.data, wine.id, query)} />
            </>
          ) : wines.error ? (
            <LoadFailed
              error={wines.error}
              message={errorMessage(wines.error)}
              onRetry={() => void wines.refetch()}
              retrying={wines.isFetching}
              title={tCellar("merge.failed")}
            />
          ) : (
            <View style={styles.loading}>
              <Loading label={tCommon("loading")} />
            </View>
          )}
        </>
      )}
    </Sheet>
  );
}

function Candidates({
  wines,
  onPick,
}: {
  wines: readonly WineSummary[];
  onPick: (wine: WineSummary) => void;
}) {
  const t = useTranslations("merge");
  const styles = useStyles();
  if (wines.length === 0) return <Text tone="ink2">{t("none")}</Text>;
  return (
    <View accessibilityLabel={t("candidates")} style={styles.list}>
      {wines.map((wine) => (
        <Pressable
          accessibilityLabel={`${wine.name}, ${wine.producer}`}
          accessibilityRole="button"
          key={wine.id}
          onPress={() => onPick(wine)}
          style={({ pressed }) => [styles.candidate, pressed ? styles.pressed : null]}
        >
          <Text>{wine.name}</Text>
          <Text tone="ink2" variant="small">
            {wine.producer}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  loading: { minHeight: 120 },
  list: { gap: space.sm },
  candidate: {
    minHeight: MIN_TOUCH + 12,
    justifyContent: "center",
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radii.control,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.75 },
}));
