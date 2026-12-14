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

No flag, environment variable, dependency, hosted setting or migration changed, and no AI call was added. As first
built, this phase changed no logic either: tonight's bottle was the first of the list Home already had. After the
owner's review of 2026-12-13 one product change was approved and made, and nothing beside it: which wine Home
suggests for tonight (§10). The lists of urgency Home had (`drinkSoon`, `atPeak` in `server/cellar/service.ts`) are
untouched. Eight sentences were added to the translations (`home.figures`,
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

**What is there now.** When the cellar has a wine to suggest for tonight (§10), the hero is the first of them:
producer, name, year,
where it is in its window in the words the cellar uses everywhere ("Drink soon", "At its best", "Past its best"),
the window itself, and how many bottles are left ("Your last bottle.", "You have 3."). The bottle stands taller
than the card that holds it: the wine's finished 2D picture when it has one, else the drawn bottle with its label.
Two actions: "View bottle" opens the wine's page, and "Something else" (only when there is a second wine) puts the
next one in its place. A line under them keeps the way into food pairing: it opens Tonight, and its name still
holds "Help me choose".

**What it never does.**

- It chooses nothing itself. The wines, and their order, come from the server (`tonightWines`, §10). A wine with
  only a rough estimate of its window is never put forward: the server's rule, not this page's
  (`e2e/home-pick.spec.ts`, `e2e/drink.spec.ts`).
- It invents nothing. Every word of the reason is a field of the wine: `drink.phase`, `drink.from`,
  `drink.until`, `count`. No score, no match percentage, no pairing, no trend.
- It does not flatter. As first built, a wine past its window led the hero as "Past its best", because it is the
  most pressing bottle by the existing order. The owner decided that pressing and recommended are two things: such
  a wine is no longer the suggestion, and stands under "Time to open" with what that means (§10).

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
way to Insights, and says so in a word beside the figures ("Insights", §10). The amount says what it is: "paid", the
word the wine's own page uses. Without a single price there is no amount, as before.

The three figures stay three, and compact (`DECISIONS.md`, behaviour decision 1).

## 4. The bottles to open

**What was there.** The same wines as cards on a coloured stage, scrolling sideways, under the Insights row, the
question about last night's bottle, friend requests and the ratings card.

**What is there now.** The wines to open stand on the page under tonight as bottles, under "Time to open", no card
around them: name, year, and where each is in its window in words and a dot (never colour alone). The whole of a
bottle is the way to its wine and it lifts a little under the pointer or the finger. On a wide screen the list
stands beside tonight in a second column, so both are in view without scrolling. When the only wine to open is
tonight's bottle already, there is no list: the page does not say it twice.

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
- The data: no request was added. `HomeView` gained one list, `tonight` (§10); every field it had is as it was.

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

1. **A wine past its window can lead "For tonight".** Decided by the owner on 2026-12-13 and built: §10.
2. **Most cellars will still see the question.** A wine is put forward only when it has a window of its own (an AI
   profile or the household's own window). A cellar without those keeps the question hero; for it, 2c changes the
   head of the page and the two lines, not the hero.
3. **P3** (the translation catalogue in every page) is approved as its own pull request after this one
   (`DECISIONS.md` §5); 2c adds 0.4 KB per language to it.
4. **The sprint's final performance measurement** must build the baseline commit and the final commit in one
   container, one after the other (§7): today's container measures every screen slower than the baseline's run.
5. **A real phone**: the installed app, the notch, and the feel of "Something else".
6. From 2b, unchanged: pinning what differs between two runs of the photographer; a picture of the in-app error
   page.

## 10. After the owner's review (2026-12-13)

The owner approved the new Home and asked for a small set of changes before the merge (`DECISIONS.md` §5). This
section is what was done about each, and what was found on the way. Sections 1 to 9 describe the phase as first
built; where the review changed a statement there, the statement was corrected and points here.

### 10.1 Tonight's wine is a suggestion, not the most pressing bottle

**What was there.** The hero walked through the first three wines of the list of urgency. That list starts with a
wine past its window, because nothing is more pressing; so a cellar with one such wine was greeted by it under
"Tonight".

**What is there now.** A pure function in the domain, `tonightWines` (`packages/domain/src/cellar.ts`), picks the
suggestions from the cellar the server already has in hand, and `buildHome` passes them on as `HomeView.tonight`
(at most three). No query, no request and no AI call was added.

| Order | A wine is suggested when                                | Within the group                                   |
| ----- | ------------------------------------------------------- | -------------------------------------------------- |
| 1     | it is at its best                                       | the one closest to the end of its best years first |
| 2     | it is to drink soon and still inside its window         | the most pressing first                            |
| 3     | it is inside its window and still opening up            | the furthest along first                           |
| never | it is past its window, or its window has not opened yet |                                                    |
| never | its window is only the rough estimate by style          |                                                    |

- **Only a reliable window counts**, as everywhere Home says when to drink: the AI's profile of this very wine or
  the household's own window. That rule was there; it is now also the rule for group 3.
- **"Another wine with a reliable window that suits"** (the owner's third group) was read as: inside its window and
  still opening up. A wine whose window has not opened is not suggested for tonight. This reading is a choice
  made here; it is one line of the function to change.
- **The orders inside the groups are the existing ones**: group 1 has the order of `atPeak`, group 2 the order
  urgency gives the wines to drink soon.
- **With no wine in any group, Home asks its question**, as it does for a cellar without windows. A cellar whose
  only wine with a window is past it therefore sees the question hero, and that wine under "Time to open".
- **Nothing else moved.** `drinkSoon`, `atPeak`, `drinkUrgency`, the windows and their phases, the cellar's "Drink
  first" order, the reminders and the food pairing are untouched. The field is new and optional in the response of
  `GET /api/v1/home`; nothing was removed or renamed there.

Held by `packages/domain/src/tonight-wines.test.ts` (8 tests: the order of the groups, never past, never before the
window opens, the edge of the window, only reliable windows, the order within a group, at most three, the cellar's
list left as it was) and by a test of `buildHome` with the lists of urgency beside it.

### 10.2 "Time to open", and what "past its best" means

The shelf's title was "At their best now" while a wine past its window could stand under it. It is "Time to open"
("Tijd om te openen"): true of a wine at its best, of one to drink soon and of one past its window, each of which
keeps its own phase in words and a dot under its name. The shelf keeps the order of urgency, so a wine past its
window stands first.

When such a wine stands there, one line under the shelf says what the phase is worth: "Past its best is an
estimate. Such a bottle can still surprise: open it soon." It is the page's own wording of what the wine's page
already says (`drink.explain.past`), and it is shown only then.

The shelf is shown when it has something the hero does not already say: two wines or more, or one wine that is not
tonight's bottle.

### 10.3 What the owner asked to check

| Asked                                     | Found                                                                                                                                                                                                                                                  | Done                                                                                                                                                                                                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Long wine and producer names              | A name of 70 letters takes three lines and is then cut with an ellipsis; a producer of 70 letters takes one line. Neither runs under the bottle                                                                                                        | Held by a test at 320, 360, 390, 768 and 1280 px. A word longer than the column now breaks instead of running out                                                                                                                                    |
| Dark and light bottle pictures            | A finished picture in dark glass and one in light glass both read on the hero: the hero is wine-dark in both themes and has its own candlelight                                                                                                        | In the same test, with pictures of both                                                                                                                                                                                                              |
| Bottle shapes                             | A Burgundy shape, a flute and the drawn bottle of a wine without a picture (here a sparkling wine) all stand on the card's floor inside their frame                                                                                                    | In the same test; the frame fits a picture both ways and never stretches it                                                                                                                                                                          |
| Widths from 320 px                        | Nothing is wider than the screen, the three actions are whole, at least 44 px high and clear of the bottle. One fault: where the window and the count did not fit on one line, the next line began with the separating dot                             | The dot now falls away at the start of a line                                                                                                                                                                                                        |
| Safe area and notch                       | With a notch of 47 px and a home indicator of 34 px, upright, and with 47 px cut-outs at both sides on its side: the page starts under the status bar, the hero and its actions stay between the cut-outs, the end of the page is clear of the tab bar | New test with the cut-outs emulated in the browser. Nothing needed changing: the frame of phase 2b already keeps the margins                                                                                                                         |
| Whether content moves on "Something else" | It did. The hero was as tall as the name it showed, so after a tap the buttons and everything under the hero moved up or down by a line or two                                                                                                         | The words of every suggestion now lie in one place, only tonight's to be seen: the hero is as tall as the longest of them and nothing moves (test: the hero, its actions, its bottle and the next heading stay where they are through a whole round) |
| Food pairing in view and in reach         | "Help me choose" is whole at every width; only its hint gives way (at 320 px it is cut to "with…"). On a 390 × 664 screen the line ends at 545 px in the measured cellar, 55 px above the tab bar, without scrolling                                   | Held by the tests above. See the cost below                                                                                                                                                                                                          |
| A way into Insights that is easy to see   | The figures were the link, with only a small arrow to say so                                                                                                                                                                                           | The line now ends in the word "Insights" in the accent colour, with the arrow; at a narrow width the word steps down a line                                                                                                                          |
| Reduced motion                            | Nothing animates in the hero with reduced motion                                                                                                                                                                                                       | The existing test, unchanged                                                                                                                                                                                                                         |
| Accessibility                             | No violation of the automated rules in either theme, also at 320 px with the long names                                                                                                                                                                | In the tests; one heading names tonight's wine, the words kept in reserve are hidden from a screen reader                                                                                                                                            |

**What standing still costs.** The hero now keeps room for the longest of its suggestions. In the measured cellar
(three suggestions, one of them with a name of three lines) the hero is 387 px high on a 390 px phone where it was
353, and 402 px on a desktop where it was 357. "Time to open" starts at 602 px on that phone (569 before), which is
just under what a 390 × 664 screen shows above the tab bar. With one suggestion, or names of equal length, nothing
is added. The other way to keep the actions still is to allow a name two lines instead of three: 33 px less on a
phone, and long names cut sooner. Three lines were kept; it is the owner's call.

### 10.4 Cellars without a reliable window

What such a cellar sees was looked at again, on a phone and a desktop:

| The cellar has                                              | The question hero shows                                     |
| ----------------------------------------------------------- | ----------------------------------------------------------- |
| a wine with a finished 2D picture                           | that bottle (two on a wide screen), standing in candlelight |
| no such picture, and a wine the server invites photos for   | an empty place for a bottle, which opens the photo sheet    |
| neither (the invitation was declined, or nothing to invite) | the question and its button, and nothing beside them        |

- The first two states are as good as the hero with a suggestion: the cellar's own bottle, or a clear next step.
  Nothing in them was changed. The head of the page (the day, the greeting, the figures with their way into
  Insights) and the lines under the hero are new for these cellars too.
- **The third state is the plain one**: a wide wine-dark card with words on the left and nothing on the right. It
  is the state of someone who said "Not now" to bottle photos and has no wine from the library of pictures: often
  a new user.
- Showing a wine there as tonight's suggestion would be an unproven recommendation: not done.

**Proposal, not built.** In the third state the hero could show the drawn bottle of the newest wine of the cellar:
the same drawing, by type, with the producer's mark and the year, that stands on that wine's card under "Recently
added" two sections lower. It is the cellar's own bottle, it needs no data Home does not have, and it promises
nothing about when to drink. It was not built because Sprint 002 decided on purpose that the hero shows finished
pictures only, and a test holds that ("nothing otherwise", `e2e/home-hero.spec.ts`): changing it is a product
decision of its own, small enough for one pull request.

### 10.5 Weight after the review

| What                                           | 2c as first built | 2c after the review | Change   |
| ---------------------------------------------- | ----------------- | ------------------- | -------- |
| Home, everything a first visit downloads       | 748,483 B         | 749,451 B           | +968 B   |
| Home's own script                              | 30,484 B          | 30,677 B            | +193 B   |
| Home's HTML as sent                            | 77,484 B          | 78,170 B            | +686 B   |
| Home's HTML unpacked                           | 330,315 B         | 333,787 B           | +3,472 B |
| Home, elements on the page (the seeded cellar) | 812               | 840                 | +28      |
| Shared script, every signed-in route           | 302,740 B         | 302,740 B           | 0        |
| The stylesheet, every route                    | 26,909 B          | 27,004 B            | +95 B    |

The HTML grew by the words of the two suggestions kept in reserve and by the new list in the page's data. Loading
was not measured again: nothing that is painted first changed. The raw result is `phase-2c/weight-review.json`.

### 10.6 Checks after the review

| Check                                                                                    | Result                                                                                                                                                                |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`                          | passes; 2,878 unit tests in the web app (13 skipped by design), 2,491 in the domain; 0 lint errors                                                                    |
| Architecture: inventory, impact, `vitest run src/server/system`                          | inventory regenerated without a change; 27 register tests pass; no edge, owner or risk changed; register 1.23.7                                                       |
| `e2e/home-pick.spec.ts`, phone and desktop                                               | 17 passed, 1 skipped by design (the notch is a phone's)                                                                                                               |
| `home.spec`, `home-hero.spec`, `drink.spec`, `tonight.spec`, the nudge and ratings specs | 53 passed, 6 skipped by design, 1 failed once (below)                                                                                                                 |
| Weight                                                                                   | §10.5                                                                                                                                                                 |
| Pull request checks and the whole end-to-end suite in CI                                 | green on `7c908d9`: the design suite 156 passed, 14 skipped by design; the whole suite 1,551 passed, 225 skipped by design, one of them on its second attempt (below) |

**One test failed once, and it is not a test of Home.** `drink.spec.ts`, "filter by what can be opened, and sort by
what to open first", on the desktop project: after the filter sheet was applied the cellar listed all five wines
where one was expected. It passed on the phone project in the same run, and 6 of 6 times when repeated alone on the
same build. This change does not touch the cellar page or its filter. The cause was not found, so it is not called
solved: it is watched in the full run in CI.

**The whole suite in CI.** Run 49096004092 on `7c908d9`, by hand, all 14 shards green. The cellar-filter test
above passed on both projects, and so did the two tests risk R29 names (the glass door of the 3D gallery, the new
wine on the scanner's review). One test needed a second attempt: `feedback.spec.ts`, "in Dutch, on a small phone",
on the desktop project. The cause is in the test, not in the app: it sets the profile to Dutch, opens the profile
page and taps "Give feedback" at once, while the page (still English on this browser) is about to reload itself in
Dutch (`features/account/locale-sync.tsx`). When the tap lands before the reload, the sheet it opened is gone and
the Dutch one is never found. Nothing in this pull request touches that page or that test; the test gets its wait
for the Dutch page in the pull request that follows (P3, which is about translations and runs the whole suite
again).

**Tests changed on purpose.** `home-pick.spec.ts`: tonight's first bottle is the wine at its best, "Something else"
goes round two suggestions and the wine past its window is not among them, the shelf is "Time to open" with its
line about wines past their best, the figures name Insights. `drink.spec.ts`: a cellar whose only wine with a
window is past it sees that wine under "Time to open" with its explanation, and the question hero above it. That
is what the test held before 2c, plus the hero. Four tests are new: long names, glass and shapes from 320 px;
nothing moves on "Something else"; the notch and the home indicator; and the unit tests of `tonightWines`.

**Not checked here.** A real phone. The cut-outs were emulated in the browser; how the bottle's overhang looks
under a real notch, and how "Something else" feels under a thumb, is still to be looked at on a device. Previews
share production's database, so that is not done by signing in on a preview.
