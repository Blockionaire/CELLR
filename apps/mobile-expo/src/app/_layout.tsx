import "../i18n/intl-polyfills";
import { QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, type ReactNode } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { fetchMe } from "../api/cellar";
import { meKey } from "../api/keys";
import { dropOtherHouseholds, queryClient } from "../api/query-cache";
import { KeptQuestion } from "../features/add/kept-question";
import { friendsOn } from "../features/friends/switch";
import { useIntro } from "../features/intro/use-intro";
import { BringList } from "../features/onboarding/bring-list";
import { OpenPlaceLink } from "../features/places/open-place-link";
import { PinOfferSheet } from "../features/security/pin-offer-sheet";
import { I18nProvider } from "../i18n/provider";
import { getRuntime, type Runtime } from "../runtime";
import { Boot, useCover } from "../ui/boot";
import { SPLASH_AT_MOST } from "../ui/boot-model";
import { AppErrorBoundary } from "../ui/error-boundary";
import { FlightLayer } from "../ui/flight";
import { useAppFonts } from "../ui/fonts";
import { useStackHeader } from "../ui/header";
import { SheetPage } from "../ui/sheet-page";
import { navigationTheme, useTheme } from "../ui/theme";
import { useCopyState } from "../ui/use-connection";
import { useSession } from "../ui/use-session";

/** A screen that crashed shows the web's "something went wrong" with a way to try again (ui/error-boundary.tsx). */
export const ErrorBoundary = AppErrorBoundary;

// The system's splash screen stays until the fonts are in and the launch scene has drawn the same glass (ui/boot.tsx):
// the one goes over in the other, and the first screen is drawn in CELLR's type.
void SplashScreen.preventAutoHideAsync();

/**
 * THE ROOT: one stack whose screens are guarded by who is signed in (Expo Router's protected routes, see the
 * README, "Monorepo setup"):
 * - signed out: only the sign-in screen, which also shows the restoring state and a configuration problem; at the
 *   very first start the introduction stands before it, once (features/intro/use-intro.ts);
 * - signed in without a household yet: only onboarding;
 * - signed in with a household: the tabs (Home, Cellar, Scan, Places, Profile), and over them the scanner (a modal),
 *   adding by hand, a wine, where it lies, a place and moving a bottle, history, bringing the old Wijnkelder app's cellar over, the wishlist and a wine on it, what to drink with dinner, my ratings, the taste profile, Insights and the label-reading consent;
 *   and, only in builds with the friends area (config/env.ts, EXPO_PUBLIC_CELLR_FRIENDS), Friends and a friend's page.
 *   They are over the tabs because they are reached from Home, from Profile and from a wine, and keep the web's addresses.
 * Signing out takes every signed-in screen away with what is on it.
 *
 * Only WP0 and WP-SDK edit this file (docs/mobile/NATIVE-APP-PLAN.md §3). A package that needs a new stack screen
 * over the tabs asks for it here; screens inside a tab are the tab folder's own.
 */
export default function RootLayout() {
  const fontsReady = useAppFonts();
  const goLive = useCallback(() => void SplashScreen.hideAsync(), []);
  useEffect(() => {
    if (!fontsReady) return;
    const late = setTimeout(goLive, SPLASH_AT_MOST);
    return () => clearTimeout(late);
  }, [fontsReady, goLive]);
  if (!fontsReady) return null;

  const result = getRuntime();
  return (
    <QueryClientProvider client={queryClient}>
      <Signed runtime={result.ok ? result.runtime : null}>
        {(guards) => <Navigation {...guards} onDrawn={goLive} />}
      </Signed>
    </QueryClientProvider>
  );
}

interface Guards {
  signedIn: boolean;
  /** Nobody is signed in and this phone has not shown the introduction yet. */
  intro: boolean;
  /** Signed in and `GET /me` says there is no active household. */
  needsHousehold: boolean;
  /** Signed in and `GET /me` said which household is active: not so while it has only failed. */
  inHousehold: boolean;
  /**
   * Not known yet who is signed in, or signed in and the first `GET /me` has not answered yet, nor the saved copy been
   * read that stands in for it without a connection.
   */
  opening: boolean;
}

/** Who is signed in, and whether they have a household: the guards. Also the language provider, per person. */
function Signed({
  runtime,
  children,
}: {
  runtime: Runtime | null;
  children: (guards: Guards) => ReactNode;
}) {
  const session = runtime?.session ?? null;
  const { status, userId } = useSession(session);

  useEffect(() => {
    void session?.restore();
  }, [session]);

  const api = runtime?.api ?? null;
  const signedIn = status === "signedIn" && userId !== null && api !== null;
  const me = useQuery({
    queryKey: meKey(userId ?? ""),
    queryFn: ({ signal }) => (api ? fetchMe(api, signal) : Promise.reject(new Error("no runtime"))),
    enabled: signedIn,
  });
  const householdId = signedIn ? (me.data?.activeHouseholdId ?? null) : null;

  // The active household can change (here or on the web). What was cached for the previous one goes before the new
  // one is shown (contract §3.7), for every kind of answer (api/keys.ts).
  const client = useQueryClient();
  useEffect(() => {
    if (userId && householdId) dropOtherHouseholds(client, userId, householdId);
  }, [client, userId, householdId]);

  // The saved copy of the cellar is being read from the phone (offline/saved-copy.ts): the launch scene stays for it.
  const looking = useCopyState() === "looking";
  const intro = useIntro(runtime ? status : null);
  const guards: Guards = {
    signedIn,
    intro,
    // Only a definite answer leads to onboarding: when `GET /me` failed (offline), the tabs show the error instead.
    needsHousehold: signedIn && me.data !== undefined && me.data.activeHouseholdId === null,
    inHousehold: householdId !== null,
    opening:
      (runtime !== null && status === "restoring") ||
      (signedIn && (me.isPending || (looking && me.data === undefined))),
  };
  return <I18nProvider userId={signedIn ? userId : null}>{children(guards)}</I18nProvider>;
}

function Navigation({
  signedIn,
  intro,
  needsHousehold,
  inHousehold,
  opening,
  onDrawn,
}: Guards & { onDrawn: () => void }) {
  const theme = useTheme();
  const { colors } = theme;
  const t = useTranslations("mobile");
  const web = useTranslations();
  const overTabs = useStackHeader();
  const { covered, uncover } = useCover(opening);
  // Which of the three first screens is right can change at the very moment the cover starts to dissolve (the session
  // turned out to have ended; a new account has no household yet). That change is a cut: moving, the wrong one would
  // show through.
  const first = { animation: covered ? "none" : "default" } as const;
  return (
    <ThemeProvider value={navigationTheme(theme)}>
      <StatusBar style={theme.scheme === "dark" ? "light" : "dark"} />
      <View style={{ flex: 1, backgroundColor: colors.canvas }}>
        <Stack
          // a page opened over the scanner stands in a sheet: iOS gives it no back button (ui/sheet-page.tsx)
          screenLayout={({ route, options, children }) => (
            <SheetPage options={options} routeKey={route.key}>
              {children}
            </SheetPage>
          )}
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas } }}
        >
          <Stack.Protected guard={signedIn && !needsHousehold}>
            <Stack.Screen name="(tabs)" options={first} />
            <Stack.Screen name="scan" options={{ presentation: "modal" }} />
            <Stack.Screen name="scan-batch" options={{ presentation: "modal" }} />
            <Stack.Screen name="add" options={{ ...overTabs, title: t("add.title") }} />
            <Stack.Screen
              name="wine/[vintageId]"
              // no bar over the wine: round buttons float over its stage (ui/floating.tsx), from the first frame
              options={{ ...overTabs, title: "", headerShown: false }}
            />
            <Stack.Screen
              name="where/[vintageId]"
              options={{ ...overTabs, title: web("vintage.whereTitle") }}
            />
            {/* Not in the Places tab: opened from a page over the tabs, a tab's screen comes with tabs of its own, and
                "back" ends on their Home (navigation.test.ts). Their addresses are the tab's. */}
            <Stack.Screen name="places/[id]" options={{ ...overTabs, title: "" }} />
            <Stack.Screen
              name="places/new"
              options={{ ...overTabs, title: t("places.new.title") }}
            />
            <Stack.Screen
              name="places/edit"
              options={{ ...overTabs, title: web("racks.manageTitle") }}
            />
            <Stack.Screen
              name="places/zones"
              options={{ ...overTabs, title: web("placement.zonesTitle") }}
            />
            <Stack.Screen
              name="places/move"
              options={{ ...overTabs, title: t("places.move.title") }}
            />
            <Stack.Screen name="history" options={{ ...overTabs, title: t("cellar.history") }} />
            <Stack.Screen name="import" options={{ ...overTabs, title: web("import.title") }} />
            <Stack.Screen
              name="wishlist/index"
              options={{ ...overTabs, title: web("wishlist.title") }}
            />
            {/* the wine's name is on the page, as a wine's own */}
            <Stack.Screen
              name="wishlist/[id]"
              options={{ ...overTabs, title: "", headerShown: false }}
            />
            <Stack.Screen
              name="wishlist/add"
              options={{ ...overTabs, title: web("wishlist.addTitle") }}
            />
            <Stack.Screen name="dinner/index" options={{ ...overTabs, title: t("dinner.title") }} />
            {/* the dish is the page's own title */}
            <Stack.Screen name="dinner/[dish]" options={{ ...overTabs, title: "" }} />
            <Stack.Screen name="ratings" options={{ ...overTabs, title: web("ratings.title") }} />
            <Stack.Screen
              name="taste-profile"
              options={{ ...overTabs, title: t("cellar.tiles.taste") }}
            />
            <Stack.Screen
              name="insights"
              options={{ ...overTabs, title: web("insightsPage.title") }}
            />
            <Stack.Screen
              name="consent"
              options={{ ...overTabs, presentation: "modal", title: t("consent.title") }}
            />
            <Stack.Protected guard={friendsOn()}>
              <Stack.Screen
                name="friends/index"
                options={{ ...overTabs, title: web("friends.title") }}
              />
              <Stack.Screen name="friends/[userId]" options={{ ...overTabs, title: "" }} />
            </Stack.Protected>
          </Stack.Protected>
          <Stack.Protected guard={signedIn && needsHousehold}>
            <Stack.Screen name="onboarding" options={first} />
          </Stack.Protected>
          <Stack.Protected guard={intro}>
            <Stack.Screen name="intro" options={{ animation: covered ? "none" : "fade" }} />
          </Stack.Protected>
          <Stack.Protected guard={!signedIn && !intro}>
            <Stack.Screen name="sign-in" options={first} />
          </Stack.Protected>
        </Stack>
        <Boot
          covered={covered}
          label={t("shell.opening")}
          onDrawn={onDrawn}
          onGone={uncover}
          waiting={opening}
        />
        {/* a picture flying from a card to its page and back, over every page (ui/flight.tsx); nothing flies under
            the launch scene, which is gone before a card can be tapped */}
        <FlightLayer />
        {/* after the launch scene, never over it: by then the sign-in's keyboard has gone too, which would put it off */}
        {/* the place a link led to while it could not be opened yet; first, so that nothing asks over the tabs before it */}
        {inHousehold && !covered ? <OpenPlaceLink /> : null}
        {inHousehold && !covered ? <KeptQuestion /> : null}
        {inHousehold && !covered ? <PinOfferSheet /> : null}
        {/* the import, for someone who said in onboarding that there is a list to bring over; the PIN's offer waits for it */}
        {inHousehold && !covered ? <BringList /> : null}
      </View>
    </ThemeProvider>
  );
}
