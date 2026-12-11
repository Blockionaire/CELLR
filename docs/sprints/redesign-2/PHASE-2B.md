# Redesign 2.0 · phase 2b: app shell, navigation and system states

The second pull request of phase 2 (`DECISIONS.md` §3), stacked on phase 2a. Its subject is the frame around every
signed-in page: the tab bar on a phone, the rail on a desktop, and what the frame shows while a page loads, when
the connection is gone, when a page is not there and when one fails.

The rule above all others applied here: a part is replaced only when the new part is demonstrably better. The
navigation was measured and looked at first, and most of it stays exactly as it is: its structure, its five
destinations, the raised scan button, the highlight of the tab that was tapped, the rail. What changed is what was
found wrong or missing.

## 1. What changed

| Change                                                                             | Where                                                              | Seen by a user                                                         |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Every page has a loading state in its own shape, with its real title where known   | 22 `loading.tsx` files under `app/(app)/`, `ui/skeletons.tsx`      | On the way to a page: that page's outline, not the cellar's            |
| The navigation says when the connection is gone                                    | `ui/app-shell/connection-notice.tsx`, `bottom-nav.tsx`, `rail.tsx` | One line in the tab bar or at the rail's foot while offline            |
| The "Scan" label stands on the line of the other four                              | `ui/app-shell/bottom-nav.tsx`                                      | The label sits 4 px lower                                              |
| The offline page takes its colours from the stylesheet                             | `scripts/generate-offline.mjs`, `public/offline.html`, `sw.js` v4  | Without a connection, in Noir: wine-black and brass, not black and red |
| A page that is not there, or failed, fits the frame; the error page has a way Home | `app/(app)/not-found.tsx` (new), `app/(app)/error.tsx`             | The message sits in view and the page no longer scrolls                |
| Sideways on a phone the page keeps clear of the notch                              | `ui/app-shell/app-shell.tsx`                                       | Content is not hidden behind the notch in landscape                    |
| The logo is written as a 16-step indexed PNG                                       | `scripts/generate-icons.mjs`, `public/brand/*.png`                 | Nothing to see: 88 KB less on every page                               |
| The empty state takes the stage colours from a plain module                        | `ui/empty-state.tsx`                                               | Nothing to see: 19 KB less script on every page                        |

No business logic, data, flag, environment variable, dependency, hosted setting or migration changed. Two
sentences were added to the translations (`offline.notice`, English and Dutch).

## 2. Loading states

**What was there.** One file, `app/(app)/loading.tsx`, served all 22 pages under the frame: a grey bar where the
title comes and a grid of tall tiles. That is the cellar's shape. On the way to Insights, a wine, the Sommelier or
the profile, the app drew the cellar first and then replaced all of it, title included.

**When it shows.** Measured on the production build: the five tab links fetch their page ahead in full, so a tap
on a tab shows the page at once and, when the answer is not there yet, keeps the old page and only moves the
highlight. Every other link fetches ahead only the loading state, so that state is what a user sees after every tap
on a wine, on "View insights", on a row in the profile. It is seen often.

**What is there now.** Each page has a loading state of its own shape beside it. Where the title does not depend
on data (Insights, Cellar, Wishlist, History, Ratings and others) the loading state shows the real title and
subtitle in the place they keep, so nothing moves when the page arrives: an end-to-end test compares the title's
position before and after. A wine shows the stage and the three lines under it; the Sommelier shows its
conversation. Screen readers hear the page's name once ("Loading: Insights").

**A fault this exposed.** When a user comes from another part of the app, Next shows the loading file of the first
segment that is new. From Home to a wine that is the cellar's, not the wine's: the wine would load under the title
"Cellar". The five segments that have pages under them (cellar, friends, profile, sommelier, wishlist) therefore
choose by the address which shape to show. Moving pages into route groups would have done the same without code,
but it moves page files that other open pull requests edit.

**Kept honest by a test.** `app/route-loading.test.ts` fails when a page under the frame has no loading state of
its own, or when one of the five segments does not know a page under it.

## 3. The connection

**What was there.** Nothing in the frame. Without a connection a tap on a link did nothing visible, or ended on
the offline page. Only the scanner said so, in its own words.

**What is there now.** One line, "You're offline. What you see may be out of date.", in the navigation: under the
tabs on a phone, at the foot of the rail on a desktop. It is a status region that is always present and only
filled while offline, so a screen reader announces the change. On a phone the bar grows by the line
(`--nav-height` 64 px becomes 92 px while offline), so everything that stands on the bar, such as "Open a bottle"
on a wine, moves with it and nothing is covered: tested. The scanner keeps its own notice and the frame's stays
empty there: tested.

A first version, a pill at the top of the page, covered the page's title and its actions. It was dropped.

**The offline page** is one static file with everything inline, so it carries a copy of the colours. The copy had
drifted from the app: in Noir a neutral black with a burgundy button, where the app is wine-black with brass, and
the button read "·Probeer" without its space. The generator now reads the tokens from `globals.css` and draws the
bottles with the app's own glass and foil colours; `src/test/offline-page.test.ts` fails when a carried value
differs from the stylesheet. The service worker's cache is `v4`, so installed apps replace the old page.

## 4. A page that is not there, a page that failed

Inside the frame both were the pages meant for outside the app. They are a whole screen high, and the frame adds
its own margins and navigation, so the message sat low and the page scrolled: by 96 px on a phone and 64 px on a
desktop. Both now have a version sized for the frame. The error page offers "Try again" and, new, a way to Home
for when trying again keeps failing. The words are the existing ones.

The navigation was already there on both pages. An earlier note in this branch said the frame disappeared on a
missing page; the before pictures showed that was wrong, and the comment and this record say what was measured.

## 5. Weight

Lab numbers from `e2e/redesign-perf.spec.ts`, phase 2a against this pull request, over the wire. Raw figures:
`phase-2b/weight.json`.

| Every signed-in page       | 2a        | 2b        |
| -------------------------- | --------- | --------- |
| Script every page asks for | 321,628 B | 302,740 B |
| in files                   | 16        | 14        |
| Logo (`logo-lockup.png`)   | 98,829 B  | 10,669 B  |
| Stylesheet                 | 26,044 B  | 26,256 B  |

| Route    | Script named in the HTML | Script fetched later | Whole page           |
| -------- | ------------------------ | -------------------- | -------------------- |
| Home     | 352.3 KB to 331.8 KB     | 180.7 KB to 181.4 KB | 852.0 KB to 749.5 KB |
| Cellar   | 386.6 KB to 351.1 KB     | 164.5 KB to 162.1 KB | 941.8 KB to 821.2 KB |
| A wine   | 412.3 KB to 378.2 KB     | 192.2 KB to 188.3 KB | 946.7 KB to 818.9 KB |
| Insights | 335.3 KB to 316.4 KB     | 202.0 KB to 201.1 KB | 842.9 KB to 734.9 KB |
| Ratings  | 362.6 KB to 317.7 KB     | 202.0 KB to 210.5 KB | 861.0 KB to 738.2 KB |

**The logo (P5, solved).** The two brand pictures are masks: one colour with soft edges. They were written as
full-colour PNG with 256 levels of transparency. Written with 16 levels as an indexed PNG the lockup is 10,669 B
(budget: 15 KB). Compared with the pictures before on every page in both themes: 40 pixels differ in the logo's
box, by at most 12 of 255 levels. The artwork is not redrawn.

**Shared script (P4).** The first measurement of this branch showed the opposite of the table: 332,147 B, 10.5 KB
more than 2a and over the budget. The cause was older than this branch. `ui/empty-state.tsx` took one constant, the
stage colours, from the wine card's module. The error pages are client components in the frame of every route, so
the wine card, the label picture, the cellar's data hooks and the query observer were downloaded with every
signed-in page; giving the app its own error page made the bundler ship them a second time. The constant already
lived in a plain module (`features/cellar/wine-visuals.ts`), and the empty state now takes it from there. Shared
script is 18,888 B under 2a and 17,794 B under the baseline of 320,534 B (the "313 KB" of `BASELINE.md`). `src/test/shell-imports.test.ts` keeps what
the frame imports from the features down to plain modules.

**What is fetched ahead (P7, looked at, kept).** 127 to 210 KB of script is fetched after the page has loaded,
most of it for the five tabs. That is what makes a tap on a tab show the page at once (§2). Cutting it would trade
bytes nobody waits for against a loading state on the most used taps; nothing was cut. The numbers per route are
in `phase-2b/weight.json` (`scriptLater`).

**The translation catalogue (P3, not built).** Every page still carries all 69 namespaces of its language (about
166 KB unpacked in English). It needs the owner's decision first and is proposed as its own pull request
(`PERFORMANCE-REGISTER.md`).

## 6. What it does to the pages that exist

**Before and after, on identical test data.** The photographer took every user-facing page on phase 2a and on
this branch: 31 screens, English and Dutch, Maison and Noir, phone and desktop, 289 pictures each time, compared
pixel by pixel. Loaded pages differ in two places only, apart from the five screens that differ between any two
runs (`PHASE-2A.md` §4):

- the logo's box on a desktop (40 pixels, the re-encoded picture; 118 on the sign-in page);
- the "Scan" label on a phone (about 1,100 pixels at twice the size: the label, 4 px lower).

The pictures were taken before the last two commits of this branch, which change an import and a comment and no
markup or style.

**Accessibility.** The automated WCAG 2.1 A and AA rules on each page as photographed: 240 page views, **no
violation**. The loading states, the notice and the two pages of §4 were looked at in both themes; the notice is
first ink on a raised surface.

**Loading states, the notice, the missing page**: photographed before and after with the same script on both
builds, phone and desktop, both themes (76 pictures each). They are in the report to the owner, not in the
repository.

## 7. Checks

| Check                                                           | Result                                                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` | passes: 2,877 unit tests in the web app, 53 of them new                                    |
| Architecture: inventory, impact, `vitest run src/server/system` | inventory regenerated; register 1.23.5; passes. Structural changes below                   |
| Production build                                                | builds                                                                                     |
| The new spec, `e2e/shell.spec.ts`                               | 11 passed on phone and desktop, 1 skipped by design (the tab bar is the phone's)           |
| Design suite and the other checks on the pull request           | green on `cb38767`; the design suite: 156 passed, 14 skipped by design, no picture retaken |
| The whole end-to-end suite in CI on this branch (by hand)       | green on `cb38767`: 1,532 passed, 224 skipped by design, 2 passed on their second try      |

Two tests needed their second try. Neither is touched by this pull request, and neither tests the frame:

- `storage-gallery.spec.ts`, "a glass door does not get in the way of choosing a bottle", on the phone project:
  30.7 s against its 30 second limit, then 24.8 s. The same test, for the same reason, as in `PHASE-2A.md` §5.
- `scanner2-photos.spec.ts`, "for a new wine it sits above the wine's fields, on the first screen", on the phone
  project: the invitation's lower edge was measured at 516.5 px where "Add" starts at 516. The test measures while
  the review is still sliding in: in six local runs on this build the invitation's top was between 408 and 411 px,
  and it comes to rest at 408, 6 px clear of the button. The frame did not move anything here (the bar is 64 px
  high, as before). The remedy is for the test to wait until the review has come to rest; it belongs to the
  scanner's specs and is proposed, not done here (risk R28: a test that fails now and then).

**Corrected after the run: one test of this spec read too early.** "The five tab labels stand on one line" read
the labels right after the page's load event. The frame is streamed in and shown a moment later, so on some runs
there were no labels to read yet (0 found where 5 were expected). It passed in the run above by timing, and failed
twice in the first whole-suite run on the phase 2c branch (4 of 6 tries locally on that build). The test now waits
until the navigation is on screen before it measures: 12 of 12 locally, and green in the whole-suite run on the 2c
branch that contains it (`PHASE-2C.md` §8). Nothing in the app changed.

Structural changes (`pnpm architecture:impact`): the app's pages import `ui/button`, `ui/empty-state`, `ui/icons`
and `ui/skeletons` directly; `app/(app)/` no longer re-exports `app/error.tsx`; the edge from the foundation to
the app for the empty state now rests on `wine-visuals`.

## 8. Looked at and kept

- **The tab bar and the rail**: structure, order, icons, the raised scan button and the highlight on tap. Nothing
  was found that a change would make demonstrably better.
- **Micro-interactions**: none added. The one that carries meaning, the tab that lights up at the tap while its
  page is on the way, exists. Motion on the pages themselves belongs to each page's phase.
- **Empty states**: each belongs to its screen and is redone with it (phases 2c to 6). The shared `EmptyState` is
  unchanged but for the import of §5.
- **Fetching ahead** (§5).

## 9. Open after 2b

- **Needs a real phone**: the safe-area insets in landscape and the installed app (standalone) cannot be seen in a
  headless browser. The insets are plain CSS (`env(safe-area-inset-left)`), with the old margin as the minimum.
- **The error page inside the app was not photographed**: no way was found to make a page fail in the end-to-end
  setup without changing server code. It is built from the same parts as the missing page, which was.
- **The five screens that photograph differently on every run** are still not pinned (proposed in 2a for this
  phase). It needs fixed test content for the invitation code and the account's address and was left out to keep
  this pull request to the frame.
- **The translation catalogue (P3)** waits for the owner's decision.
