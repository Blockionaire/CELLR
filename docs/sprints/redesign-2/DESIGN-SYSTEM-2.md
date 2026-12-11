# Redesign 2.0 · Design System 2.0

The tokens and primitives every later phase builds its screens from. Phase 1b adds them; it moves no screen to
them. See them all, live, in both themes: `/design` (development, or a Vercel preview with `DESIGN_GALLERY=1`; never
production, since phase 2a whatever is set), below the line "Design System 2.0".

## The rule of phase 1: additions only

| Promise                                            | How it is kept                                                                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No existing token changes its value                | New tokens live in `apps/web/src/app/design-system-2.css`; `globals.css` gains one `@import` line. A unit test fails when a name from `globals.css` is defined again.  |
| No existing class list merges differently          | `ui/cn.ts` learns only the new names. `shadow-raised` and `text-hero` are deliberately not taught (a unit test says why).                                              |
| No existing primitive looks or behaves differently | New behaviour is a new variant or a prop that is off by default (table below).                                                                                         |
| It is checked, not assumed                         | The 40 pictures of the existing gallery sections pass unchanged, and every product page was photographed again and compared with the baseline ("Proof" at the bottom). |

A screen adopts the new system in its own phase, in its own pull request, with before and after pictures.

## Tokens

### Radius: six sizes, one job each

| Token             | Size | For                         | New |
| ----------------- | ---- | --------------------------- | --- |
| `rounded-chip`    | 8    | tags, small marks, tooltips | yes |
| `rounded-control` | 12   | inputs                      |     |
| `rounded-tile`    | 16   | a block inside a card       | yes |
| `rounded-card`    | 22   | cards                       |     |
| `rounded-sheet`   | 28   | sheets                      |     |
| `rounded-full`    | pill | buttons, chips, pills       |     |

The audit found nine hand-written radii beside the three tokens (14 px 61 times, 16 px 42 times). Two new steps cover them; a later phase replaces the
hand-written ones screen by screen.

### Elevation: four levels

| Level    | Class                       | For                                  |
| -------- | --------------------------- | ------------------------------------ |
| flat     | a hairline, no shadow       | a card inside a busy page            |
| raised   | `shadow-raised` (unchanged) | a card                               |
| floating | `shadow-floating` (new)     | a menu, a card being pressed or held |
| overlay  | `shadow-overlay` (new)      | a sheet, a dialog                    |

In Noir a shadow cannot be seen, so depth is a hairline of light plus a deeper drop. Elevation is chosen on the
`Card` (`elevation="floating"`), never by adding a shadow class beside it.

### Type

| Addition     | What                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------- |
| `text-micro` | 11/14, for an axis tick or a badge. Never a sentence.                                              |
| `eyebrow`    | The small bronze capital line above a title. One utility for five classes written out 75 times.    |
| `figure`     | A number that leads a card: the sans, proportional digits, tight. Tabular digits stay for columns. |

Instrument Serif stays for wine names, headlines and page titles. Large numbers move from the serif to the sans
(`figure`): a serif figure reads as decoration and its digits are uneven in width, which makes a changing number
jump. This is the one visible typographic decision of the redesign and is shown in the prototypes for approval.

### Space with a name

`px-gutter` (the page's side margin: 20, from 768 px 32), `gap-section` / `mt-section` (between sections of a page:
40, from 768 px 56), `p-card-sm` · `p-card` · `p-card-lg` (16 · 20 · 24). Tailwind's numeric scale stays for
everything inside a component.

### Motion: three durations, five meanings

| Token            | Time   | For                                    |
| ---------------- | ------ | -------------------------------------- |
| `duration-quick` | 150 ms | a press, a hover, a menu               |
| `duration-base`  | 220 ms | a panel that slides in                 |
| `duration-slow`  | 420 ms | a number that counts, a bar that fills |

The same three are in `ui/motion.ts` (`duration.quick` …) for `motion` components; a unit test keeps CSS and
TypeScript equal. Motion means one of five things, and nothing moves for another reason:

1. **Arrive**: content appears (`.reveal`, `.ds-panel-in`).
2. **Respond**: a control acknowledges a press.
3. **Same object**: a bottle travels from card to page (view transitions, as today).
4. **Move**: a sheet, a menu, a panel changes place.
5. **Count**: a number or a bar goes to its new, real value.

`.ds-ring-out` and `.ds-draw` are one moment of success (a label read, a bottle added): a ring that opens once and a
check that draws itself. Reduced motion: the global rule in `globals.css` already takes every animation and
transition to nothing, and it covers all of the above.

### Colour

- `tone-info`, `tone-success`, `tone-warning`, `tone-danger` (each `-bg` and `-ink`): meaning that is not a wine's
  maturity. They alias the computed maturity pairs (ink on background ≥ 5.5:1), so no new colours were invented;
  the maturity names stay reserved for maturity.
- `scrim` (behind a sheet) and `focus` (the focus ring) give two existing values a name.
- `chart-1`, `chart-2`, `chart-3`, `chart-muted`, `chart-grid`: see "Charts".
- `bottle-halo`, `bottle-rim` (phase 2c): the light behind a bottle that stands on the page itself and its lit
  edge, so dark glass keeps its outline in Noir. Both are transparent in Maison. Opt-in: `lit` on
  `BottlePortrait`; a bottle on a stage does not need it (`PHASE-2C.md` §4).

## Primitives

All take every visible or spoken string as a prop: phase 1b adds no message keys.

| Primitive                                                                                     | File                    | Server component | Notes                                                                                    |
| --------------------------------------------------------------------------------------------- | ----------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| `Card`, `cardStyles`                                                                          | `ui/card.tsx`           | yes              | plain, tile, hero, ghost · flat, raised, floating · four paddings · interactive          |
| `SectionHeader`                                                                               | `ui/section-header.tsx` | yes              | real `h2`/`h3`, eyebrow, count, description, one action                                  |
| `StatusPill`                                                                                  | `ui/status-pill.tsx`    | yes              | ten tones; the word carries the meaning, the dot repeats it                              |
| `Banner`                                                                                      | `ui/banner.tsx`         | yes              | `role="status"`, or `alert` with `urgent`; action; dismiss with a 44 px target           |
| `ConfirmSheet`                                                                                | `ui/confirm-sheet.tsx`  | client           | the shared version of the one in `features/account`, which stays untouched until phase 6 |
| `ProgressBar`, `ProgressRing`, `ProgressSteps`                                                | `ui/progress.tsx`       | yes              | counted or measured things only; optional visible caption                                |
| `Timeline`, `TimelineGroup`, `TimelineItem`                                                   | `ui/timeline.tsx`       | yes              | a named list of lists, dots in maturity tones or a custom marker                         |
| `StatTile`                                                                                    | `ui/stat-tile.tsx`      | yes              | label, figure, unit, change in words, room for a sparkline                               |
| `RollingNumber`                                                                               | `ui/rolling-number.tsx` | client           | digits roll to a new value; read as one number; server draws the real value              |
| `ChipGroup`                                                                                   | `ui/chip-group.tsx`     | client           | one tab stop, arrow keys, counts, clear; built on the existing `Chip`                    |
| `Menu`                                                                                        | `ui/menu.tsx`           | client           | Popover API; menu keyboard pattern; plain disclosure where the API is missing            |
| `Tooltip`                                                                                     | `ui/tooltip.tsx`        | client           | Popover API; hover (mouse) and keyboard focus; `aria-describedby`                        |
| `WineGridSkeleton`, `WineListSkeleton`, `WineDetailSkeleton`, `StatsSkeleton`, `ChatSkeleton` | `ui/skeletons.tsx`      | yes              | route-shaped loading states; announced once by name                                      |
| Chart kit                                                                                     | `ui/charts/`            | mixed            | see "Charts"                                                                             |
| 15 icons                                                                                      | `ui/icons.tsx`          | yes              | same 24 px grid, 1.5 stroke, round caps as the 16 that existed                           |

### Existing primitives: what was added, all opt-in

| Primitive      | Addition                                              | Default                   |
| -------------- | ----------------------------------------------------- | ------------------------- |
| `Button`       | variant `tonal`; sizes `icon` (44 px), `icon-sm`      | `primary`, `md` as before |
| `PageHeader`   | `compact`: a shorter header for a list or a chat      | off                       |
| `Sheet`        | `footer`: actions that stay in reach while it scrolls | none                      |
| `StarsInput`   | `digitKeys`: keys 1 to 5 set whole stars              | off                       |
| `ui/motion.ts` | `duration`, `easeCellr`                               | springs unchanged         |

### Why Menu and Tooltip use the browser's Popover API

The prototype was tested as the brief asked ("if the prototype is technically and accessibly sufficient") and is:

- top layer, so it is never clipped by a card or covered by a sheet, without a z-index;
- Escape and a tap outside close it, and focus returns to the button, all by the browser;
- nothing is injected into `<head>`, so the Content Security Policy (`style-src 'self' 'nonce-…'`) holds;
- placement is 30 lines of our own (`ui/popover-position.ts`: under or above, whichever has room), because CSS
  anchor positioning is not in every supported browser yet;
- where the Popover API is missing, the menu is a plain disclosure under its button and the tooltip's text is
  still the trigger's description.

Limits, accepted: no submenus, no typeahead, a tooltip does not follow the pointer and does not show on touch
(which is why a tooltip may only repeat what is already named or written). A screen that needs more than this
needs a different design before it needs a library.

## Charts

Method (the order matters): form first, colour last; one colour for one series; a legend only for two or more
series; text never wears the series colour; every value can be read without hovering; every chart has a table.

| Question                        | Form                    | Component      | Server component        |
| ------------------------------- | ----------------------- | -------------- | ----------------------- |
| Which is most?                  | ranked bars             | `BarList`      | yes, without `onSelect` |
| What is the whole made of?      | one thin segmented bar  | `SegmentedBar` | yes, without `onSelect` |
| How much per period?            | columns                 | `ColumnChart`  | client                  |
| How does one measure move?      | line                    | `LineChart`    | client                  |
| Is it going up? (inside a tile) | sparkline               | `Sparkline`    | yes                     |
| When should I drink this?       | phases on a time axis   | `DrinkWindow`  | client                  |
| How does it taste?              | radar, 3 to 8 axes      | `TasteRadar`   | yes                     |
| Frame for all of them           | heading, readout, table | `ChartFrame`   | client                  |

Decisions worth knowing:

- **No donut.** Close values cannot be compared on a ring. Parts of a whole are a segmented bar with the numbers
  and shares written in its legend; a ranking is bars. The existing donut on Insights is replaced in phase 5.
- **Round axes.** `charts/scale.ts` writes ticks a person would say (3,000 · 3,500 · 4,000). An axis starts at zero
  unless every value is far from it; then the lowest tick says where it starts.
- **Interaction that does not need aim.** A finger anywhere on a line chart picks the nearest point; a column is a
  target as tall as the whole plot, however short its bar; a bar-list row is a full-width button.
- **Keyboard and screen reader.** Columns: one tab stop, arrow keys, each column says its value. Line: a slider
  over the points that speaks the point in view. Drinking window: the browser's own range input over the years.
  Radar: one picture whose name is every axis in words. The readout under each title is `aria-live`.
- **Chosen is emphasis, not a new colour.** The chosen mark keeps the series colour; the others step back to
  `chart-muted`.

### The series colours, validated

Three series, in this order, never cycled; a fourth becomes "Other" or a second chart.

| Theme  | `chart-1` | `chart-2` | `chart-3` |
| ------ | --------- | --------- | --------- |
| Maison | `#9a3049` | `#a87824` | `#0f809f` |
| Noir   | `#bf943a` | `#d9607f` | `#3fa4c0` |

Checked with a palette validator on every pair, against both the card and the page colour of each theme:

| Check                                               | Maison (on `#ffffff` and `#f6f1e9`) | Noir (on `#1a1315` and `#0e090b`) |
| --------------------------------------------------- | ----------------------------------- | --------------------------------- |
| Lightness inside the band                           | pass                                | pass                              |
| Chroma above the floor                              | pass                                | pass                              |
| Colour-blind separation, worst pair (target ΔE ≥ 8) | 13.2 (deutan)                       | 9.8 (deutan)                      |
| Normal-vision separation, worst pair (floor ΔE 15)  | 19.4                                | 17.6                              |
| Contrast against the surface ≥ 3:1                  | pass                                | pass                              |

The wine tints (`--wine-red`, `--wine-white` …) fail the same check as a series palette: white, sparkling and
dessert cannot be told apart. They stay what they are, a dot of decoration beside a word. The maturity colours keep
their one meaning and appear in charts only where the chart is about maturity (drinking phases, drinking window).

## Honest UI, built into the primitives

- `ProgressBar` has no indeterminate mode. Waiting is a skeleton or a spinner; a bar that moves by itself is
  invented progress.
- `RollingNumber` is drawn at its real value by the server. It rolls only when the value changes, or once when it
  scrolls into view (`rollIn`, off by default) from zeros of the same width. It never counts up for effect on load.
- `StatTile` shows a change only when it is given one, with its period in words. No tile invents a trend.
- Charts take numbers and draw them; nothing is smoothed, forecast or filled in.

## Built, or deferred with a reason

| Asked for in the brief                                   | State                                                                                                                                   |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Card with variants, radius scale, four elevations        | built                                                                                                                                   |
| Typography, semantic spacing, motion tokens              | built                                                                                                                                   |
| Consistent iconography                                   | built: 15 icons in the existing style. Moving the inline SVGs (26 files at the audit) into the set happens per screen in phases 2 to 6. |
| StatTile, RollingNumber, SectionHeader, StatusPill       | built                                                                                                                                   |
| Banner, ConfirmSheet, Progress, Timeline                 | built                                                                                                                                   |
| Chart kit                                                | built: seven forms and a frame                                                                                                          |
| Tooltip and Menu                                         | built on the Popover API (reasons above)                                                                                                |
| Route-specific skeletons                                 | built as presets; adopted in phase 2b: every page under the app's frame has a `loading.tsx` of its own shape (`PHASE-2B.md` §2)         |
| Improvements to existing primitives                      | built as opt-in props and variants                                                                                                      |
| Sheet snap points                                        | deferred: no screen in the prototypes needs a half-open sheet; a fixed footer solved the case that was asked for                        |
| Indeterminate progress bar                               | not built, on purpose (honest UI)                                                                                                       |
| Donut chart                                              | not built, on purpose (see Charts)                                                                                                      |
| Animation library components (Motion Primitives, others) | not adopted: the five meanings above are covered by CSS and the `motion` package already installed                                      |
| Virtualised list                                         | deferred to phase 3, where the cellar is rebuilt and the measured problem (BASELINE.md P1, P2, P9) is addressed first without a library |

## Admin: can the dashboards reuse this? (decision 3 of the phase 1 approval)

Looked at: `apps/web/src/app/admin/_ui.tsx` (the admin's own kit: `Kpi`, `Pill`, `Notice`, `DayBars`, `Table`) and the
cost, AI and product pages that use it. All admin pages are Server Components. No functionality is added below.

| Admin today                    | Design System 2.0            | Verdict for phase 6                                                                                                                                                                                                                                                      |
| ------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Pill` (five tones)            | `StatusPill`                 | Reuse directly: same tones, server component, no change in meaning.                                                                                                                                                                                                      |
| `Notice`                       | `Banner`                     | Reuse directly.                                                                                                                                                                                                                                                          |
| `Kpi`                          | `StatTile`                   | Align tokens (`figure`, `rounded-tile`, `p-card-sm`) rather than swap: `StatTile` is sized for a consumer screen and an admin grid is denser. A `size="sm"` would be needed first.                                                                                       |
| `DayBars` (values in `title=`) | `ColumnChart` + `ChartFrame` | Do not swap: both are client components and admin pages should stay server-rendered. Reuse the parts that are server-safe: `niceScale` for the axis, `bg-chart-1` for the fill, and a table view with `<details>` instead of hover titles (a touch device cannot hover). |
| rankings written as tables     | `BarList`                    | Reuse where a ranking is the point (cost per task, calls per model): server component, zero JavaScript.                                                                                                                                                                  |
| no trend marks                 | `Sparkline`                  | Reuse inside `Kpi` only where the page already loads the series; no new queries.                                                                                                                                                                                         |

So: yes for pills, notices, rankings and sparklines; token alignment for KPIs; a server-rendered variant instead of
the interactive charts. That is still "token alignment, no redesign", and it removes the admin's reliance on hover.

## Performance and security notes

- No new dependency. The Popover API, `IntersectionObserver` and inline SVG are the platform.
- Nothing imports the new primitives outside `/design` yet, so no product route ships them. What every page does
  carry is the new tokens and keyframes in the shared stylesheet, and the few bytes of the opt-in variants in
  primitives that were already shared.
- No runtime `<style>`, no `dangerouslySetInnerHTML`, no `eval`, no remote asset. Positions and transforms are set
  through inline `style` attributes and the CSS Object Model, which the policy allows.
- `/design` stays closed in production (`isDesignGalleryEnabled()`), as before.

Measured with `e2e/redesign-perf.spec.ts` (`PARTS=weight`) on the phase 1b build, against `BASELINE.md`; raw result
in `phase-1b/weight.json`. Transfer sizes (compressed):

| What                                   | Baseline | Phase 1b | Change  | Budget         |
| -------------------------------------- | -------- | -------- | ------- | -------------- |
| JavaScript shared by every page        | 313.0 KB | 313.6 KB | +0.6 KB | at most +10 KB |
| Stylesheet (one file, every page)      | 23.9 KB  | 25.4 KB  | +1.5 KB | at most +4 KB  |
| JavaScript named in the HTML: Home     | 342.9 KB | 343.6 KB | +0.2%   | at most +5%    |
| JavaScript named in the HTML: Cellar   | 375.0 KB | 376.9 KB | +0.5%   | at most +5%    |
| JavaScript named in the HTML: Wine     | 401.3 KB | 402.2 KB | +0.2%   | at most +5%    |
| JavaScript named in the HTML: Insights | 326.3 KB | 327.0 KB | +0.2%   | at most +5%    |
| New runtime dependencies               | 0        | 0        | 0       | 0              |

The largest change on any product route is +0.7% (Taste profile). Timing was not measured again: no product route
renders anything new, so there is nothing for a timing to show until a screen adopts the system in its own phase.

## Proof that nothing existing changed

1. `pnpm --filter @cellr/web design:visual`: the 40 pictures of the nine existing gallery sections and the open
   sheet pass without being retaken; 64 new pictures cover the 16 new sections (2 themes × 2 screen sizes).
2. `e2e/redesign-baseline.spec.ts` was run again on the phase 1b build (425 pictures: every user-facing page, Dutch
   and English, Maison and Noir, four screen sizes) and compared pixel by pixel with the baseline's pictures.
   **390 are identical.** The other 35 differ for reasons of their own, each looked at:

   | Pictures | Page                    | Why they differ                                                                  |
   | -------- | ----------------------- | -------------------------------------------------------------------------------- |
   | 16       | Home (Dutch)            | The greeting follows the clock: "Goedemiddag" in the baseline, "Goedenavond" now |
   | 8        | Friends                 | The friend code is random per test account                                       |
   | 8        | Profile                 | The test account's e-mail address is random per run                              |
   | 3        | Cellar behind the sheet | One label photo had not finished loading when the picture was taken              |

   None of the 35 shows a difference in colour, spacing, radius, shadow or type.

3. Unit tests: `src/ui/design-system-2.test.tsx` and `src/ui/charts/charts.test.tsx` (42 tests), among them: no
   custom property of `globals.css` is defined again, and an existing class list merges as it did.
