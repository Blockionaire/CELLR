# CELLR for iPhone: looking like the web app

**Status:** gap list per screen, read from `origin/main` on 2026-12-24 (after #331). It changes nothing by itself. The
order of the work, the parked branches and the owner's open choices are in [DESIGN-PASS-PLAN.md](DESIGN-PASS-PLAN.md).

The owner decided: first all functionality, then one complete design pass that makes the app look like the web app on
a phone, while it stays a good iOS app. #301 (Home) and #302 (a wine's page) did a first part; on a device the owner
found it "better already, but still missing a lot of design things".

**How it was compared.** The web's code wins wherever it differs from a picture. The design system's phone pictures
(`apps/web/e2e-design/__screenshots__/phone/*`, 390 × 844, 2026-12-13) were used for the shared parts; some of their
prototypes are older than the code. Nothing here was compared side by side on a device: "verify" marks what the code
alone could not settle.

**Paths** are short: `web/` is `apps/web/src/`, `app/` is `apps/mobile-expo/src/`.

**Size:** S is hours, M is about a day, L is several days or a new technique. **Not v1** marks an item that needs
something v1 does not have; it is listed, not planned.

## What already matches

- **Colours, fonts and the type scale.** `app/ui/tokens.ts` carries the web's colours in both themes, Instrument Serif
  and the sans, and the same text steps (caption 12, small 14, body 16, title 20, headline 28, display 40) as
  `web/app/globals.css`. The design pass changes components, not tokens.
- **The bottle**, drawn from the web's own paths (`app/ui/bottle.tsx`, checked against the web by `bottle.test.ts`),
  the deep-wine hero on Home, the wine's stage and the drinking-window chart (#301, #302).
- **Two dependencies** came for this, both in Expo Go 58, MIT and free: `react-native-svg` (without its
  `react-native-svg/css` entry, whose `css-select` and `css-tree` the root `pnpm.overrides` remove; a lint rule refuses
  that import) and `expo-linear-gradient`. The design pass adds none.
- **The arrival**: items rise in one after another (`app/ui/reveal.tsx`, 460 ms, 50 ms apart), and stand still
  under Reduce Motion.

## What makes CELLR recognisable (check every screen against these)

1. **The bottle and its stage** where the web shows a wine: pictures, not rows of text.
2. **Type on the page**: serif headlines standing on the canvas, bronze uppercase eyebrows, no box around a section.
3. **The deep-wine card**, one per screen at most, the same in both themes.
4. **Pills and round buttons**: 52 pt pill buttons, 44 pt round icon buttons, chips.
5. **Motion that explains**: arrival, a card that presses, a sheet that rises.

## Everywhere: the shell and the shared parts

| #   | Difference (web → app now)                                                                                                                                                                                       | Files (web → app)                                                  | Size | Note                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---- | -------------------------------------- |
| G1  | **Tab bar.** Web: Scan is a raised 56 pt round accent button with a canvas ring; the active tab has a soft accent pill; labels ink / ink-3. App: iOS's standard bar, tinted icon, an ordinary Scan tab           | `ui/app-shell/bottom-nav.tsx` → `app/(tabs)/_layout`               | M    |                                        |
| G2  | **Fourth tab.** Web: Sommelier. App: Places (racks live under Cellar on the web)                                                                                                                                 | `ui/app-shell/nav-items.ts`                                        | —    | Sommelier is not v1: Places stays      |
| G3  | **Icons.** Web: its own line icons (stroke 1.75). App: SF Symbols. Owner's choice 1                                                                                                                              | `ui/icons.tsx` → `ui/icon.tsx`                                     | S/L  |                                        |
| G4  | **Page headers.** Web: serif title on the left, 44 pt round buttons on the right. App: iOS's large title in the serif, native header buttons                                                                     | `ui/page-header.tsx` → `ui/header.ts`, each screen                 | M    | Keep iOS's back button and swipe back  |
| G5  | **Section headers.** Web: serif title, a quiet count beside it, an action at the end ("All"). App: the title only                                                                                                | `ui/section-header.tsx` → `ui/section.tsx`                         | S    |                                        |
| G6  | **Phase pill.** Web: "At its best" in a beige pill with a dot. App: a dot and words                                                                                                                              | `ui/status-pill.tsx` → `features/cellar/parts.tsx`                 | S    |                                        |
| G7  | **Buttons.** Web: 52 pt pills (accent; secondary on a beige raised fill; quiet as text), a press scale. Verify the app's heights, fill and press against `buttons-*.png`                                         | `ui/button.tsx` → `ui/button.tsx`                                  | S    |                                        |
| G8  | **Sheets.** Web: 28 pt top radius, a grabber, a serif title with a round ✕, full-width pills. App: iOS's page sheet; the title and buttons can follow the web, the sheet stays iOS                               | `ui/sheet.tsx` → `ui/sheet.tsx`                                    | S    | Used by about 15 sheets: one change    |
| G9  | **Loading.** Web: skeletons in the shape of what comes. App: a spinner with words                                                                                                                                | `ui/skeletons.tsx` → `ui/loading.tsx`                              | M    |                                        |
| G10 | **Empty states.** Web: three bottle tiles (red, white, rosé, the middle raised), a serif line, one pill. Verify the app's `EmptyState` against `loading-and-empty-*.png`                                         | `ui/empty-state.tsx` → `ui/empty-state.tsx`                        | S    |                                        |
| G11 | **Confirmations.** Web: a toast. App: words in the screen and a VoiceOver announcement. Owner's choice 2                                                                                                         | `ui/toast.tsx` → —                                                 | S    |                                        |
| G12 | **Motion.** Web: the wine's picture morphs from its card into the page; cards scale when pressed; the tab pill slides; numbers roll. App: the arrival only                                                       | `ui/motion.ts` → `ui/reveal.tsx`, `ui/motion.ts`                   | L    | Morph: verify what Expo Go 58 can do   |
| G13 | **Logo** on the sign-in and onboarding shell. App: none on screen                                                                                                                                                | `ui/logo.tsx` → —                                                  | S    | The project's own artwork              |
| G14 | **Theme choice** (light, dark, system) in Profile. App: follows the iPhone. Owner's choice 3                                                                                                                     | `ui/theme.tsx` → `ui/theme.ts`                                     | M    |                                        |
| G15 | **Glass.** Web: surface at 80 % with a blur behind floating buttons and the pinned bar. App: a solid canvas at 90 %                                                                                              | many                                                               | S    | A real blur needs `expo-blur`: not now |
| G16 | **Cards.** Web: one card with four kinds (plain with a hairline, raised, tile, the deep-wine hero). App: one raised card everywhere. Lists of settings on the web are plain cards; screens of figures are raised | `ui/card.tsx` → `ui/card.tsx`                                      | S    | New: the web's Design System 2.0 card  |
| G17 | **Chips and the segmented switch.** Web: chips with counts and a sliding segmented switch. App: `Chip` and `Choice`. Verify sizes and the selected fill against `filter-chips-*.png` and `choices-*.png`         | `ui/chip.tsx`, `ui/segmented.tsx` → `ui/chip.tsx`, `ui/choice.tsx` | S    |                                        |

## Per screen

Each screen: what differs in layout, type, colour, spacing, pictures and motion. "Shared" means it is solved by the
G-rows above and needs nothing of its own.

### Home (#301; what it left)

| #   | Difference                                                                                                                          | Size | Note                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------- |
| H1  | **Pictures:** the web cuts a library picture free of its background and floats it in the hero; the app shows it as it is            | L    | Needs a cut picture from the server: not now |
| H2  | **Layout:** the web stands one or more bottles in the hero; the app stands one                                                      | S    |                                              |
| H4  | **Layout:** a round profile button at the top right. Owner's choice 6 (no longer needed: Profile is a tab)                          | —    |                                              |
| H5  | **Type:** section headers with a count and "All" (G5)                                                                               | S    | Shared                                       |
| H6  | **Type:** the newest-additions cards carry the phase under the year                                                                 | S    |                                              |
| H7  | **Layout:** the review nudge is a card of its own on the web, a row in the app                                                      | S    |                                              |
| H8  | **Layout:** the figures line. The web has a line too (no stat tiles); the "uncounted" line from #331 follows it. Verify on a device | S    |                                              |
| H9  | Friends, the photo invitation, "Help me choose"                                                                                     | —    | Not v1 (friends: with #314)                  |

### The cellar list

| #   | Difference                                                                                                                            | Size | Note                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------- |
| C1  | **Pictures and layout:** the web's grid of wine cards (picture, ×N, heart, producer caps, name, year, region, phase), the list second | S    | Done on `feat/mobile-look-cellar`: unpark it |
| C2  | **Layout:** round search and filter buttons beside the title, the search opening in place; the app has an open field and a button     | M    |                                              |
| C3  | **Layout:** the view switch with icons, the sort as a quiet line at the left of the same row                                          | S    |                                              |
| C4  | **The heart as a button** on each card. Owner's choice 5                                                                              | S    | Reuses the favourite write                   |
| —   | The filter sheet                                                                                                                      | —    | Shared (G8, G17)                             |

### A wine's page (#302 and the parts added since: #312, #316, #331)

| #   | Difference                                                                                                                                                                                                                                 | Size | Note                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | --------------------------------- |
| W1  | **Layout:** back and the heart float over the stage as 44 pt round buttons; the app keeps iOS's bar. Owner's choice 4                                                                                                                      | M    |                                   |
| W2  | **Type:** the title block is centred (producer in caps with 0.16 em spacing, the name in balanced lines, the year and region); the app sets it left                                                                                        | S    |                                   |
| W3  | **Layout:** kind with its colour dot, the phase pill and the stars on one centred line                                                                                                                                                     | S    |                                   |
| W4  | **Layout and type:** "At a glance" between two hairlines: each a number over a small caps label, the place as a dot map                                                                                                                    | M    |                                   |
| W5  | **Layout:** a pinned bar above the tab bar: "Open a bottle" (or "Add more") and round Move, Rate and Edit. The app's buttons sit in the page                                                                                               | M    | Glass: G15                        |
| W6  | **Layout:** the drinking chart's table / chart switch                                                                                                                                                                                      | M    | The drag screen is not v1         |
| W7  | **Pictures:** each bottle in the list with its own small bottle, its spot and its price; the app shows text rows                                                                                                                           | S    |                                   |
| W8  | **Layout:** the sections below (About, Taste and pairs, Tasting notes, Label photos, Worth, Sources, Ratings, History) each have their own look on the web; the app shows most as grouped rows. Verify each against `prototype-wine-*.png` | L    | Split per section                 |
| W9  | **The new sheets** (purchase, one bottle's vintage, merge, bottle details, a tasting, the AI's answer, the household's own value)                                                                                                          | —    | Shared (G8): no work of their own |
| W10 | **Layout:** "Complete this wine" is one folded block with a chevron that turns; verify the app's `Fold` against it                                                                                                                         | S    |                                   |
| W11 | **Motion:** the morph from a card into the page (G12)                                                                                                                                                                                      | L    |                                   |

### Take a bottle out (#312)

| #   | Difference                                                                                                                                           | Size | Note             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---------------- |
| T1  | **Layout:** the web's choice of bottle is a column of option cards (spot, "easiest", price) with a selected ring; the app's rows end in a check mark | S    |                  |
| T2  | The reasons (a mistake, broken, given away) and Undo                                                                                                 | —    | Shared (G8, G11) |

### Places

| #   | Difference                                                                                                                        | Size | Note                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------- |
| P1  | **Pictures:** the rack: round 44 pt slots with a bottle standing in each full one, a board under each shelf, a ring and a dot map | S    | Done on `feat/mobile-look-places`: unpark it |
| P2  | **Layout:** the web opens and closes each place inside one page; the app goes to a screen per place                               | M    |                                              |
| P4  | Dragging a bottle to another spot, or swapping two                                                                                | L    | Not v1: swapping is a write the app lacks    |
| —   | New place, edit, move                                                                                                             | —    | Shared (G4, G7, G8)                          |

### Add: scan, review, by hand, done

| #   | Difference                                                                                                            | Size | Note                                  |
| --- | --------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------- |
| A1  | The camera: the web films in the page; the app opens iOS's camera                                                     | —    | Stays: safer and familiar on iOS      |
| A2  | **Layout:** a 1-2-3 stepper with the step's name under the title; the app shows none                                  | S    | #298 is merged: free to do            |
| A3  | **Pictures:** the found wine on its stage in the review                                                               | S    | Started on `feat/mobile-look-touches` |
| A4  | **Pictures:** "Added" shows the bottle and where it went; the app shows a check and words                             | S    |                                       |
| A5  | **Layout:** adding by hand as cards per step; the app uses form sections                                              | M    |                                       |
| A7  | **Layout:** how many bottles, price and date after a scan (#322): the web's details card; verify the app's against it | S    |                                       |

### Bulk Scan (#322)

| #   | Difference                                                                                                                                                                       | Size | Note |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---- |
| B1  | **Layout and pictures:** the web's workspace shows each photo as a card with its picture and its state; verify the app's cards and their photos against `prototype-bulk-a-*.png` | M    |      |
| B2  | **Motion:** progress as cards finish. The app shows words; verify the web's                                                                                                      | S    |      |

### Insights (statistics), my ratings, taste profile, wishlist, history

These came in #313, built to the web's structure: the same blocks in the same order. What differs is mostly shared.

| #   | Screen     | Difference                                                                                                                                                   | Size | Note    |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ------- |
| I1  | Insights   | **Layout:** the web puts each block in a card with a small subtitle; the app puts them in sections on the page (`prototype-insights-*.png`)                  | S    | G16     |
| I2  | Insights   | **Pictures:** the charts (donut, bars, value line, drinking timeline) are drawn in both; verify sizes and colours side by side                               | S    |         |
| I3  | My ratings | **Layout:** the web has a page header with search as a round button, type chips with counts and a segmented sort; the app has an open search field and cards | S    | G4, G17 |
| I4  | Taste      | **Layout:** the hero is three figures in one raised card; the distribution and favourites follow. The app has the same blocks: verify radius and spacing     | S    | G16     |
| I5  | Wishlist   | **Pictures:** each wish on a small stage (`StageThumb`); the app draws a bottle tile. Verify                                                                 | S    |         |
| Y1  | History    | **Layout:** a timeline with dots, grouped by month; the app has a sectioned list                                                                             | S    |         |

### Profile, household, PIN, consent

| #   | Difference                                                                                                                                    | Size | Note                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------ |
| R1  | **Layout and pictures:** the avatar large on top with the name and e-mail; the app shows the photo or a letter in a row (`avatar-editor.tsx`) | S    | The parked header's idea fits, its code does not |
| R2  | **Layout:** the web's sections are plain cards; the app uses iOS grouped rows                                                                 | —    | Stays: grouped rows are what iOS settings are    |
| R3  | Theme choice (G14)                                                                                                                            | M    | Owner's choice 3                                 |
| R5  | **Household** (name, currency, members, invite): the web's card with avatars in a row; the app's sections. Shared, plus the members' avatars  | S    |                                                  |
| R6  | **PIN:** the web sets it in a section of Profile; the app has its own screen with a number pad and a privacy cover                            | —    | Stays: the pad is the iOS way                    |
| R7  | **Consent:** the web's consent card; the app's consent screen and panel. Verify type and the buttons                                          | S    | Shared (G7, G16)                                 |
| R8  | Name, language, feedback, delete account, add a household                                                                                     | —    | Shared (G4, G7)                                  |

### Onboarding, sign-in and the intro screens

| #   | Difference                                                                                                                           | Size | Note                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ---- | ------------------------------------------------ |
| O1  | **Layout and pictures:** the web centres its logo, three bottles on small stage tiles and a serif heading over every onboarding step | S    | The parked onboarding card follows a wrong model |
| O2  | The same shell on **sign-in** and the PIN sign-in                                                                                    | S    | #282 is merged: free to do                       |
| O3  | **Intro screens** (new, quick, before sign-in): none on either side yet                                                              | M    | Words to agree with the owner first              |

### Friends and blocking (#314, open, off by its switch)

| #   | Difference                                                                                                                                  | Size | Note                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---------------------------------------- |
| F1  | The friends list, a friend's page with the taste ring, sharing, recommendations and blocking are built to the web's structure on the branch | S    | After #314 is merged; shared parts first |
