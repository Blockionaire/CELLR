import {
  mergeCandidates,
  mergeLostFacts,
  type MergeLosses,
  type MergeWineResult,
  type VintageDetail,
  type WineSummary,
} from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslations } from "use-intl";
import { fetchWines } from "../../api/catalog";
import { mergeLossesKey, winesKey } from "../../api/keys";
import { fetchMergeLosses } from "../../api/wines";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Loading } from "../../ui/loading";
import { Sheet } from "../../ui/sheet";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useWrite, type CellarContext, type Write } from "./hooks";
import { createMerger, mergeHeld, mergeRefusal, type Merger, type MergeOutcome } from "./merge";
import { useErrorText } from "./parts";

/** The merge as the page holds it, so that a try that may have gone through outlives the sheet. */
export interface Merging {
  merger: Merger;
  write: Write<MergeOutcome>;
  target: WineSummary | null;
  setTarget: (target: WineSummary | null) => void;
  /**
   * For a sheet that is opened, with the wine it is about when that was chosen already. A merge that is on its way, may
   * be done or was found done goes on where it was, for its own wine.
   */
  start: (into: WineSummary | null) => void;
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
    start(into) {
      if (mergeHeld(write.state)) return;
      write.reset();
      setTarget(into);
    },
  };
}

/**
 * "IN YOUR CELLAR TWICE?", as the web's sheet (`POST /wines/:id/merge`): choose the wine this one really is, read
 * exactly what will move and that it cannot be undone, and only then do it. After a try whose answer was lost the choice
 * is held, by the page (`useMerging`), so also when the sheet is closed and opened again: trying again is for the same
 * wine, and merge.ts finds out whether the first try went through. When it finds that it cannot have (the other wine is
 * gone), the way back to another choice is open again. While it is on its way the sheet stays open.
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
  // What this choice would take away, asked each time it is made and said before the button can be pressed. Not after a
  // try that may have gone through: the wine may be gone then.
  const losses = useQuery({
    queryKey: mergeLossesKey(userId, householdId ?? "none", wine.id, target?.id ?? "none"),
    queryFn: ({ signal }) => fetchMergeLosses(runtime.api, wine.id, target!.id, signal),
    enabled: householdId !== null && target !== null && !busy && !uncertain && !already,
    staleTime: Infinity,
    gcTime: 0,
  });
  const failure = uncertain ? state.error : mergeRefusal(state);

  const go = async (into: WineSummary) => {
    const outcome = await write.run(() => merger.merge(into.id));
    if (outcome.status !== "done") {
      // someone may just have changed what would be lost
      if (outcome.status === "failed" && !outcome.uncertain) void losses.refetch();
      return;
    }
    if (outcome.result.kind === "merged") onMerged(outcome.result.result);
    // The wine that is gone leaves the list to choose from.
    if (outcome.result.kind === "refused") void writes.refresh().catch(() => undefined);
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
              needsConnection
              busy={busy}
              disabled={losses.isPending && !uncertain}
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
          <Text tone="ink2">{t("ownValue", { target: targetName })}</Text>
          {uncertain ? null : (
            <LossLines
              failed={losses.isError}
              losses={losses.data ?? null}
              target={targetName}
              wine={`${wine.producer} ${wine.name}`}
            />
          )}
          <Text tone="ink2" weight="medium">
            {t("permanent")}
          </Text>
          {failure !== null ? (
            <Notice
              message={errorMessage(failure)}
              note={
                uncertain
                  ? tCellar("merge.uncertain")
                  : state.status === "done"
                    ? tCellar("merge.targetGone", { target: targetName })
                    : null
              }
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

/** What is lost for good with this choice, only where it applies; or that it could not be checked. */
function LossLines({
  losses,
  failed,
  wine,
  target,
}: {
  losses: MergeLosses | null;
  failed: boolean;
  wine: string;
  target: string;
}) {
  const t = useTranslations("merge");
  if (failed) return <Text tone="danger">{t("losesUnknown", { wine })}</Text>;
  if (!losses) return <Text tone="ink2">{t("checking")}</Text>;
  const what = mergeLostFacts(losses);
  return (
    <>
      {what ? (
        <Text tone="danger">
          {t(losses.shared ? "losesShared" : "losesOwn", { what, wine, target })}
        </Text>
      ) : null}
      {losses.reviews > 0 ? (
        <Text tone="danger">{t("losesReviews", { count: losses.reviews, wine })}</Text>
      ) : null}
    </>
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
