# Redesign 2.0 · performance register

The performance problems that existed before the redesign (`BASELINE.md` §6), each with the phase that solves it,
who is responsible and when it counts as solved. The register stays open for the whole sprint: a phase that touches
a screen closes its lines or says why not.

Two rules from the owner (2026-12-11): a problem is solved **in the phase that rebuilds the screen concerned**, and
no unrelated architecture change is made to solve one outside its phase.

"Owner" is who must deliver the line: the pull request of the phase named. Where a line needs a decision first, it
says so, and nothing is built until the project owner has decided. The acceptance criteria are **proposals** tied
to the budgets of `BASELINE.md` §7; the project owner confirms or changes them when the phase starts. Every number
is a lab number from `e2e/redesign-perf.spec.ts` on the same machine and profile as the baseline ("slow phone":
CPU 4× slower, 1.6 Mbps), compared run against run, never quoted as the app's speed (risk R17).

| #   | Problem (baseline)                                                                                           | Phase | Owner                                         | Counts as solved when (proposed)                                                                                                                                                                                   | State |
| --- | ------------------------------------------------------------------------------------------------------------ | ----- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| P1  | **Switching the cellar's view blocks the page**: 208 ms with 12 wines, 344 ms with 40, 832 ms with 160       | 3     | phase 3, the cellar pull request              | Grid to list and back takes at most 200 ms from tap to next paint with 160 wines on the slow CPU (the budget for a rebuilt interaction), without a new dependency (`content-visibility`, deferred work first)      | open  |
| P2  | **Typing in the cellar's search**: 104 ms a key with 40 wines, 208 ms with 160                               | 3     | phase 3, the cellar pull request              | No key takes more than 100 ms with 160 wines on the slow CPU, and search still answers on every key (no button, no perceptible wait)                                                                               | open  |
| P3  | **Every page carries the whole translation catalogue** of its language in its HTML (about 165 KB unpacked)   | 2b    | phase 2b, **after the project owner decides** | Home's HTML is at most 250 KB unpacked (326 KB at the preflight) with no missing text in either language in the full end-to-end run. Touches how messages reach the client: proposed first, built only if approved | open  |
| P4  | **313 KB of shared JavaScript** before a route adds its own                                                  | 2–7   | every phase                                   | Not above baseline + 10 KB at the end of the sprint (the budget). A phase that removes shared code says how much. 321.6 KB at the preflight (+1.1 KB)                                                              | watch |
| P5  | **A 97 KB PNG of the logo** on every page, and a 33 KB SVG icon                                              | 2b    | phase 2b, the app shell pull request          | The logo costs at most 15 KB over the wire and looks the same in both themes (picture compared). The artwork is re-encoded, not redrawn: the logos stay                                                            | open  |
| P6  | **The wine page shifts while it loads** (CLS 0.070 on the slow phone); Home 0.029 and Scan 0.024 move too    | 3     | phase 3, the wine page pull request           | CLS at most 0.05 on the slow phone for the wine page. Home (2c) and Scan (4) are not above their baseline when rebuilt                                                                                             | open  |
| P7  | **125 to 197 KB of JavaScript is fetched ahead** for links on screen                                         | 2b    | phase 2b, the app shell pull request          | Looked at when the navigation is rebuilt: what is fetched ahead is named per route, and anything cut does not slow the next tap (interaction budget). No change without a measurement of both                      | open  |
| P8  | **The camera is live 4.1 s after navigation** on the slow phone                                              | 4     | phase 4, the scanner pull request             | Not slower than baseline; the camera screen shows its frame and permission state at once, so the wait is not an empty screen. The scan pipeline itself is untouched                                                | open  |
| P9  | **The cellar draws every wine** (6,788 DOM nodes for 160 wines; 4 to 7 missed frames in 12,000 px of scroll) | 3     | phase 3, the cellar pull request              | No more missed frames than baseline while scrolling 160 wines (the budget), aiming for none; solved together with P1                                                                                               | open  |

The five the project owner named explicitly are P1, P2, P3, P5 and P6.

## New in the preflight

| #   | Problem                                                                                                                                                             | Phase | Owner         | Counts as solved when                                                                           | State                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------- |
| P10 | **The prototypes' classes rode along in every route's stylesheet**: 29.3 KB over the wire against a budget of 24.4 + 4 KB, 3.3 KB of it for screens nobody is shown | 1d    | preflight fix | The stylesheet every route loads holds no class that only a prototype uses, and stays in budget | solved: 26.0 KB (`MERGE-PREFLIGHT.md` §3) |

## What a phase does with this register

1. Before building: measure the lines of its screens again on the current `main` (the baseline is one machine on
   one day, risk R18).
2. In its pull request: the numbers before and after, the command, and the line's new state.
3. A line that cannot be met inside presentation code is not forced: it is written up as a separate proposal.
