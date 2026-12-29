import {
  sourceNotes,
  type Locale,
  type ValuationSource,
  type VintageInsightView,
} from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";
import { useTranslations } from "use-intl";
import { wineInsightKey } from "../../api/keys";
import { scopeOf } from "../../scan/scope";
import { LoadingAs } from "../../ui/skeleton";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { ConsentPanel } from "../consent/consent-panel";
import { useWineConsent } from "../consent/hooks";
import { useText } from "../places/hooks";
import type { CellarContext } from "./hooks";
import {
  askProblem,
  createInsightAsk,
  offersAgain,
  settledAsk,
  type AskKind,
  type AskState,
} from "./insight-ask";
import { askKey, type AskLinks } from "./insight-asks";
import { useErrorText } from "./parts";

/** What the two AI parts of a wine's page share: the ask (insight-ask.ts), what came of it, and the pages it names. */

export interface Ask {
  kind: AskKind;
  state: AskState;
  /** On its way, or waiting for what the server keeps. */
  busy: boolean;
  /** One ask, for a tap. */
  ask: () => void;
  /** The profile again in this language: only for the button that says so. */
  rewrite: (rewriteIn: Locale) => void;
  /** What the last tap asked for, once more. */
  again: () => void;
  dismiss: () => void;
}

/** The ask of this wine and kind that is under way, if any, whichever page began it, and one more for a tap. */
export function useInsightAsk(
  context: CellarContext,
  vintageId: string,
  kind: AskKind,
  /** What the page shows now. */
  view: VintageInsightView | undefined,
): Ask {
  const queryClient = useQueryClient();
  const { runtime, userId, householdId, writes } = context;
  const asks = runtime.insightAsks;
  const id = askKey({ userId, householdId, vintageId, kind });
  const subscribe = useCallback((listener: () => void) => asks.subscribe(id, listener), [asks, id]);
  const state = settledAsk(
    useSyncExternalStore(subscribe, () => asks.state(id)),
    kind,
    view,
  );
  const make = (links: AskLinks) => {
    const key = wineInsightKey(userId, householdId ?? "none", vintageId);
    return createInsightAsk({
      links,
      kind,
      api: runtime.api,
      gate: runtime.consentGate,
      userId,
      vintageId,
      stillHere: () => {
        const now = scopeOf(runtime.session.getSnapshot().userId, queryClient);
        return now.userId === userId && now.householdId === householdId;
      },
      shown: () => queryClient.getQueryData(key),
      keep: (view) => queryClient.setQueryData(key, view),
      refresh: writes.refresh,
    });
  };
  return {
    kind,
    state,
    busy: state.step === "asking" || state.step === "waiting",
    ask: () => void asks.ask(id, make),
    rewrite: (rewriteIn) => void asks.ask(id, make, { rewriteIn }),
    again: () => void asks.ask(id, make, "again"),
    dismiss: () => asks.dismiss(id),
  };
}

/** Under the button: that it takes a while, what went wrong, or the consent to give first. */
export function AskOutcome({ ask, context }: { ask: Ask; context: CellarContext }) {
  const t = useTranslations("insights");
  const tCellar = useTranslations("mobile.cellar");
  const tCommon = useTranslations("common");
  const errorMessage = useErrorText();
  const { state } = ask;
  if (state.step === "waiting") return <Notice message={tCellar("ai.waiting")} tone="info" />;
  if (state.step === "consent")
    return (
      <AskConsent
        onAllowed={ask.again}
        onDecline={ask.dismiss}
        runtime={context.runtime}
        userId={context.userId}
      />
    );
  if (state.step !== "failed") return null;
  const { error, uncertain } = state;
  const problem = askProblem(ask.kind, error);
  return (
    <Notice
      action={
        offersAgain(ask.kind, state)
          ? { label: tCommon("retry"), onPress: ask.again, needsConnection: true }
          : undefined
      }
      message={
        problem === "noPrice"
          ? t("valueNotFound")
          : problem === "lookedUp"
            ? tCellar("ai.lookedUp")
            : errorMessage(error)
      }
      note={uncertain ? tCellar("ai.uncertain") : null}
      tone={problem ? "info" : "danger"}
    />
  );
}

/**
 * The person's consent, asked where they asked for the profile, the value or the missing prices, with the app's own
 * consent panel: the whole text, "Allow" and "Not now". "Allow" goes on with what was asked; "Not now" leaves the page as
 * it was.
 */
export function AskConsent({
  runtime,
  userId,
  onAllowed,
  onDecline,
}: {
  runtime: CellarContext["runtime"];
  userId: string;
  onAllowed: () => void;
  onDecline: () => void;
}) {
  const t = useText();
  const control = useWineConsent(runtime, userId, t);
  const allow = async () => {
    const allowed = await control.allow();
    if (allowed) onAllowed();
    return allowed;
  };
  // Refused by the server, yet allowed here: given meanwhile, on the web or another device.
  const allowedNow =
    control.consent?.kind === "known" &&
    control.consent.view.current &&
    !control.unsure &&
    !control.busy &&
    !control.me.isFetching;
  if (allowedNow)
    return (
      <Notice
        action={{ label: t("common.retry"), onPress: onAllowed, needsConnection: true }}
        message={t("aiConsent.allowedNow")}
        tone="info"
      />
    );
  // a part of the page here, not a page of its own
  return (
    <LoadingAs shape="lines">
      <ConsentPanel control={{ ...control, allow }} mode="settings" onDecline={onDecline} t={t} />
    </LoadingAs>
  );
}

/** The pages an answer rests on, each opened in the in-app browser. */
export function SourceLinks({ sources }: { sources: readonly ValuationSource[] }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations("insights");
  const label = (source: ValuationSource) => {
    const notes = sourceNotes(source).map((key) => t(key));
    return notes.length > 0 ? `${source.name} (${notes.join(", ")})` : source.name;
  };
  return (
    <View style={styles.wrap}>
      {sources
        .filter((source) => source.url.startsWith("https://"))
        .map((source) => (
          <Pressable
            accessibilityLabel={label(source)}
            accessibilityRole="link"
            key={source.url}
            onPress={() =>
              void WebBrowser.openBrowserAsync(source.url, {
                controlsColor: colors.accentFg,
              }).catch(() => undefined)
            }
            style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}
          >
            <Text variant="small">{`${label(source)} ↗`}</Text>
          </Pressable>
        ))}
    </View>
  );
}

/** Words in a row of quiet pills (grapes, dishes). */
export function Tags({ items }: { items: readonly string[] }) {
  const styles = useStyles();
  return (
    <View style={styles.wrap}>
      {items.map((item) => (
        <View key={item} style={styles.tag}>
          <Text variant="small">{item}</Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tag: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
  link: {
    minHeight: MIN_TOUCH,
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
  pressed: { opacity: 0.7 },
}));
