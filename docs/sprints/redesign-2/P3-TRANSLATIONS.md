# Redesign 2.0 · P3: only the translations a page needs go to the browser

Line P3 of the performance register (`PERFORMANCE-REGISTER.md`), approved by the owner on 2026-12-13 as a
performance pull request of its own after phase 2c (`DECISIONS.md` §5). It stands on the branch of phase 2c and is
**not to be merged or deployed without the owner's separate approval**.

## 1. The problem

A page is rendered on the server with the whole catalogue at hand. A client component translates in the browser,
so its sentences have to travel with the page. The root layout handed the browser the whole catalogue: 69
namespaces, about 150 KB of JSON in the larger language, in the HTML of every route, most of it for screens the
visitor was not on. After phase 2c Home's HTML was 334 KB unpacked.

## 2. The approach

Nothing about the internationalisation changes except which messages are handed to the client provider. No
dependency, no request at run time, no change to how a server component translates (it keeps the whole catalogue),
no change to a message, a key or a locale.

The messages travel in three layers. Each adds to the one above it.

| Layer           | Where it stands                    | What it holds                                                                             | When it travels                                               |
| --------------- | ---------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 1. The frame    | `app/layout.tsx` (`FrameMessages`) | What stands around every page: navigation, loading states, error and not-found, offline   | In every document; about 1.5 KB                               |
| 2. Shared       | `app/(app)/layout.tsx`             | What Home and the page of a wine use: the wine card, the sheets, the sentences for errors | Once, in the first document of a signed-in visit; about 60 KB |
| 3. A page's own | the `page.tsx`, `<ClientMessages>` | What that page's client components use beyond layers 1 and 2                              | With that page, every time it is fetched; 0 to 22 KB          |

- `src/i18n/client-messages.ts` holds the two lists, the budget of the shared layer and `pickMessages`.
- `src/i18n/client-messages-provider.tsx` holds the two server components that stand in layouts and pages.
- `src/i18n/add-messages.tsx` is the one new client component. A provider of next-intl inside another **replaces**
  its messages; this one merges what it is given with what the provider above it holds, so a page sends only what
  is its own. Locale, time zone and formats are inherited.
- An entry of a list is a namespace (`"scan"`) or one path inside one (`"ratings.title"`). The rule: name the
  namespace, unless that would send more than 2 KB the page never reads; then name the paths.

### Why a shared layer, and not only a list per page

The simplest variant, one list per page on top of the frame, was built and measured first, and rejected:

| Measure (same container, same seeded cellar)    | Before  | List per page only | Three layers |
| ----------------------------------------------- | ------- | ------------------ | ------------ |
| Home, HTML unpacked                             | 333,787 | 207,843            | 243,243      |
| Home, HTML as sent                              | 78,170  | 41,487             | 51,778       |
| Home, everything a first visit downloads        | 749,451 | 767,789 (+18,338)  | 745,749      |
| The page of a wine, everything on a first visit | 825,164 | 860,034 (+34,870)  | 821,422      |
| Translations sent on every navigation to a wine | 0       | about 55 KB raw    | 0            |

Two facts of the app decide this. The five tab links fetch their pages ahead **in full** (`PHASE-2B.md` §2), so
whatever a tab's page hands over itself is downloaded on every first visit anyway, and a namespace two tabs share
was downloaded twice. And a page's own list travels with every navigation to that page: the page of a wine, the
most visited page of the app, weighs 13 KB unpacked per navigation, and its list alone was four times that. What
Home and a wine use therefore stands in the layout, which is sent once and stays while the visitor moves about.

### What was not done

Serving the catalogue as cacheable files of its own would make a second visit cost nothing. It needs new requests,
an order of loading and an answer for the offline page: a rebuild of how messages reach the client, which the owner
ruled out. It is named here as a possible later step, not proposed.

## 3. The results per route

`e2e/redesign-perf.spec.ts`, `PARTS=weight,moves,vitals`: the final build of this branch, then the build of the
commit before it (`7c908d9`, phase 2c) as the control, in the same container within the hour. English, the spec's
phone profile, a first visit without a cache. Bytes; "as sent" is what crossed the wire, compressed, with the
response headers. Raw results: `p3/`.

| Route                    | HTML unpacked, before |   after | change | HTML as sent, before |  after | Fetched by the app itself, before |  after | Everything a first visit downloads, change |
| ------------------------ | --------------------: | ------: | -----: | -------------------: | -----: | --------------------------------: | -----: | -----------------------------------------: |
| `/`                      |               333,787 | 243,243 |   −27% |               78,148 | 51,778 |                            44,681 | 66,312 |                                     −3,650 |
| `/cellar`                |               290,961 | 214,955 |   −26% |               69,511 | 47,588 |                            59,776 | 78,317 |                                     −2,293 |
| `/cellar/[id]`           |               265,530 | 174,951 |   −34% |               69,047 | 42,658 |                            52,469 | 74,014 |                                     −3,755 |
| `/sommelier`             |               217,721 | 147,114 |   −32% |               62,401 | 42,177 |                            48,169 | 63,619 |                                     −3,685 |
| `/insights`              |               375,878 | 285,292 |   −24% |               78,358 | 51,890 |                            50,564 | 72,126 |                                     −3,817 |
| `/scan`                  |               223,550 | 155,607 |   −30% |               63,489 | 44,295 |                            41,779 | 56,114 |                                     −3,770 |
| `/tonight`               |               215,012 | 144,992 |   −33% |               61,924 | 41,861 |                            48,398 | 69,944 |                                     +2,572 |
| `/wishlist`              |               214,843 | 126,002 |   −41% |               62,427 | 36,698 |                            53,803 | 75,379 |                                     −3,064 |
| `/ratings`               |               242,477 | 154,591 |   −36% |               64,656 | 39,209 |                            56,897 | 78,484 |                                     −2,771 |
| `/taste-profile`         |               218,657 | 132,171 |   −40% |               62,604 | 37,379 |                            44,778 | 66,300 |                                     −2,614 |
| `/friends`               |               217,068 | 126,389 |   −42% |               62,267 | 35,721 |                            43,958 | 65,482 |                                     −3,933 |
| `/profile`               |               238,078 | 157,407 |   −34% |               63,908 | 40,535 |                            56,537 | 74,469 |                                     −4,352 |
| `/cellar/add`            |               212,226 | 126,479 |   −40% |               60,723 | 35,658 |                            47,871 | 72,454 |                                       +607 |
| `/cellar/history`        |               222,664 | 132,835 |   −40% |               62,769 | 36,506 |                            55,173 | 76,764 |                                     −3,583 |
| `/sign-in`               |               195,592 |  52,368 |   −73% |               55,502 | 12,183 |                                 0 |      0 |                                    −42,230 |
| `/design` (preview only) |               333,814 | 180,425 |   −46% |               71,549 | 25,770 |                             3,821 |  3,844 |                                    −44,667 |

**Home's HTML is 243,243 bytes unpacked in English and 246,605 in Dutch** (the same cellar, the same build; Dutch
sentences are longer): under the owner's limit of 250 KB in both, by 6.8 and 3.4 KB. Of the 60 namespaces the spec
can recognise in a page, Home's HTML held all 60; it holds 32.

Read the last column with the rest. The document is 19 to 27 KB lighter over the wire on every signed-in route,
and the whole first visit only 2 to 4 KB (two routes are a little heavier). The difference is in the column
"fetched by the app itself": the four other tabs are fetched ahead after the page is shown, and their own
translations now travel there instead of in the document. P3 does not make a session download much less. It makes
the first screen arrive sooner, because the translations of other screens no longer stand before the first paint.
Only pages outside the app (`/sign-in`) are lighter in total as well, by 42 KB.

Shared script, on every signed-in route: 302,740 to 303,829 B (+1,089 B), the component that merges the layers.
Line P4 stays 16.7 KB under its baseline.

## 4. Going from page to page

New in the spec for this line (`PARTS=moves`): one walk through the app after a first visit to Home, moving as a
tap on a link does, and what the app fetched at each step (the page moved to, and pages fetched ahead from there).

| Step                       | Requests, before | after | Bytes as sent, before |  after |  change | Bytes unpacked, change |
| -------------------------- | ---------------: | ----: | --------------------: | -----: | ------: | ---------------------: |
| first page: home           |               20 |    22 |                44,685 | 70,352 | +25,667 |                +67,780 |
| home to a wine             |                8 |     8 |                 9,837 |  9,860 |     +23 |                    +84 |
| wine to cellar (tab)       |                6 |     6 |                16,615 | 16,739 |    +124 |                   +370 |
| cellar to another wine     |                6 |     6 |                 7,645 |  7,201 |    −444 |                 −1,397 |
| wine to scan (tab)         |                1 |     1 |                   598 |    598 |       0 |                      0 |
| scan to sommelier (tab)    |                4 |     4 |                 8,694 |  8,747 |     +53 |                   +149 |
| sommelier to profile (tab) |                6 |     6 |                 6,715 |  6,741 |     +26 |                    +79 |
| profile to wishlist        |                4 |     4 |                10,245 | 11,065 |    +820 |                 +1,839 |
| wishlist to tonight        |                1 |     1 |                 2,992 |  9,312 |  +6,320 |                +19,018 |
| tonight to home (tab)      |                0 |     0 |                     0 |      0 |       0 |                      0 |

- **To a wine and between the tabs nothing changed.** That is what the shared layer is for.
- **The first row is the other side of the lighter document**: what left the document travels with the tabs
  fetched ahead, after the first paint.
- **One navigation is measurably heavier: to `/tonight`, by 6.3 KB as sent.** That page holds the whole Sommelier
  conversation and so takes the `sommelier` namespace with it (19 KB unpacked). On the spec's slow connection that
  is about 30 ms. Opened afresh, the same page is 20 KB lighter as sent.
- `/wishlist` is 0.8 KB heavier per navigation. The other pages with a list of their own were not walked one by
  one. By the size of their lists the cost per navigation is an estimated 0.5 to 2 KB as sent for `/ratings`,
  `/taste-profile`, `/profile/import` and `/cellar/add`, and about 4 KB for the rack builder.

## 5. Loading

The spec's slow phone (CPU 4× slower, 1.6 Mbps), five runs a screen, medians in milliseconds. Lab numbers of one
machine: they say whether the same build became faster here, not how fast the app is (risk R17).

| Screen      | First paint, before | after | Largest paint, before | after | Blocking time, before | after | Load event, before | after | Layout shift, before | after |
| ----------- | ------------------: | ----: | --------------------: | ----: | --------------------: | ----: | -----------------: | ----: | -------------------: | ----: |
| home        |               1,668 | 1,552 |                 1,688 | 1,564 |                   296 |   292 |              2,917 | 2,784 |                0.007 | 0.007 |
| cellar      |               1,632 | 1,516 |                 2,128 | 2,076 |                   309 |   344 |              3,325 | 3,025 |                0.000 | 0.000 |
| wine-detail |               1,560 | 1,424 |                 1,560 | 1,424 |                   339 |   323 |              3,490 | 3,334 |                0.070 | 0.070 |
| sommelier   |               1,452 | 1,376 |                 1,452 | 1,376 |                   255 |   233 |              2,957 | 2,735 |                0.000 | 0.000 |
| insights    |               1,544 | 1,512 |                 1,544 | 1,536 |                   261 |   258 |              2,702 | 2,576 |                0.001 | 0.001 |
| scan        |               1,512 | 1,420 |                 1,512 | 1,420 |                   479 |   396 |              3,287 | 2,985 |                0.024 | 0.024 |

First paint is 32 to 136 ms earlier on all six screens and the load event 126 to 302 ms earlier. A second build of
the same change, measured before the last small refactoring, gave the same picture (Home 1,512 ms). Blocking time
moves both ways inside its spread (`PHASE-2C.md` on its noise) and layout shift is unchanged. On the unshaped
profile the differences are 8 to 48 ms, inside the spread.

## 6. No translation may go missing

The one risk of this change is a client component that asks for a sentence the page did not bring. It then shows
the key. Three things hold that.

1. **`src/i18n/client-messages.test.ts` reads the code.** It follows the imports of every page to its client
   components, reads their `useTranslations` calls, and fails when a layer above does not hand over what one of
   them uses. It also fails when a list names what nothing uses, when an entry is handed over twice, when a whole
   namespace is sent for a few of its sentences, when the shared layer outgrows its budget (64,000 B, in both
   languages), when a provider is used anywhere but in the two files of the layers, and when a translation call
   is written so that the test cannot read it. It guesses nothing. 57 tests over all 46 pages.
2. **The whole end-to-end suite is the net.** `signIn` in `e2e/helpers.ts` now watches the page: next-intl
   reports `MISSING_MESSAGE` on the console, and the test in which that happens fails. Every existing test of a
   sheet, a dialog, an error message or a form therefore checks this as it goes.
3. **`e2e/client-messages.spec.ts` walks every page** of the app in English and in Dutch, opened afresh and moved
   to from the page before it, and the sign-in page in both languages.

**The net was seen to work.** In a trial build one list was broken on purpose (`/wishlist` without its own
namespace). The unit test failed and named the eight entries missing; the walk failed with "a translation is
missing on /wishlist: MISSING_MESSAGE: wishlist.add (en)". The change was then taken back.

What the unit test cannot read it refuses, so three ways of writing a call are fixed by it: a translator declared
with a literal namespace, the root translator used with literal keys, and the root translator handed to
`errorMessage`, `checkMessage` or `checkWineFields`. A fourth way has to be taught to the test first.

## 7. The owner's criteria, one by one

| Criterion                                                           | Result                                                                                                                                      |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Home at most 250 KB of HTML unpacked, comparable data, same machine | 243,243 B in English (was 333,787 B), 246,605 B in Dutch                                                                                    |
| The compressed transfer measured too                                | Home's document 78,148 to 51,778 B; per route in §3                                                                                         |
| Results per route, before and after                                 | §3, raw in `p3/`                                                                                                                            |
| Only the needed translations to client components                   | Three layers; held by the unit test. Not to the last sentence: a namespace is sent whole unless that wastes over 2 KB                       |
| Server-side translations kept                                       | Untouched                                                                                                                                   |
| Dutch and English fully supported, nothing missing                  | The same lists serve both; the unit test, the walk in both languages, the whole suite as a net (§6)                                         |
| Dynamic components, sheets, dialogs, error messages and navigation  | Translations reach a sheet or dialog through React's tree, not the page's markup, so a layer above covers them; the whole suite checks them |
| No needless new requests at run time                                | None; the walk makes the same number of requests at every step                                                                              |
| No new dependencies                                                 | None                                                                                                                                        |
| Navigation, loading and interactions not worse                      | Loading better (§5). Navigation equal to a wine and between tabs; `/tonight` 6.3 KB heavier, some pages 0.5 to 4 KB (§4): the owner's call  |
| The whole end-to-end suite                                          | §8                                                                                                                                          |
| Architecture register and documentation                             | Register 1.23.8, this file, the performance register                                                                                        |
| The simplest safe solution, no rebuild                              | 5 small files in `src/i18n`, one line in two layouts, a list in 18 pages                                                                    |

## 8. Checks

| Check                                                                               | Result                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`                     | passes; 2,935 unit tests in the web app (13 skipped by design), 2,491 in the domain; 0 lint errors                                                                                                                      |
| Architecture: inventory, impact, `vitest run src/server/system`                     | inventory regenerated; 27 register tests pass; register 1.23.8. Pages and two layouts now import `i18n/`, which every screen may import without an edge; no table, route, job, environment variable, host or dependency |
| `src/i18n/client-messages.test.ts`                                                  | 57 passed                                                                                                                                                                                                               |
| `e2e/client-messages.spec.ts` on the final build                                    | passed: every page, English and Dutch, opened and moved to                                                                                                                                                              |
| A trial build with one list broken on purpose                                       | the unit test and the walk both failed, as they should (§6)                                                                                                                                                             |
| `language`, `feedback`, `shell`, `tonight` and the walk, phone and desktop, locally | 37 passed, 3 skipped by design                                                                                                                                                                                          |
| Weight, moves and loading against the control build                                 | §3 to §5                                                                                                                                                                                                                |
| The whole end-to-end suite in CI, by hand                                           | green on `e2eaa5f` (run 49102658318): 1,553 passed, 229 skipped by design, one of them on its second attempt (below); the design suite 156 passed, 14 skipped by design                                                 |

**The whole suite in CI.** Two tests more passed than in the run of phase 2c (1,551): the two of the new walk,
`client-messages.spec.ts`, which run on the desktop project. No test in any of the fourteen shards met a missing
translation: every test that signs in now fails on one (§6), and none did. `feedback.spec.ts`, "in Dutch, on a small
phone", passed at once on both projects with the wait described below. One test needed its second attempt: the 3D
test `storage-gallery.spec.ts`, "a glass door does not get in the way of choosing a bottle", on the phone project. It
ran into its limit of 30 s and passed in 24 s on the second attempt. That is the unsteady test recorded as R29 in the
risk register, with the same cause as before (software WebGL in CI); this pull request does not touch the 3D pages or
that test, and it is repaired in phase 3.

**One existing test was corrected, not weakened.** `feedback.spec.ts`, "in Dutch, on a small phone", set the
profile to Dutch, opened the profile page and tapped at once, while the page (English on that browser) was about
to reload itself in Dutch (`features/account/locale-sync.tsx`). When the tap came first, the sheet it opened was
gone after the reload. That happened once in the full run of phase 2c (`PHASE-2C.md` §10.6). The test now waits
for the Dutch page before it taps; what it asserts is unchanged.

**Not measured.** Real phones and real networks: every number here is a lab number of one container. The pages
with a list of their own other than `/wishlist` and `/tonight` were not walked one by one for their cost per
navigation (§4 gives estimates and says so).

## 9. Open, and for later

- **`/tonight`** could be brought back to what it was by putting the `sommelier` namespace in the shared layer:
  19 KB more in every first document, which takes Home to about 262 KB, over the limit. Not done.
- **The margin under 250 KB is small: 6.8 KB in English, 3.4 KB in Dutch.** The budget in the unit test (64,000 B
  for layers 1 and 2 together; they weigh 58,910 B in English and 61,945 B in Dutch) is what keeps it: a new
  namespace on Home or on the page of a wine fails the test before it costs every first paint. Home's own markup
  and data are not under that budget: a Home that shows more grows past it on its own. More room is to be had by
  moving `purchaseCheck` (8.6 KB, used by the sources of a wine) from the shared layer to the page of a wine, at
  the price of about 2.5 KB as sent on every navigation to a wine. Not done: that navigation was kept as it was.
- **Narrower still** is possible only by changing how feature components call the translator: the page of a wine
  takes the whole of `purchaseCheck`, `friends`, `insights` and `errors` because they are read with keys built at
  run time. That is a change to those components, not to this line.
- **Home's own HTML** (about 180 KB without translations) is the page's markup and data, not a subject of P3.
