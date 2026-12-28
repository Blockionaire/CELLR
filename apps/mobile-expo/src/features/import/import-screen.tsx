import { profileLanguage, type ImportReport, type ScoreScale } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, View } from "react-native";
import { useLocale } from "use-intl";
import { ApiError } from "../../api/client";
import { importStatus, importWijnkelder, lookInCellar } from "../../api/import";
import { meKey } from "../../api/keys";
import { refreshAfterChange, stillInHousehold } from "../../api/query-cache";
import { SignedOutError } from "../../auth/tokens";
import { backupDevice } from "../../device/backup-file";
import { useAnnounce } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Choice, ChoiceGroup, TickBox } from "../../ui/choice";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Section } from "../../ui/section";
import { Notice, useOffline } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useAccountScope, useText, type AccountScope } from "../account/hooks";
import { LoadFailed } from "../account/parts";
import type { Translate } from "../places/copy";
import { chooseBackup } from "./backup";
import {
  cautionLines,
  extrasText,
  lookText,
  notOverTexts,
  ownCopiesText,
  problemText,
  skippedTexts,
  warningTexts,
} from "./copy";
import {
  createImportFlow,
  importLocked,
  type Caution,
  type ImportFlow,
  type ImportState,
} from "./flow";

/**
 * BRING YOUR CELLAR OVER from the old Wijnkelder app (the web's import screen, on the iPhone): how to get its backup into
 * the Files app, choose it with iOS's file picker, read what would come over, confirm, done. Reached from Profile and
 * from an empty cellar. Nothing is written before the confirm, and nothing a second time without asking (flow.ts).
 *
 * The flow is the screen's, keyed by the person and household: another one starts it again at the first step. What a
 * closed screen or app must not forget (a file was sent) is kept in `importMarks`.
 */
export function ImportScreen() {
  const scope = useAccountScope();
  const t = useText();
  if (!scope) return null; // signed out: the guard is about to take this screen away
  const { me, household } = scope;
  if (household)
    // Only who may add bottles: everyone in a household today. A role this app does not know may not.
    return WRITERS.includes(household.role) ? (
      <Import householdName={household.name} key={scope.key} scope={scope} />
    ) : (
      <Screen edges={[]}>
        <Notice message={t("mobile.import.readOnly")} tone="info" />
      </Screen>
    );
  return (
    <Screen edges={[]}>
      {me.error ? (
        <LoadFailed
          error={me.error}
          onRetry={() => void me.refetch()}
          retrying={me.isFetching}
          t={t}
        />
      ) : (
        <Loading label={t("common.loading")} />
      )}
    </Screen>
  );
}

const WRITERS: readonly string[] = ["owner", "member"];
const SCALES: readonly ScoreScale[] = [5, 10, 100];
const STEPS = ["stepOpen", "stepSave", "stepFiles", "stepChoose"] as const;

/** One flow per screen, for the person and household it was opened with. */
function useImportFlow(scope: AccountScope, t: Translate): ImportFlow {
  const client = useQueryClient();
  const language = profileLanguage(useLocale());
  const [flow] = useState(() => {
    const { api, userId, householdId, runtime } = scope;
    const generation = api.generation();
    const sameSession = () => api.generation() === generation;
    const here = () => sameSession() && stillInHousehold(client, userId, householdId);
    /** Also after a wait for a token: a definite no, and the right one of the two. */
    const beforeSend = () => {
      if (!sameSession()) throw new SignedOutError();
      if (!here()) throw new ApiError("HOUSEHOLD_CHANGED", "", false);
    };
    const options = { generation, household: householdId, beforeSend };
    const owner = { userId, householdId: householdId ?? "" };
    return createImportFlow({
      choose: (onReading) =>
        chooseBackup({ device: backupDevice, files: runtime.files, onReading }),
      plan: (backup, scoreScale) =>
        importWijnkelder(api, { backup, scoreScale, language, dryRun: true }, options),
      write: (backup, scoreScale, onSend, once) =>
        importWijnkelder(
          api,
          { backup, scoreScale, language, dryRun: false, once },
          {
            ...options,
            beforeSend: () => {
              beforeSend();
              onSend();
            },
          },
        ),
      look: () => lookInCellar(api, owner.householdId),
      status: (key) => importStatus(api, owner.householdId, key),
      newKey: randomUUID,
      marks: runtime.importMarks,
      owner,
      refresh: () => refreshAfterChange(client, userId),
      current: here,
      sameSession,
      householdChanged: () => {
        // our own look may have found it out: this screen, and the others, follow the household that is active now
        void client.invalidateQueries({ queryKey: meKey(userId) });
        Alert.alert(t("import.title"), t("errors.HOUSEHOLD_CHANGED"));
      },
    });
  });
  useEffect(() => flow.attach(), [flow]);
  return flow;
}

function Import({ scope, householdName }: { scope: AccountScope; householdName: string }) {
  const t = useText();
  const flow = useImportFlow(scope, t);
  const state = useSyncExternalStore(flow.subscribe, flow.state);
  const locked = importLocked(state);
  useAnnounce(
    state.step === "review"
      ? t("import.found", { file: state.review.name })
      : state.step === "done"
        ? t("import.doneTitle")
        : null,
  );
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !locked, headerBackVisible: !locked }} />
      <Screen edges={[]}>
        {state.step === "pick" ? <Pick flow={flow} state={state} t={t} /> : null}
        {state.step === "review" ? (
          <Review flow={flow} household={householdName} state={state} t={t} />
        ) : null}
        {state.step === "unsure" ? <Unsure flow={flow} state={state} t={t} /> : null}
        {state.step === "done" ? <Done state={state} t={t} /> : null}
      </Screen>
    </>
  );
}

type Step<S extends ImportState["step"]> = Extract<ImportState, { step: S }>;

/** How to get the file, and choosing it. */
function Pick({ flow, state, t }: { flow: ImportFlow; state: Step<"pick">; t: Translate }) {
  const styles = useStyles();
  const locale = useLocale();
  const reading = state.busy === "reading";
  return (
    <>
      <Text tone="ink2">{t("import.subtitle")}</Text>
      <Card>
        {STEPS.map((step, i) => {
          const text = t(`mobile.import.${step}`);
          return (
            <View
              accessibilityLabel={`${i + 1}. ${text}`}
              accessible
              key={step}
              style={styles.numbered}
            >
              <Text serif tone="accent" variant="title">
                {i + 1}
              </Text>
              <Text style={styles.grow}>{text}</Text>
            </View>
          );
        })}
      </Card>
      <Notice message={t("mobile.import.keepOld")} tone="info" />
      {state.problem ? <Notice message={problemText(t, state.problem, locale)} /> : null}
      <Button
        needsConnection
        accessibilityHint={t("mobile.import.chooseHint")}
        busy={state.busy !== null}
        icon="folder"
        label={reading ? t("import.reading") : t("import.choose")}
        onPress={() => void flow.choose()}
      />
      <Text tone="ink3" variant="small">
        {t("import.privacy")}
      </Text>
      <Text tone="ink3" variant="small">
        {t("import.notOver")}
      </Text>
    </>
  );
}

/** What would come over, what will not, and the one button that writes. */
function Review({
  flow,
  state,
  household,
  t,
}: {
  flow: ImportFlow;
  state: Step<"review">;
  household: string;
  t: Translate;
}) {
  const locale = useLocale();
  const { review, busy, problem } = state;
  const offline = useOffline();
  const { report, caution } = review;
  const { counts } = report;
  const nothing = counts.bottlesInCellar + counts.bottlesOpened + (counts.wishes ?? 0) === 0;
  const warnings = warningTexts(t, report);
  const skipped = skippedTexts(t, report);
  return (
    <>
      <Section title={t("import.found", { file: review.name })} variant="group">
        <Counts report={report} t={t} />
        {counts.unplaced > 0 ? (
          <Text tone="ink2" variant="small">
            {t("import.unplaced", { count: counts.unplaced })}
          </Text>
        ) : null}
        <Text tone="ink2" variant="small">
          {t("mobile.import.into", { household })}
        </Text>
      </Section>

      {report.scoreScale !== null && counts.tastings > 0 ? (
        <Section description={t("import.scaleHint")} title={t("import.scaleLabel")} variant="group">
          <ChoiceGroup label={t("import.scaleQuestion")}>
            {SCALES.map((scale) => (
              <Choice
                disabled={busy !== null || offline}
                key={scale}
                label={t("import.scaleOption", { max: scale })}
                onPress={() => void flow.rescale(scale)}
                selected={report.scoreScale === scale}
              />
            ))}
          </ChoiceGroup>
        </Section>
      ) : null}

      <Lines lines={warnings} title={t("import.warningsTitle")} />
      <Lines lines={skipped} title={t("import.skippedTitle")} />
      <Lines lines={notOverTexts(t, report)} title={t("import.notOverTitle")} />

      {caution && !nothing ? (
        <Careful
          accepted={review.accepted}
          caution={caution}
          disabled={busy !== null}
          locale={locale}
          onAccept={flow.accept}
          t={t}
        />
      ) : null}

      {problem ? (
        <Notice
          message={problemText(t, problem, locale)}
          tone={problem.kind === "failed" ? "danger" : "info"}
        />
      ) : null}
      {busy === "sending" ? <Notice message={t("mobile.import.sending")} tone="info" /> : null}
      <Button
        needsConnection
        accessibilityHint={t("mobile.import.confirmHint", { household })}
        busy={busy !== null}
        disabled={nothing || (caution !== null && !review.accepted)}
        label={nothing ? t("import.nothingToBring") : t("import.confirm")}
        onPress={() => void flow.confirm()}
      />
      <Button
        disabled={busy !== null}
        kind="quiet"
        label={t("import.chooseOther")}
        onPress={flow.restart}
      />
      {nothing || caution ? null : (
        <Text tone="ink3" variant="small">
          {t(review.key ? "import.safeAgain" : "import.onlyOnce")}
        </Text>
      )}
    </>
  );
}

function Counts({ report, t }: { report: ImportReport; t: Translate }) {
  const styles = useStyles();
  const { counts } = report;
  const rows = [
    [t("import.countBottles"), counts.bottlesInCellar],
    [t("import.countWines"), counts.wines],
    [t("import.countOpened"), counts.bottlesOpened],
    [t("import.countPlaces"), counts.units],
    [t("import.countTastings"), counts.tastings],
    [t("import.countFavorites"), counts.favorites],
    ...(counts.wishes === undefined ? [] : [[t("import.countWishes"), counts.wishes] as const]),
    ...(counts.values === undefined ? [] : [[t("import.countValues"), counts.values] as const]),
  ] as const;
  return (
    <View style={styles.gap}>
      {rows.map(([label, value]) => (
        <View accessibilityLabel={`${label}: ${value}`} accessible key={label} style={styles.count}>
          <Text style={styles.grow} tone="ink2">
            {label}
          </Text>
          <Text serif tone={value === 0 ? "ink3" : "ink"} variant="title">
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A list of sentences under a title; nothing when there are none. */
function Lines({ title, lines }: { title: string; lines: readonly string[] }) {
  const styles = useStyles();
  if (lines.length === 0) return null;
  return (
    <Section title={title} variant="group">
      <View style={styles.gap}>
        {lines.map((line) => (
          <Text key={line} tone="ink2">
            {line}
          </Text>
        ))}
      </View>
    </Section>
  );
}

/** It may be here already: why, and the tick without which nothing is sent. */
function Careful({
  caution,
  accepted,
  disabled,
  locale,
  onAccept,
  t,
}: {
  caution: Caution;
  accepted: boolean;
  disabled: boolean;
  locale: string;
  onAccept: (accepted: boolean) => void;
  t: Translate;
}) {
  return (
    <Section title={t("mobile.import.caution.title")} tone="danger" variant="group">
      <Notice
        message={cautionLines(t, caution, locale).join(" ")}
        note={t("mobile.import.caution.twice")}
      />
      <TickBox
        checked={accepted}
        disabled={disabled}
        label={t("mobile.import.caution.accept")}
        onChange={onAccept}
      />
    </Section>
  );
}

/** No answer came: look in the cellar, never try again blindly. */
function Unsure({ flow, state, t }: { flow: ImportFlow; state: Step<"unsure">; t: Translate }) {
  const router = useRouter();
  const locale = useLocale();
  const { look, busy } = state;
  return (
    <>
      <Notice message={t("mobile.import.unsure.title")} note={t("mobile.import.unsure.body")} />
      {look ? <Notice message={lookText(t, look, locale)} tone="info" /> : null}
      <Button
        needsConnection
        busy={busy}
        label={busy ? t("mobile.import.unsure.checking") : t("mobile.import.unsure.check")}
        onPress={() => void flow.check()}
      />
      {look?.kind === "partly" || look?.kind === "unfinished" ? (
        <Button
          kind="secondary"
          label={t("import.openCellar")}
          onPress={() => router.dismissTo("/cellar")}
        />
      ) : null}
      <Button
        kind="secondary"
        label={t("mobile.import.openHistory")}
        onPress={() => router.push("/history")}
      />
    </>
  );
}

function Done({ state, t }: { state: Step<"done">; t: Translate }) {
  const router = useRouter();
  const styles = useStyles();
  const written = state.outcome?.written ?? null;
  const onlyWishes = written !== null && written.bottles + written.opened === 0;
  const extras = state.outcome ? extrasText(t, state.outcome) : null;
  const ownCopies = state.outcome ? ownCopiesText(t, state.outcome) : null;
  return (
    <>
      <Card>
        <View accessible style={styles.gap}>
          <Text accessibilityRole="header" serif variant="headline">
            {t("import.doneTitle")}
          </Text>
          {onlyWishes ? null : (
            <Text tone="ink2">
              {written
                ? t("import.doneBody", {
                    bottles: written.bottles,
                    opened: written.opened,
                    tastings: written.tastings,
                  })
                : t("mobile.import.found", { count: state.bottles })}
            </Text>
          )}
          {extras ? <Text tone="ink2">{extras}</Text> : null}
        </View>
      </Card>
      {ownCopies ? <Notice message={ownCopies} tone="info" /> : null}
      {written?.tastingsSkipped ? (
        <Notice message={t("mobile.import.tastingsSkipped")} tone="info" />
      ) : null}
      <Button label={t("import.openCellar")} onPress={() => router.dismissTo("/cellar")} />
      {written ? null : (
        <Button
          kind="secondary"
          label={t("mobile.import.openHistory")}
          onPress={() => router.push("/history")}
        />
      )}
    </>
  );
}

const useStyles = makeStyles(() => ({
  gap: { gap: space.sm },
  grow: { flex: 1 },
  numbered: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  count: { flexDirection: "row", alignItems: "baseline", gap: space.md },
}));
