# Redesign 2.0 · provenance register

Where every new piece of interface code in Redesign 2.0 comes from, and under which licence. The repository is
public, so this register is checked before a pull request is opened.

## Summary of phase 1

**No external source code was copied into the repository.** Every token, primitive and chart of Design System 2.0 is
an original implementation written for CELLR, on CELLR's own tokens and the web platform (the Popover API, native
`<dialog>`, inline SVG). No package was added: `pnpm-lock.yaml` is unchanged against `main`, and `apps/web/package.json` gained two scripts in
phase 1a and no dependency.

This is stricter than what was approved ("selective adoption of adapted MIT source"). The reason is practical, not
a change of plan:

- the build environment of this sprint could not reach the UI Stacks site, and the reading tool that could does
  not return component source verbatim, so the exact source and its licence text could not be verified line by
  line;
- adopting code whose licence text was not read in full would break the approved rule "check the exact licence of
  every component taken over and keep the required copyright and licence texts";
- the six patterns turned out to be small enough to write directly on CELLR's tokens, which also avoids a second
  token vocabulary and a `.dark` class next to `light-dark()`.

The owner can still decide in a later phase to take over a specific component as adapted source; it then gets a
row in the second table, with its notice kept in the file.

## Behaviour references (no source copied)

Ideas about how a component should behave were taken from public documentation pages. An idea is not a
copyrightable work; these rows are here for honesty about influence, not because a licence requires them.

| CELLR file                                 | Reference (public docs)                                        | Licence of the reference | What was taken as an idea                                    | What is different in CELLR                                                                                              |
| ------------------------------------------ | -------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `ui/rolling-number.tsx`                    | UI Stacks, free tier: "rolling number"                         | MIT                      | per-digit columns that roll to a new value; one spoken value | CSS transforms instead of the `motion` package; server draws the real value; keyed from the right; no count-up on load  |
| `ui/stat-tile.tsx`, `charts/sparkline.tsx` | UI Stacks, free tier: "stat card"                              | MIT                      | a figure with a change and a small trend line                | change always carries its period in words; sparkline is decoration, hidden from assistive tech; no scrubber in the tile |
| `charts/segmented-bar.tsx`                 | UI Stacks, free tier: "donut chart"                            | MIT                      | choosing a legend entry emphasises its part                  | not a donut at all: a thin segmented bar; legend carries numbers and shares                                             |
| `ui/stars.tsx` (`digitKeys`)               | UI Stacks, free tier: "rating"                                 | MIT                      | number keys set a whole rating                               | a prop on the existing CELLR slider; off by default; no hover preview                                                   |
| `ui/chip-group.tsx`                        | UI Stacks, free tier: "filter chips"                           | MIT                      | counts inside chips and one "clear"                          | built on the existing `Chip`; roving tabindex by the ARIA authoring practices                                           |
| `ui/timeline.tsx`                          | UI Stacks, free tier: "timeline"                               | MIT                      | events grouped under a period heading                        | plain ordered lists; maturity tones; no animation                                                                       |
| `ui/menu.tsx`, `ui/tooltip.tsx`            | WAI-ARIA Authoring Practices (W3C)                             | W3C document licence     | the menu button and tooltip keyboard and naming patterns     | implemented on the Popover API                                                                                          |
| `ui/charts/*`                              | none (CELLR's own `features/stats/charts.tsx` is the ancestor) | n/a                      | the existing charts' text alternatives                       | interaction, table view, validated colours, round axes                                                                  |

## Source taken over (adapted)

| CELLR file | Source | Version or commit | Licence | Notice kept in | Changes |
| ---------- | ------ | ----------------- | ------- | -------------- | ------- |
| none       |        |                   |         |                |         |

Phase 4b (Sommelier Premium: the history and the redrawn `/sommelier`) took over no source: every part is built
on CELLR's own primitives (`Sheet`, `Menu`, `ConfirmSheet`, `Skeleton`, `Button`, `Logo`), with no new dependency.
The component matrix is in `docs/sprints/sommelier-premium/UISTACKS-MATRIX.md`.

Phase 1d took over no source either. What was looked at, and why each idea was rebuilt on CELLR's own primitives or
left out, is in [REFERENCE-REGISTER.md](REFERENCE-REGISTER.md).

## Not used, and why

| Source                 | Licence                 | Decision                                                                                            |
| ---------------------- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| UI Stacks Pro          | proprietary             | Never: may not be published in a public repository. Not bought.                                     |
| Animate UI, React Bits | MIT with Commons Clause | Never as code: redistribution of the components themselves is restricted.                           |
| AI Elements            | not confirmed           | Patterns only; no code. The project was announced as deprecated at the end of November 2026.        |
| Motion Primitives      | MIT                     | Not needed: the five motion meanings are covered by CSS and the installed `motion` package.         |
| shadcn/ui, Magic UI    | MIT                     | Not needed. The shadcn CLI is never run here: it would write a second token set into `globals.css`. |
| Any chart library      | various                 | Not needed: charts are inline SVG and HTML.                                                         |

## How to add a row (later phases)

1. Read the component's source and its dependencies before taking anything. Never run a third party's install
   script or CLI.
2. Read the licence file of the exact version you take from, and record the version or commit.
3. Copy by hand into `src/ui`, move every class to CELLR tokens, replace icons by `ui/icons.tsx`, remove any
   runtime `<style>` (the Content Security Policy blocks it).
4. Keep the copyright and permission notice at the top of the file, and add the row to "Source taken over".
5. Add the component to `/design` and to the unit tests.
