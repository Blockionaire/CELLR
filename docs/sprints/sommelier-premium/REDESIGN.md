# CELLR Sommelier, redrawn (pull request D)

Redesign 2.0 phase 4b, behind the same switch as the history (`sommelier_conversations`). Without the switch
`/sommelier` is the screen of `main`: every class and every word of it is unchanged (the specs on the default
server hold that). Tonight uses the same chat component and is not redrawn.

## What changed with the switch on

| Part                                                                 | Before                                        | Now                                                                                                                                                                                                               |
| -------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name                                                                 | "Sommelier"                                   | "CELLR Sommelier": page title, heading with the official mark, above every answer, the log's name, waiting, NL and EN. The navigation keeps its short "Sommelier". No API name, identifier or switch was renamed. |
| Start                                                                | Purchase check, a row of chips                | Greeting by name, ways to begin as cards, one from the cellar's own facts, the last three conversations, the purchase check                                                                                       |
| Question box                                                         | In the flow on a desktop until the page grows | Docked at the foot of the pane; a line with the keys; "jump to the latest" when the end is out of view                                                                                                            |
| Answers                                                              | A bubble                                      | Editorial type under the sommelier's name; an answer read from the history says when it was given                                                                                                                 |
| Cards, planner, timeline, reservations, formats, serving, follow-ups | Interactive UX 1.0 and Polish                 | Unchanged, and their tests are unchanged                                                                                                                                                                          |

## Handover item 4: the question box that moved

Cause, as recorded: on a desktop the box was `sticky bottom-4` in the flow, the page has a 64 px foot, so the box
rested 48 px higher than where it stuck. Now the pane is as tall as the window, the page's foot is taken back for
this screen, and the box rests exactly where it sticks.

| Viewport                | Before (`main`, recorded in the handover) | After, card opened | After, card closed |
| ----------------------- | ----------------------------------------- | ------------------ | ------------------ |
| 1280 × 800              | 48 px                                     | 0 px               | 0 px               |
| 1440 × 900              | not recorded                              | 0 px               | 0 px               |
| 320, 375, 390, 430 wide | 0 px                                      | 0 px               | 0 px               |

Measured by `e2e/sommelier-premium.spec.ts` (it fails on any movement). Measured with one answer, page at the end.
Not measured here: many answers, and the top of the page; pull request E adds those to the acceptance run.

Observation, not changed: a `Disclosure` that glides shut stays in the page until its spring has settled (a tail
of a few hundred ms). A test that measures must wait for the panel to be gone, not for a number of milliseconds.

## Handover item 5: props without a caller

| Prop                                    | Decision | Why                                                                                     |
| --------------------------------------- | -------- | --------------------------------------------------------------------------------------- |
| `Range.inputLabel`, `Range.disabled`    | Removed  | No caller and no test                                                                   |
| `Disclosure.aside`                      | Kept     | `ui/primitives.test.tsx` holds its contract (a link beside the button, never inside it) |
| `Disclosure.open`, `onOpenChange`, `id` | Kept     | `ui/primitives.test.tsx` holds the controlled form and the panel id for `aria-controls` |

## Issue 224: the "now" mark in forced colours

`forced-colors:bg-[CanvasText]` on both marks (`ui/charts/drink-window.tsx`, `interactive/drink-timeline.tsx`), an
outline on the chart's phase stretches, system colours on the timeline's track and window. The e2e check draws the
page with `forcedColors: "active"`, and proves itself: with the rule taken off the mark is the page's colour again.

## Historic answers

- An answer read from the history is a picture of its moment: it carries "Answer from <date, time>" and, with
  Interactive UX, "Counted <date, time>" as before. Nothing is asked again to show it.
- Its actions lead to today's data, not to the picture: "Take this bottle", "Where is it?" and "View wine" are
  links to the wine's own page, which reads the cellar as it is now (a bottle that has gone is not offered there).
- A new question in an old conversation is checked against the cellar of now, as every question is.

## Not in this pull request

The `/design` gallery is unchanged: no primitive was added (the new parts are the feature's own), and the
forced-colours rules do not change a normal rendering. The full visual matrix (7 widths, NL and EN, Maison and
Noir), the screenshot gallery and the recordings are pull request E.
