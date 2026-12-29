# CELLR for iPhone (Expo)

The native CELLR app for iPhone, built with Expo (React Native) on the `/api/v1` API and the native auth contract
([`docs/mobile/NATIVE-AUTH-CONTRACT.md`](../../docs/mobile/NATIVE-AUTH-CONTRACT.md)). It began as the Expo candidate of
the client comparison ([`docs/mobile/CLIENT-COMPARISON-PROTOCOL.md`](../../docs/mobile/CLIENT-COMPARISON-PROTOCOL.md)),
and the proof's scan, save and place flow is still in it, unchanged in what it does. The app is built in work packages
(`docs/mobile/NATIVE-APP-PLAN.md`); this is the shell of WP0: navigation, guards, design tokens, translations and the
production environment. The areas are built from here on, each package in its own files ("The shell", below).

**Status:** unit-tested, and its iOS JavaScript bundle builds. The proof covered the whole Phase 0 demonstration
([`docs/ultra-sprint/PHASE-0.md`](../../docs/ultra-sprint/PHASE-0.md), step 2) and passed it on a physical iPhone in
Expo Go against staging on 2026-12-21 ("Device test", below). The shell around it has not run on a device yet. Nothing
here was built with EAS, and no Expo project, account or credential belongs to it.

## The shell

Routes are files in `src/app` (Expo Router). The root layout (`src/app/_layout.tsx`) loads the fonts, restores the
session, reads `GET /api/v1/me` and chooses one of three guarded groups (`Stack.Protected`):

| Guard                                   | Shows                                                                                                                                                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signed out                              | `sign-in`                                                                                                                                                                                                                                                        |
| Signed in, no household yet             | `onboarding` (WP7: the 18+ confirmation, a name, a list to bring over and a household; "Home and onboarding" below)                                                                                                                                              |
| Signed in, with a household             | The tabs, and above them `scan`, `scan-batch` and `consent` (modal), `add`, `wine/[vintageId]`, `history`, `wishlist`, `wishlist/add`, `ratings`, `taste-profile`, `insights`, `dinner` and `dinner/[dish]`                                                      |
| Session being restored, `me` being read | The launch scene (`src/ui/boot.tsx`: the splash screen's glass, filling with wine), over the page that is built underneath, so nobody waits for it; a guard that flips as it dissolves (session ended, no household yet) is a cut, never a slide showing through |

Builds with the friends area ("Friends", below) also have `friends/**` above the tabs.

The tabs (`src/app/(tabs)/_layout.tsx`): Home, Cellar, Scan, Places, Profile. Scan is not a screen of its own: tapping
it opens the `scan` modal. The offline line stands in the tab bar, under the tabs (`src/ui/tab-bar.tsx`). The
tabs' pages run on under the bar's glass: a page made of `Screen` leaves the room at its end by itself, one with a
list of its own asks `useTabBarSpace` (`src/ui/tab-bar-space.ts`) or stands in `AboveTabBar`. On dark,
`usePageLight` (`src/ui/page-light.tsx`) is the web's light at the top of the page: `Screen` has it, another page adds
it to the style that carries its colour.

**Waiting** has one picture: CELLR's glass filling with wine (`src/ui/filling-glass.tsx`), at launch and wherever a whole
page waits: `<Loading />` without a `shape`. It is drunk and poured again for as long as the wait lasts, so it never looks
like progress we would have measured; nobody waits for it to finish, and a page that comes within 0.3 seconds never shows
it, and nothing is poured before the glass itself is on the screen. It stands where the launch left it, whatever comes or
goes above the page, so one wait goes on into the next. Under Reduce Motion it is a still, full glass;
VoiceOver hears that the page is loading. A part of a page, and a wine's page (its picture flies in from the card and
lands there), keep the soft blocks of what is coming (`src/ui/skeleton.tsx`): give `Loading` the `shape`, or wrap the
route in `LoadingAs`. `shape="working"` is a spinner with words, for something being done.

Who builds what (`docs/mobile/NATIVE-APP-PLAN.md` §3), each in its own files, so packages can run in parallel without
touching one another's:

| Package | Routes                                                | Own files                                                                                             | Copy (`src/i18n/messages/mobile/`) |
| ------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------- |
| WP1     | `sign-in`, `(tabs)/profile/security`                  | `src/auth/**`, `src/features/security/**`                                                             | `security.*`                       |
| WP3     | `consent`                                             | `src/features/consent/**`                                                                             | `consent.*`                        |
| WP4     | `(tabs)/cellar/**`, `wine/**`, `history`              | `src/features/cellar/**`, `src/api/{cellar,wines,tastings}.ts`                                        | `cellar.*`                         |
| WP5     | `scan`, `add`                                         | `src/scan/**`, `src/features/add/**`, `src/api/{scan,bottles,catalog}.ts`                             | `add.*`                            |
| WP6     | `(tabs)/places/index`, `places/**`                    | `src/features/places/**` (`PlacePicker` is there), `src/api/places.ts`                                | `places.*`                         |
| WP7     | `(tabs)/index`, `onboarding/**`                       | `src/features/{home,onboarding}/**`, `src/api/home.ts`                                                | `home.*`, `onboarding.*`           |
| WP8     | `(tabs)/profile/**` (not `security`)                  | `src/features/account/**` (`useSignOut` is there), `src/api/{me,households,feedback}.ts`              | `profile.*`                        |
| My wine | `wishlist/**`, `ratings`, `taste-profile`, `insights` | `src/features/{mine,wishlist,ratings,taste,insights}/**`, `src/api/{wishlist,journal,taste,stats}.ts` | `mine.*`                           |
| Dinner  | `dinner/**`                                           | `src/features/dinner/**`; the rules are `packages/domain/src/dinner/`                                 | `dinner.*`                         |
| Friends | `friends/**`                                          | `src/features/friends/**`, `src/api/friends.ts`                                                       | `friends.*`                        |

Shared, and changed only on purpose: `src/app/_layout.tsx`, `src/app/(tabs)/_layout.tsx`, `src/ui/`, `src/api/keys.ts`,
`src/i18n/` (except a package's own copy files) and `src/config/`. `app.config.ts` is WP9's once WP0 is merged.

The interfaces a package plugs into:

- **Data.** `src/api/keys.ts` names every query key: `[kind, userId, householdId, …]`. A new kind is added there,
  never written inline, so that `dropOtherHouseholds` and `refreshAfterChange` (`src/api/query-cache.ts`) know it.
  The query cache is in memory only and is already one of the session's cleaners. The cellar's list, places and opened
  wines are also kept in an encrypted file for a start without internet (`src/offline/`,
  [SAVED-CELLAR.md](../../docs/mobile/SAVED-CELLAR.md)); it has its own cleaner. So has the store for a batch scan
  (`src/scan/batch-keep.ts`: [KEPT-BATCH.md](../../docs/mobile/KEPT-BATCH.md)), and the one scan that is not saved, in a
  second one (`src/scan/kept-scan.ts`). A package that keeps anything else
  (a file, a stored value, an image cache) registers it as a session cleaner (`src/auth/session.ts`), so sign-out
  wipes it.
- **Without a connection nothing can be changed.** A button, row or bar button that changes something, or opens a page
  only for that, gets `needsConnection`: it is then off and says "Needs a connection". Anything else asks `useOffline()`.
  `src/offline/needs-connection.test.ts` fails for a new button that is neither marked nor listed as only looking. The
  API client sends nothing but reads then, whatever a screen does.
- **Copy.** `useTranslations` from `use-intl`, typed against the English catalogue. The web's messages are copied, by
  namespace (`src/i18n/web-namespaces.json`), into `src/i18n/messages/web.{en,nl}.json` with
  `pnpm mobile:messages`; never edit those two by hand. Copy of the app's own goes in
  `src/i18n/messages/mobile/<area>.{en,nl}.json`, in English and Dutch. `src/i18n/catalog.test.ts` checks that both
  languages have the same keys, that every message parses, and that the copy of the web's messages is current.
  `useLocaleChoice()` (`src/i18n/provider.tsx`) is the language switch for WP8.
- **Look.** `src/ui/tokens.ts` holds the web's design tokens: Maison (light) and Noir (dark), radii, spacing, type
  scale, durations and fonts (Geist, Instrument Serif). `src/ui/tokens.test.ts` compares them with the web's CSS,
  so a change on one side fails until the other follows. `useTheme()` and `makeStyles()` (`src/ui/theme.ts`) follow
  the phone's light or dark mode.
- **Components** (`src/ui/`): `Screen` (safe areas; its fields stay above the keyboard), `Text` and `Eyebrow`
  (Dynamic Type, capped for the serif steps), `Button` (at least 44 points, a busy state, VoiceOver labels), `Card`,
  `ListRow`, `Icon` (SF Symbols), `Loading`, `ComingSoon`, `OfflineBanner`, and `useStackHeader()`/`useLargeTitle()`
  for headers. `useReducedMotion()` and `useDurations()` (`src/ui/motion.ts`) give no animation when the phone asks
  for reduced motion. One set of form and state parts serves every area; an area words them, it does not draw its own:

| Part                                              | File                 | What it keeps                                                                                                                    |
| ------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `Field`                                           | `ui/field.tsx`       | The label above (never a placeholder alone), hint under it until an error takes its place; hint and error are its VoiceOver hint |
| `Choice`, `ChoiceGroup`, `Segmented`, `TickBox`   | `ui/choice.tsx`      | Radios and a checkbox with their state, a check or a fill besides colour; `ChoiceGroup columns={2}` for short options            |
| `Chip`, `ChipGroup`                               | `ui/chip.tsx`        | A toggle, a radio or a removable filter, at least 44 points                                                                      |
| `Stepper`                                         | `ui/stepper.tsx`     | One adjustable value for VoiceOver, 44-point buttons                                                                             |
| `Section`                                         | `ui/section.tsx`     | One title step (the serif `title`), a heading for the rotor; `plain`, `card` or iOS's `group`                                    |
| `LoadFailed`, `StaleNote`, `Notice`, `useOffline` | `ui/states.tsx`      | "You're offline" when the server was not reached, else the area's title and message; silent for a session that ended             |
| `EmptyState`                                      | `ui/empty-state.tsx` | The web's invitation: three bottles that rise (still under Reduce Motion), a title, a line, one next step                        |
| `Sheet`                                           | `ui/sheet.tsx`       | iOS's page sheet with a close button and one pinned main button; moves up for the keyboard                                       |
| `BottleGlyph`, `BottleTile`, `tintOf`             | `ui/bottle.tsx`      | The web's bottle drawn with views (no SVG): the wine's glass, a brass capsule, the web's label paper, on the kind's tile         |

`accessibilityLiveRegion` is Android-only in React Native, so every error and notice these parts show is announced to
VoiceOver through `useAnnounce` (`ui/announce.ts`). `Text` does the same for its words when it is given
`accessibilityLiveRegion`, and `Announce` (`ui/announce-view.tsx`) sits beside a view that should be heard.

The screens follow from those parts: every empty list is an `EmptyState` with one next step (Home, Cellar, a search
with no match, History, Places); a wine without a photo shows CELLR's bottle in its colour on its kind's tile, with the
year on the label on its page; every failed read is a `LoadFailed` and every refresh over old data a `StaleNote`;
section titles are one step (`Section`); and a step that cannot be undone asks through iOS's alert, or by typing a
name for a household or the account.

- **Errors.** The root `ErrorBoundary` shows the web's error page copy with "try again".

The cellar, a wine's page and History (WP4), adding a bottle (WP5: the scanner, the review after a scan and add by
hand), Places (WP6), Home and onboarding (WP7), Profile (WP8) and the wishlist, ratings, taste profile and Insights
are built, each described below, in English and Dutch. The other areas show what is coming, in English and Dutch.

## What it does

| Step                        | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Where                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in                     | The e-mail code, straight against Supabase Auth with the publishable key: `signInWithOtp`, then `verifyOtp`. Never through `/api/v1/auth/otp/*`, which answer with cookies. **Send a new code** asks for another one after the web's 30 seconds (`src/auth/resend.ts`); Supabase Auth's own limits decide, and what is said is the same for every address.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `src/auth/supabase-gateway.ts`, `src/app/sign-in.tsx`                                                                                          |
| Keep the session            | Access token, refresh token, expiry and user id in the iOS Keychain (`expo-secure-store`, readable only while the phone is unlocked, never copied to another device). Bound to the environment it was issued for. Never AsyncStorage, a file or a log. Every Keychain access of the session manager (the fresh-install wipe included) goes through one queue, one at a time, and a session is handed out only if it is still current after its write. Sign-ins run one at a time. Every wipe first takes the install marker away (a sign-out already when it starts, before it asks the server), so a launch that comes before its delete has run (the app was killed) deletes every item before reading one; the marker comes back once the Keychain holds nothing old, and is written and checked before a sign-in writes. A sign-in is cancelled by a wipe asked after it. An item the Keychain will not delete is overwritten with a tombstone that is never loaded; when that fails too, or a cleaner failed, also after a session that ended by itself, the signed-out screen says so and offers to try again, and nobody can sign in until it has been done. When a launch's fresh-install delete fails, nothing is read, the screen says so, and a sign-in waits until that delete has been done. A sign-in waits at most 15 seconds for all of this, then fails and can be tried again. "Try again", a sign-out, a sign-in and the session ending by itself share one retry, which never clears anything once a new session is in. | `src/device/secure-storage.ts`, `src/auth/token-store.ts`                                                                                      |
| First launch                | Keychain items can survive deleting an app. A marker file in the app's own sandbox does not, so when it is missing every Keychain item of the app is deleted before any is read.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `src/auth/install-marker.ts`                                                                                                                   |
| Renew                       | One renewal at a time, however many callers ask (refresh tokens are single-use). Before a call when fewer than 60 seconds are left, and once more after a 401. The new pair is written to the Keychain before it is used. A refused renewal ends the session.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `src/auth/session.ts`                                                                                                                          |
| Call the API                | `Authorization: Bearer` on every `/api/v1` call, `credentials: "omit"`, no cookies. On a 401: renew once, retry once. A request belongs to the session it started in: an answer (its body included, which is read within the same deadline) that arrives after the session changed hands on this device is not retried or used. A success whose body cannot be read is a retryable network failure.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `src/api/client.ts`                                                                                                                            |
| Show the cellar             | `GET /api/v1/me`, then `GET /api/v1/cellar`, as the web's cellar shows it: search (accent-blind, by producer, name, vintage, region, appellation, country in the person's language, grapes under any of their names, place and the household's own notes), the web's filters and sorts (the domain's `applyFilters` and `sortItems`), the types, the stages of ripeness and the favourites as chips on the list, each counting what a tap would show, a line with the value of what is shown and what that leaves out (`shown.ts`), active filters as chips, pull to refresh, and loading, error, empty and offline states. The page moves as the web's: the way into Insights at the top, a search bar that sticks and frosts, a row that is swiped to the right to favourite it, wines that rise in and, up to 60 of them, glide to their new places. Several hundred wines stay quick: the search text is normalised once per answer and a larger cellar's list is virtualised.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `src/features/cellar/{list.ts,grid.ts,shown.ts,shown-line.tsx,cellar-screen.tsx,search-bar.tsx,glide.tsx,swipe-favorite.tsx,filter-sheet.tsx}` |
| A wine's page               | `GET /api/v1/cellar/:vintageId` and what is stored of its profile and value from `GET /api/v1/cellar/:vintageId/insight` (reading is never an AI call; asking for one is a tap, see "Asking the AI" below): the picture (by header, cached by its id), the facts, the drinking window and maturity, the bottles by place and spot, prices and worth where the web shows them, tastings and the wine's own history.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `src/features/cellar/{detail.ts,wine-screen.tsx}`                                                                                              |
| Open, rate, star, edit      | Open a bottle (`PATCH /bottles/:id { action: "open" }`, with Undo: `restore` to the spot it came from) or take one out without opening it (`{ action: "remove", reason }`, see below), a tasting note and stars (`PUT`/`DELETE /bottles/:id/tasting`; since register 1.70.1 the Undo of an open takes back only the rating that open saved, with `DELETE /bottles/:id/tasting?id=…&updatedAt=…` and the tasting's `updatedAt`, so one changed since stays), one more bottle "the same again" by the count (`POST /bottles` with `formatMl`, copied from the `formatMl` each bottle of `GET /cellar/:id` now carries), the favourite (`PUT /wines/:id/favorite`) and the wine's own fields (`PATCH /wines/:id`), each checked with the domain's schema first and followed by `refreshAfterChange`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `src/features/cellar/{actions.ts,write.ts,*-sheet.tsx}`                                                                                        |
| Purchase, gift, occasion    | What was paid, when and where, for every bottle of the wine in the cellar (`PATCH /cellar/:id/purchase`), and per bottle bought or a gift and what it is kept for (`GET /cellar/:id/extras`, `PUT /bottles/:id/extras`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `src/features/cellar/{purchase-sheet,extras-sheet}.tsx`, `src/api/extras.ts`                                                                   |
| One bottle's vintage        | Its year, or non-vintage, corrected; the others keep theirs (`PATCH /bottles/:id`, `setYear`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `src/features/cellar/vintage-sheet.tsx`                                                                                                        |
| The wine's own label photos | Front and back: shown, added, replaced and taken off. Two steps, as the web: the photo is kept for the household (`POST /images`), then put on the wine (`PUT /cellar/:id/photo`); off again is `DELETE`. No label is read and no AI is asked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `src/features/cellar/{photo.ts,label-photos.tsx}`, `src/features/photo/`, `src/api/photos.ts`                                                  |
| Profile photo               | Taken with the camera or chosen from the library, placed in its circle by hand, cut to that square and sent as one small JPEG (`PUT /me/avatar`); replaced the same way, taken off with `DELETE`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `src/features/account/{avatar-photo.ts,avatar-editor.tsx}`, `src/features/photo/`, `src/device/camera.ts`                                      |
| Merge, sources, ratings     | A wine the household made itself, merged into another of its wines (`GET /wines`, `POST /wines/:id/merge`), after saying which of its facts and published reviews that choice loses (`GET /wines/:id/merge?into=`); where the page's facts come from (`GET /wines/:id/sources`) and the ratings in numbers (`GET /wines/:id/ratings`), each only while the server shows it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `src/features/cellar/{merge.ts,merge-sheet,sources-section,ratings-section}.tsx`                                                               |
| Download my data            | `GET /export`, the web's file by the web's name, through the iOS share sheet; the file is deleted when the sheet closes, and at the next wipe or launch when that failed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `src/features/account/export.ts`, `src/device/export-file.ts`                                                                                  |
| History                     | `GET /api/v1/cellar/history`, by month; every bottle on it, opened, given away or removed, can be put back (`restore`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `src/features/cellar/history-screen.tsx`                                                                                                       |
| Country names               | Hermes has no `Intl.DisplayNames`, so every country showed as its code. `src/i18n/display-names.ts` installs a region-only `Intl.DisplayNames` in English and Dutch from a generated table of ICU's names (`scripts/region-names.mjs`, about 12 KB of source, no package), only where the engine has none.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `src/i18n/{display-names.ts,region-names.generated.ts}`                                                                                        |
| Scan                        | The app's own viewfinder (`expo-camera`; iOS's own camera when it does not start), or one photo picked from the library (`expo-image-picker`). Made into the web's two JPEGs (1600 and 480 px, `expo-image-manipulator`) and sent as multipart to `POST /api/v1/scans`, the web scanner's route. Shows what the label says, editable, with where each part comes from (WP5, below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `src/device/camera.ts`, `src/api/scan.ts`, `src/features/add/`                                                                                 |
| Save once                   | `POST /api/v1/bottles` for the bottles of a scan (how many, their price, date and place, as add by hand has them), with an `idempotencyKey` made once per add and sent unchanged with every retry. A wine the household lacks is created first (`POST /api/v1/wines`, which answers the existing one when it is there).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `src/scan/flow.ts`, `src/api/bottles.ts`                                                                                                       |
| Place it                    | `GET /api/v1/racks`, then `PATCH /api/v1/bottles/:id { action: "move" }` to the free spot tapped. The plain placement every household has, not the Smart Cellar route.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `src/api/bottles.ts`, `src/features/add/`                                                                                                      |
| Drop an answer              | Development builds only: a switch that lets the next write reach the server and then throws its answer away, as a dropped connection does (protocol T6).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `src/api/faults.ts`                                                                                                                            |
| Sign in with the PIN        | For someone who set a PIN before: `POST /api/v1/auth/pin` with `x-cellr-client: native` and no cookie or bearer, so the server answers the session in the body (contract §3.1.1). It is adopted exactly like a code session: Keychain first. Every step is one attempt: an answer that another address, a newer step, the screen going away or a change of session overtook is never adopted (`src/auth/sign-in-attempts.ts`); the answer's body is read within the request's deadline. The PIN is typed on the app's own keypad (no text field, so iOS has nothing to save or fill in), sent once and kept nowhere; it is cleared when the screen loses focus, when the app leaves the foreground and when it is sent, and the screen is covered in the app switcher. Set, change and switch off in Profile › Sign-in and security (`/api/v1/me/pin` with the bearer token); setting or changing asks for an e-mailed code first when the server wants one (contract §3.1.2): one code per change, so after a change whose answer was lost the screen says at once that the change may not have been saved and a new code is needed, and reads the status again before it takes another PIN.                                                                                                                                                                                                                                                                                                                                               | `src/auth/pin-sign-in.ts`, `src/features/security/`                                                                                            |
| Sign out                    | `POST /api/v1/auth/sign-out` with the bearer token. On a 401 (the server could not verify the token and ended nothing) it renews once and asks once more. Then it **always** wipes: the Keychain item, the tokens in memory and every cached API answer. Unless that session already ended meanwhile (and was wiped then): a late sign-out never wipes the next person's session. If that earlier wipe could not reach the Keychain, sign-out tries the delete again and says so on the screen when it still cannot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `src/auth/sign-out.ts`, `src/wipe.ts`                                                                                                          |
| Leave nothing behind        | On every sign-out, on a session that ends by itself and before another account is taken on: the scan in progress (with its pending add), every photo file the camera wrote, expo-image's caches and the in-memory cache of API answers, whose keys start with the person and the household.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `src/wipe.ts`, `src/scan/photo-files.ts`, `src/device/image-cache.ts`                                                                          |
| Configuration problem       | A build without valid configuration shows which variables are wrong, by name, and does nothing else. A value that looks like a secret or service-role key is refused.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `src/config/env.ts`                                                                                                                            |

Out of scope, on purpose: moving a bottle in 3D (the Cellar screen's 3D view, `src/features/places/rack3d/`, is for
looking at a place, taking a bottle out and filling an empty spot, below), the back label during a scan, reading text on
the phone and push notifications.

- **An empty spot in 3D is a ghost bottle** (`rack3d/scene-model.ts` `ghosts`, `three-scene.ts`, `camera.ts` `tapAt`):
  every empty spot of the place shows the website's quick-add placeholder, a see-through Bordeaux outline lying where a
  bottle would, fainter the more of them there are, so the real bottles stay what the eye goes to. A tap on one opens the
  same sheet as an empty spot in the racks (fill-spot-sheet.tsx), with the same rules for a spot taken meanwhile, a lost
  answer and no connection; its ghost is lit in gold while the sheet is open, and a bottle put there fills in from that
  gold into itself once the sheet has gone (at once under Reduce Motion). Without a connection there are no ghosts.
  A tap that lands on a real bottle always takes the bottle out: a ghost is only looked for where no bottle is hit
  (ghosts.test.ts walks the screen at four angles). One instanced mesh and one material for all of them, plus one small
  mesh for the lit one: a 200-spot place costs one more draw call. A spot too small on the screen brings that part closer
  first, as for a bottle. VoiceOver keeps the racks and the place's page as the way in.

The boundaries are lint errors, not guidelines (`eslint.config.js`): only one file may import Supabase, only one the
Keychain, only one the camera modules, only one reads the build-time configuration; AsyncStorage, the domain's
server-only engines, anything from `apps/web` and `console` are refused.

### Scan, save and place: the choices

- **Camera: the app's own viewfinder (`expo-camera`), with iOS's own camera behind it.** The scanner films in the
  screen, like the web's; see "The viewfinder" below. When the live camera does not start or stops answering, the same
  shutter opens iOS's camera (`expo-image-picker`), as the app did before. The library goes through the picker too.
- **The photo:** at most 1600 px and a 480 px copy, both JPEG, as the web sends them. A phone photo as it comes is 12
  megapixels or more, may be HEIC, and the server takes JPEG only and at most 4 MB a request (`readForm`). The
  original is deleted at once; the copies are deleted when the scan ends, and on every wipe.
- **The multipart body is built as bytes** (`src/api/multipart.ts`): the files' contents are read (`expo-file-system`)
  and sent as one `Uint8Array` with its `Content-Type` and `Content-Length`. Not a `FormData`: Expo SDK 58 installs
  `expo/fetch` as the global `fetch`, and its FormData conversion refuses React Native's `{ uri, name, type }` parts
  ("Unsupported FormDataPart implementation"); and the server refuses a body that does not declare its length
  (`readForm`). `src/api/multipart.test.ts` runs the installed `expo/fetch` body code on what we send (passed through
  unchanged, no header of its own) and on a `{ uri }` part (refused), and parses our body with the platform's own
  multipart parser, as the server does. A photo over the server's 4 MB is refused before anything is sent. That the
  native side sends the declared length as it is remains to be seen in the device run.
- **Leaving keeps an uncertain save.** While a save may have gone through (it is running, or an attempt failed), the
  way out is labelled "Leave (saving continues)" or "Leave (the scan is kept)", not "Cancel": it keeps the scan and its key,
  and a running request goes on: coming back shows it, "Try saving again" can only answer the first add, and a new scan
  is refused until it is finished or discarded. "Discard this scan" drops the key only after a confirmation that says
  the bottle may already be saved. A step whose scan was discarded (or wiped) meanwhile sends nothing more: no
  `POST /bottles` after a `POST /wines`. A wine filled in by hand under a photo that was not read is kept the same way
  (`filledIn`, scan/flow.ts), in memory only, as without a connection it cannot be saved yet; "Try another photo" ends it.
- **What was saved** is shown from the server's answer: after a replay that asked for something else
  (`replayedDifferent`), the first add's wine and year, not the last choice.
- **A success that cannot be read** (a body cut off on the way) is a retryable network failure, not a success: the
  write may have happened, and the retry carries the same key.
- **A scan read once per session, and once per answer.** The session generation is taken before the photo's files are
  read and the upload belongs to it: a photo read for A is never sent after the session changed hands, and a scan left
  or wiped while its files were being read, or while its request waited for a renewed token (also before the retry
  after a 401), sends nothing; the same holds for a save's `POST /wines` and `POST /bottles`. After a reading failed in a way that may have reached the
  server (no answer, a server error), the photo is not read again by a plain "Try again": the server may have kept
  the photo and spent a reading already, so reading it again only follows a confirmation that it can count twice.
  The phone cannot tell "never sent" from "answer lost", so an offline failure asks too. The server's way to get a
  lost answer back without a second reading is a scan session (`sessionItem`, `GET /scan-sessions/:id/items`), but
  a session counts as a Scanner 2.0 batch; using it for a single scan is a product decision, left open (register risk
  R-NAT-6).
- **Cancel while the photo is being taken or prepared** (before there is a scan to cancel) ends that preparation: its
  photo is deleted when it comes, and nothing is sent. The same holds for the iOS swipe that dismisses the scanner
  modal: the scanner leaves the scan whenever its screen goes away (`leaveWhenGone`), not only from its button.
- **Photo files on a failure:** when making a copy fails, the camera deletes what it made; a camera error is shown, and
  leaves no draft; copies made while a wipe ran are deleted and handed to nobody.
- **Saved once.** The key is made with the draft, not with the attempt: every "Try saving again" sends the same one,
  also after another wine was picked (the server then answers what was added the first time, `replayedDifferent`).
  Nothing is retried behind the person's back. The key is kept on the phone with the scan (`scan/kept-scan.ts`), so an add that was interrupted by closing
  the app goes on after the restart: the server is asked by its key first. The key of an add by hand lives in memory only
  (register risk R-NAT-5).
- **Closing the app does not lose a scan**: the next start offers it, "You were adding a bottle"
  ([KEPT-BATCH.md](../../docs/mobile/KEPT-BATCH.md), "One scan"). No photo is read again without a confirmation.
- **Placement** is the plain `PATCH /api/v1/bottles/:id { action: "move" }`, not the Smart Cellar route
  `/smart-cellar/bottles/:id/move`: that one answers 404 unless the placement feature is switched on and 403 in
  production. Moving a bottle to where it already is answers it as it is, so tapping the spot again after a lost
  answer is harmless. A spot taken meanwhile (409) is certain: the places are reloaded and the person picks another;
  "tap the same spot again" is said only after an uncertain network answer. The bottle is added without a place and
  placed in a second step, so that the two steps can be shown and retried apart. A save or placement that
  succeeds refreshes the cellar's and the places' answers directly (`refreshAfterChange` in `src/api/query-cache.ts`,
  called from the flow's `changed`), within the session that made it: also one that finishes after the scanner was
  left. A request already in flight is cancelled first, for both at once before either is fetched again: TanStack
  Query 5.104 would otherwise hand out that older answer as the refetch when nothing was cached yet.
- **No server change** was needed: every route used is an `authed` route that takes the bearer token.

### Places (WP6)

The Places tab (`src/app/(tabs)/places/`, the list) and the screens over it (`src/app/places/`: a place, a new one, managing one and
moving a bottle; thin route files, the screens and their logic in `src/features/places/`). Those, and a wine fridge's zones, lie over the tabs, as a wine's page
does: a tab's own screen opened from a page over the tabs comes with a second set of tabs, and "back" then ends on Home.
`src/test/navigation.test.ts` walks every way in through the router's own rules and refuses such a link.
Everything is read from one answer, `GET /api/v1/racks` (key `racksKey`), so the list, a place's map and the picker
never disagree. The behaviour and the words are the web's Places (`apps/web/src/features/cellar/racks-view.tsx`,
`new-place-sheet.tsx`, `rack-sheets.tsx`; the `racks`, `newPlace`, `placement`, `moveBottle` and `errors`
messages); what only the app says is in `mobile/places.*.json`.

| Screen                | What                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `places/index`        | Each place: its kind (an SF Symbol and the word), its name, "12 of 40 · 28 free" and a bar. The bottles without a place, each a tap away from the picker. Loading, empty ("Where do your bottles live?"), error, offline (the web's "You're offline") and out-of-date states; pull to refresh.                                                                       |
| `places/[id]`         | One place as a flat map: shelves top to bottom, positions left to right, numbered on both edges; a wide place scrolls sideways (30 by 30 is the largest the database allows). Or as a list, shelf by shelf, the default while VoiceOver is on. A taken spot: move the bottle, or see the wine. On the map a bottle is also held and dragged to another spot (below). |
| `places/new`          | A kind, which brings its template's shelves and positions (`DEFAULT_TEMPLATE_FOR_KIND`, the web's starting grids) and a free name ("Wine fridge 2"); then `POST /storage`.                                                                                                                                                                                           |
| `places/edit?id=`     | The name, the kind and the size (`PATCH /storage/:id`, only what changed), and delete (`DELETE /storage/:id`).                                                                                                                                                                                                                                                       |
| `places/zones?id=`    | A wine fridge's type, shelves, temperature zones and what they are set to, as the website's Rack Builder changes them (`PUT /smart-cellar/storage/:id/layout` with `If-Match`). Reached from `places/edit`.                                                                                                                                                          |
| `places/move?bottle=` | The real `PlacePicker` over every place: a free spot (`PATCH /bottles/:id { action: "move" }`), or off its spot. With `?bottles=` several of one wine at once, chosen on its page.                                                                                                                                                                                   |

- **Writes** (`features/places/writes.ts`, over the app's one write runner, `src/api/write-runner.ts`): one at a time (a second tap sends nothing), never resent by the app, and
  after one that went through `refreshAfterChange`. A failure says whether it may have happened (no answer, a server
  error) and what trying again does. None of these writes has a key, and none needs one: a create that may have gone
  through first looks for a place of that name, and its retry is refused by the server as a name that exists
  (names are unique), so it opens that place instead of making a second; the same change or move twice is the same
  result; a delete answered "not found" is done.
- **A smaller place never moves a bottle.** The server refuses a size that leaves a bottle without its spot. The phone
  applies the same rule while the size is being chosen: it names those bottles, each a tap away from another spot, and
  **Save changes** stays off until they are moved. A bottle put there meanwhile is the server's refusal, after which
  the places are read again. Only the fields the person changed are sent, so a form left open puts nothing back, and
  a field they left alone follows the place when it is fetched again (`followPlace`); a field that an attempt without an answer may have saved is sent again. A place with a template keeps its kind and
  the sizes its template allows, in the server's words.
- **A wine fridge's zones** (`zones-edit.ts`, after the website's `builder/draft.ts`): zones always split all shelves from top to
  bottom, as many as the type allows, half degrees between the domain's limits, a setting and never a reading. A zone that
  gets smaller or goes leaves its shelves, with the bottles on them, to the other zone; nothing is moved, and each zone says
  how many bottles it has. Fewer shelves or a smaller fridge names the bottles in the way and turns saving off. Zones split
  the shelves, so the server refuses another number of shelves without other zones: in `places/edit` that stepper is off
  for a fridge with zones, also for zones this version cannot read, which points to the website (`shelvesHeldBy`). Another type or size is asked about first. Changed by somebody else meanwhile (409,
  `layoutStale`): nothing is saved, and the person loads the latest version or puts their changes on it. After no answer
  the fridge is read again: found as it was sent, it is saved. Closed where the server does not save designs, and said; and for zones in a shape
  this version cannot read (`zonesUnread`): they are never shown, or saved, as none. A smaller number of shelves and back again
  gives the zones back as they were (`zonesBefore`), until something else about them is changed. In `places/edit` a number of
  shelves typed before the fridge turned out to have zones is dropped with the stepper.
- **Deleting**: the server deletes only an empty place, and only for the household's owner. A place with bottles in
  it says so and the button is off. The role is not checked on the phone (it can change on the web): a member who
  tries gets the server's own sentence, translated ("Only the household's owner can delete a place.").
- **Moving**: a spot taken meanwhile (409) is certain: the places are reloaded and the person picks another. After no
  answer, "tap the same spot again" (harmless). A bottle gone meanwhile says so.
- **Several bottles at once** (`features/places/move-many-screen.tsx`, the rules in `move-many.ts`), chosen on a wine's page:
  the same picker. A tap on a free spot puts the first there and the others on the next free ones after it, one request each,
  the same one a single bottle gets. A spot that was just taken leaves that bottle where it is and the rest go on; after a lost
  answer the places are read, and a bottle that lies there counts as moved; without a connection the run stops there. Then the
  page stays, says how many moved and why each of the others did not, and the next tap is for exactly those. When the bottles are not all
  ordinary ones, their sizes are named in the order they go, so a magnum is not placed unseen. A move that was not heard of
  stays open, also when the places do not have it there yet, and counts as moved as soon as they do; when it was the last one,
  what stopped the run is no longer said (`how-far.ts`). A bottle that left the cellar meanwhile is said too, so "1 of 3 moved"
  always has its reason. What moved is
  handed to the wine's page (`moved.ts`, in memory, for that household only, wiped), which says it with one Undo for all, also when the person went back
  before the last one. A move that is still open goes along: the wine's page reads the places again after 2, 5, 10 and 20
  seconds, says so while it waits, and then looks once for each tap on **Look again**. One that arrived after all is counted with
  the others and their Undo is for it as well; one that did not is said to be where it was.
- **An empty spot takes a bottle** (`features/places/fill-spot-sheet.tsx`, the rules in `fill-spot.ts` and `fill-spot-flow.ts`), the website's
  "Place a bottle here": a tap on it in the Cellar's racks, or on a place's own map or list, opens a sheet with the bottles
  that have no place, one tap each, and **Add a new bottle here**, which opens adding by hand with the spot chosen
  (`/add?place=&row=&col=`, looked up in the places again before it is filled in). One row per wine, vintage and size with
  how many there are; a size other than 75 cl is named, and one that is not known says so (`GET /racks` tells each bottle's
  size; for an older answer the cellar's list and at most ten wines' pages are asked). More than ten rows have a search. In
  the place's list a shelf with more than six free spots has one button per run ("Spots 1–4"), for the first of them.
  Spots too small to tap, and VoiceOver, go by the place's own page. What the sheet shows is worked out from the newest
  places: a spot taken meanwhile names the bottle in it and offers nothing. After no answer the places are read again: the
  bottle in the spot is done, one without a place can be tapped again, and it is the same bottle that is sent. A bottle
  someone else gave a place meanwhile stays there: the move says it was seen without one, and the server refuses. Without a
  connection an empty spot is no button at all.
- **Dragging** (`features/places/drag.tsx`, `drag-page.tsx`; what a drop does, the hit test and the scrolling at the
  edges in `drag-model.ts`): hold a bottle on a place's map for 300 ms and it lifts; its old spot shows an outline, the
  free spots light up and the spot under the finger is marked. Let go on a free spot and it is there at once, saved with
  the move above. Let go on another bottle and the two trade places (`{ action: "swap", with, expected }`, one step on
  the server, refused when either is no longer where it was seen). Let go anywhere else and it goes back; nothing is
  sent. Held and let go without dragging it was a press, and does what a tap does. When a line above the map appears or
  goes during a drag, so that another spot lies under the finger, the bottle goes back too. A refusal puts it back with the server's reason and reads the places again; after no answer it is put back too,
  with "it may have moved already", until the places say that it did. A bottle under "Not placed yet", above the map, is
  dragged in the same way, to a free spot only. No bottle lifts while the phone is offline or a move is being saved,
  and a line says why. One gesture serves the whole rack, and the lifted bottle and the mark are moved by the native
  side, so no spot is drawn again while the finger moves. With VoiceOver the taps are the way; under Reduce Motion
  nothing grows or glides.
- **Nothing of the person or household before**: every Places screen is keyed by person and active household, and so
  is the tab's stack: another household or a new sign-in starts the tab again from its list. A write whose answer
  comes after that is dropped (no message, no navigation, no refresh for the next person). The cached answers are
  the query cache's, which the wipe and `dropOtherHouseholds` already clear.
- **`PlacePicker`** (`features/places/place-picker.tsx`) keeps the props the scanner uses (`units`, `disabled`,
  `onPick(spot, label)`) and adds `currentBottleId` (that spot marked "this bottle, now") and `notPlaced` ("Not
  placed yet", or another label: no place at all). The screen that shows it fetches `GET /racks` and sends the write,
  so it owns the loading, error and 409 states. WP5 and WP4 use it as it is. `chosen` is required
  (`features/places/chosen.ts`): the spots chosen for what is being placed, which every screen passes, so that a tap is
  always seen. The bottle lies in its spot in the wine's colour, in a thick glowing ring with a check mark, or with its
  number when several go together (the tapped spot first, then the next free ones by the server's own rule, `slotsFor`);
  the list's button shows the same. Where a tap moves a bottle at once, its spot is lit while the move is on its way.
  A chosen spot that the places read later show as taken, or whose place is gone, is let go and the screen asks for
  another. The empty spot whose "place a bottle here" sheet is open is ringed, still empty, on the place's map and in
  Racks, and lit in 3D.
- **Accessibility**: every spot is its own VoiceOver element ("Shelf 2, spot 5: Producer · Wine 2019", "…: free"); the
  list reads free spots as runs ("Free: 1–4, 6–8") where they cannot be tapped, and as buttons where they can; targets are 44 points or more; text follows Dynamic Type (the
  spot numbers are capped so they stay inside their spot). Once a spot is chosen each free one is read as selected
  or not selected. A chosen spot, and a bottle that comes or goes, moves softly; under Reduce Motion nothing does.
- **Not used**: Shared Racks, the website's Rack Builder screens and every other Smart Cellar write
  (`/smart-cellar/*`), gated server features. Used where it is open (`src/api/smart-places.ts`):
  - `GET /smart-cellar/storage`, so that a wine cooler built on the website (single, dual-zone, undercounter) is
    drawn as one in Racks and 3D, with its zones; in 3D the display in the head and in the bar between two zones says
    what the zone below it is set to (`displayText`), never a reading, and stays dark when that is not known; a 404 or 403 there means "not known", and the place is drawn as its
    kind;
  - `GET /smart-cellar` and `PUT /smart-cellar/storage/:id/layout`, when a new place is made as the builder's classic
    rack or one of its three coolers (`features/places/place-design.ts`): the place (`POST /storage`), then its
    design. Where the server does not save designs, or that could not be checked, the place is made plain, and the form says so before saving.
- **`ApiClient.delete`** (`src/api/client.ts`) was added for `DELETE /storage/:id`: a request without a body, under
  the same rules as the others.

### The cellar and the wine's page: the choices

- **Every write is tried by the person, never twice behind their back** (`src/features/cellar/write.ts`, over the app's one write runner, `src/api/write-runner.ts`, which the places and onboarding use too: the stricter rule of the two runners it replaced, everywhere; a write whose session ended meanwhile shows nothing, and a refresh that fails after a write is not the write failing). One request
  at a time; a failure stays on the screen with "Try again". None of these routes takes an idempotency key, so the
  app relies on what the API already guarantees: an open says the state it expects (`in_cellar`), so a repeat after a
  lost answer is refused with "That bottle has already been opened.", which the app then shows as "it went through";
  a second restore of a bottle that is back is answered as it is; a tasting, a favourite and an edit are `PUT` or
  `PATCH` of the new values. After a lost answer the open stays on the same bottle, and closing the sheet fetches the
  cellar again, so the screen shows what the server holds.
- **After each write** `refreshAfterChange` fetches the list, the wine, History, Home and the places again, but only
  within the session that wrote: an answer that arrives after a sign-out refreshes nothing.
- **Nothing of the previous person or household stays.** No module keeps cellar state; every screen's state is keyed
  by person and household and starts over when either changes; query keys carry both; writes use no mutation cache;
  the picture's token lives only in the screen's state. The wipe empties the query cache and the image caches.
- **Where is it?** (`where-screen.tsx`, the rules in `wine-places.ts`) opens from the "Where" tile (every bottle of the wine
  lit) and from a bottle's own row (that one alone, its place on top): the same drawing as the racks view, gold rings round
  the bottles and the rest dimmed, or 3D with the same rings when the places were last looked at that way (`last-look.ts`).
  In 3D a place too big to see one spot in opens close to it. The website shows it in a sheet to look at only; here a
  bottle is moved from it too, and the spots are in words under each place, so nothing is told by light alone. It is read
  from `GET /racks`, so it works from the saved copy, also for a wine whose page was never opened. With VoiceOver there is
  no 3D and each drawing is one button to its place.
- **Several bottles at once** (`many-bottles.tsx`): **Select bottles**, or **Move** with more than one bottle, turns the bottles into
  boxes to tick and the bar at the foot into Move and Take out. Moving is the Places' own move screen (above). Taking out
  (`take-many.ts`) is the single bottle's request for each, one after the other, with one refresh: a bottle that had left is
  passed over and said; any other failure stops there, and trying again goes on with the rest, after History was read for the
  one that was not heard of. Closing the sheet then keeps that one try: the page says so, with a way to try again. Take out for other bottles
  first settles that one: the sheet says so, and the chosen ones stay chosen for after it. **Leave it in the cellar** is the
  other way out: it reads History once and sends nothing. Still there: that try is dropped and it goes on with the chosen ones. It had
  left after all: said, and counted, with its Undo. One Undo is for all that went. Undo of a move first reads the places and leaves alone what
  someone moved since.
- **Not built here**, on purpose or for later: the web's framing of a label for its 3D bottle, sharing a bottle photo with the library, writing,
  reading, publishing and reporting community reviews (the app shows the numbers only), and editing a wine from the
  shared catalogue, which the API refuses (403): the page says so instead of offering it. The favourite is a
  heart to tap on every card, every row of the list and the wine's page.
- **Adding is one plus, at the top right of every view** (`features/cellar/add-wines.tsx`): the grid, the list, the racks and
  3D. It stands over the page while that scrolls. What scrolls up goes under a strip with the page's title in small, so nothing
  to tap lies under the plus; the search pushes that strip out and makes room beside the plus. It opens a sheet with what the app has: scan a label, add by hand, several bottles in a row, bring a cellar over. The chosen page
  opens when the sheet has gone, because iOS shows no scanner over a sheet that is still going down. An empty cellar has
  its own three buttons instead, and the 3D page no button of its own any more. An empty spot of a
  rack that is tapped takes a bottle too (Places, above).
- **The swipe shows itself once.** In the list a row swiped to the right becomes a favourite, which nobody can guess: the
  first time someone sees the list with a wine in it, the first row slides open by itself, shows its heart and closes
  (`features/cellar/swipe-hint.ts`, `Swipe.peek`). It gives way to a finger, and who swipes first never gets it. Under
  Reduce Motion a line above the list says it; with VoiceOver neither comes, every row has its favourite button.
  Remembered as an empty file that says nothing of whom, taken away at every wipe, so the next person gets it too
  (`features/cellar/once-hint.ts`).
- **So does the bottle that turns.** The first wine's page someone opens, its bottle turns a little by itself once its
  picture has landed, and swings back (`features/cellar/turn-hint.ts`), under the same rule. Under Reduce Motion the
  bottle does not turn for a finger either, so nothing is said; with VoiceOver it is decoration. Both leave the hint for
  later.
- **What the wine's page asks for.** Besides the wine and its stored value: the extras, the sources and the ratings,
  each its own `GET` and none an AI call. A 404 for sources or ratings means the server does not show them, and the
  section is left out; a section that fails says so with "Try again" and leaves the rest of the page alone. All four
  are of the `wine` kind in `api/keys.ts`, so they are refreshed and dropped with it.
- **Taking a bottle out without opening it** (`take-out.ts`, `take-out-sheet.tsx`) is the second half of the open sheet, as on the
  web: "Remove it from the cellar instead", then why. The server keeps two reasons: `removed` (a mistake, a broken bottle) and
  `gifted`. Neither is an opened bottle, so it does not count as drunk and Home does not ask how it was. The server's refusal
  does not say why a bottle is gone, so after a lost answer History is read before anything is sent again, and nothing is
  sent when it cannot be read. Undo is the server's own `restore`. Out as asked, the sheet goes and the pill at the page's foot says it, with
  Undo, as after an opened bottle (there with its cork). A result with more to read or an unsettled try is the page's, so the sheet opens on it
  again after it was closed; so is a merge whose answer was lost (`useMerging`). When it was the last bottle and none was opened, the
  page has nothing left to show, so closing the sheet goes back to the cellar.
- **One bottle's vintage** (`vintage-sheet.tsx`, `PATCH /bottles/:id` with `setYear`) is a sheet of its own too: that
  bottle moves to that year of the same wine, whose page comes in this one's place. The year may be this year's at
  most, as on the web. Sent again it is the same year, and the server names the vintage each time, so a try after a
  lost answer ends on the right page; the choice of bottle is held until then.
- **Purchase is a sheet of its own**, not a part of Edit as on the web: a catalogue wine has no Edit in the app, but
  what the household paid for it is still the household's. The price has to be a price; what is not changed is not
  sent (`purchaseChanges` in `packages/domain`, which the web's edit sheet uses too).
- **A label photo** is a file like the scanner's: known to the photo registry from the moment the camera writes it,
  deleted once the household has it, when it is discarded or the page is left, and by the wipe. The upload belongs to
  the session, person and household it was taken in. After a failure the photo stays on the phone and "Try again"
  goes on where it stopped: a photo the server already keeps is not uploaded again. An upload whose answer was lost
  can leave one unused photo in the household's storage, as on the web.
- **A merge cannot be undone or repeated**: the wine is gone after it. So a try after a lost answer that finds the wine
  gone reads the household's wines once: when this one is missing and the other is there, the first try went through
  (`merge.ts`). Offered only for a wine the household made itself, as the database allows no other.
- **Asking the AI for a profile or a value** (`src/features/cellar/insight-ask.ts`, the screens in `ai-ask.tsx`,
  `profile-section.tsx` and `worth-section.tsx`). The page shows what is stored. A new one is asked for only by a tap
  on the web's own buttons (`POST /cellar/:id/insight`, `POST /cellar/:id/value`), never by opening the page. Right
  before each one the consent gate below is asked, with the consent as it is now; without it nothing is sent and the
  page shows the consent text with **Allow** and **Not now**. The gate also stands before a profile the server could
  have reused without the AI: the app cannot know that beforehand, so it is stricter than it has to be.
- **An AI answer can take longer than the app waits.** An ask is never sent again by itself. After a lost or late
  answer the app reads the _stored_ one every 6 seconds (up to 2.5 minutes for a profile, one minute for a value) and
  shows it when it is there. After that it says that it may still come, and leaves asking again to the person;
  their next tap first reads the stored answer once more, shows it when it is there, and sends nothing when it cannot
  be read. The ask is held outside the page (`insight-asks.ts`, one per person, household, vintage and kind): a page
  that is left and opened again shows the ask under way instead of offering a second paid one. It goes with every
  wipe, and with the app itself: after a restart the page shows what is stored. That the server finishes its work after the phone stopped waiting is assumed from how it is hosted, not tried on a device.
- **The household's own value** is a `PUT` of an amount or nothing, without the AI, and counts for more than any
  estimate. What a value rests on and how it is worded is one piece of logic with the web
  (`packages/domain/src/insights.ts`: `valueBasisOf`, `valueWordsOf`, `profileAction`).
- **Simpler than the web:** the history of values is a list, not a line chart, and aromas and dishes are words,
  without the web's icons and colours.

### The introduction, before the first sign-in

Three quick pages at the very first start (`src/app/intro.tsx`, `src/features/intro/`): your cellar in your pocket, scan
a label, know when to open it. **Skip** is always there; the last button leads to sign-in.

- **Once per installation.** An empty file in the app's documents directory (`src/device/intro-marker.ts`) says it was
  seen; iOS deletes it with the app, nothing is sent, and signing out leaves it. The root layout's guard shows it only
  when it is certain that nobody is signed in, and someone who is signed in never gets it, also not after signing out.
  A phone that cannot say counts as "seen": the introduction never stands between someone and signing in.
- **One drawing under the finger.** `scene.ts` ties every part to how far the pages are swiped, in plain numbers that
  `scene.test.ts` checks: one bottle leaves its spot in the rack, stands large while its label is scanned, and ends
  under its drinking window (the domain's own curve) at its best. Swiping back plays it backwards. It is made of the
  app's own bottles and rack, on the native driver, without a new package.
- Under Reduce Motion each page shows the drawing at rest. VoiceOver has the words of the page that is shown; the
  drawing is decoration. At the largest text the words take the room and the drawing gives way.

### Home and onboarding (WP7)

Home is the first tab (`src/app/(tabs)/index.tsx`), onboarding the screen the root layout's guard shows to someone
signed in whose `GET /me` names no active household (`src/app/onboarding/`). Both are thin route files; the screens
and their logic are in `src/features/home/` and `src/features/onboarding/`. The behaviour and the words are the
web's (`apps/web/src/features/home/home-screen.tsx`, `features/account/onboarding-flow.tsx`; the `home`,
`onboarding`, `drink`, `errors` and `offline` messages); what only the app says is in `mobile/home.*.json` and
`mobile/onboarding.*.json`.

**Home** reads `GET /api/v1/home` and `GET /api/v1/reminders` (`api/home.ts`, keys `homeKey` and `remindersKey`;
both are refreshed after a bottle changes). What it shows, by the web's own rules (`features/home/model.ts`):

| Part                 | What, and where it leads                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The day and greeting | "Tuesday 22 December", "Good evening, Sam": by the phone's clock, read again every minute. The active household's name under it.                                                |
| Figures              | "12 bottles · 5 wines · €340 paid": leads to **Insights**, as on the web. Not shown for an empty cellar.                                                                        |
| Tonight              | One bottle from the server's suggestions (never one past its window) with why: its phase, its window, how many are left. **View bottle** opens it; **Something else** walks on. |
| Needs your attention | A bottle opened in the last three days nobody has rated ("How was the …?"), the reminders ("In 3 days"), and "3 bottles without a place", which leads to **Places**.            |
| Time to open         | The pressing bottles first, then those at their best, up to eight; a word for one past its window. Each opens its wine.                                                         |
| Recently added       | The five newest; **See all** leads to **Cellar**. For an empty cellar instead: "Your cellar starts here.", **Scan your first bottle** and **Add a bottle**.                     |
| Opened lately        | The last three, with when ("yesterday") and the stars given, or "Rate it". Each opens its wine.                                                                                 |
| Your ratings         | "4 wines rated · average 4.2 ★", or what the journal is for: leads to **My ratings**. Shown once something was opened or rated.                                                 |
| Space                | "28 of 40 spots taken", when the household has places: leads to **Places**.                                                                                                     |

Loading, "You're offline" (nothing reached the server and the phone has no connection) or what went wrong, each
with **Try again**; a failed refresh keeps what is shown, with a line that it may be out of date; pull to refresh.
Reminders that cannot be read are left out quietly, as on the web. Left out on purpose: the Sommelier's "Help me
choose" (v1.1) and the bottle-photo invitation.
What waits from friends shows in builds with the friends area ("Friends", below).
**Asking for a rating** (`features/review/`, `device/review-device.ts`). iOS's own prompt, and nothing of the app's own
before it. **Off** until launch (`REVIEW_PROMPT_ON` in `rules.ts`): until then nothing is asked, counted or kept, and in
Expo Go never. The rules, all in `rules.ts`:

- after a bottle was opened and all of it went well. It counts only once the message with **Undo** has gone and nothing
  was put back (`enjoyed.ts`): an opening that was undone, or a page that was left before that, counts nothing. Two
  seconds later the app may ask, when the person is still on that page, without a sheet or the keyboard;
- not before 14 days after the first such moment, nor before the third one;
- 180 days between two asks, with three new good moments. Apple itself shows the prompt three times in 365 days at most,
  and never to someone who switched it off; whether it showed, the app does not get to know;
- not for a day after a screen crashed or a change failed or was refused;
- everyone is asked alike: the stars a wine got are never looked at, nobody is sent elsewhere, and nothing is offered.

What is kept is one small file on the phone with three moments and a count, and it goes with the app. Signing out, another
person signing in and deleting the account clear the count, the date it began and the date something went wrong
(`wipe.ts`), so nobody inherits another's. Only the date of the last ask stays, also after an account was deleted: Apple
counts its prompts for the phone and not for a person, so the 180 days are the phone's too. That date says nothing of
whom. iOS shows no prompt in TestFlight, so there the
app does not ask; a development build of our own should show it once the constant is on (not tried yet).

Hermes has no `Intl.RelativeTimeFormat`, so "3 days ago" is a message of the app's own.

**Onboarding** (`features/onboarding/steps.ts`) asks, in this order:

1. **18 or older.** A tick box, required to go on. Nothing records the answer: the server has nowhere to keep it
   (`profiles` has no column for it, and `PATCH /me` takes only a name and a language), so the app keeps nothing of
   it either, and the screen says it may be asked again. Recording it would take a migration (for example
   `profiles.adult_confirmed_at timestamptz`), `adultConfirmed: true` in `UpdateProfileSchema` with the service
   setting the timestamp, the field in `Me`, and the owner's approval for the
   migration on staging and production. Not done here. The web's onboarding asks the same question, in the same words,
   and keeps nothing of it either (1.65.1).
2. **A name** (`PATCH /me { displayName, locale }`, as the web sends it), skipped when the person has one.
3. **"Do you already have a list of your wines?"**, which only the app asks, and which "No, or not now" skips. The one
   list it can bring over today is the backup of the old Wijnkelder app, so that is the one app it names. Yes sends
   nothing: it is remembered in memory (`features/onboarding/list-wish.ts`, on the wipe list), and once there is a
   household the import (`/import`) opens over Home, before the offer of a PIN. An app closed in between has forgotten
   it; the import stays under **Profile** and in an empty **Cellar**.
4. **A household**: start one (`POST /households`), join one with an invite code (`POST /households/join`), or open
   one they already belong to (`PUT /households/active`, through `ApiClient.put`). It comes last
   because the guard moves the person on to Home as soon as `GET /me` names a household: the screen puts that answer
   in the query cache and never navigates (the web asks for the household first).

- **A lost answer makes no second household** (`features/onboarding/household.ts`). `POST /households` has no key. After
  an attempt that may have gone through (no answer, a server error), the next tap first reads `GET /me`: a household
  that was not there when the step opened is that attempt's, and it is opened instead of sending again. Only when
  `GET /me` shows none is the write sent again, by the person's tap. The same for joining, where a repeat could
  otherwise be refused because the first attempt used the code's last use. In development builds the household step has the
  scanner's **Drop the next write's answer** switch too, to try it on the phone. What is not covered: a request the
  server is still working on when that `GET /me` answers (after the client's 20-second deadline), which would make a
  second household; the server has no idempotency key for `create_household` to close it.
- **Joining**: a wrong, an expired and a used-up code get one answer from the server (on purpose), so the sentence
  names all three ("It may be mistyped, it may have expired, or it may have been used as often as allowed."). Someone
  who already belongs to the code's household is told so ("You already belong to …, so the code wasn't used."), with
  **Open …**. Too many tries get the web's rate-limit sentence.
- **Writes** go one at a time, are never resent by the app, and are dropped when their answer comes after a sign-out,
  a session that ended or the screen going away. A household made or joined that could not be opened yet is kept,
  and the next tap opens it rather than making another.
- **Nothing of the person before**: the onboarding screen is keyed by the person and Home by person and household, so
  nothing typed, chosen or shown stays for the next. The answers are the query cache's, which the wipe and
  `dropOtherHouseholds` already clear.
- **Accessibility**: 44-point targets, Dynamic Type everywhere (the text fields included), the tick box and the
  create-or-join choice are one VoiceOver element each with their state, errors are read out when they appear;
  nothing animates.

### What do we drink with dinner

"What are you eating?" (`src/features/dinner/`, routes `dinner` and `dinner/[dish]`), the best idea of the old
Wijnkelder app: pick one of 46 dishes, get the best bottles of your own cellar with why, how ripe they are and where
they lie; each leads to the wine's page. Not the Sommelier, which is version 1.1.

- **Nothing is asked and nothing costs.** The answer is worked out on the phone (`pairDinner` in
  `@cellr/domain/dinner`) from `GET /cellar`, under the Cellar tab's own query key. No route, no AI, no consent.
- **Two ways in.** Home has a row of everyday dishes under Tonight, one tap from their answer, and "All dishes" with
  the groups and a search that knows a dish by many names in English and Dutch. An empty cellar has no row.
- **As Home's cards.** A wine's picture flies to its page and back (`features/cellar/wine-flight.tsx`), the page stands
  in the page light, and while the cellar loads its list is drawn in soft blocks.
- **A word, not a number.** Great match, good match or could work. The score behind it only puts the wines in order; a
  number out of a hundred would claim a precision that is not there. What is against a wine is said on its card.
- **Honest about what is missing.** A wine of which only the colour is known is never more than "could work", and one
  with only a country, or a region that tells us nothing (Virginia, "Unknown", the country again), never more than "good" and without a region as its
  reason; the card says so. A region is only a reason for the wine it is known for: Malbec from Argentina with a steak,
  not a Pinot Noir from Patagonia.
- **The tip and the answer agree.** Every wine the tip above the answer names is at least a "good match" when it lies in
  the cellar, and its card does not contradict the tip. A test goes through all of them.
- **Ripeness counts.** At its best goes first. Past its window is at most "could work", with a warning; "may be past its
  best" is only said beyond the end of a window that is a guess. Too young is never offered: it is named apart with the
  year it opens, as is a wine of which every bottle is kept for an occasion. When nothing else suits, the title says that
  the best matches are not for tonight.
- **A suggestion.** "By rules of thumb about taste. No AI, and a suggestion only" stands above the first wine. The wine
  professional's review of the rules (`dishes.ts`, `grapes.ts`) is still open:
  `docs/sprints/sommelier-3-mega/PRIVATE_BETA.md`.
- **Each wine is read once.** Its grapes and place are looked up the first time and kept with the list, so another dish
  only has to be added up. On a computer 1,000 wines take about 0.1 s for the first dish and 0.01 s for the next (it was
  about 0.2 s for every dish), 5,000 about 0.4 s and 0.03 s (0.8 s). Not measured on an iPhone.
- **The old engine on purpose.** The newer pairing engine behind the Sommelier stays out until a wine professional has
  reviewed its knowledge (`docs/sprints/sommelier-3-mega/DECISIONS.md`, D-49), and that knowledge is server only;
  `apps/web/src/test/domain-entries.test.ts` keeps the dinner entry away from it.
- Nothing about allergies or health, and nothing that urges anyone to drink.

### Adding a bottle (WP5)

Two ways in, both ending in the `PlacePicker` (with "Not placed yet") and a done state with "Add another". The route
files are thin (`src/app/scan.tsx`, `src/app/add.tsx`); the screens are in `src/features/add/`, their rules in plain
TypeScript next to them and in `src/scan/`. The words are the web's (`scan`, `addBottle`, `wineSearch`, `vintage`,
`errors`, `offline`); what only the app says is in `mobile/add.*.json`.

| Screen                    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scan` (`scanner-screen`) | Take or choose a photo, the reading, then **the review** (`scan-review.tsx` over `scan/review.ts`): the web's status (found, "Is it this wine?", "Is it one of these?", a new wine, "Fill it in yourself"), the wine's fields, editable, each marked with where it comes from, and the vintage. Then how many bottles, their price and date, and where (the `PlacePicker`: the first bottle's spot, the others the next free ones), one `POST /bottles`, done. |
| `add` (`add-screen`)      | **Which wine?** (the catalogue search), or a new wine typed in (from a search record when one was picked); **how many and the details** (vintage or NV, 1 to 36 bottles, price per bottle, purchase date under "More details"); **where** (the `PlacePicker`: the first bottle's spot, the others take the next free ones); one `POST /bottles`; done.                                                                                                         |

- **The review follows the web's rules** (`apps/web/src/features/scan/scan-review.tsx`): a found wine is chosen only
  when the label does not contradict its producer, name or kind; otherwise it is offered to tap. Each field says
  where its value is from (the label, the catalogue, the household's wine, an earlier confirmation, the grape's
  suggestion, the person's typing). **The kind from the grape:** a label that names no kind but whose grapes settle it
  (`suggestedType` in `packages/domain/src/wine-type-hint.ts`: "Chardonnay" is white) starts as that kind, marked
  "suggested from the grape". The owner's test bottle came back without "white" and could not be added; now it starts
  as white.
- **What was checked, and what to look at** (`features/add/check-list.tsx`, over `check-list.ts` and `field-checks.ts` in
  `packages/domain`: one rule set, for a scan, by hand and in a batch). Above the wine stands a short list: label read,
  producer, kind, country and region, grapes, vintage, already in your cellar. A tick stands only for a check that was
  done with what is in the form and fitted; what we do not know says so and is not ticked. It is worked out on the
  phone, so nothing is waited for and it works offline. A line that asks for a look leads to its field, where one tap
  puts it right (a producer that is a grape, a place or a kind of wine; a kind the appellation or the grape does not go
  with; a slip in a grape's name; a country and region that do not belong together). All of it may be left as it is:
  only a vintage that is still to come cannot be saved, and the server refuses it too. A vintage that was hard to read
  asks "Is it 2019?" until it is confirmed or changed. A grape or a kind of wine that was read as the producer is not
  filled in: the form asks who made the wine, and "It is the producer's name" puts it back.
- **Suggestions of an external source, after a scan** (`features/add/record-suggestions.tsx`, the web's
  `RecordSuggestions`; rules in `packages/domain/src/record-fill.ts` and `scan/review.ts`). Under a new wine only, in the
  single scan and in a batch: the server's `resolution.records`, at most three, as buttons, with the source credited. A
  suggestion that is not whole is left out; an older server sends none. Using one fills in only what the label did not
  say, marked as the source's, never the vintage. Where it says something else than the label, the reading stays and
  the field says so, with one tap to take the source's value. **Go on without …** puts back exactly what stood there.
  `sourceRecordId` goes along, and the credit is shown, only while a field holds something of the record. The app differs
  from the web here: there, using a record still replaces all fields. A record's grapes are not in the server's answer.
- **The catalogue search** (`features/add/search.ts`, the web's `wine-search/controller.ts`): asked after a 350 ms
  pause and from two letters, the newest question only (an older request is cancelled, its late answer dropped), the
  last answers kept for a minute (never one with an external record), and `available: false` falls back to the
  household's own list (`GET /wines`), filtered on the phone. The answers live in the screen, not the query cache.
- **Add by hand saves once** (`features/add/manual.ts`): one key per add, sent with every attempt; a new wine is
  created once and its id kept; nothing retried behind the person's back. A spot taken meanwhile (409) is certain:
  the places are reloaded and the person picks another. Leaving while a save may have gone through asks first.
- **A new place halfway** (`features/places/new-place-sheet.tsx`): **New place** under "Where does it go?" opens the
  Places tab's own form in a sheet over the add, so the wine, the details and the add's key stay. The picker then turns
  to the new place; a spot chosen before is let go. The form and its rule against making a place twice
  (`features/places/new-place.ts`) are shared with the screen under Places.
- **A wine you have already stays one wine** (the review of a scan, one label or a photo of a batch). A wine that is
  offered says how many are in the cellar and why it is offered. **Already in your cellar? Search your wines** opens the
  web's `searchMine` as a sheet (`features/add/own-wine-search.tsx`): the producer is filled in, the household's own
  wines come first, straight from the cellar on the phone, so also while the search is slow or refused. A new wine
  spelled almost as one in the cellar is pointed out with its fields (`nearlyOwn` in `scan/review.ts`). In a batch, a
  photo whose new wine nearly is one that came after it was read has no one-tap **Confirm** on its card: **Is it one of
  these?** opens the review instead (`nearOf` in `scan/batch.ts`).
- **Add more** on a wine's page (also when none are left) opens the same screen with `vintage`, the wine and its vintage
  filled in from the page that was just read (`features/add/start.ts`), never the count, price or date of the bottles
  already there. **Done** goes back to the wine's page. When the phone no longer holds that wine (the household changed
  meanwhile), the screen says so instead of opening an empty add; the same for a wish. A double tap opens it once
  (`src/ui/open-once.ts`).
- **Limits and failures, in words:** a limit (429) names the time to try again when the server says how long
  (`error.limit.retryAfterSeconds` or a `Retry-After` header, read by `ApiError.retryAfterSeconds`; PR #273 adds
  them, the app works without them) and else says "in a little while"; the search cools down as long and then asks
  once by itself. An unreadable label says why (the web's `scan.unread.*`) and the fields can still be filled in.
  Offline says that what was entered is kept. A camera or photo permission refused says so, with **Open Settings**.
- **A scan belongs to the person and the household it began in** (`scan/scope.ts`, the bug of the draft that survived a
  household switch). The draft carries the household active when it began; when the person or the active household
  changes (any answer of `GET /me` in the cache, or the session), the draft is dropped with its key and its photo
  files, also while an upload or a save of it is on its way: that step sends nothing more and its answer lands
  nowhere. No scan begins while the household is not known yet. The add-by-hand screen is keyed by person and
  household, so another one starts it again. What remains: the server adds to the household active on the server,
  and a switch made on the web is seen when the app fetches `GET /me` (the scanner and add screens ask it afresh
  when they open). Between the two, the server alone knows; register risk R-NAT-7. Closing it needs a server
  change that is described there and not built: an optional header naming the household the client expects, refused
  with a 409 when it is not the active one.
- **AI consent (WP3).** Before a label photo is sent to be read, the gate in `src/scan/consent-gate.ts` asks for a
  current consent; without one the photo is kept and the scanner asks there and then (see "AI consent (WP3)" below).
- **Accessibility**: every control has a VoiceOver label, the kinds are a radio group, the done state announces
  itself, targets are 44 points or more, text follows Dynamic Type, and its three
  blocks come in one after the other (at once with Reduce Motion).
- **Not here**: a native date picker (the date is typed, with **Today**), and the web's reading of text on the phone.

### The viewfinder

`features/add/viewfinder.tsx` draws it, `features/add/viewfinder-model.ts` decides (plain TypeScript, tested), and
`device/live-camera.tsx` is the only file that may import `expo-camera` (a lint rule).

- **One screen, two modes.** Single and Bulk share the viewfinder: the frame, the shutter with a haptic, the light, the
  library. Bulk adds the tray: every photo with its state; a tap shows it large, with **Remove photo**. Photos follow each
  other without waiting for the readings.
- **Permission.** Asked when the scanner opens, never before. Refused: the screen says so, with a button to Settings;
  choosing a photo and adding by hand stay. Back from Settings the camera starts by itself.
- **When it films.** Only while the viewfinder is in sight and the app is active. Leaving the screen, a sheet over it, the
  background, the app switcher and a call that takes the screen stop it. The light goes out with it. The camera view is
  then taken off the screen, not paused: `expo-camera` says it is ready once per view, and iOS ends an app that asks a
  camera for a photo before it runs. Back in front a new view starts, and the shutter waits until that one is ready.
- **No photo is lost.** One press, one photo, also for a double tap. A photo still inside the camera is waited for before
  the list, "Add it by hand" or closing Bulk takes the viewfinder away, and a tray photo opened or the control centre
  leaves the camera on until it is out. The button that waits shows so, only one of them is followed, and the scanner
  cannot be swiped away in that moment. Out of the camera, its two copies are still to be made: until it is in the batch,
  **Add**, **End batch** and **Open cellar** are off, and the list says why.
- **When a photo is lost all the same.** iOS stops the camera under it; its copies cannot be made, or take longer than 15
  seconds that the app runs; or the app is closed while they are made. It has failed then: said when the scanner is still
  open, its files deleted, also one that comes later, and nothing waits for it any more. A single scan that is left is
  never sent.
- **Open: iOS stops the camera while the app stays active** (a video call in picture-in-picture, an overheated phone).
  `expo-camera` does not tell JavaScript, so the shutter stays on. The photo then fails and the camera starts afresh, or,
  if iOS refuses it the hard way, the app ends. Only native code can close this: `docs/mobile/V1-GAPS.md`.
- **When it fails.** Not started within 8 seconds, a photo that does not come within 10, or an error: the viewfinder says
  so, offers to try again, and the shutter opens iOS's camera.
- **No sound, no barcodes.** The plugin's defaults write a microphone text and build a barcode reader; both are off
  (`app.config.ts`), and `config/store-config.test.ts` holds them off.
- **The photo** is the whole 4:3 picture, as from iOS's camera, made into the same two copies. `expo-camera` cuts a
  photo to the shape of its view, so that view has the photo's shape, covers the viewfinder and is cut off by it: the
  photo holds a little more than the viewfinder shows.
  `expo-camera` writes to `Caches/Camera`: the original is deleted once the copies are made, and the folder is swept
  with the others. Copies are made one photo at a time, so a quick row of photos is never in memory together.
- **What does not change:** the consent gate before every photo, the upload, one reading per photo, the batch's rules.

### Several bottles in a row (Bulk Scan)

The web's batch scan (`apps/web/src/features/scan/queue.ts`), on the same routes (`/api/v1/scan-sessions`,
`POST /scans` with `sessionId` and `sessionItem`, `POST /bottles`). In the scanner: **Bulk**
(or **Go on with your batch** while one is open); the photos' list is `features/add/batch-screen.tsx`; every
rule is plain TypeScript in `src/scan/batch.ts`, tested in `batch.test.ts`. The words are `mobile/batch.*.json`.

- **Whether it is offered.** `GET /scan-sessions/access` first. Where the server does not allow a batch for this
  household, the screen says only that it is not available now and offers the single scan: no plan, premium or
  upgrade wording (NATIVE-APP-PLAN, G 3.1.1). A refusal when the batch starts (403) stops it in the same words. Refused
  halfway (the next of the server's batches), it says that what was read can still be added, and **Go on** tries again.
- **Reading, one photo at a time.** A photo is taken or picked, joins the list as "Waiting" and is read in turn while
  the next is taken; never two uploads at once, so an older iPhone holds one upload in memory. The full photo is
  deleted as soon as it cannot be read again; the 480 px copy stays for the list. The AI consent gate is asked before
  **every** photo, with the withdrawal stop of the single scan; no consent stops the batch with the consent panel, and
  the photos wait. States: waiting, reading, found, check it, not read, needs your consent, paused, answer not received.
- **The phone.** The screen stays on while photos are read or bottles added. Locked anyway, reading goes on by itself once
  the app is back.
- **No connection.** Photos can still be taken: they wait, none fails, and they are read by themselves once the iPhone says
  that there is a connection again (tested over the real API client in `scan/batch-offline.test.ts`).
- **Paid readings only from a tap.** Taking the photo is the tap; a reading again is its own tap (**Read again**, only
  after a certain failure). An answer lost on the way is **never** read again: its answer is asked from the batch
  (`GET /scan-sessions/:id/items`, free), at once and on **Ask for the answer again**. Only when the server never took
  the photo (not in the batch, nothing pending) may it be read again, by a tap. A lost answer stops the batch, so a
  dropped connection cannot put every photo in that state. Without a server batch (`session: null`) a lost answer
  cannot be asked back: the screen says to leave it out and add the bottle by hand or on its own.
- **The hourly allowance.** The **i** in the viewfinder says reading labels has an hourly limit per household and that the batch pauses
  there. A photo answered with reason `limit` (the server gives that reading back) or a 429 that says when pauses the
  batch: "you can go on after 14:20"; the photos stay, and **Go on** resumes. The AI budget (`budget`) does the same
  for the day or the month of this person. Once that has passed, the screen says so and **Read the remaining N** goes on.
  At most 150 photos (`BATCH_LIMIT`), in batches of the server's of 20, one after another; leaving one out makes room.
  See [KEPT-BATCH.md](../../docs/mobile/KEPT-BATCH.md), "150 photos".
- **Correcting.** **Check and correct** opens the single scan's review (`scan-review.tsx`, now over
  `ReviewDraft`/`ReviewActions`) for that photo, and its bottles' count, price and date
  (`features/add/count-price-date.tsx`, shared with add by hand). **Leave out** deletes its files.
- **The same wine twice.** A later photo of the same wine and vintage offers **Count with photo N**; the batch never
  counts by itself. A counted photo follows the other's wine and year (a correction there applies to both) and can be
  counted separately again; leaving the first out gives it back as its own row.
- **Confirming.** A photo read with confidence is **Ready**, unless something in it asks for a look (`checksOf`, the
  same field checks as above: the card says what); any other is **Needs checking**. What was worked out (kind, grape,
  region, country) and a grape that will not be saved stand on every card. A card that needs checking always says what the label reads, and what one tap on **Confirm** accepts before the tap (`quickLookOf`): the best match
  among the household's wines only when the label does not contradict it ("1 other wine could also be it"; a label
  without a name of its own is named by its appellation, as the server's match names it); else the
  label as read, as a new wine, with **Is it one of these?** as the second choice when the household has wines like
  it. A new wine the person started typing is never replaced by a match. A label without a year offers **No vintage
  (NV)** and **Enter the year** on the card; Confirm waits for one. A reading without a usable name is never accepted
  that way: the card names what is missing and **Check** opens the review at that field. A counted photo is ready when
  its first photo is (it shows no reading of its own); **Count separately** needs its own look. Over the list, the
  counts of ready, needs checking, being read and added, and the one next step, naming the button that is there on
  that photo's card. VoiceOver hears the next step, a confirmation (and which photo opens next), the pause, a full
  batch, the camera's notices and the summary (once, at the end of each run), each once (iOS reads no live regions);
  a confirmation is queued after the tap's own feedback; after a confirmation on a card
  its focus goes to the next step. Only ready photos are added; the others stay in the list and the main button says
  so.
- **A place for every bottle** (`scan/batch-places.ts`, no AI). Each card shows where its bottles go: a proposal by
  default (the place where the same wine already goes, else the first place with room for all its bottles, on its
  next free spots in reading order; never a spot twice, never more than a place's free spots), or the person's
  choice. **Change place** offers the proposal, no place, a place (its next free spot) or an exact free spot on the
  map or list (the spots planned for the other photos read as taken, "Photo 2"). A spot that is taken, or a place
  that is gone, is said on the card and holds that photo until another is chosen. **Put all in…** sets the same
  choice for every bottle not added yet, as a shortcut. The plan is computed over `GET /racks` when adding, and is
  what the screen shows: each photo is sent with its place and first spot (`slot`); photos with an exact spot go
  first, and so is a photo that may have been added on its spot; after each add with a place the places are read
  again and the rest is planned over them (a bottle the server put on a spot planned for a later photo moves that
  photo on). The free counts and spot pickers, the summary's included, leave out the spots planned for other photos;
  an added bottle moved off its spot since frees that spot. A spot taken meanwhile (409, the server's own "spot taken"
  message, which it gives only for a key it did not know) adds nothing and undoes the key: the next free spot of the
  same place is proposed and the next tap sends the same key; a photo that may have been added is then no longer
  frozen. A place that somebody deleted (404, "We couldn't find that place.") or made smaller (422, "That spot
  doesn't exist in this place.") is not "taken": nothing more is sent there (`placeGone`, `placesLeft`), also when the
  places cannot be read again. The card says the place, or that spot of it, no longer exists, and the photo waits,
  with everything read and filled in, until another place or no place is chosen; a photo the app itself had proposed
  that place for shows its new proposal first and goes with the next press. That holds for every photo: one that would
  go to another place than the screen showed at the press (the places read again after an add say so) waits for the
  next. A spot that is gone is remembered for the read of the places that still showed it, a deleted place for good;
  neither is offered in a picker. The server looks the key up first, and checks the place before it answers the repeat
  of an add: so it can say this of a key that did add its bottles (the place was emptied and deleted since). A photo
  that may have been added is therefore asked about by its key (`POST /bottles/lookup`): it shows as added, or its place
  can be changed, but not before the try whose answer was lost can no longer be running (`ADDING_AT_MOST_MS`). Every
  other refusal of such a photo (401, 403, 404, 408, other 409s, 413, 422, 429 can come before the server looks the key
  up) keeps it as **May have been added**: the reason and the unsure wording, no **Leave out**,
  its wine and place unchanged, and **Look in my cellar**. A passing refusal (401, 403, 408, 413, 429) leaves it
  ready for **Try again** with the same body and key. A refusal a retry would only meet again (another 404 or 422, a 409 but
  "spot taken", such as "added, and no longer in the cellar") says that the server answered but whether it was added
  cannot be told; the photo is no longer counted as ready, and after a look in the cellar **Put this photo aside**
  (asked first) sets that photo alone aside: not added from this batch, and counted as put aside in the summary.
- **Saving once.** **Add N bottles** adds each photo as one `POST /bottles` with its own idempotency key, made with the
  photo and never changed (the same uuid as its `sessionItem`), its photo (`imageId`), count, price and date. A new
  wine is created once and reused by the photos counted with it. The result is per photo: **Added**, **Not added**
  (the server refused it: nothing was added; it can be corrected and tried again) or **May have been added** (no
  answer: frozen, and **Try again** sends the same key, so it cannot add twice). A new wine made on a try that did not
  add is that photo's wine from then on: its wine can no longer be changed, so a second try never makes a second
  wine. The wine sent is always the one chosen now (`effective`), for a photo counted with another too, never an id
  kept from an earlier try. An answer to a key the server knew shows what it added the first time (`replayedDifferent`, as the single
  scan says it), on the card and in the summary. What the button counted is what is added: the photos are fixed at
  the press, no wine, place, count or confirmation changes while it adds, and a photo that becomes ready meanwhile
  waits for the next press. A photo not read, without a wine or without a decided vintage is not added and stays in
  the list. A missing year is never guessed.
- **The summary** says what was added, placed and left without a place, what may have been added and what was not.
  Every added bottle without a spot (the place filled meanwhile, or no place chosen) is named, "Photo 2 · Producer ·
  Wine", with **Choose a place**: a free spot puts it there (`PATCH /bottles/:id`, `moveBottleTo`, with the batch's
  household); a failure says why and can be tried again. **Open cellar** and **End batch** end the batch and send the server its counts (`POST …/complete`, counts only, best
  effort).
- **Whose batch.** One person and one household: a switch of either, a sign-out, a session that ends or a refusal of
  the person drops it with its photo files (`scan/scope.ts`, the wipe list, `auth/person-recovery.ts`), also while a
  reading or a save is on its way. Leaving the household in the app warns first (`features/account/batch-warning.ts`). Every request names the batch's household (`household`, R-NAT-7).
- **Closing the app** does not end it (`scan/batch-kept.ts`, [KEPT-BATCH.md](../../docs/mobile/KEPT-BATCH.md)): every
  change goes to a sealed copy on the phone, and the app asks at the next start whether to go on with it
  (`features/add/kept-question.tsx`), as Bulk Scan does. Opening it sends no photo and adds no bottle.
  That no photo is read twice and no bottle added twice, wherever the app is closed, is proved by `scan/batch-continues.test.ts`. When the phone cannot keep it (no room), the screen says so. A working
  photo left on disk after the app was killed is deleted at the next start (`photoFiles.sweep()` in `runtime.ts`,
  before the first screen), or by a wipe before that.

### Profile and account (WP8)

The Profile tab (`src/app/(tabs)/profile/`: thin route files; the screens and their logic in
`src/features/account/`). The behaviour and the words are the web's Profile (`apps/web/src/features/account/*`, the
`profile`, `feedback`, `onboarding` and `errors` messages); what only the app says is in `mobile/profile.*.json`.

| Screen                   | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profile/index`          | The profile photo (shown, taken or chosen, replaced, and taken off), name and e-mail; the active household and "Your households"; "Your wine" (Wishlist, My ratings, Taste profile, Insights); language, sign-in and security (WP1), label reading (WP3); **Help improve the shared wine list**; feedback, privacy policy, terms and support; **Download my data** (`GET /export`, the iOS share sheet); sign out; under "Danger zone", **Delete my account**; the app's version. Pull to refresh. |
| `profile/name`           | `PATCH /me { displayName }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `profile/language`       | English or Dutch: the app switches at once (`useLocaleChoice`) and `PATCH /me { locale }` saves it in the profile. When saving fails the app keeps the language and offers to save it again.                                                                                                                                                                                                                                                                                                       |
| `profile/households`     | Every household with my role and its size; **Switch** makes another active (`PUT /households/active`).                                                                                                                                                                                                                                                                                                                                                                                             |
| `profile/add-household`  | Start one (`POST /households`) or join one with a code (`POST /households/join`); it becomes the active one, as on the web.                                                                                                                                                                                                                                                                                                                                                                        |
| `profile/household?id=`  | Any of my households (`GET /households/:id`): members, owners first. Owner: an invite code through the iOS share sheet (`POST /households/:id/invites`), removing someone, deleting the household (its name typed). Anyone: leaving, unless that would strand it.                                                                                                                                                                                                                                  |
| `profile/feedback`       | `POST /feedback`: a category, the person's words, optionally where and a coarse device line ("iPhone · iOS app") they tick.                                                                                                                                                                                                                                                                                                                                                                        |
| `profile/delete-account` | Deleting the account, complete in the app (below).                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

- **The legal pages** (privacy policy, terms, support) open in the in-app browser (`expo-web-browser`) at the
  configured API origin, which is the web app's, with the paths of PR #278 (`/privacy`, `/terms`, `/support`) and
  `?lang=` in the app's language. No host is written in the code. Until #278 is merged and deployed, the in-app
  browser shows whatever the web answers for a page it does not have.
- **Another household** (switching, creating, joining, or the active one left or deleted): the new `Me` goes into the
  cache and every answer of the other households is dropped (`afterSwitch` in `features/account/cache.ts`, which calls
  `dropOtherHouseholds`; the root layout does the same for a switch made on the web). The Places and Profile stacks
  are keyed by person and household, so both start again on their first screen; Home is one screen and reads the new
  household. The Cellar tab's stack (WP4's `(tabs)/cellar/_layout.tsx`) is not keyed: it holds only its list, which
  keys its own state by person and household; a wine's page and History open above the tabs, so they are not open
  while Profile is. A screen added to that stack later needs the same key. A scan in progress is
  bound to the household too: the new `Me` in the cache drops a draft of the other one (`src/scan/scope.ts`, WP5).
- **After leaving or deleting a household**, the server forgets an active household I am no longer in. When others
  remain, the first becomes active (`settleActive`), so the guard does not send a person with households to
  onboarding; with none left, onboarding follows (WP7).
- **Writes** go through the Places runner (`features/places/writes.ts`, over the one write runner, `src/api/write-runner.ts`): one at a time, never resent by the app,
  `Me` and the members fetched again after one went through, dropped when the screen, person or household changed.
  A switch, a rename or a language done twice is the same result. A removal, a leave or a household deletion that
  went through is remembered, so when only settling the active household after it failed, "Try again" only settles;
  one that may have gone through and is answered 404 the second time is done (`createRemovals` in
  `features/account/writes.ts`). A household made or joined that could not be made active yet (a 429, say) is only
  made active by "Try again"; a create or join whose answer was lost first looks for a household that was not there
  when the screen opened, before it sends again (`createHouseholdAdder`, `appeared`). The onboarding step keeps
  the same rules for a person with no household (`features/onboarding/household.ts`); Profile has its own because it
  always makes the new household active and matches a new one by its name. Both use `api/households.ts` and
  `api/me.ts`. Feedback whose answer was lost says it may have arrived and
  that sending again could send it twice. An invite whose answer was lost only leaves an unused code.
- **Helping the shared wine list** (`contribution.ts`, `contribution-section.tsx`): the web's own part of Profile, over the
  same `GET` and `PUT /catalog-contribution` ([CATALOG.md](../../docs/CATALOG.md), "Catalogue learning"). The server says
  whether it collects, whether I chose (`contribute` is null until I do) and whether my wines count (`active`); the app
  only shows it. It is not there while nothing is collected. A choice that cannot be read says so, with "Try again"; that
  includes a 404 of the hosting platform during a deploy, since only CELLR's own answer means that there is no choice. After a lost answer the choice is read again: saved after all, or the app says that it
  may have been. While my wines count, the scanner says so under the viewfinder and adding by hand at its last
  step; when that could not be read, both say that (`contribution-note.tsx`). It is the person's choice, so the
  request names no household and a switch made elsewhere cannot refuse it (`PERSON_WRITES` in the domain).
- **The profile photo** of a person and of the members of a household is fetched with the bearer token and the
  person in its headers, as every picture, and kept in no cache (`avatar.tsx`); the token goes only to an avatar's own path on the app's server
  (`avatar-source.ts`).
- **A new profile photo** (`avatar-photo.ts`, on the flow a label photo uses too, `features/photo/photo-save.ts`).
  The person places it in its circle on Profile itself, the web's framing step (`photo-placer.tsx`; the arithmetic in
  `placing.ts`): a finger moves it, two fingers or the − and + buttons zoom it, up to three times, and VoiceOver has
  actions for all of it. What is in the circle's square is kept: one JPEG of at most 512 pixels, drawn anew, so without
  the location or any other metadata of the original (`device/camera.ts`, `takeSquare`), which is deleted before the
  placing starts. The step lies in the page and not in a sheet: iOS drops one that opens while the photo picker is
  still closing. The library needs no permission; the camera's text
  (`app.config.ts`) says that it is also used for this. The file is in the scanner's registry: deleted once saved,
  dropped or left, and by the wipe. It is sent for the person it was taken by or not at all. It goes to CELLR's server
  only and is not an AI feature, so no AI consent is asked.
- **Download my data** (`export.ts`): the active household's data, as the web's button gives it, written to a folder of
  the app's own cache, shared with React Native's `Share` (no package more), and deleted when the share sheet closes.
  The file is registered before it is written, so a sign-out in between deletes it too; the folder is swept with the
  photo folders at a wipe.
- **The server's refusals** are the web's sentences, translated (`errors.known.*`): not the owner, the last owner, a
  wrong invite code, and so on. Leaving is not offered as the only member or the only owner (the web's rule, with its
  words).
- **`ApiClient.delete` with a body** (`src/api/client.ts`) was added for `DELETE /me { email }`, under the same
  rules as the others; `ApiClient.put` (WP4) serves `PUT /households/active`.

**Deleting the account** (App Store guideline 5.1.1(v); `features/account/delete-account.ts`). One tap from
Profile, under "Danger zone". The screen says, before anything happens, that it is immediate and cannot be undone,
what goes (the sign-in, name and photo, favourites, ratings and notes, Sommelier chats, feedback, bottle photos shared
with the library, and since migration 0085, in every household, also one shared or left, the label photos the person
took and the notes only they wrote; a library picture made from their photos is taken down), what stays (households
shared with others keep their cellars and bottles, with a drawn bottle where the person's photo was, and what was filled
in about a bottle; a note someone else also wrote in; notes from before CELLR recorded who wrote them, also the person's own), that it can take more than one try, and per household what will happen to it, by the server's own rule (`deletionPlan`). It is
confirmed by typing the account's e-mail address, as `DELETE /me` asks.

- A household that blocks it (the only owner, others still in it) is named, with a button to that household's
  screen, where its members can be removed or it can be deleted. The server's 409 names them the same way.
- Before the request is sent, the install marker is taken away (`markEnding`): if the app is killed while the server
  deletes, the next launch deletes the stored session instead of opening a deleted account. After a refusal that is
  certain (a known code on a 4xx other than 404: 409 only owner, 422, 403, 429, and 409 `ACCOUNT_NOT_DELETED`, which
  the server sends only when Supabase Auth certainly refused to delete the sign-in, or when taking the person's content
  out is not finished yet: the screen shows the server's sentence and **Try again** carries on) it is put back (`callOffEnding`),
  with the "cleaned" marker, so the next launch is still signed in. Not when a sign-out began before or during it (a
  begun sign-out is never undone), not after a wipe, and not after anything else: no answer, any 5xx whatever its
  sentence, a 404, or a code or status the app does not know (the deletion may still be under way).
- Deleted: the whole device is wiped through the session manager (`session.wipe()`, as a sign-out: the Keychain item
  and every cleaner), the guard shows the sign-in screen, and an alert over it says the account was deleted. No
  `POST /auth/sign-out`: the server has ended that session already.
- No answer: the app asks Supabase Auth, once, to renew the session. Deleting an account deletes its sessions, so a
  refused renewal means the sign-in is gone: the session manager wipes, and the alert says the person was signed out
  and that the account was deleted or its sign-in ended. A renewal that works means the account is still there; the
  screen says so and the person may try again. Offline for that too: the screen says plainly that it is not known,
  with **Check again** and **Sign out of this iPhone**. Nothing is resent behind the person's back.
- **Not covered:** after no answer whose check found the sign-in still there, the marker stays away until the next
  wipe, so the next launch is signed out. A request still running on the server after the app gave up (20 seconds)
  can be checked too early: the check then
  says the account is still there and deleting finishes on the server; the next renewal is refused and signs the
  person out. That Supabase Auth refuses the refresh token of a deleted user, and that iOS sends a body with
  `DELETE`, is how the platforms are documented, not yet seen on a device.

### Friends, sharing and recommendations

The web's `/friends` and `/friends/[userId]`, over the tabs at the same addresses (`src/features/friends/`), on the
existing `friends/*`, `sharing`, `recommendations/*` and `me/handle` routes. People reach it from **Profile**
(Friends, under the account), from **Home** (a card, only when a request or a new recommendation waits) and from a
wine (**Recommend to a friend**, only with at least one friend). The five tabs stay as they are.

**One switch**, `EXPO_PUBLIC_CELLR_FRIENDS` ("Configuration", below), asked in one place (`switch.ts`): off, the
screens are not in the stack, nothing leads to them and none of these requests is made. It is off in the production
profile until App Store guideline 1.2 is met (`docs/mobile/STORE-SUBMISSION.md` §7, gate 28).

- **Rules shared with the web** (names, the code's spacing, what waits, the filter, equal sharing choices) are in
  `packages/domain/src/friends.ts`, which both import. The app's own are in `model.ts`, its built sentences in
  `copy.ts`.
- **Writes** go through the app's write runner (`writes.ts`), one at a time and never resent by the app. After a lost
  answer the screen says what a repeat does: nothing twice, except perhaps a recommendation (below). "Not there any
  more" fetches the lists again; after a lost answer it means that try did it.
- **Recommending** (`recommend-send.ts`, `recommend-store.ts`): one request per friend, all with the submission's one
  `key` and the household whose page it was sent from; after a switch of household the rest is not sent. After a failure
  the sheet says who has it and who may have it, and keeps the rest and the text. Whoever may have it gets the same
  again only by its own button, with a warning; until that is clear the text cannot be changed, because the key makes
  the server answer a repeat with the first delivery. What is not finished is held outside the page, per person,
  household and vintage: a page that is left and opened again says so and goes on with the same key. It goes when
  everyone has it, with **Stop this recommendation**, and with every wipe. A server with migration 0086 delivers a
  repeat once; the app cannot see which server it talks to, so the warning stays. At most 40 friends can be ticked, the
  hour's limit, and a refusal for that limit says so.
- **Sharing** (`sharing.ts`): **Save** reads the newest settings first and puts only what was changed here over them, so
  an old form cannot switch on what was switched off elsewhere. When the same setting changed on both sides it asks.
  One round trip between that read and the save remains in which another device could save.
- **Whose data it is.** Every answer is keyed on the person, in memory only, and goes at sign-out. A person found by
  search stays in that card and is not cached.
- **What a friend shares** (`cache.ts`, `useFriend`) can be switched off at any moment, and the app is not told. So their
  page shows only an answer that came in this visit: opening it, or coming back to the app, asks again and shows
  nothing until the answer is there, also offline. A read that was on its way when the app left does not count. Nothing is kept once it closes. While it stays open it shows what it
  read; pulling down reads again.
- **When a friendship ends.** When I remove someone, their page, their entry, their recommendations and my picks of them
  go as part of that write, once the server said yes: also when the screen was left, and before the lists are read
  again, which may fail. When they removed me the app only learns it from its next answer; a refused read of their
  page then clears the same things. Until such an answer comes, their name and recommendations stay in the lists.
- **Seen.** Showing the recommendations marks them seen; "New" stays until the screen closes.
- **Report or block** (`safety-sheet.tsx`, `api/safety.ts`), on a friend's page and under each note they share, on a
  found person, on requests both ways and on a recommendation, also on Home: the web's sheet and words. The sheet cannot
  be closed while something is on its way, so that a failure is always told. Reporting is the app's one form
  (`features/report`, below). Blocking says beforehand what ends and that the other is not told. It forgets them as
  removing a friend does (`blockAndEvict`), and also takes away a person found by search. When no answer came, the list
  of blocked people is read first: with them in it, the block is there. **Blocked people**, at the bottom of Friends,
  has **Unblock**, which says that the friendship does not come back. A server without migration 0086 gets "not available
  yet" (`SafetyNotReadyError`, a definite no).

### Report

One form for all reports (`features/report/report-form.tsx`): a reason, optional words, and who gets it. `report.ts`
decides where it goes:

- `POST /reports`: a person, a recommendation, and a written tasting note, of a friend or of a household member.
- `POST /feedback`: another member's label photo, and a tasting without a note. The server has no kind for those. It holds
  ids, the reason and the reporter's words, never the item's words or picture.
- A household member's note goes to `/feedback` too when the server has no migration 0086, or not even the route.

Reporting household content does not depend on the friends switch. After a lost answer the form says that a report that
arrives twice is no problem: the server keeps the first while it is open. It does not say that one was there already, so
"you reported this already" is what the app remembers since the start or the sign-in, in memory only.

### Wishlist, my ratings, taste profile and Insights

Four screens over the tabs (thin route files in `src/app`; the screens in `src/features/{wishlist,ratings,taste,insights}/`,
what they share in `src/features/mine/`). Behaviour and words are the web's (`apps/web/src/features/{wishlist,ratings,taste,stats}`;
the `wishlist`, `ratings`, `taste` and `insightsPage` messages); what only the app says is in `mobile/mine.*.json`. The
web's rules that are plain calculation moved to `packages/domain` (`stats.ts`, `journal.ts`, `taste.ts`, `wishlist.ts`,
`rating-insights.ts`) and both clients use them.

**The ways in**: Profile, under "Your wine", has all four. Home's figures lead to Insights and its "Your ratings" row to
My ratings; the taste profile leads to the ratings and back.

| Screen          | What                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `wishlist`      | `GET /wishlist`: each wine with its vintage or any, the most it should cost, how many are in the cellar and a note. **Edit** (`PATCH /wishlist/:id`) in a sheet; **Remove** (`DELETE`) at once, with **Undo**; **Bought it** opens add by hand with the wine and vintage filled in, and once those bottles are saved the wish comes off the list.                                                                                                                  |
| `wishlist/add`  | The add flow's own catalogue search or by hand (`features/add/which-wine.tsx`), then vintage, highest price and a note: `POST /wishlist`, after `POST /wines` for a wine the household does not know.                                                                                                                                                                                                                                                              |
| `ratings`       | `GET /tastings/mine`: the numbers, the best wines, how the stars fall, what the ratings say (from `GET /taste-profile`) and every tasting, to search, order and narrow. An entry opens its wine; **Edit rating** opens the wine page's tasting sheet in place.                                                                                                                                                                                                     |
| `taste-profile` | `GET /taste-profile`: my answers and the trend of my ratings on four gauges, the kinds, regions and grapes I rate highly, all or per kind of wine. **Edit** saves every answer at once (`PUT /taste-profile/preferences`).                                                                                                                                                                                                                                         |
| `insights`      | `GET /stats`: what is in the cellar, spent and worth, the value by month, when it is ready, what was drunk and loved; and the cellar's other figures (`cellar-figures.ts` in the domain): litres, average price and price bands, the bottles worth most and that cost most, spending per year, the pace and how long the cellar lasts, and vintages. Each says what it leaves out. `GET /cellar` only feeds the timeline of windows; the page is whole without it. |

- **Writes** go through the one write runner and are tried again only by the person. None of these routes takes an
  idempotency key (`features/wishlist/writes.ts`). After an add or an Undo whose answer was lost, the wishlist itself is
  read: it went through only when the wish there has the same wine, vintage, note and highest price; another member's
  wish for that wine is a refusal. Other details are sent only after that check; when there is a wish for the first try's
  wine and vintage by then, whatever its note says, the screen says so and keeps what was typed. An add stays with the screen, person and household it began in, checked
  before each of its requests; an edit and a removal stay with the household. An edit sends only the fields that were
  changed. A removal that finds nothing is done.
- **Data**: the kinds `wishlist`, `journal`, `taste` and `stats` in `src/api/keys.ts` are keyed by person and household,
  are fetched again after a bottle changed, and go with the rest at sign-out and at a household switch.
- **States**: loading, empty with one next step, offline, failed with **Try again**, and stale over what was there.
  When only the taste read fails, My ratings shows a line in place of what the ratings say.
- **Charts** are drawn with react-native-svg and plain views in the theme's colours. For VoiceOver each row or column
  is an element with its figures in words, and the value over time is one adjustable element: swipe up or down
  through the months. A finger that slides over it, or taps it, reads a month: its amount stands above the line and
  rolls along, with a light tick for each month (`features/insights/value-scrub.ts`). A month whose bottles had no known value says so, instead of an amount of nothing, and breaks the line: no zero and no line across, a dot for a month alone between two such months, and a line of text that says what the gap is. Columns become rows at large
  text sizes. Nothing else animates.
- **Left out**: "Not buying it? Save to wishlist" after a scan (the scanner's files were being changed elsewhere), a
  scan button in the wishlist's add flow, and ways in from the Cellar tab.

### Bringing the old Wijnkelder app's cellar over

`/import`, from Profile → Your data and from an empty cellar (`features/import`): the web's importer on the iPhone, with
the domain's own parser, on the web's route (`POST /api/v1/import/wijnkelder`).

- **The file.** The old app is a web page on the home screen; its backup is a `.json` file that the person saves to the
  Files app (the four steps on the first screen). It is chosen with expo-file-system's file picker, so there is no new
  module. iOS gives the app a copy: it is moved to `<caches>/BackupImport`, a folder every wipe and every start empties,
  read, and deleted at once, whatever comes of it. It is read a megabyte at a time and the label photos, most of its
  size, are left out while they pass (`features/import/read.ts`), so no more than the backup without its photos is ever
  in memory; after each megabyte the screen gets its turn. A file above 150 MB is not read; a slimmed backup above 3.5 MB (bytes, not characters; the web's limit too)
  is not sent. That a backup is being read is kept in the same Keychain item as below: when iOS ended the app meanwhile,
  the next visit says so. A picker that fails says so; only closing it is silent. **Not proven**: the time and memory
  a large file takes on a real iPhone.
- **Nothing is written before the confirm.** A dry run on the server gives the review: the counts, what was understood
  only partly, what is left out, the scale of the old scores (the old app's were out of 100, in whole stars; a file
  changed by hand keeps a tenth of a star), and what never comes over: label photos, classifications, alcohol
  percentages and the log of bottles added or removed.
- **More than bottles.** With migration 0091 the wishlist and the own current values come along; without it the server
  says that they stay behind. A wish that is on the list already and an own value that is there already are never
  replaced. CELLR keeps one own value per vintage, so one is only taken when every bottle of it in the file had that
  value; else each value goes in the note of its own bottles. What CELLR has no field for becomes a line in the bottle's note, in the app's language (`language` in the
  request): grapes, the own drinking window, the occasion, whether they would buy it again, and the rack's name for a bottle
  without an exact spot. The person's own words are never shortened for such a line. When
  the old app counted in another currency than the household, prices paid keep that currency, own values and wishlist
  prices go into the notes, and the review says so: nothing is converted. A file that does not say its currency (the old
  app always does) is read in the household's, and the review says that too.
- **Never twice without asking, with migration 0091 on the server** (the dry run's answer says so: `once`). The review
  has a key that goes with every try of it. The server knows the file again (by a fixed part of it, `wijnkelderFileText`
  in the domain, so also from an older or newer build), also when another member or the website brought it over, and
  refuses it (409) until the person saw that import and ticked it. After a lost answer the app asks
  what became of the key (`GET /import/wijnkelder?key=`): in, being written, or not in, and then it may be tried again
  at once: with the same key it never comes in twice. Nothing is kept on the phone.
- **Without 0091** the server adds everything again for every import (register: R-IMP-1). So the app sends
  once and never resends (only a refused token is renewed and the request sent again, as everywhere); compares the
  backup with `GET /cellar` before the review and again right before the send, with `GET /me` before and after each
  look, so that it is never another household's cellar; and remembers in a Keychain item
  (`cellr.imports.<environment>`: person, household, a fingerprint, when it was sent, for how long the server may be
  busy with it, whether an answer came) which files this phone sent. Anything found has to be ticked first.
- **A lost answer, without 0091,** leads to a step without a second try: "Look in my cellar". It concludes nothing while the
  server may still be working on it: until 75 s after the phone gave up (not after it began: a wait for a token, a
  renewal and the upload come first), as the route may run for 60. The server can still take everything back until
  then, so all bottles there is "look again in two minutes". After it: all there is done; a part, or opened bottles that
  stand in the cellar as full, is said so and never offered again; only empty new places is said so and has to be ticked;
  nothing at all may be tried again. An import may take 65 seconds here. A lost answer is also every answer that is not
  in our server's own words: the hosting platform cuts a function off with a 504 in our own error shape, and the client
  makes INTERNAL, "may have happened", of anything that is not (`ownErrorOf` in the domain; so for every write). The
  time is counted on a clock that cannot be set (`features/import/marks.ts`): the phone's own is only used for a mark of
  an earlier launch, and when it stands before the mark the whole time is waited again. Set ahead between two launches
  it ends that wait early; the question before a second send stays.
- **It belongs to one person and household**: a switch or sign-out starts the screen again, the household is named in the
  request (R-NAT-7), and what comes back for the one before is dropped.

### AI consent (WP3)

Stacked on the server's consent (PRs #276 and #294, `packages/domain/src/ai-consent.ts`). Only the purpose `wine`:
the Sommelier is not in v1. The routes are `src/app/consent.tsx`; the screens and their logic are in
`src/features/consent/`; the requests and the reading of answers in `src/api/consent.ts`.

- **The text is the shared catalogue's.** The screen shows the web's `aiConsent.wine` (copied by
  `pnpm mobile:messages`): what is sent (the label photo, a shop photo, a wine's details for a profile or a value),
  to whom (OpenAI), why, and what happens without it (wines can still be filled in by hand). The version a grant
  sends is that text's own `aiConsent.wine.version`, in the language shown, so the app sends only the version it
  really showed. When the server asks for another version (`requiredVersion`), the app cannot show that text: it
  asks the person to update the app and sends nothing.
- **One place for the contract.** `api/consent.ts` builds every change (`consentChangeBody`: `PATCH /me` with
  `aiConsent` alone, strict: a grant `{ purpose, given: true, version, revision, generation, userId }` with the
  version of the text shown, the revision and generation of the view the person saw and the account the screen was
  shown to; a withdrawal `{ purpose, given: false, userId }`), reads every refusal of one (`consentRefusal`: the
  text changed, the record or generation moved on, not yet, signed in as someone else now (`PERSON_CHANGED`), `CONSENT_REQUIRED`), and
  reads `GET /me`'s `aiConsent` by hand (anything it cannot read counts as no consent).
- **Every request says this build knows about consent** (`x-cellr-ai-consent: 1`, `CONSENT_AWARE` in
  `api/client.ts`, also on the sign-out call and the picture requests). Without it the server treats the app as an
  older build: reason `ai-off` instead of `consent`, and a 403 that says to reload or update.
- **Every request names its person** (finding H5: `x-cellr-person: <user id>`, the domain's `CLIENT_PERSON_HEADER`, sent from `api/client.ts`),
  built in the one place the headers are built and taken from the same session as the token: the session manager
  answers `person(accessToken)` for a token it issued in this generation, so a token and a person of two accounts
  are never sent together. The sign-out call and the picture requests (`features/cellar/image-source.ts`, a
  `PictureToken` read with its person) are named too. A token the session can no longer name (signed out, or
  someone else signed in meanwhile) is not sent at all: no request ever goes out without the header, also after a
  refusal or while an account switch is handled. The server's refusal, a 409 `PERSON_CHANGED` recognised by its code alone (never by its
  sentence), becomes `PersonChangedError`: never retried, the scan and its photo are dropped (`scan/flow.ts`), and
  the runtime drops what was kept for that person and reads `GET /me` again (`forgetPerson`, `api/query-cache.ts`).
- **No generation, no choice.** A view whose `generation` is null means the server cannot record a choice yet: the
  screen says so ("Your choice about the AI can't be saved yet.") and sends nothing, neither a grant nor a withdrawal;
  the scanner offers adding by hand.
- **Signed in as someone else now** (409 `PERSON_CHANGED`, also for a `userId` the strict `PATCH /me` refuses): everything the app holds of the person the screen was shown to is dropped
  (every query key starts with the person) and `GET /me` is read again for whoever is signed in. For any refusal of
  the person header the app starts over (`auth/person-recovery.ts`): the scan and its photo are dropped, the
  verified person's `GET /me` is fetched with the session's own token and put in the cache, and a second
  `PERSON_CHANGED` (or an answer about someone else) ends the session. Nothing refused is sent again by itself.
- **The gate** reads `GET /me` afresh before every photo (also "Try again" and "Read it again"), for the person the
  photo is for, in the session it was asked in. Only a current consent lets the photo go; never asked, withdrawn,
  outdated, unreadable, or a withdrawal still unsure: the photo is kept, nothing is sent, and the scanner asks. A
  withdrawal tapped after the gate said yes stops the photo too: right before every send (after the file reads, a
  token renewal, and before the retry after a 401) the flow checks that no withdrawal was tapped since. A
  `GET /me` that fails fails the read (nothing is sent; "Try again"). **The exception, outside production builds
  only:** a server that sends no `aiConsent` at all does not know consent yet (before #294 is deployed): photos go as
  before WP3, with the web's notice of where they go, and the consent screen says the choice cannot be saved yet. **In
  a production build** (`EXPO_PUBLIC_CELLR_ENV=production`) a missing or unreadable `aiConsent` is no consent: no
  photo is sent and adding by hand is offered (release gate 27 in `docs/mobile/STORE-SUBMISSION.md`).
- **The server's own refusal.** A scan answered with reason `consent` (withdrawn on another device after the gate
  read `GET /me`) is handled like the gate's "no": the photo is kept and the scanner asks. Any `CONSENT_REQUIRED`
  (403) reads as the web's sentence (`errors.CONSENT_REQUIRED`) wherever an error is shown; asking for a wine's profile
  or value answers it by showing the consent text on the wine's page (`features/cellar/insight-ask.ts`).
- **Asked at first use, equal choices.** Over the photo just taken, the scanner shows the whole text with **Allow**
  and **Not now**, the same kind and size. **Allow** saves the consent and reads that photo (the gate is asked
  again); **Not now** ends the scan and opens adding by hand. Profile → **Label reading** shows the status and date in
  its row, and the same text: Allow and Not now while it is not current (never asked, withdrawn, outdated),
  **Withdraw** while it is.
- **Never repeated, never for someone else.** A grant is sent once, with the revision the person saw. After any
  failure, `GET /me` is read again (the cache is never trusted about consent after a refusal) and the person decides;
  nothing is resent. A change is sent only for the account the screen was shown to, in the session it opened in;
  another sign-in since, or an answer about someone else, drops it unseen.
- **An unanswered withdrawal is not certain.** A withdrawal counts from the tap: from then on no photo goes. When
  no answer comes, the screen says it may not have arrived, keeps photos back, and offers **Withdraw** again or
  **Allow**. Only an answer to the withdrawal, a `GET /me` that says consent is not current (`settleFromAnswers` in
  `scan/consent-gate.ts`: any `GET /me` in the cache, the root layout's at launch included) or a successful new
  grant settles it; a later failure never does, however certain, because an earlier attempt may still have arrived.
  A Keychain item that cannot be read, or a write that failed (tried again before the gate decides), counts as unsure
  for everyone not settled in this launch; adding by hand does not depend on it. It is kept per person, so another person on the
  phone never inherits it, and in a Keychain item of its own (`cellr.ai-unsure.<environment>`: a list of user ids,
  nothing else), so a restart does not forget it: the next launch loads it before the gate decides. The item is wiped
  with everything else (`wipe.ts`, cleaner 5).
- **Not here:** the Sommelier's consent; a shop photo (not in the app yet).

### Against the contract as written

- **Renewal** is done by this client's session manager, not by supabase-js. Two renewers for one single-use refresh
  token is how a session gets ended by accident. `autoRefreshToken: false` stops only supabase-js's timer: a client
  that kept a session would still renew it by itself inside `refreshSession` when it is within 90 seconds of expiry,
  and then renew the token it was given as well. So every Auth call gets a fresh supabase-js client that holds no
  session (`src/auth/supabase-gateway.ts`), and `supabase-gateway.renewal.test.ts` runs the real supabase-js against a
  fake Auth to prove one `/token` call per renewal. The contract's rules are kept: renew before a call inside the
  last minute, once more on a 401, single-flight, Keychain first.
- **Sign-out** goes through the API route, as the revision of the contract asks, and handles its 401.
- **The PIN's keys** (`features/security/pin-pad.tsx`), at sign-in and under Security: round, raised, giving under the
  finger. A wrong PIN shakes the dots and is felt; under Reduce Motion they only turn red (`pinRefused` says which
  answers are a wrong PIN; a lost connection is not).
- **PIN** (WP1): sign-in through the native branch of `POST /api/v1/auth/pin` (contract §3.1.1, S4), and the PIN set,
  changed or switched off with `GET`/`PUT`/`DELETE /api/v1/me/pin` and the bearer token. Someone without a PIN is
  offered one the first time they reach the tabs (`features/security/pin-offer.ts`): once per install, whoever signs in,
  remembered as an empty file that says nothing of whom. **Not now**, the cross and a swipe skip it for good. Over an
  open sheet or the keyboard it waits for the next launch; for someone who has a PIN the file is written at once.
- **"Not on the list yet"** is as the contract says (§3.1 step 3, S5): it is shown for exactly the answer Supabase
  Auth gives when the sign-up allow-list refuses a new address (`500`, `unexpected_failure`,
  `Database error saving new user`), with the web's own wording from `@cellr/domain`. Any other failure to send a code
  gets the general error, and no CELLR route is called. That the hosted Auth gives this answer is unverified until E2.

## Configuration

Five variables inlined into the bundle, named here and never valued in the repository. Everything prefixed
`EXPO_PUBLIC_` is readable by anyone who has the app, so only public values belong in them.

| Variable                               | What                                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_CELLR_ENV`                | `local`, `staging` or `production`. Production only in a release build, and only with production's own hosts (below)                                      |
| `EXPO_PUBLIC_API_BASE_URL`             | The origin of the CELLR API of that environment (no path). `https`, except for `local`                                                                    |
| `EXPO_PUBLIC_SUPABASE_URL`             | The Supabase project of the same environment                                                                                                              |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | That project's publishable key (public by design): `sb_publishable_…`, or a legacy key whose role is `anon`. Anything else is refused                     |
| `EXPO_PUBLIC_CELLR_FRIENDS`            | `on` or `off`: whether this build has the friends area. Unset: off in `production`, on elsewhere. Any other value: off in `production`, refused elsewhere |

The production guard works in both directions, on the SHA-256 of each URL's host in `PRODUCTION_HOST_SHA256`
(`src/config/env.ts`). It holds hashes only, so no production host appears in this public repository.

- A build that is **not** production refuses either production host, for either URL, whatever else is set.
- A **production** build accepts for each URL only production's own host: the API URL must hash to production's API
  host and the Supabase URL to production's Supabase host, over `https`. Anything else, a staging host included, is
  refused.
- A production environment in a development bundle (`__DEV__`, such as Expo Go or `expo start`) is refused too.
  Production is for release builds only.

`src/config/env.test.ts` tests both directions with made-up hosts. The host is compared as DNS names it; see "Which
environment the phone can reach", below, for what the guard does not catch.

Two more variables are read by `app.config.ts` when a build is configured, and are not inlined into the bundle:

| Variable               | What                                                                                                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CELLR_APP_VARIANT`    | `development`, `preview` or `production` (unset); each profile of `eas.json` sets its own. The first two add `.dev` or `.preview` to the bundle identifier                                          |
| `CELLR_EAS_PROJECT_ID` | The EAS project id, once the app is linked to the owner's Expo account. Set in the shell that runs `eas` (it does not read `.env.local`); on EAS's own machine `EAS_BUILD_PROJECT_ID` says the same |

The name people see and the bundle identifier are in one place, `src/config/app-name.json`. `app.config.ts` uses the
name (`APP_NAME`) for the Home Screen and the permission prompts, and the app's own copy writes it as `{app}`. **The
identifier there is a placeholder** (`com.example.…`) until the owner has decided it, and no build starts with it. The
bundle identifier, the slug (`winecellar`) and the URL scheme (the bundle identifier) become permanent once an App Store
Connect record or an Expo project uses them; neither exists yet. The Keychain item (`cellr.session.<environment>`,
`src/auth/token-store.ts`) and the install marker (`cellr-installed`) keep the proof's names: renaming either needs a
migration that moves the stored session, or a phone that runs the proof is signed out and its old item is left behind.
Renaming the cleaned marker (`cellr-cleaned`) only has the next launch run the cleaners once more.

`eas.json` has three build profiles:

| Profile       | For                                                                                                                                          | Environment | Friends area |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------ |
| `development` | A phone registered with Apple, without TestFlight. Not needed for build 1, and not a development client (`expo-dev-client` is not installed) | staging     | on           |
| `preview`     | TestFlight                                                                                                                                   | staging     | on           |
| `production`  | TestFlight and the App Store                                                                                                                 | production  | off          |

Each reads the three addresses and keys (`EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_SUPABASE_URL`,
`EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) from the EAS environment of its own name. None of the profiles has run: that
needs the owner's Expo and Apple accounts, step by step in `docs/mobile/FIRST-BUILD.md`.

**A build that is not ready does not start** (`src/config/build-check.ts`, called by `app.config.ts`). It names every
variable that is missing, still a placeholder, or of the wrong environment, and never a value. Production with
staging's hosts is refused, and so is the other way round, by the same rules the app applies when it opens. On your own
computer the three EAS variables can only be judged once EAS has fetched them; on EAS's machine everything has to be
there. To know before a build is spent:

```bash
npx eas-cli@latest env:exec preview "pnpm build:check preview"   # in apps/mobile-expo; builds and uploads nothing
```

Expo Go, the tests and `expo export` set no variant and need none of this.

Copy [`.env.example`](.env.example) to `.env.local` in this directory and fill it in. `.env*` files are ignored by
Git. Never put a service-role key, an `sb_secret_` key, any other server variable or a production URL in it: the
repository is public and so is the bundle.

## Run it on an iPhone with Expo Go (free)

Expo Go is a development aid: it runs the JavaScript from your computer inside Expo's own app. The App Store version
is free and needs no Apple Developer membership, no EAS build and no `eas` command
([Expo's own account of free and paid](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid)). It is
**not** the packaged build the device comparison measures (protocol §7.1). These steps were run on a physical iPhone on
2026-12-21 (see "Device test" below).

1. On the iPhone, install **Expo Go** from the App Store and sign in to it with your Expo account.
2. On the computer, in `apps/mobile-expo`, run `npx expo login` once and sign in with the **same** Expo account.
   Expo requires this for a physical iPhone: "Expo Go opens your project only when Expo CLI and Expo Go are signed
   in to the same Expo account" ([Start developing](https://docs.expo.dev/get-started/start-developing/)). This
   signs the computer in; it creates no project and starts no build. Do not run `eas` commands: linking the app to
   the account is a later step.
3. Put the computer and the iPhone on the same Wi-Fi network.
4. In the repository root: `pnpm install`.
5. Create `apps/mobile-expo/.env.local` (see above). Without it the app still opens and shows which variables are
   missing, which is enough to see that the toolchain works.
6. Start the development server: `pnpm --filter @cellr/mobile-expo start`. Allow Node through the Windows firewall
   for private networks when Windows asks.
7. Scan the QR code in the terminal with the iPhone's Camera app, or pick the project from the list in Expo Go. The
   app loads over the local network. Prefer that to `--tunnel`, which serves the app from a public URL through a
   third party; when the local network does not work, see "Troubleshooting" under the device test below.
8. Sign in with an e-mail address that is on the environment's list and type the code from the e-mail. The
   app opens on Home. **Cellar** shows the active household's cellar (pull down to refresh); the **Scan** tab opens
   the scanner; **Profile → Sign out** returns to the sign-in screen. The whole Phase 0 run, step by step, is under "Device test (Phase 0, step 2)" below.

Which environment the phone can reach is the open part:

- **Local stack (protocol E1).** `scripts/local-stack` binds to `127.0.0.1`, so the phone cannot reach it as it is:
  the API port and the fake Auth port have to be forwarded to the computer's LAN address, and the stack has to run
  on Windows at all. Neither has been tried from this app, and neither has a plain `http://` call to a LAN address
  from inside Expo Go.
- **An approved non-production environment (protocol E2).** Its URL and publishable key go into `.env.local` on your
  machine only. Using one is the owner's decision. **Gate (in place):** `PRODUCTION_HOST_SHA256` in
  `src/config/env.ts` holds the hashes of production's API host and production's Supabase project host, so a build
  that is not production and is configured with either refuses to start ("Configuration", above). The host is compared as DNS
  names it (lowercase, trailing dots dropped, a dot written as `%2e` or as a Unicode full stop included), and a host
  written with a trailing dot is refused anyway. It is a guard against a mistake in `.env.local`, not against
  someone who wants to get round it: another name for the same server (a CNAME, an IP address) is not on the list,
  and a production build refuses it for the same reason.
  Only the hashes are in the repository, never the host names.
- **The staging deployment for the phone.** A Vercel preview cannot be called from the app: Vercel Authentication
  guards every preview URL. The one fixed staging API the phone can call is the Production target of the second
  Vercel project, `cellr-staging` (`docs/TOOLS.md`): it builds `main`, is connected to the staging Supabase project,
  and the web app treats it as a preview, Smart Cellar writes to staging included
  (`apps/web/src/lib/staging-deployment.ts`). For it, `.env.local` holds `EXPO_PUBLIC_CELLR_ENV=staging`,
  `EXPO_PUBLIC_API_BASE_URL` = that project's production address (from the Vercel dashboard), and the staging
  Supabase project's URL and publishable key. That address goes **only in `.env.local`**, never in the repository,
  an issue or a pull request.

The App Store version of Expo Go runs one SDK. It is on SDK 58, which this app uses, and "will update to SDK 59 in
early January" ([SDK 59 beta](https://expo.dev/changelog/sdk-59-beta)). From then on the app has to move to SDK 59
before it opens in Expo Go again (`npx expo install expo@^59 --fix`, then the checks below). The other route to an
iPhone, `eas go`, builds Expo Go through EAS and needs the paid Apple membership: it is not used here.

## Versions, and why

| Package                                                                                                                    | Version                   | Why                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expo`                                                                                                                     | 58.1.4 (SDK 58)           | The current stable SDK on 2026-12-18 (`docs.expo.dev/versions/latest` is v58; SDK 59 is in beta), and the one Expo Go runs.                                                                                     |
| `react-native`, `react`                                                                                                    | 0.88.2, 19.3.0            | The versions SDK 58 is built for. `react` is the same version as the web app, so the workspace holds one copy.                                                                                                  |
| `expo-router`                                                                                                              | 58.1.1                    | File-based routes in `src/app`, with protected routes for the signed-in / signed-out split.                                                                                                                     |
| `expo-secure-store`                                                                                                        | 58.0.4                    | The iOS Keychain.                                                                                                                                                                                               |
| `expo-file-system`                                                                                                         | 58.0.18                   | The install and cleaned markers (empty files), the saved cellar's file, and deleting photo files.                                                                                                               |
| `expo-image-picker`                                                                                                        | 58.0.10                   | The photo picker, and iOS's own camera when the viewfinder does not start.                                                                                                                                      |
| `expo-camera`                                                                                                              | 58.0.15                   | The scanner's viewfinder: pictures only, no sound, no barcode reader. Free, and in Expo Go 58.                                                                                                                  |
| `expo-image-manipulator`                                                                                                   | 58.0.16                   | Shrinks a photo to the web's two JPEGs.                                                                                                                                                                         |
| `expo-image`                                                                                                               | 58.0.19                   | Shows the photo, with caches the wipe can clear.                                                                                                                                                                |
| `expo-crypto`                                                                                                              | 58.0.9                    | `randomUUID` for the idempotency key (Hermes has no `crypto.randomUUID`), and AES-256-GCM (iOS's CryptoKit) for the saved cellar.                                                                               |
| `expo-constants`, `expo-linking`, `react-native-screens`, `react-native-safe-area-context`, `react-native-gesture-handler` | the versions SDK 58 names | Peer dependencies Expo Router requires. Declared here so that pnpm does not pick a newer one than Expo Go carries.                                                                                              |
| `@supabase/supabase-js`                                                                                                    | 2.117.3                   | The same version as the web app. Used for Supabase Auth only.                                                                                                                                                   |
| `@tanstack/react-query`                                                                                                    | 5.104.1                   | The same version as the web app. In memory only; `src/offline/` keeps the cellar's part of it on the phone.                                                                                                     |
| `use-intl`                                                                                                                 | 4.14.9                    | Translations, with the web's ICU messages. The same version as the web's `next-intl`. MIT.                                                                                                                      |
| `@formatjs/intl-pluralrules`                                                                                               | 8.0.0                     | `Intl.PluralRules` for English and Dutch, installed only where the engine lacks it (Hermes). MIT.                                                                                                               |
| `expo-font`, `expo-splash-screen`                                                                                          | 58.0.12, 58.0.15          | Loads the fonts and keeps the splash screen up until they are there. MIT.                                                                                                                                       |
| `@expo-google-fonts/geist`, `@expo-google-fonts/instrument-serif`                                                          | 0.4.2, 0.4.1              | The web's typefaces as TTF files (iOS cannot load the web's WOFF2). Code MIT, fonts SIL Open Font License 1.1.                                                                                                  |
| `expo-symbols`                                                                                                             | 58.0.5                    | SF Symbols, the system's own icons. MIT.                                                                                                                                                                        |
| `expo-localization`                                                                                                        | 58.0.5                    | The phone's languages and time zone. MIT.                                                                                                                                                                       |
| `expo-network`                                                                                                             | 58.0.6                    | Whether the phone is online (`device/network.ts`): the banner, what may be changed, the saved copy. MIT.                                                                                                        |
| `expo-store-review`                                                                                                        | 58.0.3                    | iOS's own question for a rating (`device/review-device.ts`), off until launch. The version SDK 58 names. Sends nothing, no permission, no privacy manifest, no required-reason API. Free, MIT, no dependencies. |
| `react-native-svg`                                                                                                         | 15.16.0                   | The web's bottle (`ui/bottle.tsx`) and soft radial light (`ui/glow.tsx`), drawn with the web's own paths. The version SDK 58 names; in Expo Go. MIT.                                                            |
| `react-native-webview`                                                                                                     | 14.0.1                    | The robot check before a sign-in code (`ui/robot-check-view.tsx`), and nothing else: a lint rule keeps every other file from importing it. The version SDK 58 names; in Expo Go. MIT.                           |
| `expo-linear-gradient`                                                                                                     | 58.0.4                    | The deep-wine gradient of the Tonight card. The version SDK 58 names; in Expo Go. MIT.                                                                                                                          |
| `expo-blur`                                                                                                                | 58.0.7                    | Frosted glass behind the round floating buttons and the saved banner (`ui/glass.tsx`), solid under Reduce Transparency. The version SDK 58 names; in Expo Go. No privacy manifest, no required-reason API. MIT. |
| `expo-web-browser`                                                                                                         | 58.1.0                    | Opens web pages (privacy, terms, support) in an in-app browser. MIT.                                                                                                                                            |
| `vitest`                                                                                                                   | 5.0.3                     | The same test runner and version as the rest of the repository. See "Checks" for why not Expo's Jest preset.                                                                                                    |
| `typescript`, `eslint`                                                                                                     | 6.0.3, 9.39.5             | The same versions as the rest of the workspace.                                                                                                                                                                 |

All versions are exact, as everywhere in this repository. `pnpm --filter @cellr/mobile-expo doctor` (`expo install
--check`) says whether they still match the SDK.

## Monorepo setup

Followed from Expo's own documentation:

- [Work with monorepos](https://docs.expo.dev/guides/monorepos/). The app is a workspace package under `apps/*` and is
  installed from the repository root. There is **no `metro.config.js`**: "Expo configures Metro automatically for
  monorepos" since SDK 52. pnpm's default isolated `node_modules` is kept (no `nodeLinker: hoisted`): "Starting with
  SDK 54, Expo supports isolated dependencies". One version of `react` and of `react-native` in the workspace, as that
  page requires.
- [Expo Router, manual installation](https://docs.expo.dev/router/installation/): `"main": "expo-router/entry"`, a
  deep-linking `scheme` and the `expo-router` plugin in `app.config.ts`. Routes live in `src/app`
  ([top-level src directory](https://docs.expo.dev/router/reference/src-directory/)), and the signed-in and
  signed-out screens are [protected routes](https://docs.expo.dev/router/advanced/protected/) (`Stack.Protected`).
- [Environment variables](https://docs.expo.dev/guides/environment-variables/): `EXPO_PUBLIC_` names, read with
  plain dot notation (anything else "will not be inlined"), from `.env.local`, and "never store sensitive secrets"
  in them.
- [SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/): the Keychain, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`,
  and the fact that its data can "persist across app uninstallations", which is why the install marker exists.
- [ESLint](https://docs.expo.dev/guides/using-eslint/): the flat config with `eslint-config-expo/flat`.

Not followed, on purpose: Supabase's React Native quickstart keeps the session in AsyncStorage, which the contract
forbids for tokens. This client gives supabase-js no storage at all. That guide's URL polyfill is not installed
either: Expo provides `URL` on native itself.

Three things in the repository root exist because of this app:

- `pnpm.overrides` in the root `package.json`, in three groups:
  - Three pins: `react-native-reanimated`, `react-native-worklets` and `@react-native/metro-config`. The app does
    not use them itself: the 3D cellar's gestures run their callbacks on the JavaScript thread (`runOnJS`) and it
    draws there too, not in a worklet. expo-gl does reach for reanimated on its own: it loads it when it is installed
    (`GLWorkletContextManager`), and every GL view that goes away asks reanimated's UI runtime to forget its
    context (`runOnUI`). They are peer dependencies that pnpm installs on its own (`autoInstallPeers`), and the pins
    keep them on the versions that belong to SDK 58 and React Native 0.88.
  - Seven removals (`"-"`), so that the web app and the tools install exactly what they installed before this app
    existed. pnpm links an **optional** peer dependency as soon as any package in the workspace brings it in. With
    Expo in the workspace, that gave `@react-three/fiber` in the web app `expo` and `react-native`, gave `next`
    the React Compiler plugin and gave `vite` `terser`. None of them is used there. If the web app ever needs one
    of these (the React Compiler, for example), remove its line.
  - Two more removals: `css-select` and `css-tree` under `react-native-svg`. Only its separate `react-native-svg/css`
    entry uses them, which this app does not import (a lint rule in `eslint.config.js` keeps it so), and
    `css-select` brings `domutils` 3.x, whose high advisories are fixed only in a new major. Remove these lines when
    `react-native-svg` asks for a fixed version.
  - A security pin: `cross-spawn` on its patched 7.x release. The Expo CLI brings it in as a production
    dependency, where the dependency audit in CI blocks the advisories against the older 7.0 line. Remove the pin
    once Expo's own packages ask for a fixed version.
  - A second one: `plist` 5.0.1, only where `simple-plist` (under Expo's config tools) asks for it, for
    GHSA-rwwr-mcmf-whxp. The version it replaces has no binary parser, so it was never exposed, but the advisory covers
    it. 5.x is an ES module: `simple-plist` loads it through `require`, which needs Node 22.12 or newer. Remove the pin
    once `simple-plist` asks for a fixed version.
  - Keep the lockfile's other entries as they are when you change these: resolve from the existing `pnpm-lock.yaml`
    and check that only this app's part of it moved.
- `.expo/` and `expo-env.d.ts` in the root `.gitignore`, because Prettier reads only that file.
- The architecture inventory reads this app's environment variable names and runtime dependencies
  (`apps/web/scripts/architecture/inventory-builder.ts`); the register's component is `app-expo-proof`.

## Checks

From the repository root, `pnpm lint`, `pnpm typecheck` and `pnpm test` include this app. On its own:

```bash
pnpm --filter @cellr/mobile-expo lint
pnpm --filter @cellr/mobile-expo typecheck
pnpm --filter @cellr/mobile-expo test
pnpm --filter @cellr/mobile-expo bundle:ios   # expo export --platform ios: the JavaScript bundle, into dist/
pnpm mobile:messages --check                  # the copy of the web's messages is current
```

After a change to `apps/web/messages/{en,nl}.json` in a namespace the app copies, run `pnpm mobile:messages` and
commit the result: until then `src/i18n/catalog.test.ts` fails, in the required unit-test check as well.

CI runs the same checks in a job of its own, `mobile-expo` (_Expo proof client · types · tests · iOS bundle_), which
installs only this app and its workspace dependencies, and then runs the secret patterns of
`scripts/check-bundle-secrets.sh` over a plain export (`pnpm --filter @cellr/mobile-expo bundle:ios:plain`, into
`dist-plain/`). No EAS and no Expo account; not a required check.

The unit tests run under Vitest, like the rest of the repository, not under Expo's documented `jest-expo` preset.
They cover plain TypeScript and load no React Native module, so they do not need it. And `jest-expo` brings jsdom's
type definitions into the workspace, where they reach every package that uses Vitest and add browser types to code
that is checked as Node only (`scripts/storage-backup` stopped type-checking). A test that renders a screen will
need [`jest-expo`](https://docs.expo.dev/develop/unit-testing/) after all, together with a fix for that.

The tests cover the token store, the single-flight renewal, sign-out and what it leaves behind, the API client's
401 handling, the configuration and the error mapping, and for step 2:

| What                        | Test                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scan                        | `scan/flow.test.ts`: the photo and its small copy go to `POST /scans` with the bearer, as their own bytes with a declared length; a failed read (network or file) keeps the photo; a cancelled camera, a camera error or a photo taken while the session changed hands sends nothing. `api/multipart.test.ts`: the body through the installed `expo/fetch` and a standard multipart parser. `device/camera.test.ts`: the two JPEGs, the original deleted, every file deleted when a copy fails or a wipe ran meanwhile. `api/scan.test.ts`, `residue.test.ts`: the upload is bound to the session generation of before the file reads; A's photo, read slowly while A signs out and B signs in, is never sent. `scan/flow.test.ts`: a scan left while its files are read sends nothing; after an answer that may have reached the server the photo is read again only on confirmation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| One bottle after a retry    | `scan/flow.test.ts`: the debug switch drops the add's answer after the server did it; the retry sends the same key and there is one bottle; also several lost answers, an unreadable success, a request that never left, a lost wine creation, another wine picked after an uncertain attempt (the first add's wine shown), a double tap; leaving during a save keeps the key, discarding sends no `POST /bottles`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Placement                   | `scan/flow.test.ts`: `PATCH /bottles/:id`, never `/smart-cellar`; a lost move answer, then the same move again; a spot taken meanwhile. The cellar is told about a save and a placement, also a slow placement that lands after Done, and not after the session changed hands.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Places                      | `features/places/model.test.ts`: the map of a place (900 spots without a search per spot), shelves as runs, the templates' sizes, free names, the checks before a create or a change, the bottles a smaller size leaves without a spot, only the changed fields sent. `writes.test.ts`: one write at a time, never resent, refreshed once after it went through, dropped after a sign-out or when its screen went away; what a failed move, create or delete means. `copy.test.ts`: the spot labels and the server's refusals in English and Dutch from the real catalogue. `api/places.test.ts`: the routes and bodies the server's schemas accept, `DELETE` with the bearer. `residue.test.ts`: nothing of A's places after a sign-out or a household switch; A's create landing after B signed in shows and refreshes nothing; a member's delete refused. `drag-model.test.ts`: the spot under a finger, scrolling at the edges, what letting go does, and the place as it is shown before the server has answered. `rack-drag.test.ts`: a whole hold, drag and release over a rack of plain numbers, also when the rack moves or goes away under the finger. `drag-wiring.test.ts` reads from the source what keeps the hold apart from scrolling, tapping and VoiceOver.                                                                                                                                                                                                                                                                                                                       |
| Home and onboarding         | `features/home/model.test.ts`: what Home shows by the web's rules (the bottles to open, tonight's bottle not listed twice, the bottle to rate, attention, an empty cellar) and its words in English and Dutch from the real catalogue. `features/onboarding/household.test.ts`: a household made once after a lost answer, a retry that never reached the server sent once, nothing sent when the check fails, a double tap, a wrong, expired or used-up code, someone who already belongs (the code not spent), a lost join that used the last use, a household made but not opened yet. `steps.test.ts`: the order of the steps and the checks before sending. `residue.test.ts`: nothing of A's Home or reminders after a sign-out or a household switch; a household made by N whose answer comes after N signed out and B signed in stores nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Dinner                      | `packages/domain/src/dinner/dinner.test.ts`: every dish with typical wines, the wines each tip names, what a thin record may claim, clashes, ripeness, reserved bottles, the search in two languages. `features/dinner/copy.test.ts`: the words of a card, its objections and its place, in English and Dutch from the real catalogue.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Adding a bottle (WP5)       | `scan/flow.test.ts`: the draft carries its household; a switch drops it with its key and files, also during the camera, an upload waiting for its token, an upload on its way and a save on its way (no bottle in either household); a draft of another household is never saved; the consent gate (needed: nothing sent, then read after consent; a scan discarded while it asks sends nothing); a label without its kind but with Chardonnay saved as white; a contradicted match not chosen; edited fields and vintage. `scan/review.test.ts`: the web's statuses, the grape's suggestion and its mark, the field sources and conflicts, the vintage's source. `scan/scope.test.ts`. `features/add/search.test.ts`: the pause, cancelled and stale answers, the one-minute cache without records, a 429 with and without the server's time, offline and errors, the own-list fallback. `manual.test.ts`: quantity, price, date and spot sent; a new wine created once; one key across retries and other choices; a 409 certain; a screen gone lands nowhere. `details.test.ts`, `copy.test.ts` (English and Dutch, the real catalogue), `api/client.test.ts` (`retryAfterSeconds`). `residue.test.ts`: a household switch drops A's scan, also with an upload or a save on its way; an add by hand landing after B signed in lands nowhere.                                                                                                                                                                                                                                                      |
| Profile                     | `features/account/model.test.ts`: what deleting does to each household (the server's rule), leaving, the checks, a lost create or join found again, the legal addresses from the configured origin. `writes.test.ts`: a household made or joined but refused when made active (429) is only made active again, never made twice or a code spent twice; a lost create found in `GET /me`, one that never left sent again once; a removal, leave or delete that went through and whose settling failed only settles on the retry, a lost one answered 404 is done, a first 404 is not. `delete-account.test.ts`: over the real session manager, deleted wipes everything and writes the marker back, the marker goes before the request, a refusal wipes nothing and puts the markers back (the next launch is signed in; a sign-out begun meanwhile keeps them away), a lost answer is checked by one renewal (refused: wiped; works: still there; offline: said so), never resent. `copy.test.ts`: every key the Profile screens use, in English and Dutch; the 409 names the households. `api/households.test.ts`: the routes and bodies the server's schemas accept, `PUT` and `DELETE` with a body through the client. `residue.test.ts`: another household leaves no answer of the one before; deleting the active one makes another active; a deleted account leaves nothing for B; a lost answer after the deletion is never resent and ends signed out; one that never reached the server leaves the person signed in; the only owner of a shared household is refused, the household named. |
| AI consent (WP3)            | `api/consent.test.ts`: the shared text's version, every view the server makes, anything else unreadable, the bodies the server's strict schemas accept (generation, userId), a production build without `aiConsent`, generation null, nothing sent or taken for another account, the refusals (also signed in as someone else), the Keychain item of unsure withdrawals (written, loaded, a choice of this launch wins, wiped). `scan/consent-gate.test.ts`: `GET /me` afresh, only a current consent, a server without `aiConsent`, an unsure withdrawal (also one loaded from the Keychain, and settled by a `GET /me` in the cache), a production build. `features/consent/changes.test.ts` (over the fake server's rules): a refused grant not repeated and `GET /me` read again, a newer text never agreed to, a withdrawal unsure without an answer, a generation that moved on, signed in as someone else now (A's answers dropped), no generation yet. `copy.test.ts` (English and Dutch). `scan/flow.test.ts`: reason `consent` keeps the photo. `residue.test.ts`: B never inherits A's consent, A's late grant or A's unsure withdrawal; A's open screen sends nothing for B; another household reads `GET /me` afresh; a withdrawal between the gate and the upload; the consent header on every request; a server without `aiConsent` in a production and another build; an unsure withdrawal across a restart and wiped at sign-out, and one settled at launch.                                                                                                                       |
| Restart                     | `residue.test.ts`: a second launch that shares only the Keychain with the first is signed in and reads the cellar with the stored token; no token in the caches, the scan, the files or a request body; a renewed pair survives the restart.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Cleaners after a restart    | `auth/session.cleaned-marker.test.ts`, a launch killed at each step and started again: during a sign-out's server call, while a cleaner runs, after the cleaners but before the marker came back, after a finished wipe; a cleaner that keeps failing keeps the next person out after every restart, with the report, and lets them in once it works, also after a session that ended by itself; a fresh install and an upgrade run the cleaners before the Keychain is read; an unreadable marker counts as missing; a debt that could not be recorded gives no restart advice; a cleaner that hangs at launch holds the launch for the deadline only. `auth/cleanup-record.test.ts`, `device/install-marker-file.test.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Saved cellar                | `offline/copy-format.test.ts` (what is in it and never is, the bounds, a broken or old one refused), `offline/vault.test.ts` (encrypted, one person, the key first), `offline/saved-copy.test.ts` (when it is shown, written and deleted, over the real query cache), `offline/needs-connection.test.ts` (every button), `residue.test.ts` (sign-out and another person), `api/client.test.ts` (only reads are sent).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| No residue                  | `residue.test.ts`: after A signs out (also offline) the Keychain, the answers, the scan, the photo files and the image caches are empty, and B sees nothing of A; a late answer for A lands nowhere; a failed file delete is reported and retried.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Cellar writes               | `features/cellar/actions.test.ts`, over the real session, API client and query cache: after opening a bottle the list, the wine and History show it with no manual refresh; a tasting appears and goes; Undo puts it back in its spot; a favourite and an edit; a value of one's own; a lost open answer, tried again, opens one bottle and says it went through; a late answer after a sign-out refreshes nothing. `insight-ask.test.ts`: nothing is asked without a tap or without a current consent; one tap is one AI call; a lost or late answer is read from what is stored; the wait ends; leaving, signing out or another household sends and keeps nothing. `write.test.ts`: one request at a time, no retry by itself, uncertain stays uncertain. `api/write-runner.test.ts`: the one runner, with each rule only one old runner had.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Taking a bottle out         | `features/cellar/take-out.test.ts`, over the real client: the reason is sent once, the bottle stands in History as removed or given away and never among the opened ones; Undo; after a lost answer the next tap reads History first and sends nothing when the bottle is out or History cannot be read; opened by someone else is said, not overwritten.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Label photos, merge, export | `features/cellar/photo.test.ts`, over the real client, session and file registry: the two steps, the side, a cancelled or refused camera, one more try after each step failed (no second upload), files gone after saving, discarding, leaving and a sign-out, never another person's or household's. `merge.test.ts`: a lost answer found out, and what is never assumed. `origins.test.ts`: the gift and occasion line, sources. `features/account/export.test.ts`: one file, shared once, deleted always; nothing after a sign-out. `avatar-photo.test.ts`: one JPEG in one `PUT` for the person themselves, replaced, one more try after a failure, files gone after every end, never sent for the person who signed in meanwhile. `device/camera.test.ts`: the square, never enlarged, the original deleted. `avatar-source.test.ts`: the token only to an avatar's own path. `actions.test.ts` and `forms.test.ts`: one bottle's vintage.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Cellar residue              | `residue.test.ts`: A's wine, stored value, History, extras, sources, ratings, tasting note and favourite are gone after a sign-out, a household switch and a 401 whose renewal is refused; A's late open lands nowhere on B's screens.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Cellar logic                | `list.test.ts` (search, filters, chips, 600 wines), `detail.test.ts`, `forms.test.ts`, `history.test.ts`, `image-source.test.ts`, `errors.test.ts`, `api/wines.test.ts` (routes and bodies the server's schemas accept), `i18n/display-names.test.ts` (every wine country named in both languages, as ICU names it).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Friends                     | `features/friends/model.test.ts` (finding, relations, the map and bars of a friend's page, sharing edits and conflicts), `cache.test.ts` (a friend's page of this visit only, a read that the app left behind, being removed, removing or blocking and leaving at once, a block whose answer was lost, unblocking), `recommend-send.test.ts` (the hour's limit half-way, a lost answer, the key), `recommend-store.test.ts` (a household switch half-way, leaving the page, the fixed text), `sharing.test.ts` (an old form, the same setting changed twice), `copy.test.ts` (sentences and every key, in English and Dutch), `writes.test.ts` (one at a time, lost answers, whose they are), `api/friends.test.ts` and `api/safety.test.ts` (routes and bodies the server's schemas accept, a server without 0086), `features/report/report.test.ts` (where each report goes, what it holds, limits, lost answers, "reported already"), `config/env.test.ts` (the switch and `eas.json`), `residue.test.ts` (nothing of A's friends for B, removal, a late request)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

They use stand-ins for the Keychain, the files, Supabase Auth and CELLR's `/api/v1` (`src/test/fake-cellr.ts`, which
keeps the server rules the client depends on: the bearer, one add per key, an existing wine, a harmless repeated
move). So they prove this client's rules, not the server's: that `add_bottles_once` keeps its promise is the server's
own tests' job (`server/cellar/service.test.ts`, `supabase/tests/99_scan_sessions.test.sql`), and the device run's.

## Not done yet, by protocol step

| Step | Protocol asks                          | This proof                                                                                                                                                                                                                                                                                                                                           | To do                                                                                                                      |
| ---- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| T0   | Fresh install opens on sign-in         | Sign-in is what a device without a session shows; the install marker wipes old Keychain items first.                                                                                                                                                                                                                                                 | Run on a device with a packaged build.                                                                                     |
| T1   | Cold start, measured                   | Nothing.                                                                                                                                                                                                                                                                                                                                             | A development or internal-distribution build (EAS, with the owner), then the measurement. Not possible in Expo Go.         |
| T2   | Sign in with the e-mail code           | Built. Error mapping follows the web's.                                                                                                                                                                                                                                                                                                              | Run it. On E2: the unlisted address, and that the hosted Auth answers it as the local stand-in does.                       |
| T3   | Bearer on every call, images by header | Bearer and no cookies on every call, the photo upload included. The only image shown is the photo just taken, from its own file.                                                                                                                                                                                                                     | An image from `/api/v1/images/:id` with the `Authorization` header in its source.                                          |
| T4   | Token renewal, one at a time           | Built and unit-tested: one renewal for parallel 401s, Keychain first, a refused renewal signs out cleanly.                                                                                                                                                                                                                                           | The debug switch _expire access token_. Device runs (a) to (c). On E2: the reused refresh token.                           |
| T5   | Scan                                   | Built and unit-tested: the app's viewfinder or a picked photo, `POST /api/v1/scans`, the wine shown, a choice when the server is not sure, a new wine when it knows none.                                                                                                                                                                            | Run it against the model stub; measure the latency.                                                                        |
| T6   | One saved bottle after a retry         | Built and unit-tested: `idempotencyKey` once per add, the same key on every retry, the debug switch _drop next write's answer_.                                                                                                                                                                                                                      | Run it on a device against a real `/api/v1` and count the bottles.                                                         |
| T7   | Placement in the 3D rack, frames       | A flat grid of the place's spots; tap a free one (`PATCH /bottles/:id`, move). No 3D.                                                                                                                                                                                                                                                                | The rack in a GL view, the frame recorder.                                                                                 |
| T8   | Still signed in after a restart        | The session is restored from the Keychain at launch, and the cellar read again from the API; unit-tested over a simulated restart.                                                                                                                                                                                                                   | Run it, including a reboot.                                                                                                |
| T9   | Storage audit                          | No cookie is sent or stored by this client's calls; tokens are written to the Keychain only. CI runs the secret patterns of `scripts/check-bundle-secrets.sh` over the bundle (B3), over a plain export (`bundle:ios:plain`, `--no-bytecode`), because Hermes bytecode packs its strings end to end and one pattern then matches across two of them. | The debug switch _storage dump_.                                                                                           |
| T10  | Sign out, then the other account       | Built and unit-tested: after sign-out the Keychain, memory, the scan in progress, the photo files, the image caches and the answer cache hold nothing of the first account.                                                                                                                                                                          | Run it with both fixture households. On E2: the refused refresh token and how long the access token stays valid (R-NAT-1). |
| T11  | Offline                                | (a) without a network the session is kept and the screen says it is offline; (b) a write that failed offline is retried by the person with the same key.                                                                                                                                                                                             | The saved cellar is shown after a cold start. (c) a queue of writes for later: not built (R-NAT-5).                        |
| T12  | Reinstall is signed out                | The install marker, unit-tested.                                                                                                                                                                                                                                                                                                                     | Run it with a packaged build. Expo Go cannot show it: the sandbox belongs to Expo Go, not to this app.                     |
| T13  | Crash and hang logs                    | Nothing.                                                                                                                                                                                                                                                                                                                                             | After a device run.                                                                                                        |

Also open: Dutch for the proof's own screens (sign-in and the cellar list are still English only), a retry of a sign-out the server never heard of (register risk
R-NAT-4), resuming an add by hand interrupted by closing the app (R-NAT-5) and linking the app to the owner's Expo account.

### Before a public release

- **Store readiness (WP9)**: the icon (light, dark, tinted), the splash glass and the wine in it are generated by `pnpm icons`
  (`scripts/generate-icons.mjs`, into `assets/`; never edit them by hand). The camera text in English and Dutch, the
  privacy manifest and export compliance are in `app.config.ts`, held by `src/config/store-config.test.ts` and
  `src/config/privacy-manifest.test.ts` (a new native package, or a new file in `src/api`, fails there until it has been
  looked at). The first build: `docs/mobile/FIRST-BUILD.md` and `docs/mobile/BUILD-1-TEST.md`. Store texts, App Privacy and age-rating answers,
  review notes, the screenshot plan and the release gates: `docs/mobile/STORE-SUBMISSION.md`.
- **Remember a failed cleaner across a restart: done** (`src/auth/session.ts`, rule 8; `src/auth/cleanup-record.ts`).
  Every wipe takes a second empty marker, `cellr-cleaned`, away before it starts (a sign-out already when it begins)
  and writes it back only after every cleaner has run. A launch that finds it missing (a kill halfway, a cleaner
  that failed, a fresh install, an upgrade from a build without it, a marker it cannot read) runs every cleaner again
  before the Keychain is read; while one still fails, no stored session is opened, the signed-out screen says so
  with "Try again", and nobody can sign in, also after any number of restarts. The marker holds nothing. Left: a
  photo file the registry knew of only in the memory of the launch that wrote it, outside the camera modules'
  folders, is not found by the run after a restart (the folders are); and the device test below.

## Device test (Phase 0, step 2)

Against the local stack or an approved non-production environment only (see above), with Expo Go, in a development
build (`pnpm --filter @cellr/mobile-expo start`; the debug switch exists only there). You need two accounts on the
environment's list, A and B, in different households; A's household with one place (a small rack). Have the synthetic
label photo in the iPhone's Photos, or print it.

1. **Login.** Open the app, sign in as A with the e-mail code. Home appears; in **Cellar**, A's cellar; note the
   bottle count.
2. **Renewal.** Leave the app open past the access token's lifetime (an hour by default, shorter if the environment
   sets it), then pull down to refresh: the cellar loads without a new sign-in.
3. **Scan.** Tap the **Scan** tab, allow the camera and press the shutter, or tap the picture button to choose a photo. The photo shows, then the
   wine: "We found it", "Is it this wine?" or "A new wine", with the vintage.
4. **One bottle after a retry.** Under "Where does it go?" tap a free (open) spot of the rack. Switch on **Drop the next
   write's answer**, then tap **Add 1 bottle**. The screen says it may have been saved already and that trying again
   cannot add a second bottle; the switch has turned itself off. Tap **Try saving again**: "Added to your cellar.", and
   "The first try had gone through: trying again added nothing a second time." In the **Cellar** tab the count went up by
   exactly one. (A new wine also needs `POST /wines` first: with the switch on,
   that is the answer dropped; the second try then adds the bottle, still exactly one.)
5. **Placement.** The bottle lies on the spot you chose: the done screen names it, and so does the wine's page. To see a
   lost move: switch the debug switch on again, then **Move** the bottle on its wine's page. It is on its new spot once.
6. **Restart.** Close the app from the app switcher (and for T8 in full, restart the iPhone). Open Expo Go and the
   project again: still signed in as A, and the cellar shows the bottle, placed.
7. **Sign-out.** In **Profile**, tap **Sign out**: the sign-in screen. Optional, offline: switch on airplane mode first; sign-out
   still returns to the sign-in screen.
8. **No residue.** Sign in as B. In **Cellar**, B's household name and cellar appear, and nothing of A's: not the wine, not the
   bottle count, not the place. Open **Scan**: no photo or result of A's scan is shown.

Write down per step: worked or not, the time it took, and anything unexpected. Expo Go cannot show T12 (reinstall)
or measure T1, and the camera's original and copies sit in Expo Go's own cache folder for this project.

**Run on 2026-12-21:** a physical iPhone, Expo Go, the staging environment. All 8 steps passed
(`docs/ultra-sprint/PHASE-0.md`, "Progress"). That was the proof, before the shell: with the shell the steps are
the same, reached through the tabs as written above, and have not been run again yet.

### Device test: Places (WP6)

Not run yet. The same set-up as above (Expo Go, a non-production environment, accounts A and B in different
households), and A **the owner** of their household, with a second account C who is a **member** of A's household.
Do it once in English and once in Dutch (Settings › General › Language & Region, or Profile › Language once WP8 is
in), once in light and once in dark mode.

1. **List.** Sign in as A, open **Places**. Each place shows its kind, its name, "x of y · z free" and a bar. With no
   places: "Where do your bottles live?" and **New place**. With airplane mode on they stay, and **New place** is off
   ("Needs a connection"); see "Device test: The cellar without internet".
2. **New place.** Tap **+** (or **New place**). Pick **Rack**: shelves 5, positions 8, name "Rack" (or "Rack 2" if you
   have one). Change the name, tap **Create place**: the new place opens, empty. Back on the list it is there.
3. **The name twice.** Create another place with the same name: "You already have a place called …".
4. **Lost answer** (development build): switch on the scanner's **Drop the next write's answer** (Scan tab), come back,
   create a place. The screen says it may have been made; tap **Try again**: that place opens, and the list has it
   **once**.
5. **The map.** Open a place with bottles. Taken spots are filled in their wine's colour, numbered by shelf and spot;
   a wide place scrolls sideways. Tap a taken spot: **Move**, **Details**, **Cancel**. Switch to **List**: shelf by
   shelf, the bottles by spot and each free spot as a button.
6. **Move.** **Move** a bottle, tap a free spot in another place: back on the place, the bottle is gone from its old
   spot; in the other place it is on the new one. Move one with **Take it out of its place**: it appears under "Not
   placed yet" on the list; tap it there and give it a spot.
7. **Spot taken meanwhile (409).** Open the move screen for a bottle on the phone; on the web, put another bottle on
   a free spot of that place; on the phone tap that same spot: "That spot was just taken. Pick another." and the map
   shows it taken.
8. **Manage a place.** On a place, **Manage place**: rename it, give it another kind and one more shelf, **Save
   changes**. Then fewer shelves than hold bottles: the bottles that won't fit are named and saving is off; tap one,
   move it, and save. On a place with bottles the
   delete button is off and says "There are still bottles in it…". On an empty place, **Delete this place**, confirm:
   back on the list, gone.
   **Zones.** On a wine fridge, **Manage place**, **Temperature zones**: change the split, a purpose and a temperature; the
   picture follows and each zone says how many bottles it has. Save: back, and Racks shows it; no bottle moved. Take a
   zone away, **Undo**, and save. Give it fewer shelves than hold bottles: they are named and saving is off. Change the
   zones on the web while the page is open with a change of your own, then save: "Someone changed this place"; keep your
   changes, check and save. In **Manage place** its shelves are off, with where to change them. In airplane mode saving is off.
9. **Not the owner.** Sign in as C (the member), try to delete an empty place: "Only the household's owner can delete
   a place." and the place stays.
10. **VoiceOver.** With VoiceOver on, open a place: it opens as the list. Each spot reads like "Shelf 2, spot 5:
    Producer · Wine 2019"; in the move screen a free spot reads "…: free" with "Puts the bottle here". At the largest
    text size (Settings › Accessibility › Display & Text Size) nothing is cut off and every button can still be hit.
11. **Nothing left behind.** With a place open, sign out (Profile). Sign in as B: Places shows only B's places, and
    the tab starts on its list. Once WP8 lets you switch households, the Places tab starts again on the list of the new household.
12. **Drag.** On a place's map, hold a bottle for a moment: a tap in the hand, it grows and stands above the finger, its
    old spot shows an outline and the free spots light up. Slide over the spots: the one under the finger gets a ring.
    Let go on a free one: a light tap, it settles there; go back and open the place again: it is still there, and on
    the web too. Let go beside the rack, and once on its own spot after dragging around: it glides back. Hold one
    and let go without moving: it settles back and its menu opens, as after a tap.
13. **Swap.** Drag a bottle onto another one: they trade places, and a banner at the foot of the page names both.
14. **Drag at the edges.** In a place wider and taller than the screen (30 by 30 if you can), drag to each of the four
    edges and wait: the rack or the page scrolls along, the ring stays under the finger, and letting go lands on the
    ringed spot. Everything stays smooth.
15. **Drag against the rest.** Scroll the page and a wide rack with a finger that starts on a bottle; rest a finger on
    an empty spot for a second and then scroll; swipe back from the left edge; pull to refresh; tap a bottle shortly:
    each does what it did before, and no bottle lifts.
16. **Not placed yet.** Drag a bottle from the row above the map to a free spot: it leaves the row. Onto a taken spot: it
    goes back, "A bottle without a place can only go to a free spot."
17. **Refused.** With the place open on the phone, put a bottle on a free spot on the web, then drag another one there on
    the phone: it goes back, "That spot was just taken…", and the map shows the new bottle. In airplane mode a held
    bottle does not lift, a line says why, and its menu stays closed. With the scanner's **Drop the next write's answer** on: the bottle goes
    back, "it may have moved already", and the map shows where it is after a moment.
18. **Reduce Motion and VoiceOver.** With Reduce Motion on, nothing grows or glides. With VoiceOver on, the map (choose
    **Map**) reads each spot, a double tap on a bottle offers **Move**, and nothing speaks of dragging above the map.
19. **An empty spot.** Have three bottles of one wine, one of them a magnum, and one other wine, all without a place.
    **Cellar** → racks: tap an empty spot. The sheet names the spot and has a row for the wine with "2 bottles", one with
    "150 cl", and one for the other wine. Tap the magnum: the sheet goes, a light tap in the hand, and it lies in that
    spot. Do the same on the place's own page, on the map and in the list. With every bottle placed the sheet says so and
    offers **Add a bottle**. With more than ten rows there is a search; type with the keyboard open and tap a row.
20. **A new bottle for that spot.** In the sheet, **Add a new bottle here**: adding by hand opens after the sheet has gone.
    Choose a wine; under "Where does it go?" the spot is chosen already. Pick another spot, go **Back** and forward:
    your own pick is still chosen. Save: it lies there. **Add another** starts without the spot. Once more, but fill the spot on the web first: nothing is chosen, or the save says it was taken.
21. **Taken meanwhile, no answer, no connection.** With the sheet open, put a bottle on that spot on the web, then tap a
    row: the sheet names the bottle that is there and has nothing left to tap. With **Drop the next write's answer** on:
    the sheet goes, or says the bottle may be there already, and it is there once. With the sheet open, give a bottle a
    place on the web and tap its row at once: it says someone moved it, and it stays there. In airplane mode an empty spot does
    nothing and has no plus on the map; with the sheet open when the connection goes, only the reason is left.
22. **Small spots, and everyone.** In a 30 by 30 place a tap in the racks view opens the place. With VoiceOver the place's
    list reads "Shelf 2, spot 5: free. Puts a bottle in this spot", or for a shelf with many "Shelf 2, spots 1 to 4: free.
    Puts a bottle in the first of these, spot 1", and says where the bottle went. The sheet at the
    largest text, on the smallest iPhone, light and dark, in Dutch. Drag a bottle over empty spots: no sheet opens.
23. **Ghost bottles in 3D.** **Cellar** → 3D, a place with some bottles and some empty spots: every empty spot shows a
    faint see-through bottle lying where a bottle would, and the real bottles stand out. The caption under the view says
    what they are. Tap a ghost: it turns gold and the same sheet opens as in step 19. Place a bottle: the sheet goes and
    the gold fills into the real bottle. Tap a real bottle right next to a ghost, from the front and turned: the bottle is
    taken out every time. Close the sheet without choosing: the ghost goes back to pale.
24. **Ghosts: big, offline, Reduce Motion.** An empty 20 by 10 place: the ghosts are fainter still, turning and pinching
    stay smooth (also on the oldest iPhone at hand), and a tap on a far ghost brings that part closer first. Airplane mode
    on: the ghosts go, a tap on an empty spot does nothing. Reduce Motion on: the bottle is there at once, without the
    fill. Light and dark, Dutch, largest text: the caption reads in full.

Write down per step: worked or not, and anything unexpected.

### Device test: the cellar (WP4)

Not run yet. Against the local stack or staging only, with Expo Go. Accounts A and B in different households; A's household
with at least three wines, one with two bottles in a place, and one wine from the shared catalogue if there is one.

1. **List.** As A, open **Cellar**: the household's name, the wines and the bottle count, as on the web. Type part of
   a name without its accents ("chateau"), then a country in your language ("Frankrijk" in Dutch): the list narrows.
   Clear it. Open **Filter**, pick a type and a sort: the chips show under the search; take one off. Pull down to
   refresh.
2. **A wine.** Tap the wine with two bottles: its picture (or its colour), producer, name, vintage and place, the
   drinking window when the web shows one, the bottles by place and spot, the prices and worth when the web shows
   them, and the same facts as on the web for that wine.
3. **Open a bottle.** Tap **Open a bottle**, choose one, confirm: a pill at the foot says it, its cork lifting off, with **Undo** for eight seconds (they stand still while a sheet is open over it, and a later message waits behind it); the
   count went down by one; back in **Cellar** the list shows one bottle fewer; **History** (top right of Cellar) shows
   it under this month. Do it again and tap **Undo** on the pill: the bottle is back in its spot.
4. **A lost answer.** In the development build, switch on **Drop the next write's answer** (Scan tab), come back
   and open a bottle: the sheet says the answer did not come and that trying again is safe. Tap **Try again**: "It had gone
   through", and only one bottle is opened.
   Then **a bottle out without opening it**: **Open a bottle**, **Remove it from the cellar instead**, choose **Gave away**,
   confirm, close: History shows it as given away, the page does not ask how it was. Put it back from History. Do it once more
   with **Drop the next write's answer** on and tap the button again: it says that the first try went through.
5. **How was it?** Tap **How was it?** for the opened bottle: slide across the stars to 4.2 (a light tick on every tenth, a firmer one on each whole star), or tap four stars and press + twice; add a word and a note, save. The wine page shows 4.2.
   The note shows on the page and the score in History. Open it again and remove it (tap twice).
6. **Favourite and edit.** Tap the heart (top right): it fills, and the list marks the wine. Tap **Edit**, change the
   region, save: the page shows it. For a catalogue wine there is no Edit, and the page says why.
7. **Purchase, gift, photo.** On the wine with two bottles, tap **Purchase**: fill in a price and a shop, save: both
   bottles show the price. Tap **Vintage**, choose one bottle, give another year, save: the page of that year opens with
   that bottle, and the first wine's page has one fewer. On one bottle, say that it was a gift and what you keep it for: the line shows under that
   bottle, and Home shows the occasion when it is near. Add a front label photo with the camera, replace it from the
   library, then take it off; the web shows the same after a reload. In airplane mode the photo stays with "Try
   again", and goes through once the network is back.
8. **Merge.** Add a wine by hand that you already have under another name. On its page, **Merge with another wine**,
   choose the other, confirm: the other wine's page opens with the bottles of both, and the list has one wine fewer.
9. **Sources and ratings.** Only where the environment shows them: the same sources and numbers as on the web.
10. **Put back.** In **History**, tap **Put back** (twice) on the opened bottle: it is back in the cellar.
11. **Dutch, dark, larger text.** Set the iPhone to Dutch, dark mode, a larger text size, and Reduce Motion on: the
    list, a wine's page and History are in Dutch, readable, and the sheets appear without sliding. With VoiceOver on,
    each wine in the list is read as one item (name, vintage, count, place), and the stars can be swiped up and down.
12. **Offline.** Switch on airplane mode: the cellar still shows what it had, with the offline notice; on a wine's page
    **Open a bottle** is off and says "Needs a connection". Switch it off and pull to refresh.
13. **No residue.** Sign out, sign in as B: B's cellar and History, and nothing of A's wines, notes or pictures. If
    B belongs to two households, switch: the other household's wines disappear before the new ones show.
14. **Profile and value.** (Each ask is a real AI call.) With the AI consent withdrawn, open a wine without a profile:
    nothing is asked by itself. Tap **Tell me about this wine**: the consent text; **Not now** sends nothing. Tap again, **Allow**:
    the profile appears. Ask for a value and switch on airplane mode while it is on its way, wait half a minute and
    switch it off: the page says it had no answer; pull to refresh, and the value is there if the server finished.
    Give a value of your own, then remove it: the estimate is back.
15. **The list moves.** In the grid and in the list: scroll slowly, the search bar stays at the top and turns to glass
    as the wines come under it, and its field, its filter button and its clear button still react to a tap there. Type,
    choose a ripeness and change the order: the wines that stay glide to their places, also when you type quickly. In
    the list, swipe a row to the right: a heart comes in, the phone taps once when letting go counts, and the row
    springs home; a swipe up or down still scrolls, a slanted one does either, a swipe never opens the wine, and one
    from the screen's very edge still does what iOS does there. Swipe far and back again before letting go: nothing
    changes. Go offline with a finger on a swiped row: it springs home and nothing changes. Swipe a second row, and the
    same row again, while the first still springs home. Choose a filter that adds or takes away a line above the wines:
    they glide from where they were, none jumps. Clear the search with the keyboard open: the bar stays under your
    finger. With Reduce Motion on nothing glides or springs, and a swiped row stays where it is, with a heart on its
    start once letting go counts; with Reduce Transparency on the bar is plain. Tap a heart in airplane mode's first
    moment: the notice sits under the search, at the largest text at the top of the page. In a cellar of more than 60
    wines the order changes at once, and the bar stays while you scroll to the end and back.
16. **The plus.** In the grid, the list, the racks and 3D: a round plus at the top right, beside **History**. Scroll far
    down: it stays. As the big title goes, a strip with **Cellar** in small comes in at the top; the switch, a notice and
    the 3D view's chips go under it and cannot be tapped there. In the grid and the list the search then pushes the strip
    out and comes up beside the plus with its filter button, never under it. In 3D, a bottle's card that comes into view
    is not under the strip. Tap the plus: a light tap in the hand, and a sheet with **Scan a label**, **Add it by hand**, **Several bottles** and **Bring your
    cellar over**. Each opens its page after the sheet has gone, also when tapped twice; back again, the plus still works,
    and so it does after the sheet was swiped away. In 3D there is no other button to add with. In airplane mode the plus
    is grey and does nothing; VoiceOver reads "Add a bottle, Needs a connection". With the sheet open when the connection
    goes, each row says it. An empty cellar has its three buttons and no plus. Then once with VoiceOver (the plus is
    found near the top of the page), at the largest text (held down, its name shows large), on the smallest iPhone you
    have, light and dark, and in Dutch.
17. **Where is it?** Have five bottles of one wine: three in a rack, one in the fridge, one without a place. On its page tap
    **Where**: both places open with these bottles ringed in gold and the rest dim; the rings glow up once. Tap a spot
    under a rack: only that one stays lit; again: all of them. Back, and tap one bottle's row: its place is on top and
    only it is lit. Tap a dim bottle: its wine opens. Choose **3D**: the same rings, and with one bottle lit in a 30 by 30
    place the view opens close to it, with **Front view** to see it whole; take another bottle out and put it back, the
    rings stay. Go back and open another wine's **Where**: 3D again. Choose **Racks** in the Cellar: racks again. In
    airplane mode both open too, also for a wine whose page you never opened, and **Move** says "Needs a connection".
18. **Move from the wine's page.** Do this with a wine opened from Home, from the cellar's list, from its racks and from **Where is it?**,
    each time: you come back to the page you were on, never to Home. On a wine with one bottle **Move** opens the places at once; tap a free spot: the wine's
    page comes back and says where it went, with **Undo**, which puts it back. On the wine with five, **Move** asks which:
    tick three, **Move 3 bottles**, tap a free spot in the middle of a shelf: the first lies there and the others on the next
    free spots after it. **Undo** puts all three back on their own spots. Then a place with room for only two: it says so,
    one bottle is left, and a spot in another place takes it; back on the page one message and one **Undo** cover all three.
    With a magnum among them, each row to tick says its size, and the move screen the order ("2 of 75 cl, one of 150 cl").
    While an **Undo** is on its way **Move** is off. In **Where is it?** a fast double tap on **Move** opens it once.
19. **When some fail.** Tick three, open the places, fill the spot after the one you will tap on the web, and tap: two
    moved, one stayed, with the reason. With **Drop the next write's answer** on: all three moved, none twice. Switch on
    airplane mode while ten are on their way: it stops, says how many moved, and goes on with the rest once you are back
    online. Go back while ten are on their way: the wine's page says how many moved when they are done. Before **Undo**,
    move one of them on the web: that one is left alone, and it says so.
20. **Take several out.** Tick three, the tray button, **Gave away**: the sheet counts along and goes; the pill says three,
    with **Undo** for all. Again with one of them opened on the web first: two went, one had left already. With **Drop the
    next write's answer** on: it stops and says one may have left; try again: each is out once. And once more, but close the sheet instead: the page
    keeps saying that one bottle may have left, **Try again** settles that one only, and it is out once. Or tick two others and take
    those out: the sheet first asks about that one and says the two stay selected; after it, they still are. Tick every bottle of a wine
    nobody opened: the sheet stays with **Undo**; **Done** goes back to the cellar.
21. **Everyone.** 17 to 20 with VoiceOver (each box says its spot and whether it is ticked; the drawings are one button
    each), with Reduce Motion (the rings are there at once), at the largest text on the smallest iPhone, light and
    dark, in Dutch.
22. **Where a price comes from.** On a wine with a looked-up value: the tile at the top says what kind of value it is and from
    which day; under **Worth today** a sentence says how sure it is (three or more websites close together, two, far
    apart, one shop, auctions only, or a guess without a page). With your own value it says only that. Each bottle's price
    says "paid". Above the list the value says it is estimates, your own values, or how many of each; sorted by worth, each
    wine says which. Airplane mode: the same words, without the links.

Write down per step: worked or not, and anything unexpected, as for Phase 0.

### Device test: the glass that fills, and the swipe that shows itself

Not run yet. The splash screen itself is only the app's own in a build; Expo Go shows its own first.

1. **The launch.** Close the app and open it: the glass stands still in the same place, wine rises in it and its surface
   moves gently, and the page comes the moment it is ready, wherever the wine has got to. On a slow connection the glass
   is drunk and poured again. In dark mode the same, with a lighter red. Nowhere does the glass jump or change size.
2. **A page that waits.** On a slow connection open Profile, Friends and a place for the first time: the same glass in
   the same spot. On a quick one no glass passes by. A page seen before comes at once.
3. **What keeps its blocks.** A wine opened from the list: its picture flies in, soft blocks for the rest. A sheet and a
   part of a page: soft lines.
4. **Reduce Motion:** a still, full glass. **VoiceOver:** "Loading", once.
5. **The swipe shows itself.** Sign out and in, open **Cellar** and choose the list: after about a second and a half the
   first wine slides open by itself, shows its heart and closes; nothing became a favourite. Close and open the app:
   it does not come back. Again after a sign-out, now touching the row while it moves: it gives way to your finger. Swipe
   a row yourself before it comes: it does not come.
6. **With Reduce Motion on**, after a sign-out: a line above the list says it in words, with a cross to close it, once.
   With VoiceOver neither comes; every row has its favourite button.

### Device test: the bottle that turns once, and the value over time

Not run yet.

1. **The bottle.** Sign out and in, and open a wine from the cellar: its picture lands, and about a second later the
   bottle turns a little to one side, light gliding over its glass, and swings back. Open another wine, and the app
   again: it does not come back.
2. **It gives way.** After another sign-out, touch the bottle and drag it while it turns: it follows the finger from
   where it is, without a jump. After another, turn it yourself before it does: it does not come. Scroll the page at
   once after opening it: it waits until the bottle is in sight again.
3. **The value over time** (Insights, with values known in at least two months): slide over the line. The month and
   the amount above it follow, the digits rolling, one light tick for each month, a line under the finger. Let go: the
   month stays. Tap another place: that month. A month in which no
   bottle had a known value says "No value known", not "€ 0", and the line stops there and goes on after it. Start on the chart and go up or down: the page scrolls.
4. **Reduce Motion:** the bottle stands still and the amount changes at once. **VoiceOver:** the bottle does nothing;
   the chart is one element, swipe up or down for the next month.

### Device test: the introduction

Not run yet. Delete the app and install it again (in Expo Go its files stay: clear Expo Go's data instead).

1. **The first start.** The introduction comes, not sign-in; the rack's bottles settle in. Swipe slowly to the second
   page and hold halfway: the bottle hangs between the rack and the middle, and goes back when you go back. On to the
   third: the mark climbs the curve and "At its best" appears. The gold dot goes along.
2. **The ways on.** **Next**, **Next**, **Sign in**: sign-in comes. Close the app and open it: sign-in at once. After
   another fresh install, **Skip** on the first page does the same.
3. **Signed in.** Sign in, close and open the app: Home, without the introduction passing by. Sign out: sign-in, not the
   introduction.
4. **Both languages, dark and light**, and the largest text size: every word can be read (scroll up if it must), and
   Skip, the dots and the button can be hit.
5. **Reduce Motion:** the drawing changes per page and nothing travels. **VoiceOver:** Skip, the page's title and text,
   "Page 1 of 3" (swipe up for the next one) and the button; the next page's words are said when it comes.

### Device test: Home and onboarding (WP7)

Not run yet. The same set-up (Expo Go, a non-production environment). You need: account A with a household that has
bottles, a place and at least one bottle without a place; account B in another household; and a new address N on
the environment's sign-up list that has never signed in. On the web, as A (the household's owner), make an invite
code under Profile. Do it once in English and once in Dutch, once in light and once in dark mode.

1. **Home.** Sign in as A. Home shows the day, "Good …, A", the household's name and "x bottles · y wines". Tap the
   figures: **Insights**. Back on Home, "… bottles without a place" leads to **Places**; a wine under "Time to open",
   "Recently added" or "Opened lately" opens that wine. Pull down: it refreshes.
2. **Offline.** With airplane mode on, pull down: Home stays, with a line that it may be out of date. Close the app
   from the app switcher, open it again still offline: "You're offline", **Try again** and **To the saved cellar**.
3. **Onboarding.** Sign out, sign in as N. "Welcome to …", step 1 of 4: **Continue** without the tick says to confirm;
   tick "I am 18 or older", **Continue**. Give a name, **Continue**. Step 3 asks for a list:
   **No, or not now**. Step 4: **Start one**, a name, **Create household**: Home opens, empty ("Your cellar starts
   here.", **Scan your first bottle**, **Add a bottle**). With another new address, answer **Yes, in the Wijnkelder app**
   at step 3: step 4 says what follows, and after the household **Bring your cellar over** opens. Back leads to Home, and
   only then the PIN is offered.
4. **A lost answer** (development build). Sign in as a second new address N2 and go to step 4. Switch on **Drop
   the next write's answer** at the bottom of the screen (development builds only), then tap **Create household**:
   it says the household may have been made, and that trying again can't make a second one. Tap it again: Home
   opens. On the web, N2 has **one** household.
5. **Join.** Sign in as a third new address N3. At step 4, **Join with a code**: type a wrong code ("abcd-ef01-2345"):
   the sentence names mistyped, expired or used. Type A's code: Home opens with A's household and its cellar.
6. **Already in it** (optional; `household.test.ts` covers it). On the web, make an invite code for B's household
   too, and have N3 join it there as well, so N3 is in A's and B's. On the web, make A's household N3's active one,
   then leave it (Profile). In the app, sign in as N3: onboarding shows "Your households" with B's and **Open …**.
   At step 4, join with B's code: "You already belong to …, so the code wasn't used." Tap **Open …**: Home, B's.
7. **VoiceOver and text size.** With VoiceOver on, the tick box reads its state, the choice reads "Start one,
   selected"; at the largest text size nothing is cut off and every button can be hit.
8. **Nothing left behind.** Sign out, sign in as B: Home shows only B's household; nothing of A's or N's.
9. **How Home moves.** With at least two wines ready to drink: **Something else** a few times, also quickly: the words
   slide in, the bottle comes down on its foot with a light tap in the hand, the shadow gathers, and the two buttons do
   not move. A bottle picture is there at once, not first the drawn bottle. Scroll slowly down and up, and pull down:
   the bottle leans a little and stands straight again at the top. Open a wine and come back: the bottle does not fade
   in again. Flick "Time to open" and "Recently added": each comes to rest with a bottle in line with the page, and the
   last one can be seen whole. Tap the bottle itself: its page opens. Then with Reduce Motion on: nothing slides, falls
   or leans. With VoiceOver on, **Something else** says the new wine's name, and the bottle is not a stop of its own.

### Device test: What do we drink with dinner

1. Home, with bottles in the cellar: under Tonight the row "What are you eating?" scrolls to the screen's edges.
2. Tap a dish: its bottles come at once, the best first, each with why, how ripe it is and its place. Tap one: its
   picture flies to the wine's page, and with the back button home to its card; the same answer is still there. Under
   Reduce Motion nothing flies. On dark the page has the same light as Home.
3. "All dishes": search "steak", then "biefstuk", then something that is not there. The menu stays in reach.
4. A dish nothing suits (a dessert, without a sweet wine) says so and leads back to the menu. One that only wines suit
   which are too young or kept says that instead, with those wines under it.
5. VoiceOver reads a card as one button: the wine, how well it suits, why, how ripe and where. In the menu it says how
   many dishes a search finds, or that there is none.
6. The largest text size: nothing is cut off, a long wine name included; the name stands under the picture. In aeroplane mode after the cellar was seen once: the answer still comes.

### Device test: the offer to set a PIN

Not run yet. Needs a fresh install (delete the app first) and an account without a PIN.

1. Sign in with the code: over Home a sheet asks "Sign in faster next time?". **Set a PIN** opens Profile › Sign-in and
   security, with Profile to go back to; set one, after the e-mailed code.
2. Delete the app, install it again, sign in to an account without a PIN, and swipe the sheet away. Close and open the
   app, sign out and in again: it does not come back.
3. A new person sees it after onboarding, not during it. Someone who has a PIN never sees it.

### Device test: Adding a bottle (WP5)

Not run yet. The set-up of the device test above (Expo Go, a development build, a non-production environment, accounts
A and B in different households), with A in **two** households (create a second one on the web, or accept an invite),
a place in A's household, and a white wine whose label does not print the word "white" (the owner's test bottle; the
label must name its grape, Chardonnay for example). Do it once in English and once in Dutch, once in light and once in
dark mode.

1. **Scanner.** Tap the **Scan** tab. The scanner is in the phone's language: "Scan a label", the
   tips, **Single** and **Bulk**, the viewfinder with its frame, the shutter, the light, the picture button, the photo
   notice and **Add it by hand**. The device test of the viewfinder itself is below.
2. **Permission refused.** In iOS Settings › Expo Go, turn the camera off and open the scanner: the app says it may
   not use the camera, with **Open Settings**, which opens the settings; choosing a photo and **Add it by hand** still
   work. Turn the camera on again and come back: it films. iOS may close the app when this setting changes; then open it and
   the scanner again.
3. **The white bottle.** Scan it. The review shows "A new wine" (or the wine found), the fields read from the label,
   each marked ("From the label", …), and the kind **White**, marked as suggested from the grape. Change a field: its
   mark goes. Save it: one bottle, white, in the cellar.
4. **A bottle you have.** Scan a label of a wine in the cellar: "We found it" and the wine chosen; or "Is it this
   wine?" when the label differs, with the difference named, and **Use … after all** / **Not this one**.
5. **Unreadable.** Photograph something that is not a label: "Fill it in yourself", with why, and empty fields to
   fill in; saving works once producer, name and kind are there.
6. **Lost answer.** Switch on **Drop the next write's answer**, save: the screen says it may have been saved and that
   trying again cannot add a second bottle. **Try saving again**: saved, and the cellar has exactly one more bottle.
7. **Place it.** Under "Where does it go?" tap a free spot, or **Not placed yet**. "Added to your cellar." with where it
   went, **Scan another** and **See my cellar**. Once more with **New place** there: it opens in a sheet, and after it you
   are back at the same scan, with the new place in the picker. Then choose a place, delete it on the website and add: it
   says so, and you can choose another.
8. **Household switch.** Start a scan in A's first household and stop at the review. Switch to the second household
   (on the web, then open the scanner again on the phone, or in the app). The scan is not there: the scanner starts empty,
   and nothing was added to either household. Back in the first one, the scanner offers to go on with it.
9. **Add by hand.** **Add it by hand** in the scanner (or **Add a bottle** on an empty cellar's Home): type two letters of a wine you have, then more: results come after a short
   pause, with "In your cellar ×n". Pick one; set 6 bottles, a price and (under **More details**) a purchase date;
   **Continue**; pick a free spot: "The first bottle goes here…"; **Add 6 bottles**. Done names the 6 bottles and the
   place, with **Add another**, which starts again with an empty search.
10. **A new wine by hand.** Search for a name you do not have: **Add "…" as a new wine**, fill it in, add one bottle,
    **Not placed yet**. It is in the cellar, without a place.
    Then once more with a price and 2 bottles, and under "Where does it go?" **New place**: make one. The picker shows
    it; go **Back**: the price and the count are still there. Do it with airplane mode on too: the sheet says the place
    may have been made; closed and opened again it still has the name, and trying again makes one place, not two.
11. **Spot taken meanwhile.** Add by hand up to "Where does it go?", pick a spot; on the web, put a bottle on that spot;
    on the phone tap **Add**: "That spot was just taken. Pick another." and the places are reloaded.
12. **Offline.** With airplane mode on, search: "CELLR can't be reached right now. What you typed is kept."; try to
    add: "You're offline…". Off again, **Try again** works.
    **Your own wine after a scan.** Scan a label of a wine in the cellar, with part of it covered so that it is read as a
    new wine. Tap **Search your wines**, pick it and add: the count of that wine goes up and there is no second one. Again,
    and now type the wine's name yourself with one letter wrong: **Is it one of these?** appears under the fields.
13. **Too many searches.** On an environment with the search limit, type quickly many different searches: the app
    says it was a lot of searching, resumes by itself after the time the server gives, and the wine can be typed in
    meanwhile.
14. **VoiceOver and text size.** With VoiceOver on, every field, kind and button reads its name; the done state is
    read out. At the largest text size nothing is cut off.
15. **Nothing left behind.** With a scan at its review, sign out and sign in as B: the scanner starts empty and
    nothing of A's appears in the search or the places.
16. **To the wishlist, in a shop.** Scan a wine you do not have. Above the number of bottles: **To wishlist**. One tap: "On
    your wishlist", with the vintage, and nothing in the cellar. **Undo**: it is off the list and your scan is back as it was.
    Tap again, then **See your wishlist**: it is there once. Scan the same wine and vintage again: it says it is on your
    wishlist already; **See your wishlist** there opens it over the scan, and **Close** there is the scan again; another vintage takes the
    message away. With **Drop the next write's answer** on: it says it may have gone through; again: once on the list.
17. **Every dead end has a way on.** Scan, and turn airplane mode on while the label is being read: under the photo, next to trying again, **Fill in the wine
    myself**: the fields open with your photo above them; leave the scanner and open it again: what you filled in is
    still there; back online, add it: the bottle is there without a label photo.
    In the cellar's list search for a wine you do not have: **Add "…" by hand** opens the add with those words
    searched. Do the same from an empty spot of a rack. Deny the camera: **Add it by hand** is under the view.

Write down per step: worked or not, and anything unexpected.

### Device test: Profile and account (WP8)

Not run yet. The same set-up (Expo Go, a **non-production** environment). You need: account A, the owner of
household A1 and of a second household A2 that only A is in; account C, a member of A1. Do it once in English and
once in Dutch, once in light and once in dark mode, and once at the largest text size.

> **Delete only a test account.** Step 9 deletes the account it is run with, at once and for good, with every
> household only that account is in. Use a throwaway test account on a non-production environment, never your own
> or anyone's real account, and never production.

1. **Profile.** Sign in as A, open **Profile**: your name and e-mail, the active household, Your households, Language,
   Sign-in and security, Label reading, Share feedback, Privacy policy, Terms of use, Support, **Sign out**, under
   "Danger zone" **Delete my account**, and the version at the bottom.
2. **Name and language.** Change your name: it shows at once, and on the web after a reload. Switch the language to
   Dutch: the whole app is Dutch at once; on the web, Profile shows Dutch after a reload.
3. **Legal pages.** Tap Privacy policy, Terms of use and Support: each opens in a browser inside the app, in the
   app's language, on the environment's own web address. (Before PR #278 is deployed there, these pages do not
   exist yet.)
4. **Switch.** In **Your households**, switch to A2. Every tab starts again: Places shows A2's places from its list,
   Cellar A2's cellar, and nothing of A1 shows anywhere. Switch back to A1.
5. **Invite.** In A1, tap **Invite someone**: the code appears and the share sheet opens; send it to yourself.
6. **Create and join.** **Start or join another household** → **Start one**, name it "Test 3": it
   becomes the active one. With the debug switch **Drop the next write's answer** on (Scan tab), create "Test 4",
   then **Try again**: there is exactly one "Test 4" in Your households.
7. **Members, remove, leave.** In A1 as A: C is listed as Member, with **Remove** (confirm; then invite C back).
   Sign in as C: on A1, **Leave household** (confirm): C goes to onboarding if A1 was C's only household. As A on
   "Test 3", leaving is not offered ("You're the only one in this household…").
8. **Delete a household.** As A on "Test 4": type a wrong name, the button stays off; type "Test 4", **Delete
   everything**: it is gone, and if it was active another household is active now.
9. **Delete the account (refused, then done).** As A, **Delete my account**: the screen lists A1 as blocking ("you
   are its only owner and others are still in it") with **Go to A1**. Type A's e-mail address, tap **Delete my
   account**: "Your account was not deleted. You are the only owner of A1…". Tap **Go to A1**, remove C. Back on the
   delete screen, A1 now reads "deleted too". Delete: the sign-in screen appears with "Your account has been
   deleted". Sign in as C: A1 is not among C's households. On the web, nothing of A's old account (name, households,
   cellar) shows for A's address.
10. **Lost answer** (development build, with another throwaway account D): switch on **Drop the next write's
    answer**, then delete D's account: the answer is thrown away after the server deleted it, the app checks, and the
    sign-in screen appears with "You've been signed out"; never the app still signed in, and one request only. With airplane mode switched on right after tapping delete: the screen
    says it could not tell, with **Check again** and **Sign out of this iPhone**; switch airplane mode off and tap
    **Check again**.
11. **Feedback.** **Share feedback**: pick a category, write at least 10 characters, tick the device line, send:
    "Thank you!". In the admin inbox on the web it shows with "iPhone · iOS app".
12. **Photo and data.** On Profile, **Take or choose a photo**, then the camera: iOS asks with the text that names the
    profile photo; move and zoom it in the circle, past its edge too (it comes back), then save; it shows on Profile, in the household's members and on the web, for C too.
    Replace it from the library: no permission is asked. In airplane mode the photo stays with "Try again". **Remove
    photo** takes it off, also on the web. **Download my data**: the share sheet opens with
    `cellr-<date>.json`; save it to Files and open it: the household's bottles are in it.
13. **Helping the shared wine list.** Needs an environment that collects (`/admin/catalog` → Collection). Profile shows
    **Help improve the shared wine list** with what counts and "You are helping." or "You are not helping"; the website's
    Profile says the same for this account. **Stop helping**: "Stopped. What you contributed was removed.", and on the
    website after a reload too. Open **Scan**: the line about the shared list under the viewfinder is gone, for one label
    and for several, and the one above **Add** at the last step of adding by hand. **Help**: both are back. In airplane mode the button is off and says "Needs a connection". Switch the
    household on the website, come straight back and tap the button: it is saved, not refused. With Collection off,
    reopen the app: neither the part nor the lines are there.
14. **VoiceOver.** Every row and button reads what it does; the destructive buttons say what they remove.

Write down per step: worked or not, and anything unexpected.

### Device test: Friends

Not run yet. The same set-up, with two accounts A and B on two phones, or B on the web. A build of the `preview`
profile or Expo Go has the area; a `production` build must not.

1. **Off.** With `EXPO_PUBLIC_CELLR_FRIENDS=off`: no Friends in Profile, nothing on Home, no Recommend on a wine.
2. **Find.** As A: **Profile** → **Friends**. Choose an account name; share the code (the share sheet opens). Find B by
   account name and by code; a wrong code says nobody was found. **Add friend**: "Request sent."
3. **Answer.** As B: Home shows the request, with what a new friend will see under it; accept it there. Both see each other under **Your friends**. Repeat with
   a decline and with a withdrawal.
4. **Share.** As B, set **Ratings and notes** to Chosen without A, **Save**. As A, open B: Ratings says B does not
   share them. Tick A; pull to refresh as A: they show. Share the cellar: list and racks show, and no bottle can be
   tapped.
5. **Recommend.** As A, on a wine: **Recommend to a friend**, tick B, add a word, send. As B: Home names it, Friends
   shows it as New; **Add to wishlist** puts it on the web's wishlist; **Dismiss** takes it away. In a development
   build with **Drop the next write's answer** on, send one: the sheet says it may have reached B, the text is
   fixed, and one button sends the same again. Leave the wine's page and open it again: it says that the recommendation
   is not finished.
6. **Remove.** As A, open B, then as B remove A. Pull to refresh as A: "not friends", and nothing of B stays on screen.
   Become friends again; as A, remove B and go back at once: B and B's recommendations are gone from Friends and Home.
   Open B's page, close it, switch on airplane mode and open it again: an error, and nothing B shares. Do the same
   after leaving the app and coming back.
7. **An old form.** As A, open Friends on the phone and change **Taste profile** without saving. On the web, switch
   **Cellar** off. **Save** on the phone: the cellar stays off. Change the same setting on both: the phone asks.
8. **Report** a person, a recommendation and a shared note: each is on `/admin/reports` with its reason and words. Open
   the same sheet again: it says that it was reported already. Without a connection: an error, and nothing sent twice.
   In a shared household, report another member's tasting with a note (`/admin/reports`) and a label photo
   (`/admin/feedback`).
9. **Block.** As A, block B from B's page: the sheet says what goes before the tap. On closing it, B's page closes, and
   B is nowhere in Friends or on Home but under **Blocked people**. As B: A is not found by code. As A, **Unblock**: B can
   be found again and is no friend. Repeat from a found person and from a request, and once with **Drop the next
   write's answer** on: B is blocked all the same. Check that the sheet closes smoothly and the page behind it answers.
10. **A sheet that is sending.** On a slow connection (iOS Settings › Developer › Network Link Conditioner, "Very Bad
    Network"), send a report, and while it is on its way swipe the sheet down, tap ✕ and, with VoiceOver on, make the
    escape gesture (two fingers, a quick Z): it stays open until it says what happened, also when that is an error, and
    then closes each of the three ways. The same for a block, and for a report about a person after the block, where
    **Done** waits too. The same for **Report** on another member's tasting.
11. **Offline** in every step: the banner, an error with a way to try again, nothing sent twice. **Sign out** as A, sign
    in as B on the same phone: nothing of A's friends.
12. **VoiceOver** and the largest text size: every person, wine and button is named; ticks say whether they are on.

### Device test: Wishlist, my ratings, taste profile and Insights

Not run yet. The same set-up (Expo Go, a non-production environment): account A with bottles, some opened and rated,
and account B in another household. Once in English and once in Dutch, once in light and once in dark mode.

1. **The ways in.** Profile, "Your wine": each of the four rows opens its screen. Home: the figures open Insights,
   "Your ratings" opens My ratings.
2. **Wishlist.** Add a wine from the search with a vintage, a price and a note, and one by hand. Both show, also on the
   web. Add the first again: "already on your wishlist". Edit it; remove it; **Undo** brings it back.
3. **Bought it.** On a wish, **Bought it**: add by hand opens with the wine and vintage filled in. Save a bottle: it is
   in the cellar and the wish is gone. Do it again but leave before saving: the wish stays.
4. **A lost answer** (development build): with **Drop the next write's answer** on, add a wish, then add it again: there
   is one such wish. Once more, but change the vintage before the second tap: it says the first one is on your wishlist,
   and your text stays.
5. **My ratings.** The numbers match the web's. Search, order and pick a kind of wine. Open an entry's wine; go back;
   **Edit rating**, change the stars: the list and the numbers follow.
6. **Taste profile.** **Edit** the answers and save: the gauges follow, and the web shows the same.
7. **Insights.** Every figure and chart that the web's page has too matches it for the same household; only "Vintages"
   shows years here and decades on the web, with the same bottles in all. In a cellar
   with a magnum, a bottle without a price and one priced in another currency: the price bands, "Cost most" and "What
   you spent" each name the bottles they leave out, and the two bottles that stand out open their wine.
8. **Offline.** Airplane mode, pull down on each: what was there stays, with a line that it may be out of date.
9. **VoiceOver and text size.** On Insights every row reads its figures; on the value line, swipe up and down goes
   through the months. At the largest text size nothing is cut off.
10. **Nothing left behind.** Sign out, sign in as B: none of A's wishes, ratings, answers or figures.
11. **Where a price comes from.** On Insights the value says whether it is your own values, estimates, or how many of each,
    and the day it was worked out; "Worth most now" and "Cost most" say what kind of price they are.

### Device test: Bringing the old app's cellar over

Not done yet. With a test household and an invented backup, never someone's real one:

1. In the old app on the home screen: Instellingen → Back-up → "Back-up opslaan". Note exactly what iOS shows, how the
   file gets into the Files app, and whether the old app can be used again after that. Correct the steps on the import
   screen (`mobile.import.step*`) where they differ.
2. Profile → Your data → "Bring your cellar over". The picker shows the file; closing it changes nothing.
3. Choose a photo saved as a file, a text file, another `.json`: each says what is wrong.
4. Choose the backup, then one with label photos near the limit (140 to 150 MB): it is read without the app closing,
   the spinner keeps turning and **Back** answers meanwhile. Note how long it takes. One above 150 MB says that it is
   too large.
5. The review matches the old app's numbers. Change the score scale. Confirm: the cellar, places and History are filled.
6. The same file again: it says so and asks for the tick.
7. Airplane mode right after the confirm: "We didn't hear back"; "Look in my cellar" tells what happened.
8. VoiceOver and the largest text size on every step.

### Device test: AI consent (WP3)

Not run yet. The same set-up (Expo Go, a **non-production** environment where #294 is deployed). You need two test
accounts, A and B, each with a household, and a label photo. Do it once in English and once in Dutch, once at the
largest text size, and once with VoiceOver.

1. **First use.** As A (never asked), open **Scan**, take or choose a photo: the photo shows, and under it the whole
   text ("Let the AI help with your wines?", what is sent, to OpenAI, why, what happens without it) with **Allow**
   and **Not now** one under the other, the same size. Nothing was sent yet (no "Reading…").
2. **Not now.** Tap **Not now**: the scan ends and **Add by hand** opens. Profile → **Label reading** reads "Not
   chosen yet."
3. **Allow, and the photo goes on.** Scan again, tap **Allow**: "Your choice is saved", then the same photo is read
   without taking another. Profile → Label reading reads "Allowed since" today's date.
4. **Withdraw.** Profile → **Label reading** → **Withdraw**. Scan: the text is asked again before anything is sent.
5. **Withdrawn elsewhere.** Allow again in the app, then withdraw on the web (Profile, the AI). Without restarting,
   scan: the app reads the consent afresh and asks; nothing is read.
6. **Changed meanwhile.** Open Label reading on the phone (not allowed), allow and then withdraw on the web, then tap
   **Allow** on the phone: "Your choice about the AI changed in the meantime…", the screen shows the consent as it is
   now, and nothing is sent again until you tap again.
7. **No answer.** With airplane mode switched on right after tapping **Withdraw**: the screen says the withdrawal may
   not have arrived and photos are kept back. Switch airplane mode off and scan: still asked. Tap **Withdraw** again:
   settled.
8. **Another person.** As A, allow; sign out; sign in as B (never asked): the first scan asks B, and B's Label
   reading reads "Not chosen yet."
9. **A server without consent** (an environment before #294, if one is at hand): scanning works as before, with the
   notice of where the photo goes, and Label reading says the choice can't be saved yet. (A production build never
   does this: there no photo is sent; release gate 27.)
10. **A restart after no answer.** As in step 7, but force-quit the app while the withdrawal is unsure, open it again
    and scan: still asked, nothing sent. Withdraw again: settled.

Write down per step: worked or not, and anything unexpected.

### Device test: The viewfinder

Not run yet; only an iPhone can show these. Once in Expo Go, and again on the first build of our own.

1. **Asked once, and only here.** On a fresh install nothing asks for the camera before the scanner opens. The question
   is in the phone's language (own build), and the microphone is never asked for, nor listed under Settings › CELLR.
2. **The camera stops.** Watch iOS's green dot. It goes out on: closing the scanner (also by swiping it down), Bulk's
   **Review**, a photo opened from the tray, the home screen, the app switcher, the lock button, and an incoming call that
   takes the screen. Note what a call shown as a banner does. Back in the scanner it films again, with the light off. Pull the
   control centre down and away and press the shutter at once, ten times: it waits for the picture, and the app stays
   open.
3. **A photo.** The shutter answers with a haptic, and the photo shows what the viewfinder showed and a little more round it. Try a label close by, in
   poor light, with the light on, and with the phone on its side: sharp, upright and read as well as with iOS's camera.
   Tap the shutter twice quickly: one photo. In Bulk, press it and at once **Review**, or a photo of the tray, or
   **Close** twice, or swipe the scanner down: the new photo is in the batch too, and only the scanner closes. Press it,
   then **Close** and at once **Review**: only the first is followed. Press it, then **Review** and at once **End batch**:
   that waits until the photo is in the list.
4. **Twenty in a row.** Bulk, twenty photos as fast as the shutter allows, on the oldest iPhone at hand: no crash, no
   photo lost, the readings follow one at a time. Then go on to forty: the tray scrolls as smoothly, **Review** shows them in
   parts of twenty, and nothing on screen says that a new batch of the server's began. With ten photos still to read, leave
   the iPhone alone: the screen stays on until the last is read, and goes off after that. Then again, and lock the phone
   for a minute while photos are read: back in the app it goes on by itself, and no photo is read twice (**Admin → AI**
   counts the readings).
5. **The camera taken away.** Start a video call in another app, leave it in picture-in-picture, open the scanner and
   press the shutter; then the same with the scanner opened first. Note what happens: a photo, words that it failed, or
   the app closing. Do it also on a phone that is hot from use, if one is at hand.
6. **The way out.** Refuse the camera, then restore it from Settings. If the viewfinder ever says that the camera
   stopped, the shutter opens iOS's camera.
7. **For everyone.** VoiceOver: every button has a name, and a photo is told once it is there, not at the press. The
   largest text size, Display Zoom, Dutch, Reduce Motion, dark, and the smallest iPhone: nothing overlaps, also with
   the camera refused and photos in the tray, **Review** is a whole word or a symbol, and every button can be reached.

### Device test: Several bottles in a row

Not run yet. The same set-up (Expo Go, a non-production environment), account A with a household that has a place
with a few free spots, AI consent given (Profile → Label reading), and five label photos in the library: two of the
same wine and vintage, one wine the household does not have, one photo that is not a label, and one label without a
year. Do it once in English and once in Dutch, and once with VoiceOver on.

1. **Offered.** Scan → **Bulk**. The **i** in the viewfinder names the 150 photos, the hourly limit and what closing
   the app does. On a deployment where the server refuses batches for this household: only "isn't available for this
   household right now" and **Scan one bottle**, no premium or upgrade words.
2. **Reading.** The picture button five times, quickly, then **Review**. Each is in the tray, and in the list as "Waiting", then "Reading…", one at a time;
   the list shows found, check it (the wine it does not know, the label without a year) and not read (not a label).
3. **Consent.** Profile → Label reading → withdraw. Back in the batch, add a photo: "Needs your consent", the consent
   panel, and nothing is sent. Allow: the waiting photo is read.
4. **Correct and count.** On the second photo of the same wine, **Count with photo 1**: photo 1 shows 2 bottles.
   **Check and correct** on the label without a year: give one, or NV. On the wine it does not know: check the fields.
   On photo 1, set 3 bottles and a price. **Leave out** the photo that is not a label.
5. **Confirm and place.** The list says how many are ready and which photo needs a look next; the main button counts
   only ready bottles. **Check**, then **Confirm** each photo that needs a look: the next one opens. Each card shows a
   proposed place and spot, never one spot twice; photos of the same wine are proposed side by side. On one photo,
   **Change place** → tap a free spot; on another, **No place**. Try **Put all in…** and set it back. **Add 5
   bottles** (3 + 1 + 1). Each row shows **Added**; the summary says 5 bottles of 3 wines, how many were placed and
   names the bottle without a place: **Choose a place**, tap a spot: "Placed". **Open cellar**: they are there, once,
   on the spots shown.
   - **The owner's case** (24 December): a place with exactly 2 free spots, and 3 bottles scanned. The third card
     says the place is full for one bottle. Add all: the summary names that bottle with **Choose a place**; free a
     spot from the web, open the picker again, and place it.
6. **Lost answers** (development build; the switch **Drop the next write's answer** is in the single scanner and
   holds for the next write of any screen). In a new batch, add photo A and wait for "Found" (that also started the
   batch). Close, open Scan, arm the switch, **Go on with your batch**, add photo B: "Answer not received", then its
   answer is asked from the batch and it shows "Found", with no second reading. Close, arm the switch again, go on,
   **Add 2 bottles**: photo A "May have been added", photo B "Added". **Try again**: A "Added", and the cellar has each
   bottle once.
7. **Offline.** In a new batch, airplane mode on, add a photo: "There is no connection", nothing lost. Airplane mode off,
   it is read by itself. Then five photos in airplane mode, with the first of the batch read before it: all five wait, none
   fails, and they are read once airplane mode is off.
8. **Switch and close.** With photos in a batch, switch the household in Profile: a question names the bottles. **Cancel**:
   nothing changed. Again, **Delete and go on**: the batch is gone, and nothing asks about it in the other household. Start
   one again, close the screen and open it from the scanner (**Go on with your batch**): it is there. Close the app from the
   app switcher and open it: "Continue your batch of 3 bottles?" over Home. **Not now**, close and open the app: asked again.
   **Continue**: the list, as it was, and nothing is read before a tap. Then start one, switch the household on the web and
   open the app: it says that there is a batch of another household, and does not open it.
9. **Half-typed details.** In a batch, **Check and correct** a photo and type a price like `12,5,` or a date like
   `2026-1`: **Add all** is disabled and names that photo. Fix it (or close the editor: the last valid values stay):
   **Add all** works again. **End batch** with a photo not added asks first.
10. **A spot taken meanwhile (single scan).** Scan one label, choose 2 bottles and a free spot. Before saving, fill that
    spot from the web. **Add**: "That spot was just taken", the place picker and the count stay open; pick another spot
    and **Add** again: both bottles are there once, the first on the new spot. The done screen names a spot only for
    one bottle, and says how many got no place when the place was full.
11. **Fill in a photo that was not read.** Take three in airplane mode. The first says it failed or was lost: **Fill in the wine
    myself** opens its fields under the small photo. Fill it in, go online, **Go on**: the others are read, this one is not, and
    **Add all** adds each once.

### Device test: The cellar without internet

What it has to do is in [SAVED-CELLAR.md](../../docs/mobile/SAVED-CELLAR.md). In Expo Go or a preview build, on staging.

1. **Make a copy.** Sign in as A with a connection. Open **Cellar**, scroll so that some pictures show, open two wines,
   open **Places** and one place. Wait half a minute, or go to the Home Screen.
2. **Cold start.** Airplane mode on (and Wi-Fi off). Close the app from the app switcher and open it. Home says "You're
   offline", with **To the saved cellar**. The line over the tab bar says "Saved copy from …" with the day and time.
3. **Look.** The list, search and filters, the two wines, the racks, the map and the 3D view work, the pictures seen are
   there, and the others are drawn. A wine's page says when it was saved. A wine not opened before shows its name, how
   many and where, and that the rest was not saved.
4. **Nothing can be changed.** On a wine: open, edit, move and rate are grey with "Needs a connection"; there are no
   hearts to tap. A held bottle in a rack does not lift and says why. With VoiceOver the reason is read with the button.
5. **An expired sign-in.** Leave it closed in airplane mode for over an hour, open it: the same copy.
6. **Back.** Airplane mode off: within half a minute, or at once with a pull down, the line goes and the buttons work.
7. **It goes.** Airplane mode on, sign out (it works), airplane mode off, sign in as B: nothing of A. Sign in as A, make a
   copy, close the app; remove A from the household as its owner on the website; open the app with a connection: the
   household and its bottles are gone, and stay gone in airplane mode.
8. **Light and dark, largest text, Dutch:** the line and the grey buttons can be read in full.

### Troubleshooting

- **Expo Go cannot reach the development server over Wi-Fi** (the project does not load, or times out). On that run,
  Windows had classified the Wi-Fi as a **Public** network, and the firewall rule for Node that Windows offers covers
  private networks only. Either mark that network as Private in Windows' network settings (only on a network you
  trust), or use Expo's tunnel: sign in once with `npx expo login`, then start with `npx expo start --tunnel` in
  `apps/mobile-expo`. The tunnel worked on that run. It serves the development bundle from a public address through
  Expo's tunnel service for as long as it runs, so stop it when you are done and keep using a non-production
  environment.
