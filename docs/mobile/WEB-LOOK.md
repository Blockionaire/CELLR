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
