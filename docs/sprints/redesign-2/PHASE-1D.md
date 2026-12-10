# Redesign 2.0 · phase 1d · visual excellence and design refinement

The owner approved the technical foundation of phase 1 (baseline, visual regression, Design System 2.0) and did
**not** approve its visual direction: the first prototypes were too safe, too close to a dashboard, and in places
less attractive than the app as it is. Phase 1d answers that with new prototypes, several directions per screen,
and one rule above all: **an existing part is replaced only where the new one is demonstrably more beautiful,
easier or functionally better. Where it is not, the advice is to keep what exists.**

Phase 1d is prototypes, research, tests and documentation. It changes no production route, no production
configuration, no feature flag, no business logic, no database, no AI prompt and no hosted setting. It adds no
runtime dependency and calls no paid service. Phase 2 has not started.

## How to look

`/design/prototypes` (local development, or a Vercel preview deployment with `DESIGN_GALLERY=1`; see "The gate"
below). Each screen has a **variant** chooser and, where a desktop design exists, a **format** chooser:

| In the address    | Meaning                                                                           |
| ----------------- | --------------------------------------------------------------------------------- |
| `?v=a`, `?v=b`, … | The variant. Without it the recommended variant opens                             |
| `?v=1c`           | The phase 1c prototype of that screen, kept unchanged so the two can be compared  |
| `?d=desktop`      | The wide frame (on a desktop screen), for the variants that have a desktop design |
| `?w=<id>` (wine)  | Which made-up wine the wine page shows                                            |

"Toelichting" opens the review notes of the variant on screen: its verdict against the existing app, what it keeps
on purpose, what each interaction does, benefits, trade-offs and what would need separate approval
(`features/design/prototypes/notes-1d.ts`, in Dutch like the prototypes).

Everything shown is made up and lives in the page's memory (`data.ts`, `store.tsx`): twelve invented wines, 41
bottles, three racks. The same set feeds every variant of every phase, so comparisons show the same cellar.

## The variants, and whether each beats what exists

"Existing" is the production screen at the baseline of phase 1a (`baseline/screens/`).

| Screen    | Variant                   | Against the existing screen                                                                                                                                                    | Advice                                                            |
| --------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Home      | **A · Editorial**         | Better: a real bottle with its reason is the first thing on screen, the collection starts above the fold, and figures and notices are lines of a page instead of stacked cards | **Recommended**                                                   |
| Home      | B · Kelderblik            | More striking, less calm: the dark window takes half the screen and leaves less room for the reason                                                                            | Not as the main direction; its lit shelf could return inside A    |
| Cellar    | **A · Bestaande kaarten** | The card **is** the existing card. Better around it: search always in view, one line of counts and value, the drink window as a thin line, filters kept in the address         | **Recommended**                                                   |
| Cellar    | B · Schap                 | More beautiful as a picture and denser, but with less information per wine until you tap                                                                                       | As a third view beside grid and list, not as their replacement    |
| Racks     | **C · Miniatuur**         | Better than the existing slot view and far better than the 1c dots: furniture you recognise, every bottle drawn the way it really lies                                         | **Recommended**                                                   |
| Racks     | B · Capsules              | Calm and dense, fits a phone without sideways scrolling; wrong for racks where the label faces you                                                                             | Part of C (racks with the neck towards you)                       |
| Racks     | A · Liggende flessen      | The most recognisable bottles, but the widest: four or more columns scroll sideways on a phone, and dark bottles are faint on dark wood in Noir                                | Part of C (wall racks only)                                       |
| Wine      | **A · Ankers**            | The hero **is** the existing hero. Better below it: named parts, a navigation that follows the scroll, a drink window you can look ahead in, a fixed action bar                | **Recommended**                                                   |
| Wine      | B · Tabs                  | Shorter screens, but two thirds of the page hidden behind tabs                                                                                                                 | Not recommended                                                   |
| Sommelier | **1d**                    | Better: an answer has a fixed structure and the recommended bottle is a real bottle card. Every part maps to a field the backend already returns                               | **Recommended**                                                   |
| Insights  | **1d**                    | Better: eight questions, each with its own form, each leading to the bottles behind it. Two charts need history the product does not keep yet (see below)                      | **Recommended**, without the two history charts until data exists |
| Scanner   | **A · Volledig beeld**    | Better on a phone: the camera fills the screen and the shutter is at the thumb                                                                                                 | **Recommended** for phones                                        |
| Scanner   | B · In de app             | Tidier than today and the tab bar stays; less immersive than A                                                                                                                 | The tablet and desktop form of the same scanner                   |
| Several   | **1d**                    | The same functions as the existing Bulk Scan, in three calm steps; the camera stays open while labels are read                                                                 | **Recommended**                                                   |

No scores are given: each verdict names what is better and what is worse, and the notes in the prototype carry the
trade-offs.

## Kept on purpose

- **Cellar cards**: the existing card (4:5 picture on the colour of the wine type, count and rating at the bottom
  left, heart at the top right). No status label over the picture.
- **Wine page hero**: bottle, flowing background, vintage as a watermark, the label print, the editorial type.
- **CELLR's own 2D bottles** (`BottlePortrait`, `WinePicture`, `BottleGlyph`) everywhere a bottle appears,
  including scan results and rack places.
- **Drink stages in words** with a dot, as production's `DrinkLabel` does; colour is never the only carrier.
- **Grid, list, racks and 3D** stay reachable from one switch. The 3D cellar is not rebuilt in the prototype; its
  item says the existing one stays.
- **Insights from the cellar**: the card is not removed but became a compact link beside the counts.
- **The way into food and wine** on Home ("Kies een fles bij je eten" opens the sommelier).
- **The scanner's behaviour**: the camera starts only when asked, the denied and off states use the existing
  texts, choosing a photo and typing by hand stay beside the shutter, the privacy line stays on screen.
- **Bulk Scan's rules**: one photo per wine, the limit of 20, merging the same wine, approving each photo before
  anything is added, the Premium gate.
- **Honesty rules**: no percentage while a label is read or an answer is awaited, no match score, no critic score,
  an estimate is called an estimate and names its basis.
- **Smart Cellar, Rack Builder, Shared Racks and the 3D engine**: not a line of their production code was touched.

## Racks: three directions and what they respect

Each prototype rack has rows, columns and the way a bottle lies, as Smart Cellar describes it (`d/rack-data.ts`:
`lie: "z"` neck towards you, `lie: "x"` label towards you; material, door, lighting).

| Direction         | A bottle is drawn as                                        | Furniture                                  |
| ----------------- | ----------------------------------------------------------- | ------------------------------------------ |
| A · lying bottles | the bottle on its side, label towards you                   | shelves                                    |
| B · capsules      | the bottle from the front: glass, foil, the house's initial | a lattice                                  |
| C · miniature     | A or B, **chosen by how the rack really holds its bottles** | oak rack, steel wall rack, climate cabinet |

All three keep exact positions, empty places (visible and selectable), occupancy and capacity per rack, keyboard
operation (arrow keys along the rack) and an accessible name per place ("Rij 2, plek 3: wine, year, stage").
Selecting a bottle lights every bottle of the same wine and dims the rest. Drink readiness is a small dot per
bottle; one switch enlarges it and adds a ring in the stage colour. No large coloured circle stands in for a bottle.

For production, the drawing must follow from the same configuration the Rack Builder stores (families grid, bins,
wall; materials; doors). Three drawn pieces of furniture do not cover every configuration: that mapping is the main
work of the production phase and needs its own approval.

## Sommelier: every part against the real answer

The prototype shows only what `SommelierAnswer` (`packages/domain/src/sommelier.ts` and the plan, annotation and
interactive modules beside it) already carries. Nothing below is new backend behaviour.

| Part of the design                        | Field of the real answer                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Verdict pill ("Goede match", …)           | `verdict`: `match`, `partial`, `none`. Words, never a percentage                                                                |
| "Met jouw smaak"                          | `personal`                                                                                                                      |
| The answer text                           | `text`                                                                                                                          |
| "Mijn keuze" card                         | first of `plan.picks`, with its bottle from `bottles` (producer, name, year, type, region, count, places, drink stage, picture) |
| Reason on the card                        | the pick's `pros`                                                                                                               |
| Serving line (temperature, decant, glass) | `plan.serving` (`tempC`, `decant`, `glass`, with its `basis`)                                                                   |
| "Ook goed"                                | the other `plan.picks`, `otherBottles`                                                                                          |
| "Waarom deze keuze"                       | `plan.considered`, the picks' reasons, `plan.setAside` with each reason                                                         |
| "Zekerheid: hoog / redelijk"              | `plan.confidence`, which is words by design                                                                                     |
| Thumbs up and down                        | the existing answer rating, `positive` or `negative`                                                                            |
| Waiting state                             | none: the backend does not stream and reports no steps, so the design shows a skeleton and one line, no steps and no bar        |

Left out because the backend does not return it: a match score, a percentage, typed-out streaming, steps of
reasoning. The follow-up chips are fixed questions in the prototype; in production they must be fixed texts or
follow from `plan.ask`, never invented per answer.

**Future proposals, documented only, not built and not requested here:** streaming the answer text; follow-up
questions suggested by the backend; a reason per alternative. Each would be a backend change with its own decision.

## Scanner: what the prototype may and may not claim

- The camera is drawn, not real, and says so on the picture. Every wine is fictional.
- Reading a label shows "Etiket lezen…" and a moving line, never a percentage: the reader reports none.
- **Flash is a proposal.** The existing scanner has no flash, and browsers expose the torch only on some devices.
  The button may appear only where the device reports the capability; elsewhere it is absent, not disabled.
- Choosing a place while adding is optional ("Later kiezen" is the default) and takes the first free places of the
  chosen rack, the rule the existing Bulk Scan already states for its destination.
- The OCR pipeline, the AI call, rate limits, privacy behaviour, gates and scan logic are untouched: the prototype
  imports none of them.

**The existing scanner for several bottles** can be improved visually without removing a function: keep the camera
open while labels are read, show each photo's real state in a tray ("x van y gelezen"), review in one list with
CELLR's own bottle per wine and the attention points in words, and end with a summary of the batch. That is what
the "Meerdere flessen" prototype shows; its notes list the functions kept.

## Insights: eight charts, each with one question

| Chart                      | Question                  | Form                                 | Leads to                  | Data today                                    |
| -------------------------- | ------------------------- | ------------------------------------ | ------------------------- | --------------------------------------------- |
| Wanneer drink je wat       | which bottle first        | a window line per wine, today marked | the wine; cellar by stage | yes: drink windows                            |
| Flessen per soort          | what is my cellar made of | ring with the legend as buttons      | cellar filtered by type   | yes                                           |
| Bezetting van je rekken    | where is room             | one ring per rack                    | the racks                 | yes                                           |
| Flessen per jaargang       | which years do I own      | columns                              | the wines of a year       | yes                                           |
| De stijl van je kelder     | what do I buy             | radar of bottle-weighted averages    | none                      | yes where taste data exists; otherwise absent |
| Flessen per land           | where does it come from   | ranked bars, regions under a country | the regions               | yes                                           |
| Betaalde waarde per maand  | how did the value grow    | line                                 | none                      | **no reliable history yet**                   |
| Geopende flessen per maand | how much do I open        | columns                              | none                      | **only as far as openings were recorded**     |

All are hand-built SVG on the chart kit of phase 1b; no chart library. Every chart has a table as its twin, takes
the keyboard, and writes its values in text ink, never in a series colour. The ring uses four fixed parts (red,
white, sparkling, other): the wine-type colours themselves failed the palette check for telling parts apart, so the
ring takes the chart colours, and red and white keep the same hue in both themes.

**Missing data is never zero.** In "Geopende flessen per maand" a month without a record is a dashed outline with a
dash and is named "geen gegevens"; a month with a recorded zero is a zero. **A trend is shown in production only
where reliable history exists**: the two history charts are designs, and must stay out until the data does.

## Behaviour the designs assume (approved for design, not yet for production)

1. Three key figures on Home: compact, one line, a link to Insights.
2. Filter, sort and view in the address: `type`, `phase`, `sort`, `view`. **The search text never goes into the
   address**, and nothing personal does. Filters replace the current history entry, so Back leaves the cellar in one
   step and returning from a wine restores the filtered cellar.
3. The insights card stays in the cellar, as a compact link.
4. A chart leads to the cellar filtered on what was chosen.
5. Choosing a rack place while adding a bottle: optional only.

Geist carries figures, prices, counts and charts; Instrument Serif stays the voice of wine names, prominent titles
and editorial lines.

## `ink-3` on Noir: measurement and proposal for phase 2

`--ink-3` is the third text colour (`light-dark(#6f6064, #8f827e)`). The token comment itself records "≥ 4.4:1 on
every surface", which is under the 4.5:1 that WCAG 2.2 AA asks of normal-size text.

| Theme  | On canvas | On surface | On raised |
| ------ | --------- | ---------- | --------- |
| Maison | 5.29      | 5.94       | 4.76      |
| Noir   | 5.33      | 4.93       | **4.43**  |

So the failure is one combination: small `ink-3` text on a raised surface in Noir (`#8f827e` on `#261d20`). It is
used widely (246 uses in 99 component files), so forbidding the combination by convention would not hold.

**Proposal, as the first change of phase 2:** raise the Noir value of `--ink-3` to `#9c908c`.

| Noir, proposed `#9c908c` | On canvas | On surface | On raised |
| ------------------------ | --------- | ---------- | --------- |
| Contrast                 | 6.38      | 5.91       | 5.30      |

It passes on every surface with margin, stays clearly below `--ink-2` (`#b5a8a3`, 7.11 on raised) so the three
steps of text remain three steps, and leaves Maison untouched. It is a token change, so it moves every Noir picture
of the visual regression set slightly: those pictures are retaken in that pull request and named in it. The token
comment's "≥ 4.4:1" becomes "≥ 5.3:1". Not done in phase 1d: it changes production pixels.

## The gate: can `DESIGN_GALLERY` ever show prototypes in production?

**What the code did.** `/design` and `/design/prototypes` asked `isDesignGalleryEnabled()`
(`src/server/env.ts`): local development, **or `DESIGN_GALLERY=1` anywhere**. So the code alone did not rule
production out: with the variable set on the production environment, the prototypes would have been served there.
`docs/SETUP.md` says to set it on Preview only; that is a hosted setting, not a guarantee in code.

**What phase 1d changed, in the prototype routes only.** `/design/prototypes` (layout, index and screen page) now
asks `isPrototypeGalleryEnabled()`, which applies the fail-closed rule the Smart Cellar template gallery already
uses (`src/lib/cellar-gallery-gate.ts`):

- open in local development (`next dev`);
- open on a Vercel **preview** deployment that asked for it (`VERCEL_ENV=preview` and `DESIGN_GALLERY=1`);
- **closed on a production deployment whatever is set**, and closed on a production build that does not say where
  it runs.

`src/app/design/prototypes/gate.test.ts` proves each case, including "production with `DESIGN_GALLERY=1`: not
found", and that every route file under `/design/prototypes` asks this gate. When closed, the page's metadata
names nothing either. The browser tests' server declares itself a preview (`playwright.design.config.ts`), as the
main test server already did. No flag value, environment variable or hosted setting was changed.

**Not changed:** `/design` itself (the design-system gallery, which shows components and made-up bottles, not
unreleased screens) still opens with `DESIGN_GALLERY=1` anywhere, as before this sprint. Moving it to the same
fail-closed rule is a one-line change and is proposed for phase 2; it was left alone here because it is not a
prototype route.

**Hosted settings that are not verified** (none was read or changed):

| Setting                                                                           | Why it matters                                                                     | State          |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------- |
| Whether `DESIGN_GALLERY` is set on the Vercel **Production** environment          | Would open `/design` (not the prototypes) in production                            | **unverified** |
| Whether `DESIGN_GALLERY` is set on Preview, and for which branches                | Decides whether a preview shows the prototypes at all                              | **unverified** |
| Whether "Automatically expose System Environment Variables" is on for the project | `VERCEL_ENV` comes from it; if off, previews stay closed (fail closed, not open)   | **unverified** |
| Whether preview deployments are behind Vercel's deployment protection             | Decides who can reach a preview at all; the gate only decides what a preview shows | **unverified** |
| Whether any custom environment (staging) exists                                   | A custom environment is not a preview for this gate and stays closed               | **unverified** |

## Checks

| What                                                                                                                                                                                                                                                  | Where                                                         | Result on 2026-12-10       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------- |
| A picture of every variant, Maison and Noir, phone and desktop                                                                                                                                                                                        | `e2e-design/prototypes.spec.ts`, `e2e-design/__screenshots__` | see `VISUAL-REGRESSION.md` |
| Accessibility rules (axe: WCAG 2.0, 2.1 and 2.2, levels A and AA) on every variant, both themes                                                                                                                                                       | same spec                                                     | no violations              |
| No sideways scrolling on a phone, at 390 px and at 320 px, every variant                                                                                                                                                                              | same spec                                                     | passes                     |
| Behaviour of the variants (filters in the address, search text not; rack selection and arrow keys; anchors and tabs; attention links; sommelier answer without scores; chart to filtered cellar; unknown month; scan, denied camera, several bottles) | same spec                                                     | passes                     |
| Behaviour of the phase 1c prototypes                                                                                                                                                                                                                  | same spec                                                     | passes                     |
| The gate in every environment                                                                                                                                                                                                                         | `src/app/design/prototypes/gate.test.ts`                      | passes                     |
| Variant list and rack data                                                                                                                                                                                                                            | `variants.test.ts`, `d/rack-data.test.ts`, `data.test.ts`     | passes                     |

Three real faults were found by these checks and fixed before any picture was kept: a review form that made the
page scroll sideways (a `fieldset` that would not shrink), hidden labels inside horizontal scrollers that widened
the page, and two result headings that had lost their heading role to a status role.

## What phase 1d does not settle

- Dutch only. The texts of a screen are written in both languages in the phase that builds it.
- The prototypes are client components holding made-up data. Production keeps Server Components where they are;
  what becomes interactive is decided per screen in its phase.
- The drawn furniture covers three rack types (see "Racks").
- Performance budgets are measured on production routes (`BASELINE.md`); the prototypes add nothing to them
  because no production route imports a prototype.
