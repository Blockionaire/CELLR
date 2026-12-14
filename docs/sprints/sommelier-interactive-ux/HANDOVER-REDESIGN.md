# Handover to Redesign 2.0: what the Sommelier Polish Sprint leaves to phases 3 and 4

Owner decision of 2026-12-13: two items of the Sommelier UX backlog are not fixed by the Polish Sprint, but by
Redesign 2.0 phase 4, which redesigns `/sommelier` (route register: composer, editorial answer cards, `Disclosure`).
English region names stay in the catalogue and localisation backlog. This file is the handover and the rule that
keeps two sessions from changing the same components at the same time.

**Confirmed 2026-12-14: the shared files are free.** Both Polish pull requests (220 and 219) are merged, so phase 3
(the chart kit's drinking window) and phase 4 (`/sommelier`, `ui/range.tsx`, `ui/disclosure.tsx`) may start on
them, from a branch on `main` that includes both. Phase 4 keeps what the Polish Sprint built and its tests: the
stock conclusion as prominent as its lead (`stock-conclusion`), the two-row planner below a 20rem width, the "now"
ticks taller than their handles, and the e2e assertions in `sommelier-interactive-polish.spec.ts` and the planner
and journey specs.

## 1. What phase 4 takes over

### Item 4: the question field moves on desktop when a card opens

- **Measured on `main` at `1dcd283` (2026-12-13).** At 1280 × 800, page scrolled to the end, opening a card moves
  the question field 48 px down (680 → 728 px); the cards do not move. On a phone: 0 px.
- **Cause.** `apps/web/src/features/sommelier/sommelier-screen.tsx`, the composer: on `lg` it is `sticky bottom-4` in
  the flow. While the conversation is shorter than the screen it sits under the last answer, and it docks only once
  the page grows.
- **Acceptance criteria for phase 4.**
  1. 0 px movement of the question field when a card opens, closes, or its planner or timeline opens. Measured at
     1280 × 800 and 1440 × 900, with one answer and with many, and at the top and the end of the page.
  2. Phones unchanged: 0 px at 320, 375, 390 and 430 px wide.
  3. "Jump to latest" and scrolling to a new answer keep working (`e2e/sommelier-input-scroll.spec.ts`).
  4. Both themes, NL and EN, axe clean. `e2e/sommelier-interactive-*.spec.ts` green on the interactive server.
- **Evidence to record.** Before and after positions in px in the phase 4 record.

### Item 5: unused props on `Disclosure` and `Range`

- **Found on `1dcd283`.** No caller passes these props:
  - `apps/web/src/ui/disclosure.tsx`: `open`, `onOpenChange`, `aside`, `id`;
  - `apps/web/src/ui/range.tsx`: `inputLabel`, `disabled`.
- **Callers.**
  - `features/sommelier/interactive/mini-wine-card.tsx` (`Disclosure`);
  - `features/sommelier/interactive/quantity-planner.tsx` (`Range`, twice);
  - two `/design` prototypes;
  - `aside` appears only in `ui/primitives.test.tsx`.
- **Acceptance criteria for phase 4.**
  1. Decide per prop: removed, or kept with a named caller in phase 4 (for example a controlled `open` for the new
     answer cards).
  2. No prop without a caller or a test that says why it exists.
  3. `ui/primitives.test.tsx` and the `/design` gallery and its visual regression stay green.
  4. The planner's slider behaviour from Polish PR 2 is unchanged (its e2e assertions stay green).

## 2. Who changes which file, and when

| File                                                                       | Changed by                                      | Rule                                                                                                    |
| -------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `features/sommelier/sommelier-screen.tsx`                                  | Polish PR 1 (one class, one prop), then phase 4 | Phase 4 starts on this file only after Polish PR 1 is merged or closed                                  |
| `features/sommelier/stock-lines.ts`, `messages/*.json` (`sommelier.stock`) | Polish PR 1                                     | Same                                                                                                    |
| `features/sommelier/interactive/*`                                         | Polish PR 1 and PR 2                            | Phase 4 restyles them only after both are merged or closed                                              |
| `ui/range.tsx`                                                             | Polish PR 2, then phase 4 (item 5)              | Phase 4 removes props only after Polish PR 2 is merged or closed                                        |
| `ui/disclosure.tsx`                                                        | phase 4 (item 5)                                | The Polish Sprint does not touch it                                                                     |
| `ui/charts/drink-window.tsx` and its `/design` reference pictures          | Polish PR 2 (the current-year mark)             | Phase 3 (the wine page and its drinking window) starts on it only after Polish PR 2 is merged or closed |
| `features/sommelier/interactive/drink-timeline.tsx`                        | Polish PR 2                                     | Same                                                                                                    |

Polish PR 1 was pull request 220, Polish PR 2 pull request 219; both are merged (2026-12-14), so the rules above
are met.

## 3. Not handed over

- **Item 6b, English region names from stored data** ("Tuscany, Italië"): the catalogue and localisation backlog.
  It is shared by about 22 places in the app (`placeLine`), so it is not a Sommelier or Redesign change.
- **Everything else in the Polish Sprint** (items 1, 2, 3, 6a, 7, 8): built in Polish PR 1 and PR 2.

## 3. Taken over (2026-12-14, Sommelier Premium)

Items 4 and 5 and issue 224 are done in the Sommelier Premium sprint, pull request D, behind the switch
`sommelier_conversations`: measurements, the decision per prop and the forced-colours check are in
`docs/sprints/sommelier-premium/REDESIGN.md`. Item 4 holds with the switch on; the screen without the switch is
unchanged, and so keeps its 48 px until the switch is the default.
