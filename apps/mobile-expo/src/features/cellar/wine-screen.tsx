import type { PictureToken } from "./image-source";
import {
  formatDay,
  bottlePrice,
  formatMoney,
  formatVintage,
  placeLine,
  type BottleActionResult,
  type BottleView,
  type TastingView,
  type VintageDetail,
  type VintageInsightView,
  type WineSummary,
  todayLocal,
  serverProfileWaitMs,
  type AddBottlesResult,
} from "@cellr/domain";
import { randomUUID } from "expo-crypto";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Stack, useIsFocused, useNavigation, useRouter } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef, type Ref } from "react";
import {
  AccessibilityInfo,
  Animated,
  RefreshControl,
  ScrollView,
  Share,
  type Text as NativeText,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocale, useTranslations } from "use-intl";
import { addBottles } from "../../api/bottles";
import { forgetServerProfile, serverProfileSince } from "../../api/server-profiles";
import { fetchInsight, fetchVintage } from "../../api/cellar";
import { ApiError } from "../../api/client";
import { fetchExtras } from "../../api/extras";
import { wineExtrasKey, wineInsightKey, wineKey } from "../../api/keys";
import { unsettled } from "../../api/write-runner";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { useLargeText } from "../../ui/large-text";
import { Loading } from "../../ui/loading";
import { useReducedMotion } from "../../ui/motion";
import { Press } from "../../ui/press";
import { RollingNumber } from "../../ui/rolling-number";
import { SavedBanner } from "../../ui/banner";
import { left, NOTHING_SAID, noted, saved as success, say, type Said } from "../../ui/said";
import { FLOATING_BAR, FloatingBar, RoundButton } from "../../ui/floating";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, fonts, radii, space, spacing } from "../../ui/tokens";
import { RecommendButton } from "../friends/recommend";
import { useText } from "../places/hooks";
import { CompleteSection } from "./complete-section";
import { CountRow } from "./count-row";
import { mineFor, spotOf, wineFacts, type WineFacts } from "./detail";
import { EditSheet } from "./edit-sheet";
import { ExtrasSheet } from "./extras-sheet";
import { useAccessToken, useCellarContext, useUndos, useWrite, type CellarContext } from "./hooks";
import { LabelsSection } from "./label-photos";
import { TickRow, useManyBottles } from "./many-bottles";
import { MergeSheet, useMerging } from "./merge-sheet";
import { OpenSheet, type Opened, type OpenedSaid } from "./open-sheet";
import { extrasLine } from "./origins";
import { Facts, PhasePill, Stars, useErrorText } from "./parts";
import { tintOf } from "../../ui/bottle";
import { Section } from "../../ui/section";
import { usePageLight } from "../../ui/page-light";
import { FlightTo, useFlightPage, useLanded } from "../../ui/flight";
import { heldPress } from "../../ui/held-press";
import { OfflineFoot } from "../../ui/offline-banner";
import { useOpenOnce } from "../../ui/open-once";
import { createOpenOnce } from "../../ui/open-once-model";
import { useScreenReader } from "../../ui/screen-reader";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { UntilFetched } from "../../ui/until-fetched";
import { PageAhead, usePageAhead, usePhoneOffline, useReadOnly } from "../../ui/use-connection";
import { emptyPage } from "./basics";
import { useLate, useWineBasics, WineBasics } from "./wine-basics";
import { DrinkChart } from "./drink-chart";
import { BottlePortrait } from "./portrait";
import { TiltStage } from "./tilt-stage";
import { useWineScroll } from "./use-wine-scroll";
import { mayTurn } from "./turn-hint";
import { BarButton, BarMain, WineBar } from "./wine-bar";
import { STAGE_BOTTLE, STAGE_HEIGHT } from "./wine-scroll";
import { worthSource } from "./value-trust";
import { WineTitle } from "./wine-title";
import { PairsSection, TasteSection, WineProfile } from "./profile-section";
import { PurchaseSheet } from "./purchase-sheet";
import { RatingsSection } from "./ratings-section";
import { SourcesSection } from "./sources-section";
import { sameAgain, sameAgainSaid, type SameAgain } from "./same-again";
import { heldTakeOut } from "./take-out";
import { useTakeOut, useTakenText, type TakenOut } from "./take-out-sheet";
import { TastingSheet } from "./tasting-sheet";
import { undoing, undoOf } from "./undo";
import { VintageSheet } from "./vintage-sheet";
import { ValueSheet, WorthSection } from "./worth-section";
import { DrinkSheet } from "./drink-sheet";
import { ReportButton } from "../report/report-button";
import { Enjoyed } from "../review/enjoyed";
import { useStarsNumber } from "../../i18n/stars";

/** How long the value sheet takes to go before the page scrolls (as the web's 320 ms, plus iOS's slide). */
const MANAGE_AFTER_MS = 450;

/**
 * What an "at a glance" tile opens: its part further down (the bottles, when none has a place), the place the bottles are
 * in (where-screen.tsx), or its own sheet, as on the web.
 */
type GlanceTo = "bottles" | "where" | "drink" | "worth";
/** The parts of the page that are gone to: from a tile, and from the value sheet's "change or look up". */
type Part = "bottles" | "worth";

/**
 * A wine's name in the display face, sized by its length as the web's `nameSize(name, "page")`
 * (apps/web/src/features/cellar/bottle-portrait.tsx): a short name has presence, a long one still reads in two or three
 * lines. Never cut off.
 */
function nameSize(name: string): { fontSize: number; lineHeight: number } {
  if (name.length <= 16) return { fontSize: 48, lineHeight: 49 };
  if (name.length <= 30) return { fontSize: 40, lineHeight: 42 };
  return { fontSize: 34, lineHeight: 36 };
}

/**
 * ONE WINE (WP4): `GET /api/v1/cellar/:vintageId`, as the web's page shows it
 * (apps/web/src/features/cellar/vintage-screen.tsx): the picture, the facts, when to drink it, the bottles and where
 * each one is, what was paid and (when stored) what it is worth, where each bottle came from and what it is kept for,
 * what was said about it, its label photos, its history, its ratings and its sources. See where a bottle lies (where-screen.tsx),
 * move or take out several at once (many-bottles.tsx), open a bottle or take one out, say how it was,
 * add more of it, star it, correct the wine or one bottle's vintage, say what was paid, add its photos, merge it with its double. The stored profile and value
 * are read with the page (`GET …/insight`); the AI is asked only for a tap, with the person's consent (insight-ask.ts).
 *
 * `merged`: this page was opened by a merge, which moved that many bottles here. `corrected`: it was opened by
 * correcting a bottle's vintage, which is this one now.
 */
export function WineScreen({
  vintageId,
  merged = null,
  corrected = false,
}: {
  vintageId: string;
  merged?: number | null;
  corrected?: boolean;
}) {
  const context = useCellarContext();
  const ahead = usePageAhead(vintageId);
  if (!context) return null;
  // A merge or another vintage replaces the page by another one: nothing of the first one's state goes along.
  return (
    <PageAhead.Provider value={ahead}>
      <Wine
        context={context}
        corrected={corrected}
        key={`${context.scope}:${vintageId}`}
        merged={merged}
        vintageId={vintageId}
      />
    </PageAhead.Provider>
  );
}

/** Nothing came from the phone and nothing can be fetched: to the person the same as CELLR not being reached. */
const NOT_REACHED = new ApiError("NETWORK", "", true);

type SheetName = "open" | "edit" | "purchase" | "vintage" | "merge" | null;

function Wine({
  context,
  vintageId,
  merged,
  corrected,
}: {
  context: CellarContext;
  vintageId: string;
  merged: number | null;
  corrected: boolean;
}) {
  const { runtime, userId, householdId, writes } = context;
  const queryClient = useQueryClient();
  const styles = useStyles();
  const { colors } = useTheme();
  const light = usePageLight();
  // a card's picture flying in lands on the stage's bottle, or on its place while the page loads (ui/flight.tsx)
  const flight = useFlightPage(vintageId);
  const insets = useSafeAreaInsets();
  const tCellar = useTranslations("mobile.cellar");
  const tShell = useTranslations("mobile.shell");
  const errorMessage = useErrorText();
  const accessToken = useAccessToken(runtime.session, userId);
  const household = householdId ?? "none";

  const wine = useQuery({
    queryKey: wineKey(userId, household, vintageId),
    queryFn: ({ signal }) => fetchVintage(runtime.api, vintageId, signal),
    enabled: householdId !== null,
  });
  // The stored profile and value: the profile's part of the page says so when they cannot be read.
  const insight = useQuery({
    queryKey: wineInsightKey(userId, household, vintageId),
    queryFn: ({ signal }) => fetchInsight(runtime.api, vintageId, signal),
    enabled: householdId !== null && wine.data !== undefined,
    // The server writes this wine's profile itself (its add said so, api/server-profiles.ts): read again on the
    // shared schedule while this page is open, every few seconds at first and for at most five minutes.
    refetchInterval: (query) => {
      const at = serverProfileSince(vintageId);
      if (at === null || query.state.data?.insight) return false;
      return serverProfileWaitMs(Date.now() - at) ?? false;
    },
  });
  // It landed: the page's own copy (the drinking window it sets) is read again, and nothing more is waited for.
  const landed = Boolean(insight.data?.insight);
  useEffect(() => {
    if (!landed || serverProfileSince(vintageId) === null) return;
    forgetServerProfile(vintageId);
    void queryClient.invalidateQueries({
      queryKey: wineKey(userId, household, vintageId),
      exact: true,
    });
  }, [landed, vintageId, queryClient, userId, household]);

  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    try {
      // Everything on this page is under the wine's own key: the value, the extras, the ratings, the sources.
      await queryClient.refetchQueries({
        queryKey: wineKey(userId, household, vintageId),
        type: "active",
      });
    } finally {
      setPulling(false);
    }
  };

  // one that is not on this phone still says what the saved list and places know of the wine
  const known = useWineBasics(context, vintageId);
  // without a connection a page is there at once or not at all: it says so, and never goes on loading
  const readOnly = useReadOnly();
  const { shows, missing } = emptyPage({
    failed: wine.error !== null,
    phoneOffline: usePhoneOffline(),
    readOnly,
    late: useLate(readOnly && !wine.data),
    known: known !== null,
  });
  const failure = wine.error ?? NOT_REACHED;
  // where the stage's bottle will stand (as the loaded page lays it out below); a failed page gives it up
  const landing = (
    <View
      pointerEvents="none"
      style={[
        styles.place,
        {
          top: insets.top + spacing.gutter - space.lg + STAGE_HEIGHT - STAGE_BOTTLE.height,
        },
      ]}
    >
      <FlightTo as="place" failed={shows !== "loading"} id={vintageId} style={STAGE_BOTTLE} />
    </View>
  );
  if (!wine.data && known && shows === "basics")
    return (
      <View style={[styles.screen, light]}>
        <ScrollView
          contentContainerStyle={{
            padding: spacing.gutter,
            paddingTop: insets.top + FLOATING_BAR + space.xl,
            paddingBottom: insets.bottom + space.xl,
          }}
        >
          <WineBasics
            accessToken={accessToken}
            base={runtime.config.apiBaseUrl}
            known={known}
            missing={missing}
            onRetry={() => void refresh()}
            retrying={pulling}
          />
        </ScrollView>
        <OfflineFoot />
        {landing}
        <FloatingBar lit />
      </View>
    );

  if (!wine.data) {
    return (
      <View style={[styles.screen, light]}>
        {shows === "failure" ? (
          <View style={[styles.centered, { paddingTop: insets.top + FLOATING_BAR }]}>
            <LoadFailed
              error={failure}
              message={errorMessage(failure)}
              notSaved={tShell("notSaved")}
              onRetry={() => void refresh()}
              retrying={pulling}
              title={tCellar("wineFailed")}
            />
          </View>
        ) : (
          <Loading label={tCellar("loadingWine")} />
        )}
        <OfflineFoot />
        {landing}
        <FloatingBar lit />
      </View>
    );
  }

  return (
    <Loaded
      accessToken={accessToken}
      context={context}
      corrected={corrected}
      detail={wine.data}
      facts={wineFacts(wine.data, insight.data)}
      flyBack={flight.back}
      insight={insight}
      merged={merged}
      refreshControl={
        <RefreshControl
          onRefresh={() => void refresh()}
          refreshing={pulling}
          // the page has no bar: the spinner comes below the clock and the Dynamic Island
          progressViewOffset={insets.top}
          tintColor={colors.accentFg}
        />
      }
      savedAt={readOnly ? wine.dataUpdatedAt : undefined}
      stale={wine.error}
      vintageId={vintageId}
      writes={writes}
    />
  );
}

/** A bottle that was taken out, as its Undo holds it: the same as one that was opened. */
const leftAs = (bottleId: string, previous: Opened["previous"]): Opened => ({
  bottleId,
  previous,
  remaining: 0,
  repeated: false,
});

function Loaded({
  context,
  detail,
  facts,
  insight,
  merged,
  corrected,
  accessToken,
  refreshControl,
  savedAt,
  stale,
  writes,
  vintageId,
  flyBack,
}: {
  context: CellarContext;
  detail: VintageDetail;
  facts: WineFacts;
  insight: UseQueryResult<VintageInsightView>;
  merged: number | null;
  corrected: boolean;
  accessToken: PictureToken | null;
  refreshControl: React.ReactElement<React.ComponentProps<typeof RefreshControl>>;
  /** While nothing can be changed: when this page was fetched, which the offline line then says. */
  savedAt: number | undefined;
  stale: unknown;
  writes: CellarContext["writes"];
  /** The page's address: what a card's picture flies to. */
  vintageId: string;
  /** Before the back button goes back: the bottle flies home to its card, from where it was laid out. */
  flyBack: (still: boolean) => void;
}) {
  const styles = useStyles();
  const large = useLargeText();
  // the page's wine-coloured light from the top, on dark (ui/page-light.tsx): the stage stands in it, as on the web
  const light = usePageLight();
  const locale = useLocale();
  const t = useTranslations("vintage");
  const tTasting = useTranslations("tasting");
  const number = useStarsNumber();
  const tDrink = useTranslations("drink");
  const tTypes = useTranslations("wineTypes");
  const tOpen = useTranslations("openBottle");
  const tBulk = useTranslations("bulk");
  const tAgain = useTranslations("mobile.cellar.again");
  const tFavorite = useTranslations("favorite");
  const tExtras = useTranslations("bottleExtras");
  const tAny = useText();
  const tMerge = useTranslations("merge");
  const tEdit = useTranslations("editWine");
  const tCellar = useTranslations("mobile.cellar");
  const tDrinkDetail = useTranslations("drinkDetail");
  const tValueDetail = useTranslations("valueDetail");
  const tInsights = useTranslations("insights");
  const router = useRouter();
  const openOnce = useOpenOnce();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const scroll = useWineScroll();
  // the pinned bar's height: room at the page's end, and the saved banner floats above it
  const [barHeight, setBarHeight] = useState(0);
  // "At a glance" tiles that have their own part further down go there when pressed, as the web's tiles open theirs
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const below = useRef<Partial<Record<Part, number>>>({});
  const mark = (to: Part, y: number) => {
    below.current[to] = y;
  };
  // and VoiceOver goes there too: to the part's title
  const [headings] = useState(() => new Map<Part, ComponentRef<typeof NativeText> | null>());
  const heading = (to: Part) => (title: ComponentRef<typeof NativeText> | null) => {
    headings.set(to, title);
  };
  const screenReader = useScreenReader();
  // the bottle turns once by itself, to show that a finger can (turn-hint.ts)
  const inView = useIsFocused();
  // a press that waits for the server's answer is for this page while it is looked at (ui/held-press.ts)
  useEffect(() => {
    if (!inView) heldPress.drop();
  }, [inView]);
  const landed = useLanded(vintageId);
  const turns = mayTurn({ inView, landed, reduced, screenReader });
  const [glance, setGlance] = useState<"drink" | "worth" | null>(null);
  const openTile = (to: GlanceTo) =>
    to === "where" ? showWhere() : to === "bottles" ? goTo("bottles") : setGlance(to);
  /** "Where is it?": the place with these bottles lit, or with one of them alone. */
  const showWhere = (bottleId?: string) =>
    openOnce(() =>
      router.push({
        pathname: "/where/[vintageId]",
        params: { vintageId: detail.vintageId, ...(bottleId ? { bottle: bottleId } : {}) },
      }),
    );
  const tileHint = (to: GlanceTo) =>
    to === "bottles"
      ? tCellar("glanceGoes", { part: t("bottlesTitle") })
      : to === "where"
        ? t("whereShow")
        : to === "drink"
          ? tDrinkDetail("show")
          : tValueDetail("show");
  const goTo = (to: Part) => {
    const y = below.current[to];
    if (y === undefined) return;
    scroller.current?.scrollTo({
      y: Math.max(0, y - insets.top - FLOATING_BAR),
      animated: !reduced && !screenReader,
    });
    const title = headings.get(to);
    if (screenReader && title) AccessibilityInfo.sendAccessibilityEvent(title, "focus");
  };
  const tCommon = useTranslations("common");
  const errorMessage = useErrorText();
  const { wine } = detail;
  const vintage = formatVintage(detail.year);
  const profile = insight.data?.ready ? (insight.data.insight?.output ?? null) : null;
  const where = placeLine(wine.region, wine.countryCode, locale);
  const money = (cents: number) => formatMoney(cents, detail.currency, locale);
  // Prices in another currency are left out of the mean, never added in (the domain's money.ts); said in one line.
  const uncounted = (detail.uncounted ?? [])
    .map((u) => tCommon("uncountedPrices", { count: u.count, currency: u.currency }))
    .join(" ");
  const day = (iso: string) => formatDay(iso, locale);

  const [sheet, setSheet] = useState<SheetName>(null);
  const [rating, setRating] = useState<BottleView | null>(null);
  // A real save is the banner at the foot; "nothing has changed" and the like stay a Notice in the page (said.ts).
  const [saying, setSaying] = useState(() =>
    merged !== null
      ? say(NOTHING_SAID, success(tMerge("done", { count: merged })))
      : corrected
        ? say(NOTHING_SAID, success(tEdit("saved")))
        : NOTHING_SAID,
  );
  const setSaid = (said: Said) => setSaying((now) => say(now, said));
  const pill = saying.pills[0] ?? null;
  const navigation = useNavigation();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /** The bottles are on another vintage's page now: that one comes in this one's place, unless this one was left. */
  const moveTo = (to: string, why: { merged: string } | { corrected: "1" }) => {
    if (mounted.current && navigation.isFocused()) {
      setSheet(null);
      router.replace({ pathname: "/wine/[vintageId]", params: { vintageId: to, ...why } });
    }
    void writes.refresh().catch(() => undefined);
  };
  /** The bottle "About this bottle" is open for. */
  const [about, setAbout] = useState<BottleView | null>(null);
  const extras = useQuery({
    queryKey: wineExtrasKey(context.userId, context.householdId ?? "none", detail.vintageId),
    queryFn: ({ signal }) => fetchExtras(context.runtime.api, detail.vintageId, signal),
    enabled: context.householdId !== null,
  });
  const extrasOf = (bottleId: string) => extras.data?.items.find((e) => e.bottleId === bottleId);
  const saved = (message: string, kind: Said["kind"] = "saved") => {
    setSheet(null);
    setAbout(null);
    setSaid({ text: message, kind });
  };
  const { all: undoStates, undos } = useUndos<Opened, BottleActionResult>();
  const openWrite = useWrite<BottleActionResult | true>();
  const takeOut = useTakeOut();
  const takenText = useTakenText();
  const merging = useMerging(context, detail);
  /** The Undo of the bottle the open sheet has just taken out, for that sheet. */
  const outDone = takeOut.done;
  const sheetUndo = {
    state: undoOf(undoStates, outDone?.bottleId),
    run: (send: () => Promise<BottleActionResult>) =>
      outDone?.taken.status === "out"
        ? undos.run(leftAs(outDone.bottleId, outDone.taken.previous), send)
        : Promise.resolve(undoOf(undoStates, undefined)),
  };
  /** Another bottle is on its way back: until that has its answer, none leaves. */
  const puttingBack = undoing(undoStates, outDone?.bottleId);
  /** Taking the last one out can still be open, or have its Undo: the sheet stays within reach without a bottle left. */
  const takeOutHeld =
    heldTakeOut({
      done: takeOut.done,
      undo: sheetUndo.state,
      write: takeOut.write.state,
      bottles: detail.bottles,
    }) !== null;
  /** The open sheet, or (`out`, the minus by the count) its second half: taking a bottle out, which asks why. */
  const [startOut, setStartOut] = useState(false);
  const showSheet = (out: boolean) => {
    if (puttingBack) return;
    openWrite.reset();
    takeOut.start(detail.bottles, sheetUndo.state);
    setStartOut(out);
    setSheet("open");
  };
  const showOpen = () => showSheet(false);

  // A favourite is shown as asked at once; the server's answer (or a failure) settles it.
  const favorite = useWrite<{ wineId: string; favorite: boolean }>();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const shownFavorite =
    favorite.state.status === "pending" && wanted !== null ? wanted : wine.favorite;
  const toggleFavorite = async (next: boolean) => {
    setWanted(next);
    const outcome = await favorite.run(() => writes.setFavorite(wine.id, next));
    if (outcome.status === "done") setSaid(success(next ? tFavorite("add") : tFavorite("removed")));
  };

  /**
   * Puts this very bottle back, from the pill or from its Notice. Going well is the pill's to say; a failure is
   * something to read and to try again, so it becomes a Notice in the page, whose button goes on with this bottle.
   * Several at once go back one by one, each with its own Undo (undo.ts): one that fails does not stop the rest.
   */
  const putBack = async (...all: Opened[]) => {
    enjoyed.undone(all.map((of) => of.bottleId));
    let back = true;
    for (const of of all) {
      const { status } = await undos.run(of, async () => {
        // the rating this open saved goes with it: only that one, as it was (never an older or a changed one)
        if (of.rating) await writes.deleteTasting(of.bottleId, of.rating);
        return writes.restore(of.bottleId, of.previous);
      });
      if (status === "done") undos.over(of.bottleId);
      else if (status === "failed") undos.show(of.bottleId);
      back = back && status === "done";
    }
    if (back) setSaid(success(tOpen("restored")));
    return back;
  };
  const undoOnPill = (...of: Opened[]) => ({
    label: tOpen("undo"),
    onPress: () => void putBack(...of),
  });
  /** The bottles just enjoyed: once their pill has gone with nothing put back, the app may ask for a rating. */
  const [enjoyed] = useState(() => new Enjoyed<Said>(context.runtime.review));
  const pillGone = (gone: Said) => {
    setSaying((now) => left(now, gone));
    enjoyed.gone(gone, () => mounted.current && navigation.isFocused());
  };

  /**
   * The plus by the count: one more bottle "the same again" (same-again.ts), said with what it kept and an Undo, which
   * takes it out again as a mistake. Its key is held with its request until it has an answer: a retry after a failure,
   * also one that may have gone through, sends the very same request with the same key, so it is never added twice; a
   * definite refusal lets both go. Without a known size (an older server) there is no plus: never a wrong size.
   */
  const more = useWrite<AddBottlesResult>();
  // In a ref, not in state: set and read in the same tap, never a render late, so a second tap reuses it at once.
  const moreHeld = useRef<{ key: string; again: SameAgain } | null>(null);
  const again = sameAgain(detail.bottles, detail.currency, todayLocal());
  const undoMore = async (bottleId: string) => {
    try {
      await writes.takeOut(
        { id: bottleId, locationId: null, row: null, col: null },
        "removed",
        true,
      );
      setSaid(success(tAgain("undone")));
    } catch (error) {
      setSaid(noted(errorMessage(error)));
    }
  };
  const addSame = async () => {
    if (puttingBack || more.state.status === "pending") return;
    const request = moreHeld.current ?? (again ? { key: randomUUID(), again } : null);
    if (!request) return;
    moreHeld.current = request;
    const { key, again: same } = request;
    const outcome = await more.run(() =>
      addBottles(context.runtime.api, {
        wineId: wine.id,
        year: detail.year,
        quantity: 1,
        locationId: same.locationId,
        slot: null,
        priceCents: same.priceCents,
        purchasedAt: same.purchasedAt,
        formatMl: same.formatMl,
        idempotencyKey: key,
      }),
    );
    if (outcome.status === "failed" && !outcome.uncertain) moreHeld.current = null; // nothing was added
    if (outcome.status !== "done") return;
    moreHeld.current = null;
    void writes.refresh().catch(() => undefined);
    const told = sameAgainSaid(same, outcome.result);
    const text = outcome.result.replayed
      ? tAgain("already") // the first try went through: nothing more was added now
      : [
          told.where === "place" && told.place
            ? tAgain("addedIn", { place: told.place })
            : told.where === "none"
              ? tAgain("addedUnplaced")
              : tAgain("added"),
          told.where === "full" && told.place ? tAgain("full", { place: told.place }) : null,
          told.sizeCl === null
            ? null
            : tAgain("size", { cl: new Intl.NumberFormat(locale).format(told.sizeCl) }),
          told.price ? tAgain("price") : null,
          told.today ? tAgain("today") : null,
        ]
          .filter(Boolean)
          .join(", ");
    const added = outcome.result.bottleIds[0];
    setSaid(
      success(
        text,
        added ? { action: { label: tOpen("undo"), onPress: () => void undoMore(added) } } : {},
      ),
    );
  };
  const onOpened = (all: readonly Opened[], said: OpenedSaid) => {
    setSheet(null);
    // "It was opened already" is more to read than a pill holds: the page's Notice, with its Undo.
    for (const result of all) undos.start(result, result.repeated);
    const fresh = all.filter((result) => !result.repeated);
    const last = all.at(-1);
    const also = [
      said.rated ? tCellar("open.rated") : null,
      said.ratedBefore ? tCellar("open.ratedBefore") : null,
      said.ratingLost ? tCellar("open.ratingLost") : null,
      said.ratingUnsure ? tCellar("open.ratingUnsure") : null,
      said.refused > 0 ? tCellar("open.refused", { count: said.refused }) : null,
    ].filter(Boolean);
    if (fresh.length === 0 || !last) {
      if (also.length > 0) setSaid(noted(also.join(" ")));
      return;
    }
    const text = [
      fresh.length > 1 ? tCellar("open.many", { count: fresh.length }) : null,
      tOpen("done", { count: last.remaining }),
      ...also,
    ]
      .filter(Boolean)
      .join(" ");
    const pillSaid = success(text, { flourish: "uncork", action: undoOnPill(...fresh) });
    setSaid(pillSaid);
    // A good moment only when all of it went well, and only once its Undo is over (review/enjoyed.ts). Whether the wine was liked is never looked at (review/rules.ts).
    if (said.ratingLost || said.ratingUnsure || said.refused > 0) return;
    enjoyed.opened(
      pillSaid,
      fresh.map((of) => of.bottleId),
    );
  };
  /** Nothing is left of this vintage: its page has nothing more to show, and History has the bottle. */
  const leaveEmpty = () => {
    setSheet(null);
    if (mounted.current && navigation.isFocused()) router.dismissTo("/cellar");
  };
  const showing = useRef<SheetName>(null);
  useEffect(() => {
    showing.current = sheet;
  }, [sheet]);
  const onTaken = (done: TakenOut) => {
    const { taken, bottleId, empties } = done;
    if (taken.status === "out") undos.start(leftAs(bottleId, taken.previous));
    const over = showing.current;
    // Out as asked, and this page stays: the sheet goes and the pill says it, with Undo, as on the web.
    if (
      taken.status === "out" &&
      !taken.repeated &&
      !empties &&
      (over === "open" || over === null)
    ) {
      setSheet(null);
      const out = leftAs(bottleId, taken.previous);
      setSaid(success(takenText(taken), { action: undoOnPill(out) }));
      return;
    }
    // The sheet shows it, with Undo; closed meanwhile, it does when it is opened again, and the page says it now.
    takeOut.setDone(done);
    if (showing.current === "open") return;
    const text = takenText(done.taken);
    if (done.empties && navigation.isFocused()) {
      AccessibilityInfo.announceForAccessibility(text); // spoken here: the page that would say it is about to go
      leaveEmpty();
    } else setSaid(done.taken.status === "elsewhere" ? noted(text) : success(text));
  };
  /** More bottles of this wine and vintage: add by hand, with both filled in (features/add/start.ts). */
  const [sharing] = useState(createOpenOnce);
  /** Several bottles at once: moved or taken out together (many-bottles.tsx). */
  const many = useManyBottles({
    context,
    detail,
    held: puttingBack,
    setSaid,
    onOut: (out) => {
      for (const of of out) undos.start(of);
    },
    putBack,
    leaveEmpty,
  });
  const pickSeveral = () => {
    many.start();
    goTo("bottles");
  };
  /** One bottle goes to the move screen at once; with more, first which ones. */
  const moveSome = () => (detail.bottles.length > 1 ? pickSeveral() : many.move(detail.bottles));
  /** To the sheet that moves the bottles to another wine: that one, or null to choose it there. */
  const mergeInto = (to: WineSummary | null) => {
    merging.start(to);
    setSheet("merge");
  };
  const startMerge = () => mergeInto(null);
  const addMore = () =>
    openOnce(() => router.push({ pathname: "/add", params: { vintage: detail.vintageId } }));
  const closeOpen = () => {
    const { state } = sheetUndo;
    const empty = takeOut.done?.empties === true && state.status !== "done";
    // An Undo that may have gone through: show what the server holds. Once seen and settled, the result is over.
    if (takeOut.done && unsettled(state)) {
      if (state.status === "failed") void writes.refresh().catch(() => undefined);
    } else takeOut.setDone(null);
    if (empty) leaveEmpty();
    else setSheet(null);
  };
  const tastingFor = rating ? mineFor(detail, rating.id) : null;
  const cells: {
    key: string;
    value: string;
    label: string;
    /** What kind of price it is, and from when. */
    note?: string;
    to?: GlanceTo;
    rolls?: boolean;
  }[] = [];
  if (facts.count > 0) {
    cells.push({
      key: "bottles",
      value: String(facts.count),
      label: t("factBottles", { count: facts.count }),
      rolls: true,
    });
    if (facts.place) {
      const place = `${facts.place.label ?? t("notPlaced")}${facts.place.more > 0 ? ` +${facts.place.more}` : ""}`;
      const spots =
        facts.placeDetail?.kind === "spot"
          ? t("spot", { row: facts.placeDetail.row, col: facts.placeDetail.col })
          : facts.placeDetail?.kind === "spots"
            ? facts.placeDetail.unplaced > 0
              ? t("whereSpotsUnplaced", {
                  count: facts.placeDetail.count,
                  unplaced: facts.placeDetail.unplaced,
                })
              : t("whereSpots", { count: facts.placeDetail.count })
            : null;
      cells.push({
        key: "where",
        value: spots ? `${place}\n${spots}` : place,
        label: t("where"),
        to: facts.placeDetail ? "where" : "bottles",
      });
    }
  }
  if (facts.window)
    cells.push({
      key: "drink",
      value: tDrink("window", facts.window),
      label: t("glanceDrink"),
      to: "drink",
    });
  if (facts.averageCents !== null)
    cells.push({
      key: "average",
      value: money(facts.averageCents),
      label: t("factAverage"),
      note: tCellar("paidNote"),
    });
  if (facts.worthCents !== null) {
    const delta =
      facts.delta !== null && Math.round(facts.delta * 100) !== 0
        ? new Intl.NumberFormat(locale, {
            style: "percent",
            signDisplay: "exceptZero",
            maximumFractionDigits: 0,
          }).format(facts.delta)
        : null;
    const label = delta ? `${tCellar("worth")} ${delta}` : tCellar("worth");
    const from = worthSource(tAny, facts.worthFrom, locale);
    cells.push({
      key: "worth",
      value: formatMoney(facts.worthCents, facts.worthCurrency, locale),
      label: facts.worthSizeUnsure ? `${label}\n${tInsights("valueSizeUnknown")}` : label,
      ...(from ? { note: from } : {}),
      to: "worth",
    });
  }

  const name = `${wine.producer} ${wine.name}`;

  return (
    <View style={[styles.screen, light]}>
      {/* No bar over the wine: its stage reaches the top, with round buttons floating over it (FloatingBar). */}
      <Stack.Screen options={{ title: vintage }} />
      {/* It scrolls on the native driver: the stage shrinks under the top, the name rises into the bar (use-wine-scroll). */}
      <Animated.ScrollView
        ref={scroller}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.gutter, paddingBottom: space.xxl + barHeight },
        ]}
        onScroll={scroll.onScroll}
        refreshControl={refreshControl}
        scrollEventThrottle={16}
      >
        {/* The web's stage: the bottle standing on the page, the year large and faint behind it. */}
        <Animated.View style={[styles.stage, scroll.stage]}>
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            maxFontSizeMultiplier={1}
            numberOfLines={1}
            style={styles.bigYear}
            variant="hero"
          >
            {vintage}
          </Text>
          {/* A finger turns the bottle (tilt-stage.tsx): its label turns along and light glides over the glass. */}
          <FlightTo id={vintageId}>
            <TiltStage shows={turns} take={context.runtime.turnHint.take}>
              {(turn) => (
                <BottlePortrait
                  accessToken={accessToken}
                  base={context.runtime.config.apiBaseUrl}
                  height={STAGE_BOTTLE.height}
                  printAlt={detail.image ? tCellar("photoAlt", { wine: name }) : undefined}
                  turn={turn}
                  wine={{
                    type: wine.type,
                    producer: wine.producer,
                    wineName: wine.name,
                    year: detail.year,
                    image: detail.image,
                    art: detail.art ?? null,
                  }}
                  width={STAGE_BOTTLE.width}
                />
              )}
            </TiltStage>
          </FlightTo>
        </Animated.View>
        {/* the label photo is someone else's (and is what is shown: a library picture goes before it) */}
        {detail.image && !detail.art ? (
          <View style={styles.reportRow}>
            <ReportButton
              api={context.runtime.api}
              target={{
                kind: "photo",
                id: detail.image.id,
                authorId: detail.image.addedBy,
                householdId: context.householdId,
                refs: { vintage: detail.vintageId },
              }}
              userId={context.userId}
            />
          </View>
        ) : null}
        <View onLayout={scroll.hero} style={styles.hero}>
          <Eyebrow style={[styles.center, styles.producer]}>{wine.producer}</Eyebrow>
          <Text
            onLayout={scroll.name}
            style={[styles.center, nameSize(wine.name)]}
            variant="display"
          >
            {wine.name}
          </Text>
          <Text style={styles.center} tone="ink2">
            <Text
              accessibilityRole="text"
              serif
              style={styles.vintage}
              tone="accent"
              variant="headline"
            >
              {vintage}
            </Text>
            {where ? `  ${where}` : ""}
          </Text>
          <View style={styles.badges}>
            <View style={styles.inline}>
              <View style={[styles.dot, { backgroundColor: tintOf(wine.type) }]} />
              <Text tone="ink2" variant="small">
                {tTypes(wine.type)}
              </Text>
            </View>
            {detail.drink.phase !== "unknown" && !detail.drink.uncertain ? (
              <PhasePill phase={detail.drink.phase} />
            ) : null}
            {facts.summary ? (
              <View
                accessibilityLabel={tTasting("rated", {
                  stars: number.stars(facts.summary.average),
                })}
                accessible
                style={styles.inline}
              >
                <Icon name="star.fill" size={14} />
                <Text tone="ink2" variant="small">
                  {tTasting("ratingSummary", {
                    average: number.stars(facts.summary.average),
                    count: facts.summary.count,
                  })}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* without a connection, or over a saved page, the line at the foot says it, with the time */}
        {stale && savedAt === undefined ? (
          <StaleNote message={errorMessage(stale)} stale={tCellar("stale")} />
        ) : null}
        {favorite.state.status === "failed" ? (
          <Notice
            action={{
              label: tCommon("retry"),
              onPress: () => void toggleFavorite(wanted ?? !wine.favorite),
              needsConnection: true,
            }}
            message={errorMessage(favorite.state.error)}
            note={favorite.state.uncertain ? tCellar("save.uncertain") : null}
          />
        ) : null}

        {cells.length > 0 ? (
          <View accessibilityLabel={t("glance")} style={styles.glance}>
            {cells.map((cell) => {
              const value = cell.rolls ? (
                <View style={styles.middle}>
                  <RollingNumber text={cell.value} variant="title" weight="medium" />
                </View>
              ) : (
                <Text style={styles.center} variant="title" weight="medium">
                  {cell.value}
                </Text>
              );
              const label = (
                <>
                  <Text style={[styles.center, styles.caps]} tone="ink3" variant="caption">
                    {cell.label}
                  </Text>
                  {cell.note ? (
                    <Text style={styles.center} tone="ink3" variant="caption">
                      {cell.note}
                    </Text>
                  ) : null}
                </>
              );
              const said = [
                `${cell.label.replace("\n", ", ")}: ${cell.value.replace("\n", ", ")}`,
                cell.note,
              ]
                .filter(Boolean)
                .join(", ");
              const to = cell.to;
              return to ? (
                <Press
                  accessibilityHint={tileHint(to)}
                  accessibilityLabel={said}
                  accessibilityRole="button"
                  key={cell.key}
                  onPress={() => openTile(to)}
                  style={({ pressed }) => [
                    styles.cell,
                    large ? styles.cellWide : null,
                    styles.tile,
                    pressed ? styles.tileDown : null,
                  ]}
                >
                  {value}
                  {label}
                </Press>
              ) : (
                <View
                  accessibilityLabel={said}
                  accessible
                  key={cell.key}
                  style={[styles.cell, large ? styles.cellWide : null]}
                >
                  {value}
                  {label}
                </View>
              );
            })}
          </View>
        ) : null}

        {undoStates
          .filter(({ inPage }) => inPage)
          .map(({ of, state }) => (
            <Notice
              action={{
                label: state.status === "failed" ? tCommon("retry") : tOpen("undo"),
                onPress: () => void putBack(of),
                busy: state.status === "pending",
              }}
              key={of.bottleId}
              message={
                state.status === "failed"
                  ? errorMessage(state.error)
                  : tOpen("done", { count: of.remaining })
              }
              note={
                state.status === "failed" && state.uncertain
                  ? tCellar("open.undoUncertain")
                  : of.repeated && state.status === "idle"
                    ? tCellar("open.already")
                    : null
              }
              tone={state.status === "failed" ? "danger" : "ok"}
            />
          ))}
        <Notice message={saying.note?.text ?? null} tone="info" />
        {many.notice}

        {/* Open, move, rate and edit are in the bar pinned to the foot of the screen (wine-bar.tsx). */}
        <View style={styles.actions}>
          {facts.count > 0 ? null : (
            <View style={styles.noneLeft}>
              <Text variant="title" serif>
                {t("noneLeft")}
              </Text>
              <Text tone="ink2">{t("noneLeftBody")}</Text>
              {takeOutHeld ? (
                <Button
                  needsConnection
                  disabled={puttingBack}
                  kind="secondary"
                  label={tCellar("out.title")}
                  onPress={showOpen}
                />
              ) : null}
            </View>
          )}
          {facts.count > 0 ? (
            <Button
              needsConnection
              icon="plus"
              kind="secondary"
              label={t("addMore")}
              onPress={addMore}
            />
          ) : null}
          <RecommendButton
            key={detail.vintageId}
            householdId={context.householdId}
            recommendings={context.runtime.recommendings}
            scope={{ api: context.runtime.api, userId: context.userId }}
            vintageId={detail.vintageId}
            wine={`${name} ${vintage}`}
          />
        </View>

        <DrinkSection detail={detail} facts={facts} />

        <Section title={t("about")}>
          <WineProfile
            context={context}
            insight={insight}
            key={detail.vintageId}
            vintageId={detail.vintageId}
          />
          <Facts
            rows={[
              [t("style"), tTypes(wine.type)],
              ...(wine.region ? [[t("region"), wine.region] as const] : []),
              ...(wine.appellation ? [[t("appellation"), wine.appellation] as const] : []),
              ...(wine.grapes?.length ? [[t("grapes"), wine.grapes.join(", ")] as const] : []),
              ...(wine.countryCode
                ? [[t("country"), placeLine(null, wine.countryCode, locale)] as const]
                : []),
            ]}
          />
          {wine.catalog ? (
            <Text tone="ink2" variant="small">
              {tCellar("edit.catalogue")}
            </Text>
          ) : null}
        </Section>

        <TasteSection out={profile} />
        <PairsSection out={profile} />

        <View onLayout={(e) => mark("bottles", e.nativeEvent.layout.y)}>
          <Section headingRef={heading("bottles")} title={t("bottlesTitle")}>
            {facts.count > 0 ? (
              <>
                {many.selecting ? (
                  <View style={styles.choosing}>
                    <Text style={styles.choosingHint} tone="ink2" variant="small">
                      {tCellar("many.hint")}
                    </Text>
                    <Button
                      kind="quiet"
                      label={many.selectAll.label}
                      onPress={many.selectAll.onPress}
                    />
                  </View>
                ) : (
                  <View style={styles.choosing}>
                    <CountRow
                      adding={more.state.status === "pending"}
                      count={facts.count}
                      disabled={puttingBack}
                      onLess={() => showSheet(true)}
                      onMore={again ? () => void addSame() : undefined}
                    />
                    {facts.count > 1 ? (
                      <Button
                        needsConnection
                        disabled={puttingBack || many.movingBack}
                        kind="quiet"
                        label={tBulk("select")}
                        onPress={many.start}
                      />
                    ) : null}
                  </View>
                )}
                {more.state.status === "failed" ? (
                  <Notice
                    action={{
                      label: tCommon("retry"),
                      onPress: () => void addSame(),
                      busy: false,
                      needsConnection: true,
                    }}
                    message={more.state.uncertain ? tAgain("maybe") : tAgain("failed")}
                    note={errorMessage(more.state.error)}
                    tone="danger"
                  />
                ) : null}
                {facts.groups.map((group) => (
                  <View key={group.label ?? "none"} style={styles.group}>
                    <View accessibilityRole="header" style={styles.groupHead}>
                      <Eyebrow style={styles.fill}>{group.label ?? t("notPlaced")}</Eyebrow>
                      <Eyebrow>×{group.bottles.length}</Eyebrow>
                    </View>
                    {group.bottles.map((bottle) => {
                      const spot = spotOf(bottle);
                      const text = spot
                        ? t("spot", { row: spot.row, col: spot.col })
                        : t("notPlaced");
                      // Its own price, in the currency it was entered in.
                      const paid = bottlePrice(bottle, detail.currency, locale);
                      const price = paid && tCellar("paid", { price: paid });
                      if (many.selecting)
                        return (
                          <TickRow
                            bottle={bottle}
                            key={bottle.id}
                            onToggle={() => many.toggle(bottle.id)}
                            price={price}
                            size={many.sizeOf(bottle)}
                            text={text}
                            ticked={many.ticked.has(bottle.id)}
                          />
                        );
                      const known = extrasLine(extrasOf(bottle.id), tExtras as never, day);
                      const said = [text, price, known].filter(Boolean).join(", ");
                      const words = (
                        <>
                          <View style={styles.between}>
                            <View style={styles.inline}>
                              {spot ? (
                                <Icon color="ink3" name="mappin.and.ellipse" size={14} />
                              ) : null}
                              <Text>{text}</Text>
                            </View>
                            {price ? (
                              <Text tone="ink2" variant="small">
                                {price}
                              </Text>
                            ) : null}
                          </View>
                          {known ? (
                            <Text tone="ink2" variant="small">
                              {known}
                            </Text>
                          ) : null}
                        </>
                      );
                      return (
                        <View key={bottle.id} style={styles.bottle}>
                          {spot ? (
                            <Press
                              accessibilityHint={t("whereShow")}
                              accessibilityLabel={said}
                              accessibilityRole="button"
                              onPress={() => showWhere(bottle.id)}
                              style={[styles.bottleFacts, styles.toPlace]}
                            >
                              {words}
                            </Press>
                          ) : (
                            <View accessibilityLabel={said} accessible style={styles.bottleFacts}>
                              {words}
                            </View>
                          )}
                          {extras.data?.ready ? (
                            <UntilFetched
                              fetching={extras.isFetching}
                              part="extras"
                              vintageId={detail.vintageId}
                            >
                              {(off) => (
                                <Button
                                  needsConnection
                                  accessibilityHint={tExtras("editLabel", {
                                    spot: bottle.locationLabel ?? tExtras("unplaced"),
                                  })}
                                  disabled={off}
                                  kind="quiet"
                                  label={tExtras("edit")}
                                  onPress={() => setAbout(bottle)}
                                />
                              )}
                            </UntilFetched>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ))}
                <Facts
                  rows={[
                    [
                      t("averagePrice"),
                      facts.averageCents === null ? t("notRecorded") : money(facts.averageCents),
                    ],
                    [
                      t("latestPurchase"),
                      facts.latestPurchase ? day(facts.latestPurchase) : t("notRecorded"),
                    ],
                  ]}
                />
                {uncounted ? (
                  <Text tone="ink2" variant="small">
                    {uncounted}
                  </Text>
                ) : null}
                <Button
                  needsConnection
                  accessibilityHint={tEdit("applyAll", { count: facts.count })}
                  icon="pencil"
                  kind="secondary"
                  label={tEdit("purchaseSection")}
                  onPress={() => setSheet("purchase")}
                />
                <Button
                  needsConnection
                  accessibilityHint={tEdit("yearOne")}
                  icon="pencil"
                  kind="secondary"
                  label={tEdit("yearSection")}
                  onPress={() => setSheet("vintage")}
                />
                {extras.error ? (
                  <Notice
                    action={{
                      label: tCommon("retry"),
                      onPress: () => void extras.refetch(),
                      busy: extras.isFetching,
                    }}
                    message={tCellar("extras.failed")}
                    note={errorMessage(extras.error)}
                    tone="info"
                  />
                ) : null}
              </>
            ) : (
              <Text tone="ink2">{t("noneLeftBody")}</Text>
            )}
          </Section>
        </View>

        {/* only when it has something to show: an empty wrapper would add a gap of its own */}
        {insight.data?.ready ? (
          <View onLayout={(e) => mark("worth", e.nativeEvent.layout.y)}>
            <WorthSection
              averageCents={facts.averageCents}
              context={context}
              fetching={insight.isFetching}
              headingRef={heading("worth")}
              key={`worth-${detail.vintageId}`}
              onFill={{
                year: facts.count > 0 ? () => setSheet("vintage") : null,
                maker: wine.producerEditable ? () => setSheet("edit") : startMerge,
                correct: wine.producerEditable === true,
              }}
              onSaid={(message) => setSaid(success(message))}
              title={`${wine.name} ${vintage}`}
              view={insight.data}
              vintageId={detail.vintageId}
              wine={wine}
              year={detail.year}
            />
          </View>
        ) : null}

        {detail.opened.length > 0 || detail.tastings.length > 0 ? (
          <Section title={tTasting("sectionTitle")}>
            {facts.summary ? (
              <View
                accessibilityLabel={tTasting("rated", {
                  stars: number.stars(facts.summary.average),
                })}
                accessible
                style={styles.inline}
              >
                <Stars score={facts.summary.average * 2} />
                <Text>
                  {tTasting("ratingSummary", {
                    average: number.stars(facts.summary.average),
                    count: facts.summary.count,
                  })}
                </Text>
              </View>
            ) : null}
            {detail.opened.map((bottle) => {
              const here = detail.tastings.filter((x) => x.bottleId === bottle.id);
              return (
                <View key={bottle.id} style={styles.group}>
                  <View style={styles.between}>
                    <Text style={styles.fill}>
                      {tTasting("openedOn", { day: bottle.openedAt ? day(bottle.openedAt) : "" })}
                    </Text>
                    {mineFor(detail, bottle.id) === null ? (
                      <Button
                        needsConnection
                        kind="quiet"
                        label={tTasting("howWasIt")}
                        onPress={() => setRating(bottle)}
                      />
                    ) : null}
                  </View>
                  {here.map((tasting) => (
                    <TastingItem
                      context={context}
                      key={tasting.id}
                      onEdit={tasting.mine ? () => setRating(bottle) : undefined}
                      tasting={tasting}
                    />
                  ))}
                </View>
              );
            })}
            {facts.earlier.length > 0 ? (
              <View style={styles.group}>
                <Text tone="ink2" variant="small" weight="medium">
                  {tTasting("earlierNotes")}
                </Text>
                {facts.earlier.map((tasting) => (
                  <TastingItem context={context} key={tasting.id} tasting={tasting} />
                ))}
              </View>
            ) : null}
          </Section>
        ) : null}

        <LabelsSection
          accessToken={accessToken}
          context={context}
          detail={detail}
          onSaid={(message) => setSaid(success(message))}
        />

        {facts.history.length > 0 ? (
          <Section title={t("history")}>
            {facts.history.map((event) => {
              const what =
                event.kind === "added"
                  ? t("historyAdded", { count: event.count })
                  : t("historyOpened", { count: event.count });
              return (
                <View
                  accessibilityLabel={`${what}, ${day(event.day)}`}
                  accessible
                  key={`${event.kind}-${event.day}`}
                  style={styles.bottle}
                >
                  <Text style={styles.fill}>{what}</Text>
                  <Text tone="ink3" variant="small">
                    {day(event.day)}
                  </Text>
                </View>
              );
            })}
          </Section>
        ) : null}

        <RatingsSection
          context={context}
          vintageId={detail.vintageId}
          wineId={wine.id}
          year={detail.year}
        />
        <SourcesSection context={context} detail={detail} insight={insight.data} />
        <CompleteSection
          context={context}
          detail={detail}
          onMerge={startMerge}
          onSaid={(message) => setSaid(success(message))}
        />
      </Animated.ScrollView>
      <FloatingBar
        lit
        onBack={() => flyBack(scroll.atTop())}
        title={<WineTitle rise={scroll.rise} text={wine.name} />}
      >
        <RoundButton
          icon="square.and.arrow.up"
          label={tCellar("share", { wine: name })}
          onPress={() =>
            // one share sheet at a time; it opens over the page without leaving it, so it frees the button when it closes
            sharing.open(
              () =>
                void Share.share({ message: `${name} ${vintage}` })
                  .catch(() => undefined)
                  .finally(sharing.back),
            )
          }
        />
        <RoundButton
          needsConnection
          icon={shownFavorite ? "heart.fill" : "heart"}
          label={tFavorite("label", { wine: name })}
          on={shownFavorite}
          onPress={() => void toggleFavorite(!shownFavorite)}
          role="togglebutton"
          state={{ checked: shownFavorite, busy: favorite.state.status === "pending" }}
        />
      </FloatingBar>
      <WineBar onHeight={setBarHeight} savedAt={savedAt}>
        {many.selecting ? (
          many.bar
        ) : (
          <>
            <BarMain>
              {facts.count > 0 ? (
                <Button
                  needsConnection
                  disabled={puttingBack}
                  icon="wineglass"
                  label={t("open")}
                  onPress={showOpen}
                />
              ) : (
                <Button needsConnection icon="plus" label={t("addMore")} onPress={addMore} />
              )}
            </BarMain>
            {facts.count > 0 ? (
              <BarButton
                needsConnection
                disabled={puttingBack || many.movingBack}
                icon="arrow.up.and.down.and.arrow.left.and.right"
                label={t("move")}
                onPress={moveSome}
              />
            ) : null}
            {facts.rateTarget ? (
              <BarButton
                needsConnection
                icon="star"
                label={tTasting("howWasIt")}
                onPress={() => setRating(facts.rateTarget)}
              />
            ) : null}
            {wine.catalog ? null : (
              <BarButton
                needsConnection
                icon="pencil"
                label={t("edit")}
                onPress={() => setSheet("edit")}
              />
            )}
          </>
        )}
      </WineBar>
      <SavedBanner
        queue={saying.pills}
        clear={barHeight}
        onGone={() => pill && pillGone(pill)}
        said={pill}
      />

      {glance === "drink" ? (
        <DrinkSheet
          aging={profile?.aging ?? ""}
          drink={detail.drink}
          onClose={() => setGlance(null)}
          opened={detail.opened}
          title={`${name} ${vintage}`}
          year={detail.year}
        />
      ) : null}
      {glance === "worth" ? (
        <ValueSheet
          averageCents={facts.averageCents}
          onClose={() => setGlance(null)}
          onManage={() => {
            setGlance(null);
            // once the sheet has gone: to "Worth now" on the page, where the value is changed or looked up
            setTimeout(() => goTo("worth"), MANAGE_AFTER_MS);
          }}
          title={`${name} ${vintage}`}
          view={insight.data}
        />
      ) : null}
      {sheet === "open" ? (
        <OpenSheet
          detail={detail}
          onClose={closeOpen}
          onOpened={onOpened}
          onTaken={onTaken}
          out={takeOut}
          startOut={startOut}
          type={wine.type}
          undo={sheetUndo}
          write={openWrite}
          writes={writes}
        />
      ) : null}
      {many.sheet}
      {sheet === "edit" ? (
        <EditSheet
          context={context}
          detail={detail}
          onClose={() => setSheet(null)}
          onMove={mergeInto}
          onSaved={saved}
          writes={writes}
        />
      ) : null}
      {sheet === "purchase" ? (
        <PurchaseSheet
          currency={
            context.me.data?.households.find((h) => h.id === context.householdId)?.currency ?? "EUR"
          }
          detail={detail}
          onClose={() => setSheet(null)}
          onSaved={saved}
          writes={writes}
        />
      ) : null}
      {about ? (
        <ExtrasSheet
          bottleId={about.id}
          existing={extrasOf(about.id)}
          key={about.id}
          onClose={() => setAbout(null)}
          onSaved={saved}
          title={`${wine.name} ${vintage}`}
          writes={writes}
        />
      ) : null}
      {sheet === "vintage" ? (
        <VintageSheet
          context={context}
          detail={detail}
          onClose={() => setSheet(null)}
          onMoved={(to) => moveTo(to, { corrected: "1" })}
          onSaid={saved}
        />
      ) : null}
      {sheet === "merge" ? (
        <MergeSheet
          context={context}
          detail={detail}
          merging={merging}
          onClose={() => setSheet(null)}
          onGone={() => {
            setSheet(null);
            router.dismissTo("/cellar");
            void writes.refresh().catch(() => undefined);
          }}
          onMerged={(result) => moveTo(result.vintageId, { merged: String(result.moved) })}
        />
      ) : null}
      {rating ? (
        <TastingSheet
          bottleId={rating.id}
          existing={tastingFor}
          key={`${rating.id}-${tastingFor?.id ?? "new"}`}
          onClose={() => setRating(null)}
          onSaved={(message) => {
            setRating(null);
            setSaid(success(message));
          }}
          title={`${wine.name} ${vintage}`}
          type={wine.type}
          writes={writes}
        />
      ) : null}
    </View>
  );
}

/** Shows it on the page until the next one; the notice says it for VoiceOver (ui/states.tsx). */
/** When to drink it: the phase, the years left, the window as a bar with today on it, and what that means. */
function DrinkSection({
  detail,
  facts,
  headingRef,
}: {
  detail: VintageDetail;
  facts: WineFacts;
  headingRef?: Ref<ComponentRef<typeof NativeText>> | undefined;
}) {
  const styles = useStyles();
  const tDrink = useTranslations("drink");
  const { drink } = detail;
  const phase = drink.phase;
  return (
    <Section
      headingRef={headingRef}
      action={
        <View style={styles.basis}>
          <Text tone="bronze" variant="caption" weight="medium">
            {tDrink(`basis.${drink.source}`)}
          </Text>
        </View>
      }
      title={tDrink("title")}
    >
      <View style={styles.between}>
        {drink.uncertain ? (
          <Text tone="ink2" variant="small" weight="semibold">
            {tDrink("uncertain")}
          </Text>
        ) : (
          <PhasePill phase={phase} />
        )}
        {facts.yearsLeft !== null ? (
          <Text tone="ink2" variant="small">
            {tDrink("yearsLeft", { years: facts.yearsLeft })}
          </Text>
        ) : null}
      </View>
      {drink.uncertain ? null : (
        <DrinkChart drink={drink} opened={detail.opened} year={detail.year} />
      )}
      <Text tone="ink" variant="title" serif style={styles.italic}>
        {drink.uncertain
          ? tDrink("explainUncertain")
          : tDrink(`explain.${phase}`, {
              years: Math.max(1, Math.ceil(drink.yearsUntilOpen ?? 1)),
            })}
      </Text>
      <Text tone="ink2" variant="caption">
        {tDrink(drink.source === "ai" ? "estimateAi" : "estimate")}
      </Text>
    </Section>
  );
}

/** One person's verdict: who, the stars, the words, the note. Someone else's can be reported. */
function TastingItem({
  context,
  tasting,
  onEdit,
}: {
  context: CellarContext;
  tasting: TastingView;
  onEdit?: (() => void) | undefined;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const t = useTranslations("tasting");
  const number = useStarsNumber();
  const who = tasting.mine ? t("you") : (tasting.userName ?? t("someone"));
  const words = tasting.descriptors.map((d) => t(`descriptors.${d}`));
  return (
    <View style={styles.tasting}>
      <View
        accessibilityLabel={[
          who,
          tasting.score === null ? null : t("rated", { stars: number.score(tasting.score) }),
          formatDay(tasting.tastedAt, locale),
          words.join(", "),
          tasting.note,
        ]
          .filter(Boolean)
          .join(". ")}
        accessible
        style={styles.group}
      >
        <View style={styles.between}>
          <View style={styles.inline}>
            <Text variant="small" weight="medium">
              {who}
            </Text>
            {tasting.score !== null ? <Stars score={tasting.score} size={14} withNumber /> : null}
          </View>
          <Text tone="ink2" variant="caption">
            {formatDay(tasting.tastedAt, locale)}
          </Text>
        </View>
        {words.length > 0 ? (
          <Text tone="ink2" variant="small">
            {words.join(" · ")}
          </Text>
        ) : null}
        {tasting.note ? <Text>{tasting.note}</Text> : null}
      </View>
      {onEdit ? (
        <Button needsConnection kind="quiet" label={t("edit")} onPress={onEdit} />
      ) : (
        <ReportButton
          api={context.runtime.api}
          target={{
            kind: "tasting",
            id: tasting.id,
            written: Boolean(tasting.note?.trim()),
            authorId: tasting.mine ? context.userId : tasting.userId,
            householdId: context.householdId,
            refs: { vintage: tasting.vintageId, bottle: tasting.bottleId },
          }}
          userId={context.userId}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  place: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  centered: { flex: 1, justifyContent: "center", padding: spacing.gutter },
  content: { padding: spacing.gutter, gap: space.lg, paddingBottom: space.xxl },
  // the web's stage: 21rem tall, the full width of the screen, the bottle on its floor
  stage: {
    height: STAGE_HEIGHT,
    marginHorizontal: -spacing.gutter,
    marginTop: -space.lg,
    alignItems: "center",
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  bigYear: {
    position: "absolute",
    top: 32,
    left: 0,
    right: 0,
    textAlign: "center",
    fontSize: 136,
    lineHeight: 136,
    color: colors.ink,
    opacity: 0.06,
  },
  hero: { alignItems: "center", gap: space.sm },
  producer: { letterSpacing: 1.9 },
  vintage: { lineHeight: 34 },
  center: { textAlign: "center" },
  middle: { alignItems: "center" },
  reportRow: { alignItems: "center" },
  caps: { textTransform: "uppercase", letterSpacing: 1.2 },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: space.md,
    marginTop: space.xs,
  },
  inline: { flexDirection: "row", alignItems: "center", gap: space.xs + 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  glance: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: space.lg,
    paddingVertical: space.lg,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.hairline,
  },
  // large text: one figure a row, or a price would break in the middle
  cellWide: { flexBasis: "100%" },
  cell: { flexBasis: "50%", flexGrow: 1, gap: space.xxs, paddingHorizontal: space.xs },
  // a tile that goes somewhere: the web's TILE_BUTTON, a soft ground while pressed and room for a finger
  tile: { minHeight: MIN_TOUCH, justifyContent: "center", borderRadius: radii.control },
  tileDown: { backgroundColor: colors.raised },
  actions: { gap: space.sm },
  fill: { flex: 1 },
  noneLeft: { gap: space.sm },
  group: { gap: space.sm },
  groupHead: {
    flexDirection: "row",
    gap: space.md,
    paddingBottom: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  bottle: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  bottleFacts: { flex: 1, gap: space.xxs, paddingVertical: space.sm },
  // a row that opens its place: 44 points high for a finger
  toPlace: { minHeight: MIN_TOUCH, justifyContent: "center" },
  choosing: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  choosingHint: { flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: space.md,
  },
  basis: {
    paddingHorizontal: space.md,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  // the serif's own italic: iOS does not slant a loaded font by fontStyle
  italic: { fontFamily: fonts.displayItalic },
  tasting: {
    gap: space.xs,
    padding: space.lg,
    borderRadius: radii.tile,
    backgroundColor: colors.raised,
  },
}));
