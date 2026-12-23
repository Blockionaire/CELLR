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

### b. A wine's page (done in its own pull request)

| Web (phone)                                                                                                                          | App before                                                     | What changes                                                                      | What stays iOS, and why                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| The stage: the bottle standing on the page, 21rem tall, the year large and faint behind it                                           | A picture tile, 200 × 260                                      | The stage, with the library's bottle picture or the drawn bottle (`portrait.tsx`) | —                                                                                                                           |
| A label photo leaning against the drawn bottle as a print (or wrapped on it when straightened)                                       | The photo filled the tile                                      | The print, which VoiceOver reads as the photo                                     | A straightened label is not wrapped onto the bottle: it leans too                                                           |
| Round back and favourite buttons on the stage                                                                                        | Back and favourite in the navigation bar                       | Nothing                                                                           | iOS's navigation bar, its back button and swipe back                                                                        |
| Producer in bronze caps; the name sized by its length (48, 40 or 34 pt); the year in the serif in the accent colour, then the region | One size (28 pt), year and region in one line                  | The web's sizes and the year in the serif                                         | Dynamic Type still grows them (the display step up to 1.4 ×)                                                                |
| Type, phase pill and rating under the name; "at a glance" between hairlines                                                          | The same                                                       | Nothing                                                                           | —                                                                                                                           |
| The drinking-window chart: the curve, its three stretches, today, opened bottles, the years, a legend                                | A three-colour bar                                             | The chart in SVG (`drink-chart.tsx`, numbers in `drink-chart-model.ts`)           | No dragging through the years (the web's own screen for that is not in v1); one image for VoiceOver with the web's sentence |
| The explanation in the serif italic                                                                                                  | `fontStyle: italic`, which iOS does not apply to a loaded font | Instrument Serif's own italic                                                     | —                                                                                                                           |
| A bottom bar: open, move, rate, edit                                                                                                 | Buttons in the page                                            | Nothing yet                                                                       | The page's own buttons and iOS sheets                                                                                       |

### c. The cellar list (done in its own pull request)

| Web (phone)                                                                                                                                                       | App before                          | What changed                                                                                                                                                                                                         | What stays iOS                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Title, figures, a search field, the type chips with counts, a grid of wine cards (picture, ×N, favourite, producer caps, name, year, region, readiness) or a list | A list of rows with a small picture | The grid of cards (`features/cellar/wine-card.tsx`): the 4:5 picture on the wine stage with ×N and the rating on it, the heart, then the producer in bronze caps, the name, year and region, the phase and the place | One column from the largest text sizes on; the heart shows a favourite, set on the wine's page |
| Grid / List / Racks / 3D                                                                                                                                          | List only                           | Grid and List, the web's words (`cellar.viewGrid`, `viewList`); the list row as the web's: the picture on the wine stage, ×N as a badge                                                                              | No 3D (not in v1); Racks are in Places; the filters stay an iOS sheet                          |

### d. Places (done in its own pull request)

| Web (phone)                                                                                                                                                                                | App before                        | What changed                                                                                                                                                                                                                                                                                       | What stays iOS                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A place from the front: shelves top to bottom, 44 px round slots, a bottle standing in each full one (`rack-grid.tsx`); a ring for used / capacity; tiny dots per slot on the place's tile | A flat map of squares, and a list | The map is the web's rack (`features/places/spot-map.tsx`): 44 pt round slots 6 pt apart, a taken one on its wine's stage with the bottle standing in it, a free one dashed (with a plus where a bottle can go), a board under each shelf; the tile has the ring and the dot map (`fill-ring.tsx`) | The list view for VoiceOver stays; no drag and drop or swapping (the web's Racks tools are not in v1) |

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
