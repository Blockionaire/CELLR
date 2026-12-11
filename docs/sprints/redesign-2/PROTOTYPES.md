# Redesign 2.0 · the six screen prototypes (phase 1c)

> **Phase 1d built on this.** The owner approved the technical side of these prototypes and not their visual
> direction. The new variants, their verdicts and the stricter gate are in [PHASE-1D.md](PHASE-1D.md). The six
> prototypes below are kept unchanged and open with `?v=1c`, so the two can be compared; without it a screen opens
> on its phase 1d variant.

Six phone screens that show where the redesign is heading, built from Design System 2.0 and CELLR's existing bottle
artwork, so the owner can judge the direction by using it before any production route changes. They are proposals,
not product: nothing here is reachable in production and no production route was touched.

## How to look at them, safely

| Where                   | How                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| Locally                 | `pnpm dev`, then open `/design/prototypes` (the gallery at `/design` links to it)                |
| A Vercel preview        | only with `DESIGN_GALLERY=1` set on that preview; without it the route is 404                    |
| Production              | never: closed on a production deployment whatever is set (`isPrototypeGalleryEnabled`, phase 1d) |
| Without running a thing | the pictures in `apps/web/e2e-design/__screenshots__/phone/prototype-<screen>-<theme>.png`       |

On a phone the prototype fills the screen under one line that says it is a prototype on made-up data; "Toelichting"
opens the review notes, the theme switch and the way to the other screens. On a desktop the screen stands in a
phone-sized frame with the notes beside it. The prototypes are in Dutch, the owner's review language; the product
texts of a screen are written in both languages in the phase that builds it.

## What they are made of

- **Made-up data only.** Twelve invented wines, 41 bottles, three racks (`features/design/prototypes/data.ts`).
  Producers and places are fictional; several names are long on purpose. `data.test.ts` keeps the set consistent
  (a wine's stage follows from its window, no two wines share a rack place, the value line ends at the total).
- **Memory only.** A small store in the layout (`store.tsx`) holds the cellar while you click: open a bottle on the
  wine page and Home counts one less; add a scan and the cellar has it. A reload restores the first state. Nothing is
  sent or stored anywhere; there is no account, no database call and no AI call.
- **Honest about what is acted.** The sommelier's three answers are written in advance and every answer says so; a
  question typed by hand gets a plain "this prototype calls no AI". The scanner's camera is off and its result is
  prepared, and the screen says so. The reading and waiting states show the shape of what is coming and a moving
  line, never a percentage or a countdown the app could not know. No scores, match percentages or trends are
  invented: reasons on a recommendation are facts from the made-up cellar (pairing, window, place).
- **Existing parts first.** `WinePicture` (with its shared view transition), `SlotMap`, `BottleGlyph`, `Sheet`,
  `Segmented`, `Stepper`, `Field`, `Disclosure`, `Stars`; from Design System 2.0 the cards, stat tiles, pills,
  banner, timeline, progress, chip group, menu and the chart kit. No new runtime dependency.

## The six screens

Each screen carries its full review notes in the prototype itself (`notes.ts`: today, proposal, what to try, reused
parts, expected benefits, trade-offs, what needs separate approval). In short:

| Screen (route it proposes for) | Today                                                                                                | Proposal                                                                                         | Signature interaction                                                    | Main trade-off                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Home (`/`)                     | A question and an empty bottle outline; small figures                                                | Tonight's bottle in the hero with its reason; three figures; a shelf of bottles ready to drink   | The bottle travels from the hero or the shelf to its page                | The hero's choice stays the existing Tonight logic; the prototype fakes none |
| Cellar (`/cellar`)             | Five layers of controls above the first bottle; one row fits on a phone                              | Compact header, filters with counts in one row, two rows of bottles, racks as occupancy          | Filter chips with counts; a rack floor plan whose places name their wine | Search is one tap further away                                               |
| Wine (`/cellar/[vintageId]`)   | A strong hero, then one long page without navigation between its parts                               | Bottle on its stage, three facts, three tabs, one fixed main action                              | A drink window you can scrub through; opening a bottle counts down       | Tabs hide two thirds of the page until chosen                                |
| Sommelier (`/sommelier`)       | Opens with a purchase-check card and loose example questions; the bottle appears only with an answer | Questions as cards; an answer is a recommendation card with the bottle, reasons and next actions | Recommendation card with alternatives folded under it                    | No streaming: the backend does not stream (unchanged)                        |
| Insights (`/insights`)         | Tiles without data take half the first screen                                                        | One leading figure, tiles only when they say something, charts you can touch                     | Choose a segment, bar or column and the wines behind it appear           | Drill-down into a filtered cellar needs filter state in the URL              |
| Scan (`/scan`)                 | Camera, reading and review feel like three separate screens                                          | One flow of three named steps; every field says where its value came from; a moment of success   | Source of every field in words; choosing a rack place right after adding | Choosing a place in the flow changes the order of steps                      |

## What needs the owner's separate approval before production

These are changes in behaviour, shown here so they can be judged, and built only if approved (`notes.ts` lists them
per screen): the three figures on Home; filter, sort and the chosen tab kept in the URL; the insight card leaving the
cellar; linking from a chart to a filtered cellar; choosing a rack place as part of adding a bottle.

## How they are checked

`apps/web/e2e-design/prototypes.spec.ts`, part of `pnpm --filter @cellr/web design:visual` and of the pull request
job of the same name:

- **Looks:** each screen as it opens, in Maison and Noir, on the phone and in the desktop frame (24 pictures).
- **Accessibility:** axe on every screen in both themes with the WCAG 2.0, 2.1 and 2.2 A and AA rules; no violation
  is accepted. By hand: every control is reachable by keyboard with a visible focus ring, nothing scrolls sideways
  at 320 px wide, and every screen was clicked through with reduced motion on and off.
- **Behaviour:** a filter narrows the cellar and says how many are left; a rack place names its wine; a bottle
  opened on the wine page is one less on Home; the sommelier's answer says it was written in advance; a scanned
  bottle is checked, added and counted; a chart shows the wines behind a choice.

## What they cost

Measured on the production build with `e2e/redesign-perf.spec.ts` (`PARTS=weight`; raw result in
`phase-1c/weight.json`, bytes as sent). The numbers include what `main` gained in the meantime.

| What every route loads | Baseline (1a) | After 1b | After 1c | Budget |
| ---------------------- | ------------- | -------- | -------- | ------ |
| Shared JavaScript      | 320,534       | 321,144  | 321,621  | +10 KB |
| The stylesheet         | 24,442        | 26,019   | 26,730   | +4 KB  |

The prototypes' own code loads only on `/design/prototypes`. Their utility classes landed in the one stylesheet
every route loads (0.7 KB after 1c, 3.3 KB after 1d, which put the stylesheet over its budget). The merge
preflight took them out again: `app/root.css` is the stylesheet every route loads, without the prototypes'
sources, and the prototypes bring the utilities layer themselves (`MERGE-PREFLIGHT.md` §3, F5).

## What is not in them

- The 3D cellar and its chrome: the owner decided it waits until the open Smart Cellar and shared-rack pull requests
  are handled (risk R1).
- Bulk scanning, purchase check, wishlist, history, friends, account: phases 3 to 6.
- English texts, real data, real camera, real AI. A prototype is the place to decide the shape, not to prove the
  integration: every screen keeps its existing server code and tests when it is rebuilt in its phase.
