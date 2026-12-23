# CELLR for iPhone: looking like the web app

The owner tested the merged app on an iPhone: it works, but it "looks way different" from the web app on a phone.
The app shares the web's colours, fonts and words, but its screens were designed for function. The goal: someone who
knows CELLR on a phone recognises the iPhone app at once, while it stays a good iOS app.

This file is the gap table per screen (looked at 2026-12-23) and the order of the work: one pull request per screen,
each mergeable by itself. It does not change what v1 does: no Sommelier, statistics, wishlist, AI profile generation
or 3D; nothing that works is hidden; no change to writes, the session, cache scoping or the API.

## What was looked at

- **The web's code wins.** `docs/design/screens/{light,dark}-*.png` are from 2026-10-17. Home was redesigned since
  (2026-12-13, `features/home/home-screen.tsx`) and the cellar list changed on 2026-12-22. The screenshots still show
  the bottle, the stage and the hero colours as the code draws them, so they were used for those only.
- `apps/web/e2e-design/__screenshots__/phone` (2026-12-13) are the design galleries and the prototypes, not the
  product screens; used for the parts (bottles, cards, chips, motion), not for layouts.
- Code: `features/home` (home-screen, hero-art, today, tonight-pick, review-nudge), `features/cellar` (wine-picture,
  bottle-portrait, wine-stage, wine-card, drink-chart, drink-bits, tasting-bits, rack-grid, racks-view,
  bottle-details, vintage-screen), `ui/bottle-glyph.tsx`, `app/globals.css` (hero, stage, glass, foil, `.reveal`,
  `--ease-out`).

## What makes CELLR recognisable (in every screen)

1. **The bottle.** The web draws one bottle everywhere (`ui/bottle-glyph.tsx`): three silhouettes by kind of wine,
   coloured glass, a capsule, a paper label typeset from the producer and the year, shading and a highlight. The app
   drew a box-shaped bottle out of views. **Fixed in Home's pull request**: the same SVG paths through
   react-native-svg (`src/ui/bottle.tsx`, `bottle-shapes.ts`, checked against the web's file by `bottle.test.ts`).
2. **The deep-wine hero.** "Tonight" is a burgundy gradient card with gold accents, the same in both themes
   (`--hero-*`). The app showed a plain card.
3. **Pictures, not rows.** The web shows wines as pictures (cards, standing bottles, a bottle on its stage); the app
   showed list rows of text.
4. **Type on the page.** Serif headlines (`text-headline`) standing on the page, bronze uppercase eyebrows, no box
   around a section. The app put most sections in cards.
5. **Arrival.** Items rise in one after another (`.reveal`, 460 ms, 50 ms apart). The app had no motion.

## Gap table

### a. Home

| Web (phone)                                                                                                                                                                                         | App before                             | What changes                                                                                             | What stays iOS, and why                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Date eyebrow, greeting in the serif at 34 pt                                                                                                                                                        | Same words, 40 pt                      | Greeting at the web's phone size                                                                         | Pull to refresh (iOS's way to reload)                                                             |
| Figures line leading to Insights                                                                                                                                                                    | Leads to Cellar                        | Nothing                                                                                                  | Insights is not in v1, so Cellar stays the target                                                 |
| Tonight: burgundy gradient card, gold eyebrow and year, the wine's name large, the phase dot and words, gold "View" pill, "Something else"; the bottle standing taller than the card in candlelight | A plain card with text and two buttons | The web's card, with expo-linear-gradient and an SVG glow; the bottle picture or the drawn bottle on top | No "Help me choose" (Sommelier, not in v1); the words are announced to VoiceOver when they change |
| Rate nudge: picture, "Opened …", "How was the …?", a button                                                                                                                                         | A row in a "Needs your attention" card | The web's nudge                                                                                          | The button opens the wine's page (where the app rates), not a sheet over Home                     |
| Coming up: reminder rows, overdue in red                                                                                                                                                            | Rows in the same card                  | A "Coming up" section                                                                                    | —                                                                                                 |
| Bottles without a place                                                                                                                                                                             | A row in that card                     | A row of its own                                                                                         | Not on the web's Home; kept, because it works and leads to Places                                 |
| Time to open: bottles standing on the page, a sideways row                                                                                                                                          | Text rows in a card                    | Standing bottles (portrait, name, year, phase) in a sideways row                                         | A native horizontal scroll with momentum                                                          |
| Recently added: a shelf of picture cards (3:4, wine stage), producer in bronze caps                                                                                                                 | Text rows in a card                    | The shelf of cards                                                                                       | —                                                                                                 |
| Opened lately: rows with a small picture, when, stars or "Rate it"                                                                                                                                  | Text rows                              | The web's rows                                                                                           | —                                                                                                 |
| Spots taken                                                                                                                                                                                         | A row                                  | Nothing                                                                                                  | Not on the web's Home; kept                                                                       |
| `.reveal` arrival                                                                                                                                                                                   | None                                   | `ui/reveal.tsx`, same timing and curve                                                                   | Nothing moves under Reduce Motion                                                                 |

### b. A wine's page (next pull request)

| Web (phone)                                                                                                                                                   | App now                   | What changes                                                      | What stays iOS                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------- | ----------------------------------------------- |
| The bottle on its tinted stage, the year large and faint behind it, a phase pill and "×N in your cellar" on the stage, round back and favourite buttons on it | A picture tile, then text | The stage (`wine-stage.tsx`) with the drawn bottle or the picture | The navigation bar's back button and swipe back |
| Producer in bronze caps, the name sized by its length (`nameSize`), year · region                                                                             | Similar words, one size   | The web's sizes                                                   | Dynamic Type still grows them                   |
| The drinking-window chart (`drink-chart.tsx`)                                                                                                                 | Text                      | The chart in SVG                                                  | The words stay beside it for VoiceOver          |
| Facts as quiet pairs, tasting bits with stars                                                                                                                 | Rows                      | The web's layout                                                  | —                                               |
| Bottom bar: "Open a bottle", move, edit                                                                                                                       | Buttons in the page       | Kept where the app has them                                       | iOS sheets for open, edit and the tasting       |

### c. The cellar list (pull request c)

| Web (phone)                                                                                                                                                       | App now                             | What changes                                                               | What stays iOS                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Title, figures, a search field, the type chips with counts, a grid of wine cards (picture, ×N, favourite, producer caps, name, year, region, readiness) or a list | A list of rows with a small picture | The grid of cards (`wine-card.tsx`), with the list kept as the second view | Search in the navigation bar, the filter sheet as an iOS sheet |
| Grid / List / Racks / 3D                                                                                                                                          | List only                           | Grid and List                                                              | No 3D (not in v1); Racks are in Places                         |

### d. Places (pull request d)

| Web (phone)                                                                                                                                                                                | App now                           | What changes                                                      | What stays iOS                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| A place from the front: shelves top to bottom, 44 px round slots, a bottle standing in each full one (`rack-grid.tsx`); a ring for used / capacity; tiny dots per slot on the place's tile | A flat map of squares, and a list | The rack grid with bottles in the slots, the ring and the dot map | The list view for VoiceOver stays; no drag and drop |

### e. Add, Profile and onboarding (pull request e)

| Web (phone)                                                                 | App now          | What changes                                      | What stays iOS                               |
| --------------------------------------------------------------------------- | ---------------- | ------------------------------------------------- | -------------------------------------------- |
| Add: the found wine on its stage, the steps as cards (`bottle-details.tsx`) | Form sections    | The stage and the card sections                   | The system camera and photo picker           |
| Profile: the person's avatar and name on top, rows                          | iOS grouped rows | The header; the rows stay                         | Grouped rows are what iOS settings look like |
| Onboarding                                                                  | Plain steps      | The bottle and the hero colours on the first step | —                                            |

## Dependencies

Two, both in Expo Go for SDK 58 (`expo/bundledNativeModules.json`), MIT, free:

- `react-native-svg` 15.16.0: the bottle, the glows, later the drinking-window chart and the rack. Without its
  `react-native-svg/css` entry: its `css-select` and `css-tree` are removed in the root `pnpm.overrides` (their
  `domutils` 3.x has high advisories), and a lint rule refuses that import.
- `expo-linear-gradient` 58.0.4: the hero card.

No decorative art was added: the bottle is the web's own drawing, and bottle pictures come from the library as before.

## The complete design, later: every difference that remains

The owner tried #301 and #302 on an iPhone (2026-12-23): "better already, but still missing a lot of design things".
The design work paused there. It comes back as one complete piece. This section lists every visible difference
that remains, so that piece can be planned. It includes what #301 and #302 left out or simplified.

**How it was made.** Each phone screen was compared again, in two ways:

- the web's code, which wins wherever it differs from a picture;
- the design system's phone pictures, `apps/web/e2e-design/__screenshots__/phone/*` (390 × 844, last updated
  2026-12-13).

The prototypes on those pictures are older than parts of the code, and where they differ that is said. Nothing here
has been compared side by side on a device. "Verify" marks an item the code alone could not settle.

**Columns.**

- **Size:** S is hours, M is about a day, L is several days or a new technique.
- **v1?** says whether the item needs something v1 does not have. Those items are listed for completeness and are not
  planned.

**Parked work.** Three branches from the paused work are on origin, without a PR:

- `feat/mobile-look-cellar`: c, the grid of cards (closed #304);
- `feat/mobile-look-places`: d, the rack with round slots, the ring and the dot map;
- `feat/mobile-look-touches`: e, a work in progress. Its onboarding card follows the wrong model: the web's
  onboarding uses the sign-in shell (see Onboarding below).

They are where the cellar and Places items start. They need the register renumbered when they come back.

### Everywhere: the shell and the shared parts

| #   | Difference (web → app now)                                                                                                                                                                                                                                                                      | Web file                                      | App file                                   | Size | v1?                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------ | ---- | ------------------------------------------------------------------------- |
| G1  | **Tab bar.** On the web, Scan is a raised 56 pt round button in the accent colour with a canvas ring, sitting above the bar. The active tab has a soft accent pill behind its icon, and the labels are ink / ink-3. The app uses iOS's standard bar with a tinted icon and an ordinary Scan tab | `ui/app-shell/bottom-nav.tsx`                 | `app/(tabs)/_layout.tsx`                   | M    | —                                                                         |
| G2  | **Fourth tab.** The web has Sommelier; the app has Places, because racks live in Cellar on the web                                                                                                                                                                                              | `ui/app-shell/nav-items.ts`                   | `app/(tabs)/_layout.tsx`                   | —    | Sommelier is not v1: Places stays                                         |
| G3  | **Icons.** The web draws its own line icons (stroke 1.75); the app uses SF Symbols everywhere. **Owner's decision:** keep SF Symbols at a matching weight (S), or draw the web's set with react-native-svg (L)                                                                                  | `ui/icons.tsx`                                | `ui/icon.tsx`                              | S/L  | —                                                                         |
| G4  | **Page headers.** The web has a serif title on the left with 44 pt round buttons on the right (surface with blur): Cellar has search and filters. The app has a History button on Cellar and native header buttons in Places                                                                    | `ui/page-header.tsx`                          | each screen; `ui/header.ts`                | M    | —                                                                         |
| G5  | **Section headers.** The web has a serif title, a quiet count beside it and an action at the end ("All", "See all"). The app's `Section` `page` variant has the title only                                                                                                                      | `ui/section-header.tsx`                       | `ui/section.tsx`                           | S    | —                                                                         |
| G6  | **Phase pill.** The web shows "At its best" as a beige pill with a dot (`PhasePill`, `StatusPill`); the app shows a dot and words without the pill                                                                                                                                              | `ui/status-pill.tsx`, `cellar/drink-bits.tsx` | `features/cellar/parts.tsx` (`PhaseLabel`) | S    | —                                                                         |
| G7  | **Buttons.** The web has 52 pt pills: primary in the accent, secondary on a beige raised fill, quiet as text. Verify the app's heights, the secondary fill and the press scale against `buttons-*.png`                                                                                          | `ui/button.tsx`                               | `ui/button.tsx`                            | S    | —                                                                         |
| G8  | **Sheets.** The web's sheet has a 28 pt top radius, a grabber, a serif title with a round ✕, chips and full-width pills. The app uses iOS's page sheet; its title in the serif, and its buttons, can follow the web. The sheet itself stays iOS                                                 | `ui/sheet.tsx`                                | `ui/sheet.tsx`                             | S    | —                                                                         |
| G9  | **Loading.** The web shows skeletons in the shape of what is coming (`skeleton-presets-*.png`); the app shows a spinner with words                                                                                                                                                              | `ui/skeleton.tsx`, `ui/skeletons.tsx`         | `ui/loading.tsx`                           | M    | —                                                                         |
| G10 | **Empty states.** The web shows three bottle tiles (red, white, rosé, the middle one raised), a serif line and one pill. Verify the app's `EmptyState` illustration against `loading-and-empty-*.png`                                                                                           | `ui/empty-state.tsx`                          | `ui/empty-state.tsx`                       | S    | —                                                                         |
| G11 | **Confirmations.** The web shows a toast; the app shows inline words and VoiceOver announcements. **Owner's decision:** keep it (the iOS way) or add a small banner                                                                                                                             | `ui/toast.tsx`                                | —                                          | S    | —                                                                         |
| G12 | **Motion.** On the web, a wine's picture morphs from its card into the page (`ViewTransition` "wine-morph"); cards scale down when pressed; the active tab's pill slides; numbers roll. The app has only the arrival reveal                                                                     | `ui/motion.ts`, `ui/rolling-number.tsx`       | `ui/reveal.tsx`                            | L    | The morph needs shared-element transitions: verify what Expo Go 58 can do |
| G13 | **Logo.** The web shows its logo on the sign-in and onboarding shell (`public/brand`, the project's own artwork); the app has none on screen                                                                                                                                                    | `ui/logo.tsx`                                 | —                                          | S    | —                                                                         |
| G14 | **Theme choice.** The web offers light, dark or system, with small previews, in Profile; the app follows the system only. **Owner's decision:** the choice has to be kept somewhere, and the app keeps nothing outside the Keychain                                                             | `ui/theme.tsx`, `account/profile-view.tsx`    | `ui/theme.ts`                              | M    | —                                                                         |
| G15 | **Glass and blur.** The web puts surface/80 with a backdrop blur behind floating buttons and the pinned action bar. Without `expo-blur` (not allowed in this round), the app can only use a solid canvas at 90 %                                                                                | many                                          | —                                          | S    | A blur needs a new dependency                                             |

### Home (#301 merged; what it left out or simplified)

| #   | Difference                                                                                                                                                                                                                         | Web file                                  | App file                        | Size | v1?                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------- | ---- | -------------------------------------------------------------------------------------------- |
| H1  | **The hero's bottles.** The web cuts a library picture free of its background and lets it float in the hero, and leaves out a picture it cannot cut. The app shows the picture as it is: verify how an opaque studio picture looks | `home/hero-art.tsx`, `hero-art-pixels.ts` | `features/home/home-screen.tsx` | L    | Cutting pixels on the phone needs a native module, or the server should make the cut picture |
| H2  | **Hero composition.** The web stands one or more bottles (`HeroBottles`); the app stands one                                                                                                                                       | `home/home-screen.tsx`                    | `features/home/home-screen.tsx` | S    | —                                                                                            |
| H3  | **The hero's photo slot.** An empty bottle outline with a plus invites a bottle photo                                                                                                                                              | `home/hero-photo-slot.tsx`                | —                               | —    | The photo invitation is not v1                                                               |
| H4  | **Greeting row.** The web has a round profile button at the top right. The app has Profile as a tab: **owner's decision**, it is probably not needed                                                                               | `home/home-screen.tsx`                    | `features/home/home-screen.tsx` | S    | —                                                                                            |
| H5  | **Section headers** with a count and "All" ("Time to open 8 · All"): see G5                                                                                                                                                        | `home/home-screen.tsx`                    | `features/home/home-screen.tsx` | S    | —                                                                                            |
| H6  | **Shelf cards.** On the web, the newest-additions cards carry the phase (`DrinkLabel`) under the year; the app's cards do not                                                                                                      | `home/home-screen.tsx` (`ShelfCard`)      | `features/home/home-screen.tsx` | S    | —                                                                                            |
| H7  | **The review nudge.** The web's `ReviewNudge` is its own card; the app's is a simplified row                                                                                                                                       | `home/review-nudge.tsx`                   | `features/home/home-screen.tsx` | S    | —                                                                                            |
| H8  | **Figures.** The prototype shows three stat tiles (bottles, ready to drink, value) under the hero. The live web code has no stat tiles on Home; the app shows its figures as a line. Verify which one the web shows today          | `home/today.tsx`, `ui/stat-tile.tsx`      | `features/home/home-screen.tsx` | S    | The value is not v1 if it comes from the insight engine: verify                              |
| H9  | **Friends, photo invitation, "Help me choose"**                                                                                                                                                                                    | `home/*`                                  | —                               | —    | Not v1                                                                                       |

### A wine's page (#302; what it left out or simplified)

| #   | Difference                                                                                                                                                                                                                                                               | Web file                                                                               | App file                                     | Size | v1?                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | -------------------------------------------- | ---- | --------------------------------------------------------- |
| W1  | **No navigation bar.** On the web, back and the favourite heart float over the stage as 44 pt round buttons; the app keeps iOS's bar. **Owner's decision:** floating buttons can keep swipe-back and VoiceOver's escape                                                  | `cellar/vintage-screen.tsx`                                                            | `features/cellar/wine-screen.tsx`, its route | M    | The web's third button (recommend to a friend) is not v1  |
| W2  | **The title block is centred.** The web centres the producer (caps, letter-spacing 0.16 em), the name (balanced lines) and the year with its region. The app sets them left                                                                                              | `cellar/vintage-screen.tsx`                                                            | `features/cellar/wine-screen.tsx`            | S    | —                                                         |
| W3  | **The kind line.** The web shows the kind of wine with its colour dot, the phase pill and the stars with the average and count, on one centred line                                                                                                                      | `cellar/vintage-screen.tsx`                                                            | `features/cellar/wine-screen.tsx`            | S    | —                                                         |
| W4  | **"At a glance".** The web has a strip between two hairlines: bottles, where (a dot map), when to drink, and what it cost and is worth, each a number over a small caps label. The prototype draws these as three tiles                                                  | `cellar/vintage-screen.tsx` (`cells`)                                                  | `features/cellar/wine-screen.tsx`            | M    | "Worth" only from the stored value: verify                |
| W5  | **Pinned action bar.** The web pins "Open a bottle" (or "Add more") and round Move, Rate and Edit buttons above the tab bar. The app's buttons sit in the page                                                                                                           | `cellar/vintage-screen.tsx`                                                            | `features/cellar/wine-screen.tsx`            | M    | Blur: see G15                                             |
| W6  | **The chart's table.** The web's "when to drink" has a table / chart switch (`DrinkSheet`) and lets you drag through the years                                                                                                                                           | `cellar/drink-chart.tsx`, `drink-sheet.tsx`                                            | `features/cellar/drink-chart.tsx`            | M    | The drag screen is not v1; the table could be             |
| W7  | **The sections below.** The web has About (facts), Taste and Pairs, Bottles (each bottle with its glyph, spot and chips), Tasting notes, Label photos, History and Worth, each with its own look. The app shows most as rows. Verify each against `prototype-wine-*.png` | `cellar/vintage-screen.tsx`, `wine-insight.tsx`, `bottle-bits.tsx`, `tasting-bits.tsx` | `features/cellar/wine-screen.tsx`            | L    | Ratings from outside, Sources and the bulk bar are not v1 |
| W8  | **The morph** from a card into the page: see G12                                                                                                                                                                                                                         | —                                                                                      | —                                            | L    | see G12                                                   |

### The cellar (parked on `feat/mobile-look-cellar`)

| #   | Difference                                                                                                                                                                                                               | Web file                                           | App file                                             | Size | v1?                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ---------------------------------------------------- | ---- | ----------------------------------------------------- |
| C1  | **Grid of cards** with the list kept as the second view. Done on the parked branch: unpark it                                                                                                                            | `cellar/wine-card.tsx`                             | `features/cellar/wine-card.tsx` (parked)             | S    | —                                                     |
| C2  | **Header.** The web has round search and filter buttons beside the title, with the search opening in place; the app has an always-open search field and a filter button                                                  | `cellar/cellar-screen.tsx`                         | `features/cellar/cellar-screen.tsx`                  | M    | —                                                     |
| C3  | **The view switch with icons** (grid, list), with the sort as a quiet line ("Drink first") at the left of the same row                                                                                                   | `cellar/cellar-screen.tsx`, `ui/segmented.tsx`     | `features/cellar/cellar-screen.tsx`, `ui/choice.tsx` | S    | Racks and 3D views: racks are in Places; 3D is not v1 |
| C4  | **The heart as a button** on each card, and a swipe to favourite a row. The app shows the heart only, and sets it on the wine's page. **Owner's decision:** it reuses the existing favourite write, but from a new place | `cellar/favorite-button.tsx`, `swipe-favorite.tsx` | `features/cellar/wine-card.tsx`                      | S    | —                                                     |
| C5  | **The phase on the picture.** The prototype puts the phase pill on the card's picture; the live web puts it under the words, as the parked branch does. The code wins: no change                                         | —                                                  | —                                                    | —    | —                                                     |

### Places (parked on `feat/mobile-look-places`)

| #   | Difference                                                                                                                                                                                                                                                    | Web file                                 | App file                                                 | Size | v1?                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------- | ---- | ----------------------------------------- |
| P1  | **The rack.** Round 44 pt slots with the bottles standing in them, a board under each shelf, and the ring and dot map on each tile. Done on the parked branch: unpark it                                                                                      | `cellar/rack-grid.tsx`, `racks-view.tsx` | `features/places/spot-map.tsx`, `fill-ring.tsx` (parked) | S    | —                                         |
| P2  | **Places open in place.** The web opens and closes each place inside one page; the app goes to a screen for each place                                                                                                                                        | `cellar/racks-view.tsx`                  | `features/places/list-screen.tsx`, `place-screen.tsx`    | M    | —                                         |
| P3  | **Lying bottles and "Show readiness".** The prototype `racks-a` draws bottles lying on wooden shelves, with a readiness switch. The live web code draws standing bottles in round slots. The code wins; the lying drawing is a design that has not been built | —                                        | —                                                        | —    | Not in the web either                     |
| P4  | **Drag a bottle to another spot, or swap two.** The app moves a bottle with the move screen                                                                                                                                                                   | `cellar/use-rack-drag.ts`                | `features/places/move-screen.tsx`                        | L    | Swapping is a write the app does not make |

### Add and scan

| #   | Difference                                                                                                                                                                                                    | Web file                                   | App file                          | Size | v1?                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------- | ---- | -------------------------------------------------------- |
| A1  | **The camera.** The web films inside the page, on the deep-wine card, with corner marks, a hint and a round shutter. The app opens iOS's own camera. That stays: it is the safer and more familiar way on iOS | `scan/capture.tsx`, `scan/scan-screen.tsx` | `device/camera.ts`                | —    | —                                                        |
| A2  | **The steps.** The web shows a 1-2-3 stepper with the step's name under the page title; the app shows none                                                                                                    | `scan/scan-screen.tsx`                     | `features/add/scanner-screen.tsx` | S    | Do not touch until #298 has landed: it changes this file |
| A3  | **The found wine on its stage** in the review. Started on the parked `feat/mobile-look-touches`                                                                                                               | `scan/scan-review.tsx`                     | `features/add/scan-review.tsx`    | S    | —                                                        |
| A4  | **Done.** The web's "Added" shows the bottle and where it went; the app shows a check and words                                                                                                               | `cellar/added-done.tsx`                    | `features/add/done.tsx`           | S    | —                                                        |
| A5  | **Adding by hand.** The web lays the steps out as cards (`add-bottle-flow.tsx`, `bottle-details.tsx`); the app uses form sections                                                                             | `cellar/add-bottle-flow.tsx`               | `features/add/add-screen.tsx`     | M    | —                                                        |
| A6  | **The capture tray** for a series of photos                                                                                                                                                                   | `scan/capture.tsx`                         | —                                 | —    | Scanner 2.0 batches are not v1                           |

### Profile

| #   | Difference                                                                                                                           | Web file                                 | App file                              | Size | v1?                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- | ------------------------------------- | ---- | ------------------------------------------------------------------------------------ |
| R1  | **The header.** An avatar with the name and e-mail on top. A monogram version is started on the parked branch                        | `account/profile-view.tsx`, `avatar.tsx` | `features/account/profile-screen.tsx` | S    | Showing and changing a photo: a read of the photo, and a write the app does not make |
| R2  | **Sections as cards** (the web's `Section`); the app uses iOS grouped rows. These stay: grouped rows are what iOS settings look like | `account/profile-view.tsx`               | `features/account/*`                  | —    | —                                                                                    |
| R3  | **Theme choice:** see G14                                                                                                            | —                                        | —                                     | M    | —                                                                                    |
| R4  | **Points, friends, ratings, taste, PIN**                                                                                             | `account/profile-view.tsx`               | —                                     | —    | Not v1                                                                               |

### Onboarding and sign-in

| #   | Difference                                                                                                                                                                                                                         | Web file                                             | App file                                    | Size | v1?                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------- | ---- | ---------------------------------------- |
| O1  | **The sign-in shell.** The web centres its logo, three bottles on small stage tiles and a serif heading over every onboarding and sign-in step. The parked branch's deep-wine card is not this, and should be redone as this shell | `auth/auth-shell.tsx`, `account/onboarding-flow.tsx` | `features/onboarding/onboarding-screen.tsx` | S    | —                                        |
| O2  | The same shell on **sign-in**                                                                                                                                                                                                      | `auth/auth-shell.tsx`                                | `app/sign-in.tsx`                           | S    | After #282 has landed (do not touch now) |

### History

| #   | Difference                                                                                                                           | Web file                       | App file                             | Size | v1? |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ------------------------------------ | ---- | --- |
| Y1  | **A timeline.** The web groups the opened and added bottles on a line with dots (`timeline-*.png`); verify the app's list against it | `history/*`, `ui/timeline.tsx` | `features/cellar/history-screen.tsx` | S    | —   |

### Proposed order

1. **The shell:** G1, G5, G6, G7, G8, G10 and G13. They are small and on every screen, so they do the most for "recognisable".
2. **The wine page:** W1–W5, then W7.
3. **The cellar:** unpark C1, then C2 and C3.
4. **Home:** H2 and H5–H8. H1 waits for a server-side cut picture.
5. **Places:** unpark P1, then P2.
6. **Onboarding and Add:** O1, A3, A4 and A2 (after #298), then R1, O2 (after #282) and A5.
7. **Loading and history:** G9, then Y1.
8. **Last, and only if it is cheap:** G12 and G15.

**Owner's decisions first:** G3 (icons), G11 (toasts), G14 (where a theme choice is kept), W1 (iOS bar or floating
buttons), C4 (the heart as a button), and H4 (a profile button on Home).
