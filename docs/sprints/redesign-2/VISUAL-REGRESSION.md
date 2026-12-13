# Redesign 2.0 · visual regression of the design system

The design system gallery (`/design`) is photographed section by section and compared with pictures kept in the
repository. A colour, radius, shadow, spacing or type change in a shared token or primitive shows up as a red check
with the old picture, the new one and the difference side by side. Nothing changes a shared primitive unnoticed.

## What is covered, and what is not

|                |                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Page           | `/design`: every section of the gallery, and the open sheet; `/design/prototypes`: every variant of every screen as it opens    |
| Themes         | Maison (light) and Noir (dark)                                                                                                  |
| Accessibility  | the automated rules on `/design` (the same as the end-to-end audit, which does not run on pull requests) and on every prototype |
| Screens        | phone 390 × 844 and desktop 1280 × 800, one device pixel per CSS pixel                                                          |
| Pictures       | `apps/web/e2e-design/__screenshots__/<phone or desktop>/<section>-<theme>.png`                                                  |
| Not covered    | product pages. They need an account and data, so they stay in the end-to-end suite (main, nightly)                              |
| Product routes | photographed by hand with `e2e/redesign-baseline.spec.ts` before and after a phase (BASELINE.md)                                |

The gallery is the right place for this check because every primitive of the design system is shown there, with
made-up content, without a database. A primitive that is not in the gallery is not protected: add it to the gallery
when you add it to `src/ui`.

## Run it

```bash
pnpm build                                        # once, or after a change
pnpm --filter @cellr/web design:visual            # compare
pnpm --filter @cellr/web design:visual:update     # take the pictures anew
```

It starts one copy of the production build on port 3110 that declares itself a Vercel preview with
`DESIGN_GALLERY=1` (the only kind of production build on which `/design` opens). No database, no local stack, no
account, no secret, no production data, no paid service. The environment names a backend address because the build
wants one; a signed-out visit to `/design` never calls it.

## In CI

Job **Design system · visual regression** in `.github/workflows/ci.yml`, on every pull request and on `main`. It is
a job of its own: no existing check was changed, moved or made optional.

- **Minutes:** install, a Chromium download, one production build and the comparison: about 4 to 6 minutes of one
  `ubuntu-24.04` runner per run (estimate; the real duration is on the run's page). The repository is public, so
  standard runners are not billed; the cost is queue time and energy, not money.
- **Storage:** nothing is uploaded when the check is green. When it is red, the report with the three pictures per
  difference is kept for 7 days (a few MB). The pictures in the repository are a few MB in total (PNG).
- **Secrets:** none. The job has the workflow's read-only `contents` permission and nothing else.
- CI never writes a picture (`updateSnapshots: "none"`): a missing picture fails, it is not accepted silently.

## When the check is red

1. Open the run, download the artifact `design-visual-report`, open `index.html`: expected, actual, difference.
2. **You did not mean to change that section:** it is a regression. Fix the code. Do not update the picture.
3. **You meant it:** run `design:visual:update`, look at every changed picture yourself, and commit the pictures in
   the same pull request as the code, in a commit that says which sections changed and why. The reviewer sees the
   old and the new picture in the pull request's file view.

Never update pictures to get a green check. A changed picture is a design decision, and it is reviewed as one.

## How exact is it

Two machines do not draw text identically (a different browser build, a different rasteriser), so a picture may
differ from its reference in up to 1% of its pixels, each pixel compared with Playwright's default colour
threshold (0.2). A change of a colour token, a radius, a shadow or a padding moves far more than that. A change
that stays under it, such as one hairline moving by one pixel on a large section, can slip through: the check is a
net for accidents, not a substitute for looking.

Animations are stopped and reduced motion is on, so a picture never catches a transition half way.

## What the pictures are

| Added in | Sections                                                                                       | Pictures |
| -------- | ---------------------------------------------------------------------------------------------- | -------- |
| 1a       | The nine sections the gallery had, and the open sheet                                          | 40       |
| 1b       | The 16 sections of Design System 2.0 (tokens, primitives, chart kit)                           | 64       |
| 1c       | The six screen prototypes (`prototypes.spec.ts`, which also runs axe and the behaviour checks) | 24       |
| 1d       | The 14 new variants of the eight prototype screens, both themes, phone and desktop             | 56       |

Phase 1b retook none of the 40: they passed as they were, which is the proof that the new tokens and primitives
changed nothing that existed. Phase 1c retook two of the 64 on purpose (the phone pictures of the Charts section:
the legend of the segmented bar takes one column on a narrow chart) and none of the others.

Phase 1d added 56 pictures and retook the 12 phone pictures of the phase 1c prototypes, for one reason that holds
for every prototype picture from now on: **a picture shows the design, not the review tools around it.** The line
that says "prototype", the variant chooser, the notes button and the state controls carry `data-prototype-chrome`
and are taken out before the picture is made (by the test, for the picture only: the accessibility rules run on the
whole page, tools included). The 12 retaken pictures differ from their predecessors by exactly that strip; the desktop pictures of phase 1c never contained it; two of them were retaken on purpose (Insights, both themes), because Insights now sits under the Cellar tab of the prototype's tab bar, a difference too small for the check to flag by itself. A desktop picture is the wide frame where a
variant has a desktop design (Home A, Cellar A, Racks C, Wine A, Insights) and the phone-sized frame elsewhere.
After the independent design review (`PHASE-1D.md`) 48 of the 56 phase 1d pictures were retaken, each for a named
change: production's words for a drink stage, stars out of five, the photo in the review of a scan, the actions of
the wine page, the rack fixes, and Noir's light at the top of the page. Every prototype picture was retaken in that
run; the eight of phase 1d that came out identical and all phase 1c pictures were left as committed, and the check
passes on them unchanged. One exception, on purpose: the eight phase 1c pictures of the scanner and the sommelier
(both themes, phone and desktop) still showed the reviewer's state control ("Prototype · staat"). That control now
carries `data-prototype-chrome` like the other review tools and is out of the picture; nothing else in them moved.

None of the 104 gallery pictures changed. The test server now also declares itself a Vercel preview, because the
prototypes open nowhere else outside development (`PHASE-1D.md`, "The gate").

The first pictures were taken in the development container with Chromium's headless shell, build 1243; CI
downloads the build the pinned Playwright version names (1248 for Playwright 1.64.0). Locally the full Chromium and
the headless shell draw the gallery identically. What did differ between the two machines was the text: Chromium on
Linux takes hinting and sub-pixel settings from the machine's fontconfig. The design config switches both off
(`--font-render-hinting=none`, `--disable-lcd-text`), after which CI passed on the pictures as committed. If a Playwright upgrade changes how text is drawn, the upgrade's
pull request updates the pictures, and says so.
