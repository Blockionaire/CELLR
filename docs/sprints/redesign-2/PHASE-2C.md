# Redesign 2.0 · phase 2c: Home

The third pull request of phase 2 (`DECISIONS.md` §3), stacked on phase 2b. Its subject is one route, `/`: the
Editorial direction of the prototypes (variant A, chosen in `DECISIONS.md` §1) on the real server code and the
existing data.

The rule above all others applied here too: a part is replaced only when the new part is demonstrably better.
Home's data, its sections and every way out of it stay. What changed is what the page leads with, and how much
frame stands around each part.

## 1. What changed

| Change                                                                 | Where                                                     | Seen by a user                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| With a bottle to open, tonight is that bottle, with its reason         | `features/home/tonight-pick.tsx` (new), `home-screen.tsx` | One wine of the cellar, standing taller than the hero, with where it is in its window |
| "Something else" walks through the bottles to open                     | `tonight-pick.tsx`, `globals.css`                         | The next bottle is set down in place of the first; the words change with it           |
| The way into food pairing is a line inside that hero                   | `tonight-pick.tsx`                                        | "Help me choose · with your meal" opens Tonight, as the button did                    |
| The day, the greeting and the cellar in one line of figures            | `home-screen.tsx`, `features/home/today.tsx` (new)        | Three figures in full under the greeting; the line is the way to Insights             |
| The bottles to open stand on the page, without a card                  | `home-screen.tsx` (`StandingBottle`)                      | Bottles side by side; on a wide screen beside tonight, not under it                   |
| Dark glass is lit on noir                                              | `features/cellar/bottle-portrait.tsx`, `globals.css`      | A warm light behind a standing bottle and a thin lit edge, in Noir only               |
| Rating last night's bottle and the way to Ratings are lines, not cards | `review-nudge.tsx`, `home-screen.tsx`                     | Less frame between tonight and the cellar; the same words and the same actions        |

No business logic, data, API, flag, environment variable, dependency, hosted setting or migration changed. Which
wines Home puts forward, and in which order, is decided where it was: `home()` in `server/cellar/service.ts`
(`drinkSoon`, `atPeak`), untouched. Eight sentences were added to the translations (`home.figures`,
`figuresPaid`, `pickView`, `pickOther`, `pickOtherLabel`, `pickLast`, `pickCount`, `pairingHint`; English and
Dutch).

## 2. Tonight

**What was there.** One question for every cellar, "What are we drinking tonight?", and a button to Tonight. Beside
it up to two of the cellar's own 2D bottle pictures as decoration, or an empty place that asks for a photo. The
wines the cellar's own logic says to open stood lower on the page, in cards, under "At their best now".

**What was found.** The page asked a question while it already held an answer. The same server response that
fills "At their best now" names the wines to open, most pressing first, each with its window. The prototype's
Editorial direction leads with one bottle and its reason; that is exactly what this list supports, and nothing
more.

**What is there now.** When the list has at least one wine, the hero is the first of them: producer, name, year,
where it is in its window in the words the cellar uses everywhere ("Drink soon", "At its best", "Past its best"),
the window itself, and how many bottles are left ("Your last bottle.", "You have 3."). The bottle stands taller
than the card that holds it: the wine's finished 2D picture when it has one, else the drawn bottle with its label.
Two actions: "View bottle" opens the wine's page, and "Something else" (only when there is a second wine) puts the
next one in its place. A line under them keeps the way into food pairing: it opens Tonight, and its name still
holds "Help me choose".

**What it never does.**

- It chooses nothing. The wines, and their order, are the first three of the list Home already showed. A wine
  with only a rough estimate of its window is never put forward: the server's rule, not this page's
  (`e2e/home-pick.spec.ts`, `e2e/drink.spec.ts`).
- It invents nothing. Every word of the reason is a field of the wine: `drink.phase`, `drink.from`,
  `drink.until`, `count`. No score, no match percentage, no pairing, no trend.
- It does not flatter. A wine past its window is put forward as "Past its best", because that is the most
  pressing bottle of the cellar by the existing order. Whether a wine that is past should lead a page that says
  "For tonight" is a product question (§9).

**When there is nothing to put forward.** A cellar without a wine that has a window of its own, and an empty
cellar, keep the hero they had: the question, the button, the bottle pictures or the empty place for a photo.
Nothing about it changed. That is the state of every test cellar that has no AI profile or window of its own, so
the existing tests of that hero pass unchanged.

**The transition.** "Something else" lets the words arrive as any panel of the design system does (`.ds-panel-in`,
`--dur-base`, 220 ms) and sets the next bottle down on its foot (`--dur-slow`, 420 ms, `--ease-spring`): the two
durations and the meaning "arrive" of `DESIGN-SYSTEM-2.md`, nothing new. The words sit in a polite live region, so a screen
reader hears the new wine; focus stays on the button, so it can be pressed again. With reduced motion the change
is immediate (the global rule in `globals.css`).

## 3. The top of the page

**What was there.** The greeting, then the hero, then a row "Insights" with the three figures and a "View
insights" link. On a 390 px phone the figures did not fit beside the link and were cut off after the second
("21 bottles · 12 wines · …"): the third figure, what was paid, was not readable.

Until Sprint 002 the figures stood beside the greeting; they went under the hero when the hero was made compact.

**What is there now.** A small line with the day (the visitor's own calendar, set after the page arrives so the
server's time zone never shows), the greeting, and under it the cellar in one line: bottles, wines and what was
paid, the numbers in the ink of the page and their words quieter. The line is in full at every width and is the
way to Insights (its name for a screen reader is still "View insights"). The amount says what it is: "paid", the
word the wine's own page uses. Without a single price there is no amount, as before.

The three figures stay three, and compact (`DECISIONS.md`, behaviour decision 1).

## 4. The bottles to open

**What was there.** The same wines as cards on a coloured stage, scrolling sideways, under the Insights row, the
question about last night's bottle, friend requests and the ratings card.

**What is there now.** With two or more wines to open, they stand on the page under tonight as bottles, no card
around them: name, year, and where each is in its window in words and a dot (never colour alone). The whole of a
bottle is the way to its wine and it lifts a little under the pointer or the finger. On a wide screen the list
stands beside tonight in a second column, so both are in view without scrolling. With one wine to open there is
no list: that wine is tonight's bottle already, and the page does not say it twice.

**Dark glass in Noir.** A red or a port drawn in dark glass lost its outline on the noir page. A standing bottle
now has a warm light behind it and a lit edge one pixel wide, from two new tokens (`--bottle-halo`,
`--bottle-rim`) that are transparent in Maison. It is opt-in (`lit` on `BottlePortrait`): every other use of the
portrait renders as it did. The hero's own bottle keeps the candlelight the hero always had, in both themes,
because the hero is wine-dark in both.

"Recently added" keeps its cards on a stage: there the stage colour is information (the type of the wine) and the
cards hold up to eight wines in a grid.

## 5. Lines, not cards

Between tonight and the cellar stood up to three cards in a row (rate last night's bottle, friend requests, the
ratings entry), each with its own border, radius and shadow. Two of them are now lines of the page between
hairlines: the question about last night's bottle straight under tonight, with the same button and the same
sheet, and the way to Ratings under the bottles to open. The friend-request banner is another feature's part and
is untouched. The invitation to photograph a bottle stays where it was, at the end. The question hero still
keeps an empty place for that photo and the card still steps aside for it; with a bottle for tonight the hero is
that bottle's, so the invitation is the card at the end.

## 6. What stayed

- Every section and every way out: Tonight, Insights, Ratings, the wine pages, the cellar, the reminders,
  "Recently added", "Opened lately" with its stars and "Rate it", the photo invitation, friend requests.
- Every test id the page had: `tonight-hero`, `tonight-cta`, `home-summary`, `insights-entry`,
  `rate-nudge`, `home-ratings`, `reminders`, `hero-bottles`, `hero-bottle`.
- The question hero, its bottle pictures, its photo slot and their rules (`e2e/home-hero.spec.ts`), for every
  cellar without a wine to put forward.
- The empty cellar's Home, apart from the line with the day.
- The data: `HomeView` and `home()` are not touched, and no request was added.

## 7. Weight

Measured as in every phase (`e2e/redesign-perf.spec.ts`, production build, local stack, first visit), 2b against
2c in the same container. The raw result is `phase-2c/weight.json`.

| What                                            | After 2b  | After 2c  | Change          |
| ----------------------------------------------- | --------- | --------- | --------------- |
| Home, everything a first visit downloads        | 749,528 B | 748,483 B | −1,045 B        |
| Home's own script                               | 29,047 B  | 30,484 B  | +1,437 B        |
| Home's HTML as sent                             | 77,743 B  | 77,484 B  | −259 B          |
| Home's HTML unpacked                            | 324,344 B | 330,315 B | +5,971 B        |
| Home, elements on the page (the seeded cellar)  | 752       | 812       | +60             |
| Shared script, every signed-in route (14 files) | 302,740 B | 302,740 B | 0               |
| The stylesheet, every route                     | 26,256 B  | 26,909 B  | +653 B          |
| The translations, per language (in every page)  | 166,061 B | 166,485 B | +424 B          |
| Any other signed-in route, a first visit        |           |           | +0.6 to +3.1 KB |

- **Shared script did not move** (P4): the hero with a bottle is a client component of Home only.
- **Other routes grow by 0.6 to 3.1 KB** on a first visit: the stylesheet's 653 B, about 110 B of new sentences
  in their HTML, and 1.3 KB more script fetched after the page on most routes. That last figure matches the
  growth of Home's own script, which the Home tab fetches ahead; it was not traced further.
- **The stylesheet** stands at 26,909 B against a budget of 28,538 B (baseline 24,442 B + 4 KB).
- **P3 moves the wrong way by 6 KB.** Home's HTML unpacked is 330 KB; the criterion of P3 is 250 KB. The eight
  new sentences are in every page's catalogue (+0.4 KB per language), and the three wines of the hero travel to
  the browser as data so that "Something else" needs no request. P3 itself is still not built: it waits for the
  owner's decision (`PERFORMANCE-REGISTER.md`).

### How Home loads

The six core screens on the slowed phone profile, five runs each, the 2b build and the 2c build measured one
after the other in the same container (`phase-2c/vitals.json`, `phase-2c/vitals-2b-control.json`).

| Home, slowed phone (median of 5) | 2b                  | 2c                       |
| -------------------------------- | ------------------- | ------------------------ |
| First paint                      | 1,628 ms            | 1,636 ms                 |
| Largest paint                    | 1,628 ms            | 1,636 ms                 |
| Layout shift (CLS)               | 0.029               | 0.003                    |
| Largest element painted          | the hero's question | the hero's producer line |

- **First and largest paint are equal** within the spread of the runs (1,612 to 1,668 ms for 2c).
- **The page no longer shifts while it loads** (P6: Home may not be above its baseline of 0.029; it is at 0.003).
  Which element moved before was not traced; in 2c the figures are part of the head of the page and the hero's
  bottle has a frame of fixed size.
- **Blocking time is not compared.** It was 410 ms for 2b and 302 ms for 2c, but in the same two runs it moved
  by more than that on pages neither build changed (the cellar: 646 and 360 ms). The container was too
  unsteady for that figure.
- **Against the baseline's own run every screen is slower today**, 2b and 2c alike, also the screens no phase has
  touched (first paint +90 to +260 ms). The baseline was measured in another container on another day, so this
  says nothing yet about the redesign; it does mean the sprint's final measurement has to build the baseline
  commit and the final commit side by side (§9).

### What is in view first

Measured on the seeded cellar (21 bottles, three wines to open), page coordinates in CSS pixels.

| Phone, 390 × 664 (Safari's own bars taken off) | 2b           | 2c                     |
| ---------------------------------------------- | ------------ | ---------------------- |
| The hero's height                              | 241          | 353                    |
| The three figures                              | 371          | 106                    |
| First wine of this cellar in view              | 609 (a card) | 142 (tonight's bottle) |
| "At their best now"                            | 558          | 569                    |
| The whole page                                 | 1,688        | 2,017                  |

| Desktop, 1280 × 800       | 2b    | 2c    |
| ------------------------- | ----- | ----- |
| The hero's height         | 265   | 357   |
| The three figures         | 419   | 140   |
| "At their best now"       | 606   | 241   |
| First bottle of that list | 657   | 296   |
| The whole page            | 2,135 | 2,004 |

The hero with a bottle is 112 px taller on a phone than the question hero, which Sprint 002 had made compact on
purpose (341 to 241 px). The height now carries a wine, its reason and three actions instead of one question, and
the figures moved above it; the list under it starts 11 px lower than it did. On a phone the page is 329 px
longer in this cellar: the invitation to photograph a bottle is a card at the end again, because the hero no
longer holds the empty place for it. On a desktop the list moved from under the fold to beside the hero.

## 8. Checks

| Check                                                               | Result                                                                                                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`     | passes; 2,877 unit tests in the web app, 13 skipped by design; 0 lint errors                                                                     |
| Architecture: inventory, impact, `vitest run src/server/system`     | inventory regenerated; 27 register tests pass; register 1.23.6 (below)                                                                           |
| New `e2e/home-pick.spec.ts`, phone and desktop                      | 12 passed                                                                                                                                        |
| `home.spec`, `drink.spec` (Home), the nudge and ratings-entry specs | 31 passed, 1 skipped by design, on the final build (with the new spec)                                                                           |
| Before and after, every user-facing page (289 pictures each)        | only Home and the empty Home differ, plus the three screens that differ between any two runs                                                     |
| Automated accessibility rules, the photographer's 240 page views    | no violation; Home again after the last change (16 views): no violation                                                                          |
| Weight and loading                                                  | §7                                                                                                                                               |
| Pull request checks and the whole end-to-end suite in CI            | green on `077f6e2`: the design suite 156 passed, 14 skipped by design; the whole suite 1,546 passed, 224 skipped by design, none retried (below) |

**The whole suite in CI, by hand, twice.** The first run (48859033623, on `1ce346f`) was red in one of its 14
groups: `shell.spec.ts`, "the five tab labels stand on one line", a test of phase 2b, failed on both tries with 0
labels found where 5 were expected. The cause was in the test, not in the page: it read the labels right after the
load event, and the frame is streamed in and shown a moment later. On the 2c build it lost that race 4 times in 6
locally; with a wait until the navigation is on screen it passes 12 of 12. The correction was made on the 2b
branch, where the test lives, and merged up (`PHASE-2B.md` §7). The second run (48864197956, on `077f6e2`) is
green in all 14 groups: 1,546 passed, 224 skipped by design, no test needed a second try. That is 2b's 1,532 and its 2 retried
tests, plus the 12 of the new spec. Why the race is lost
more often on this build was not traced; the cellar's own first paint did not get slower (§7).

**What the new spec holds the page to.** The most pressing wine is tonight's, with its phase, its window and how
many are left; "View bottle" opens that wine. The list names the same wines in the same order and never one with
only a rough estimate. "Something else" walks through them and comes back round, the new wine is in a polite live
region and focus stays on the button. "Help me choose" is there in full and opens Tonight; the figures open
Insights; without a price no amount is shown. The light behind a standing bottle is transparent in Maison and
present in Noir. No accessibility violation in either theme, also after another bottle is put forward. With four
wines to open the page is never wider than the screen at 390, 768, 1024, 1280 and 1440 px and sideways on a
phone, and every bottle can be reached. With reduced motion nothing animates.

**Two faults the spec found while it was written**, both fixed here: on a desktop the third bottle of the list
stood 22 px outside its column and the page scrolled 14 px sideways; and in English "Help me choose" was cut off
at 390 px behind a hint that came first ("Tell me what you're eating · Help …"). What the line does now comes
first and is never shortened, and the hint is short ("with your meal").

**Two existing tests changed on purpose.** `home.spec.ts`: the figures read "4 bottles · 2 wines · €164 paid".
`drink.spec.ts`: with one wine to open, that wine is tonight's bottle and there is no list of one; the test still
holds that a wine with only a rough estimate is not put forward.

**The register.** `features/home` no longer imports `features/stats` (the Insights row is gone; its component is
still used by the cellar) and now imports `ui/bottle-glyph`. Both are inside components the register already
relates; no edge, owner or risk changed. Inventory regenerated, version 1.23.6.

**Not checked here.** A real phone: the bottle's overhang above the hero under a notch, and the press feedback
on the standing bottles. The pictures the photographer takes of the nudge are of one state only (a bottle opened
today in a cellar of one wine).

## 9. Open after 2c

1. **A wine past its window can lead "For tonight".** The existing order puts a wine that is past its best first,
   because it is the most pressing. The hero says so plainly. Whether Home should rather lead with the first wine
   that is still in its window, and leave the past ones to the list, is a product decision: it changes which wine
   is put forward, so it was not taken here.
2. **Most cellars will still see the question.** A wine is put forward only when it has a window of its own (an AI
   profile or the household's own window). A cellar without those keeps the question hero; for it, 2c changes the
   head of the page and the two lines, not the hero.
3. **P3** (the translation catalogue in every page) still waits for the owner's decision; 2c adds 0.4 KB per
   language to it.
4. **The sprint's final performance measurement** must build the baseline commit and the final commit in one
   container, one after the other (§7): today's container measures every screen slower than the baseline's run.
5. **A real phone**: the installed app, the notch, and the feel of "Something else".
6. From 2b, unchanged: pinning what differs between two runs of the photographer; a picture of the in-app error
   page.
