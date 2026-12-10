# Redesign 2.0 · baseline

What CELLR looked like and how fast it was **before** Redesign 2.0 changed a token or a component. Every later
phase is compared with this: the same pictures taken again, the same measurements run again.

|                    |                                                                                   |
| ------------------ | --------------------------------------------------------------------------------- |
| Baseline commit    | `84d207b` on `main` (unchanged since the Phase 0 audit; reconciled on 2026-12-10) |
| Recorded on        | 2026-12-10                                                                        |
| Open pull requests | 15 at the time, none merged since the audit; none is part of this baseline        |
| Changed in the app | nothing. This phase part adds test files, pictures and documents only             |

## 1. Read this first: lab numbers, not field numbers

Everything below was measured in a **lab**: one machine, one browser, a production build against a local database
with made-up data. A slowed CPU and a shaped network stand in for a phone.

- These numbers answer one question: **did a change make the same build faster or slower on this machine?**
- They do **not** say what people's phones measure. There are no field metrics in this document: the project has no
  real-user monitoring this sprint may read, and production was not touched or observed.
- The lab is kinder than the field in places (a database on the same machine, no real radio, no cold server) and
  harsher in others (software rendering, no GPU). Compare a later run with this one; do not quote a number from
  here as "the app's LCP".

## 2. Environment

|                |                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| Machine        | Linux container, 4 virtual CPUs, 15 GB memory, no GPU (Chromium draws in software)                      |
| Node / pnpm    | Node 22.23.5, pnpm 10.28.0, dependencies installed from the lockfile (`pnpm install --frozen-lockfile`) |
| Build          | `pnpm build` (Next.js 16.4.6, Turbopack), served by `next start`                                        |
| Backend        | the repository's local stack (`scripts/local-stack/up.sh`): Postgres 16, PostgREST, stand-in Auth       |
| AI             | the local stack's stand-in model. No paid AI call was made                                              |
| Browser        | headless Chromium, Playwright 1.64.0's API with the container's Chromium build 1243 (CI downloads 1248) |
| Feature flags  | per server as in `playwright.config.ts`: default (all off), "milestone 1" and "interactive"             |
| Phone stand-in | 390 × 844 at 2×, touch; **slow phone** = CPU 4× slower, 1.6 Mbps down, 750 kbps up, 150 ms latency      |

No production data, production credentials or production services were used.

## 3. Test data

All of it is synthetic and lives in `apps/web/e2e/redesign-fixtures.ts`.

- **The household**: two places (a 6 × 8 wine fridge, a 5 × 10 rack) and twelve wines, 21 bottles: real-sounding
  names, long Dutch, German and Italian ones among them, made-up prices, drinking windows and scores. Five carry a
  drawn test label (plain paper and ink, no real label). Two bottles are opened and rated; one wine is on the
  wishlist. Pictures and all measurements except the large cellars use it.
- **The empty account**: a second person with a household and nothing in it, for the empty states.
- **Large cellars**: 500 and 2,000 bottles brought in through the importer, as `e2e/perf.spec.ts` does. The cellar
  groups bottles by wine, so these are **40 and 160 cards**, not 500 and 2,000.

## 4. Pictures

`apps/web/e2e/redesign-baseline.spec.ts` (a photographer, not a test) took **425 pictures**:

- 22 screens of the filled household, 6 empty states and the sign-in page, in English and Dutch, in Maison and
  Noir, on a phone (390 × 844) and a desktop (1280 × 800): full page.
- The six core screens (Home, Cellar, Wine page, Sommelier, Insights, Scan) also on a small phone (360 × 640), a
  large phone (430 × 932) and a tablet (820 × 1180), and once more as **the fold**: what a person sees on arrival,
  before scrolling.
- One picture of the first-run screen.

In the repository: the fold of the six core screens, Dutch, both themes, phone and desktop (24 pictures,
`baseline/screens/`). The full set is 46 MB and is not committed; take it again with:

```bash
cd apps/web
REDESIGN_BASELINE=1 SHOTS_DIR=/some/dir pnpm exec playwright test redesign-baseline --project=desktop --trace off
```

`SCREENS=home,cellar-grid LOCALES=nl THEMES=dark SIZES=phone` narrow it down. It takes about 15 minutes in full.

**Not photographed** (they need more set-up than one household gives; add them when their phase starts): another
person's cellar (`/friends/[userId]`), a catalogue record (`/catalog/[recordId]`), the Rack Builder, the cellar's
List, Racks and 3D views, the scanner's reading and review stages, the admin pages. `/tonight?ask=…` shows the
fallback answer, because the stand-in model is not given an answer to return.

## 5. Measurements

`apps/web/e2e/redesign-perf.spec.ts` (a stopwatch, not a test: it asserts nothing about speed). Raw results:
`baseline/perf/*.json`, every run included.

```bash
cd apps/web
REDESIGN_PERF=1 PERF_OUT=/some/dir pnpm exec playwright test redesign-perf --project=desktop --workers=1 --trace off
```

`PARTS=weight,vitals,interactions,cellars,scanner` picks parts; `PERF_RUNS` sets the repeats (default 5; the large
cellars 3). About 12 minutes in full. Run it alone: anything else on the machine shows up in the numbers.

### 5.1 What a first visit downloads (KB over the wire, gzip, headers included)

Measured in the browser with the DevTools protocol, a fresh browser profile per route, the service worker kept
out. Next's Turbopack build prints no size table, so this is the measurement, not a build log. "Named in HTML" are
the scripts the page's own HTML asks for; "fetched later" is what arrives after that without anyone tapping: parts
loaded on demand and the pages Next fetches ahead because their links are on screen. File counts in brackets.

| Route          | HTML | JS named in HTML | of which the route's own | JS fetched later | CSS | Fonts | Images | Data | Total | DOM nodes |
| -------------- | ---: | ---------------: | -----------------------: | ---------------: | --: | ----: | -----: | ---: | ----: | --------: |
| home           |   76 |         343 (19) |                   30 (3) |         176 (15) |  24 |    50 |    152 |   46 |   867 |       749 |
| cellar         |   67 |         375 (22) |                   62 (6) |         161 (14) |  24 |    50 |    173 |   56 |   906 |       811 |
| wine-detail    |   67 |         401 (23) |                   88 (7) |         186 (16) |  24 |    72 |    152 |   51 |   953 |       766 |
| sommelier      |   61 |         370 (22) |                   57 (6) |         167 (14) |  24 |    50 |    130 |   45 |   846 |       226 |
| insights       |   76 |         326 (18) |                   13 (2) |         197 (17) |  24 |    50 |    130 |   50 |   853 |       952 |
| scan           |   62 |         418 (24) |                  105 (8) |         125 (13) |  24 |    50 |     33 |   40 |   752 |       277 |
| tonight        |   60 |         370 (22) |                   57 (6) |         169 (15) |  24 |    50 |    130 |   46 |   849 |       202 |
| wishlist       |   61 |         352 (21) |                   39 (5) |         197 (17) |  24 |    50 |    130 |   51 |   865 |       221 |
| ratings        |   63 |         351 (20) |                   38 (4) |         197 (17) |  24 |    50 |    130 |   55 |   870 |       501 |
| taste-profile  |   60 |         353 (20) |                   40 (4) |         197 (17) |  24 |    50 |    130 |   43 |   857 |       262 |
| friends        |   60 |         356 (21) |                   43 (5) |         197 (17) |  24 |    50 |    130 |   42 |   859 |       251 |
| profile        |   62 |         354 (21) |                   41 (5) |         183 (15) |  24 |    50 |    130 |   53 |   856 |       450 |
| cellar-add     |   59 |         382 (23) |                   69 (7) |         174 (15) |  24 |    50 |    130 |   48 |   868 |       437 |
| cellar-history |   60 |         348 (20) |                   35 (4) |         197 (17) |  24 |    50 |    130 |   48 |   858 |       237 |
| sign-in        |   54 |         331 (18) |                   25 (3) |            0 (0) |  24 |    50 |    130 |    0 |   590 |       136 |
| design         |   58 |         332 (18) |                   26 (3) |            0 (0) |  24 |    72 |    130 |    0 |   616 |       644 |

- **Shared JavaScript** (named by every signed-in page): **16 files, 313 KB** over the wire, 973 KB unpacked.
- **On disk** (`.next/static`, whoever asks for it): 95 JS files, 3,903 KB, 1,216 KB gzip; one CSS file, 135 KB,
  23 KB gzip. The largest JS file is 929 KB (246 KB gzip): the 3D scene, loaded only when a 3D view opens.
- **Translations**: Home's HTML contains a sentence from every one of the 60 namespaces that could be tested (of 69).
  Every page carries the whole catalogue of its language (`en.json` is 162 KB, `nl.json` 169 KB) inside its HTML.

One pass per route: byte counts do not vary between runs beyond a few bytes of headers.

### 5.2 Loading the six core screens (ms since navigation start, median of 5; CLS has no unit)

A fresh browser profile for every run, signed in, the household of section 3.

**Slow phone** (CPU 4×, 1.6 Mbps / 750 kbps / 150 ms):

| Screen      | TTFB |  FCP | LCP (min to max)    |   CLS | TBT (min to max) | Longest task | Load |
| ----------- | ---: | ---: | ------------------- | ----: | ---------------- | -----------: | ---: |
| home        |  151 | 1464 | 1464 (1448 to 1512) | 0.029 | 157 (138 to 186) |          122 | 3402 |
| cellar      |  152 | 1308 | 2060 (1988 to 2072) | 0.000 | 193 (165 to 276) |          128 | 3702 |
| wine-detail |  151 | 1452 | 1452 (1392 to 1468) | 0.070 | 168 (154 to 207) |          114 | 3892 |
| sommelier   |  151 | 1392 | 1392 (1388 to 1412) | 0.000 | 171 (140 to 191) |          128 | 3382 |
| insights    |  152 | 1464 | 1472 (1456 to 1756) | 0.001 | 183 (109 to 206) |          120 | 3200 |
| scan        |  151 | 1420 | 1420 (1388 to 1492) | 0.024 | 191 (126 to 244) |          126 | 3714 |

**Unshaped** (this machine's own speed):

| Screen      | TTFB | FCP | LCP (min to max) |   CLS | TBT | Longest task | Load |
| ----------- | ---: | --: | ---------------- | ----: | --: | -----------: | ---: |
| home        |   20 | 424 | 424 (420 to 480) | 0.000 |   0 |            0 |  241 |
| cellar      |   26 | 452 | 480 (452 to 512) | 0.000 |   0 |            0 |  248 |
| wine-detail |   17 | 416 | 416 (408 to 484) | 0.000 |   0 |            0 |  213 |
| sommelier   |   20 | 396 | 396 (388 to 408) | 0.000 |   0 |            0 |  217 |
| insights    |   17 | 404 | 408 (404 to 424) | 0.000 |   0 |            0 |  213 |
| scan        |   17 | 144 | 444 (404 to 460) | 0.000 |   0 |            0 |  176 |

How to read it:

- TTFB is the shaped latency plus a database on the same machine. A real server is further away.
- The network shaping is DevTools' (per request), not a packet-level simulation as Lighthouse's is; numbers are not
  comparable with a Lighthouse report.
- LCP's element is text on five of the six screens (a heading or a paragraph), so LCP mostly follows first paint.
  On the cellar it is a line of a wine card, which waits for the list.
- CLS is the sum of every shift during the load without input. Unshaped it is 0 everywhere; on the slow phone
  things arrive one after another and three screens move (see section 6).
- TBT is what every long task after first paint took beyond 50 ms.

### 5.3 Everyday taps (ms, CPU 4× slower, median of 5)

"Input to next paint" is the browser's own Event Timing for the slowest event of the action: from the tap until
the next frame is drawn. It is reported in 8 ms steps. The last column includes the test's own round trips: an
upper bound.

| Action                        | Input to next paint (min to max) | Blocking time | Until the result was on screen |
| ----------------------------- | -------------------------------: | ------------: | -----------------------------: |
| cellar: grid to list          |                 208 (160 to 240) |           133 |                            294 |
| cellar: list to grid          |                 128 (104 to 184) |            54 |                            174 |
| cellar: open the filter sheet |                 120 (104 to 144) |            44 |                            182 |
| filter: choose a chip         |                    32 (32 to 40) |             0 |                             69 |
| filter: show the result       |                    48 (48 to 80) |             0 |                             87 |
| cellar: card to wine page     |                    24 (24 to 64) |            15 |                            399 |
| nav: wine page to Cellar      |                    16 (16 to 24) |             0 |                            305 |
| nav: Cellar to Home           |                    32 (32 to 48) |            34 |                            185 |
| nav: Home to Sommelier        |                    32 (24 to 64) |            15 |                            455 |
| sommelier: send a question    |                    48 (40 to 64) |             0 |                             90 |

The Sommelier's answer itself is not timed: it comes from the stand-in model.

### 5.4 Large cellars (CPU 4× slower, median of 3, min to max in brackets)

Scrolling is a wheel gesture at a steady 2,400 px a second over at most 12,000 px, with the time between animation
frames recorded; at 60 frames a second a gap over 33.4 ms means a frame was not drawn. (A synthetic touch swipe
does not move the page in this emulated phone, so a wheel gesture is used. It runs on the compositor like a finger's
scroll, but it is not a finger.)

|                                                         |      500 bottles |       2,000 bottles |
| ------------------------------------------------------- | ---------------: | ------------------: |
| Wines drawn (cards in the grid, rows in the list)       |               40 |                 160 |
| DOM nodes                                               |            1,959 |               6,788 |
| HTML, gzip / unpacked (KB)                              |         71 / 401 |            92 / 902 |
| JS heap after load (MB)                                 |             14.2 |                19.6 |
| First card in the DOM (ms)                              | 368 (356 to 393) |    379 (336 to 431) |
| FCP (ms)                                                | 688 (608 to 688) |   828 (556 to 1064) |
| LCP (ms)                                                | 688 (608 to 688) | 1320 (1064 to 1476) |
| TBT (ms)                                                |  164 (41 to 200) |    234 (136 to 450) |
| Longest task during load (ms)                           | 190 (184 to 201) |    190 (165 to 408) |
| Scroll grid: frames missed                              |       0 (0 to 0) |          1 (1 to 2) |
| Scroll grid: longest gap between frames (ms)            |    33 (33 to 33) |       50 (33 to 67) |
| Scroll list: frames missed                              |       0 (0 to 1) |          7 (4 to 7) |
| Scroll list: longest gap between frames (ms)            |    33 (17 to 33) |      67 (50 to 100) |
| Grid to list: input to next paint (ms)                  | 344 (328 to 352) |    832 (728 to 848) |
| Typing in search: slowest key, input to next paint (ms) |  104 (96 to 112) |    208 (184 to 232) |

### 5.5 Scanner (ms since navigation start, median of 5, min to max in brackets)

|                        |          Slow phone |         Unshaped |
| ---------------------- | ------------------: | ---------------: |
| Shutter is in the page | 1046 (1030 to 1071) | 146 (105 to 188) |
| Camera picture is live | 4083 (3961 to 4131) | 489 (463 to 536) |

The camera is Chromium's test pattern with permission already granted, so a real camera's own start-up time and
the permission prompt are not in here.

### 5.6 Not measured here

- **3D views**: they have stopwatches of their own (`e2e/perf-*3d*.spec.ts`, `PERF_3D=1` and the like) with
  budgets written in those files. Redesign 2.0 does not touch the 3D scene in Phase 1, and its chrome waits for
  the open Smart Cellar and Shared Racks pull requests. Run those specs before and after the phase that does.
- **Real devices and real networks**: see section 1.
- **Memory over a long session, battery, thermal throttling**: not measurable here.

## 6. Performance problems that exist today

Found while measuring. They are **not** caused by the redesign and are **not** fixed by Phase 1; each is a
candidate for the phase that rebuilds the screen concerned, or for a sprint of its own.

| #   | What                                                                                                                                                                                               | Evidence                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| P1  | **Switching the cellar from grid to list blocks the page**: 208 ms with 12 wines, 344 ms with 40, 832 ms with 160 on the slow CPU. The whole list is drawn again at once, without virtualisation.  | 5.3, 5.4                 |
| P2  | **Typing in the cellar's search** takes 104 ms a key with 40 wines and 208 ms with 160: every key filters and redraws every card.                                                                  | 5.4                      |
| P3  | **Every page ships every translation** of its language inside its HTML (about 165 KB unpacked), also for screens that use a few dozen strings. HTML is 54 to 76 KB gzip, 300 KB and more unpacked. | 5.1                      |
| P4  | **313 KB of shared JavaScript** (973 KB unpacked) before a route adds its own. 180 of 236 component files are client components.                                                                   | 5.1, Phase 0 audit       |
| P5  | **A 97 KB PNG of the logo** (`/brand/logo-lockup.png`) is downloaded on every page, and a 33 KB SVG icon. Together more than the route's own JavaScript on most pages.                             | `weight.json`, `largest` |
| P6  | **The wine page shifts while it loads** on the slow phone (CLS 0.070, above the 0.05 this sprint allows itself); Home 0.029 and Scan 0.024 move too.                                               | 5.2                      |
| P7  | **125 to 197 KB of JavaScript is fetched ahead** on every page for links that are on screen (the tab bar's four other pages). Good for the next tap, costly on a metered connection.               | 5.1                      |
| P8  | **The camera is live 4.1 s after navigation** on the slow phone, 3 s after the shutter is drawn.                                                                                                   | 5.5                      |
| P9  | **The cellar draws every wine** (6,788 DOM nodes and 902 KB of HTML for 160 wines); scrolling the list misses 4 to 7 frames in 12,000 px.                                                          | 5.4                      |

## 7. Budgets for the redesign

From the Phase 0 plan, now with the baseline numbers they refer to. A phase that breaks one says so in its pull
request and either fixes it or asks for the budget to be changed.

| Budget                             | Baseline                             | Allowed                                                          |
| ---------------------------------- | ------------------------------------ | ---------------------------------------------------------------- |
| New runtime dependencies           | 0                                    | 0                                                                |
| Shared JavaScript, over the wire   | 313 KB                               | at most +10 KB over the whole sprint                             |
| A route's JS named in its HTML     | per route, table 5.1                 | at most +5% per route                                            |
| CSS, over the wire                 | 24 KB                                | at most +4 KB over the whole sprint                              |
| LCP, slow phone                    | per screen, table 5.2 (1.4 to 2.1 s) | not above baseline + 10% (run-to-run spread), never above 2.5 s  |
| CLS, slow phone                    | per screen, table 5.2                | not above baseline; a rebuilt screen at most 0.05                |
| Input to next paint, everyday taps | table 5.3                            | not above baseline + 16 ms; a rebuilt interaction at most 200 ms |
| Scrolling 160 wines                | table 5.4                            | no more missed frames than baseline                              |
| 3D scene and scanner pipeline      | their own specs                      | unchanged                                                        |

The +10% and +16 ms are the spread seen between runs of the same build on this machine (the min-to-max columns),
not room to get slower.

## 8. Counts, verified on the baseline commit

| What                                            |                                Count | How it was counted                                             |
| ----------------------------------------------- | -----------------------------------: | -------------------------------------------------------------- |
| Pages (`page.tsx`)                              | 44: 22 app, 18 admin, 2 dev, 2 other | `find apps/web/src/app -name page.tsx`                         |
| API route handlers under `/api`                 |                                   99 | `find apps/web/src/app/api -name route.ts`                     |
| Route handlers outside `/api` (admin, manifest) |                                    7 | `find apps/web/src/app -name route.ts`, minus the above        |
| Shared UI files in `src/ui` (without tests)     |                                   29 | 25 in `src/ui`, 4 in `src/ui/app-shell`; 23 of them components |
| End-to-end spec files                           |                                  137 | `ls apps/web/e2e/*.spec.ts`, without the two this phase adds   |
| End-to-end tests                                |        861, run on phone and desktop | `node apps/web/scripts/e2e-suites-check.mjs`: 1,722 runs       |
| Unit test files                                 |              262: 167 web, 95 domain | `find … -name '*.test.ts*'`                                    |
| Uses of `toHaveScreenshot` before this phase    |                                    0 | `grep -r toHaveScreenshot apps/web`                            |

Corrections to the Phase 0 report: it said "796 tests"; that was a count of `test(` in the spec files, which misses
tests made in loops. The suite lists 861. The comment in `ci.yml` ("about 1,270 tests on two projects") is older
than the suite: it is 1,722.
