# Redesign 2.0 · the owner's decisions after Phase 1d

Recorded 2026-12-11 from the owner's review of the Phase 1d comparison (`PHASE-1D.md`). These are the directions
the implementation phases build. There is no further prototype round: what is still open visually is settled in
the phase that builds the screen, with before and after pictures.

A decision here is a design decision. It is not permission to merge, deploy, change a production route outside its
phase, or change behaviour behind the presentation.

## 1. Per screen

| Screen          | Decision                                                                                   | Phase |
| --------------- | ------------------------------------------------------------------------------------------ | ----- |
| Home            | **Variant A, Editorial.**                                                                  | 2c    |
| Cellar          | **The existing bottle cards**, with the more compact controls of variant A.                | 3     |
| Racks           | **Variant C, conditionally** (below).                                                      | 3     |
| Wine page       | **The existing hero and the existing full content**, plus the anchor navigation of A.      | 3     |
| Sommelier       | **1d as the direction.** The answer cards are good; the welcome is not distinctive enough. | 4     |
| Insights        | **The existing page stays the starting point**, and is taken clearly further (below).      | 5     |
| Scanner         | **Variant A on phones, variant B on tablet and desktop.**                                  | 4     |
| Several bottles | **1d as the direction**, with a more compact review.                                       | 4     |

### Home (2c)

- Dark bottles must be easier to see in Noir.
- A finer transition between the personal suggestions.
- The shelf is attractive and can be used, not only looked at.
- The key figures stay compact.
- The way into food pairing stays.
- Only recommendations the existing logic really supports. No made-up values, recommendations or trends on a
  production route.

### Cellar (3)

- Keep: search that answers directly, the metadata, locations, drink stage, counts, ratings and the four existing
  views.
- Variant B ("Schap") goes on the product backlog as a possible extra view. It is **not** built in this sprint.

### Racks (3): the conditions

- What is drawn comes entirely from the real Rack Builder configuration, its geometry, the bottles' orientation
  and the stored placements. **No hard-coded furniture in production** (the three pieces in the prototype are
  drawings, risk R21).
- Kept exactly: positions, capacity, empty places, bottles that can be selected, Smart Cellar, Shared Racks and the
  existing 3D engine.
- Drink stage stays a layer a person switches on.
- Before work on the racks starts, the state of every parallel pull request that touches them is checked again
  (risk R1).
- The production version of the racks gets a visual review of its own.

### Wine page (3)

- Keep every existing action, the sources, label management, tasting notes, stock, locations and the drinking
  window. The interaction and the order of information improve; no information is removed.

### Sommelier (4)

- More attention for: personalisation, suggestions that fit the moment, the composer, recommendation cards,
  alternatives and the reasons given.
- The way into the taste profile and the existing functions stay.
- Only what the existing backend really delivers.

### Insights (5)

The aim is the whole page more interactive, more modern and more attractive, not only the four parts proposed in
1d. Per existing chart, phase 5 looks at: donuts that can be clicked, drinking windows that respond, radar charts,
an interactive spread of vintages, geography, rack occupancy, tooltips, subtle chart animation, drilling down to the
bottles behind a figure, and consumption history and value over time **only where reliable data exists**.

- The page keeps its visual variety.
- The value chart is not used until its filled area on an axis that does not start at zero is fixed
  (`ui/charts/line-chart.tsx`, found in 1d).
- Chart colours are checked for being told apart, and colour is never the only carrier (1d measured that the six
  wine-type colours fail as a chart palette).
- Missing data is never drawn as zero.

### Scanner (4)

- A flash control, only where the device really offers one.
- Every existing camera permission flow, privacy text, way of scanning and the logic behind them stay.
- The final camera screen is tested on real phones.

### Several bottles (4)

- The review must be more compact, above all for larger batches: look at one overview list (the original photo,
  the wine found, the count, the check state) with a detail that opens for corrections.
- Every existing mandatory check, scan limit, Premium gate, batch rule and way to correct stays.
- The scan rules are read again from `main` when phase 4 starts. No limit is taken from a prototype: the
  several-bottles scanner is being developed in parallel and the prototypes may be out of date.

## 2. Other decisions

| Subject                                                                        | Decision | Phase |
| ------------------------------------------------------------------------------ | -------- | ----- |
| `ink-3` in Noir from `#8f827e` to `#9c908c` (4.43:1 to 5.30:1 on raised)       | yes      | 2a    |
| `/design` as strict as `/design/prototypes` (never on a production deployment) | yes      | 2a    |
| The five behaviour decisions of the Phase 1d brief                             | stand    | —     |

The five, for reference: three compact key figures on Home; filter, sort and tab state in the URL (nothing
personal in it, the back button behaves); the insights entry stays reachable from the cellar, more compact; a
chart leads to the filtered cellar; choosing a rack place when adding a bottle is optional and follows Smart Cellar.

Unchanged rules: no new runtime dependency; no Pro code and no source with an unverified licence; Maison, Noir,
Instrument Serif and Geist stay; no change to business logic, AI, database, authorisation, billing, privacy or
feature gates outside presentation changes that were approved explicitly.

## 3. Phase 2, in pull requests that can be reviewed one by one

Phase 2 starts only after the Phase 1 pull requests are merged and the owner has given a final go. Nothing of
phase 2 is merged or deployed without a new approval. Phase 3 is not started.

- **2a · foundation and accessibility.** `ink-3`; the strict gate on `/design`; corrections to shared tokens where
  needed; an accessibility check in both themes; visual regression of the existing production routes.
- **2b · app shell, navigation and system states.** Consistent navigation; ergonomics on a phone; safe areas;
  behaviour as an installed app; desktop navigation; skeletons per route; empty, error and offline states;
  micro-interactions that mean something. The navigation structure and every action that can be reached today
  stay, unless a change is approved separately.
- **2c · Home.** The Editorial direction on the real server code and the existing data: hero, bottle, key figures,
  shelf, notices and the existing food pairing. Every existing function stays.

## 4. What every changed route must show

Before and after pictures on identical test data; Maison and Noir; Dutch and English; phone and desktop;
interaction tests; a performance check against `BASELINE.md` and `PERFORMANCE-REGISTER.md`; an accessibility check;
full functional parity; no regression nobody asked for.

The rule above all others: an existing part is replaced only when the new part is demonstrably more beautiful,
easier to use or functionally better.

## 5. After the review of phase 2 (project owner, 2026-12-13)

The new Home is approved: the Editorial direction, the bottle, the key figures, the desktop layout and dark glass
in Noir.

| Subject                                       | Decision                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Phase 2a (#210)                               | merge, with the usual preflight and the checks after it                                    |
| Phase 2b (#211)                               | merge after 2a is merged and checked                                                       |
| Phase 2c (#212)                               | approved in substance; first the changes below, then offered for review again              |
| P3, the translation catalogue in every page   | approved as its own performance pull request after 2c; not merged without a separate go    |
| The 3D and scanner tests known to be unsteady | recorded without weakening an assertion; repaired in their own phases (`RISK-REGISTER.md`) |
| The final measurement of the whole redesign   | later, baseline and final version on one machine in one environment                        |
| Phase 3                                       | not started without a new go                                                               |

The go for a merge includes the production deployment that follows from it by itself, and no other deployment or
change of configuration.

**Home, the wine for tonight.** An approved product change to what Home puts forward, and to nothing else: the most
pressing wine and the wine recommended for tonight are two things. Tonight's suggestion is, in this order, a wine
at its best, then one to drink soon that is still inside its window, then another wine with a reliable window that
suits. A wine past its window is not the main suggestion; it stays in view as something to look at, with an honest
explanation. With no wine that suits, the question hero stays. The general order of urgency, the drinking-window
calculations and the food pairing are unchanged; no new AI call. Built as a tested pure function
(`tonightWines` in `packages/domain`, `PHASE-2C.md` §10).

**Home, the shelf.** "At their best now" was not true of a wine past its window standing under it: the shelf gets a
title that covers all of them ("Time to open"), and every wine keeps its exact phase.

**Home, to check as well.** Long wine and producer names; dark and light bottle pictures; bottle shapes; widths from
320 px; safe area and notch; whether content moves on "Something else"; food pairing in view and in reach; a way
into Insights through the figures that is easy to recognise; reduced motion; accessibility. The taller hero is
accepted for now. No new design phase.

**Home, cellars without a reliable window.** Look into how the question hero stays as attractive as it can be for
people with little wine information yet: keep what it does, show their own 2D bottles where there are any, no
made-up windows, no extra AI call, no recommendation that cannot be backed. A further improvement, if any, is
written down as a separate proposal.
