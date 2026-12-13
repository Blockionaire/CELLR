# Redesign 2.0 · phase 2a: foundation and accessibility

The first pull request of phase 2 (`DECISIONS.md` §3). It carries the two changes the owner approved after phase 1d
and the checks that show what they do to the pages that exist today. It changes one colour value in one theme and
one gate. No screen is redesigned here: that starts in 2b.

## 1. What changed

| Change                                                                     | Where                                                         | Seen by a user                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| The third ink in Noir: `#8f827e` becomes `#9c908c`                         | `app/globals.css`, one value                                  | Small grey text in the dark theme is slightly lighter            |
| `/design` follows the fail-closed rule of the galleries under it           | `server/env.ts` (`isDesignGalleryEnabled`), `app/design/page` | Nothing: the page was never linked, and was closed in production |
| The setup guide no longer advises switching the host's sign-in wall off    | `docs/SETUP.md` step 5.5 and the troubleshooting table        | Nothing                                                          |
| Every page is audited in both themes on every end-to-end run               | `e2e/a11y-themes.spec.ts` (new)                               | Nothing                                                          |
| The photographer can run the accessibility rules on every page it visits   | `e2e/redesign-baseline.spec.ts` (`REDESIGN_AXE=1`)            | Nothing: a tool for this and later phases                        |
| The contrast of every text token is computed from the stylesheet in a test | `app/token-contrast.test.ts`                                  | Nothing                                                          |

Maison is untouched. No business logic, data, flag, environment variable, dependency or hosted setting changed.

## 2. The third ink in Noir

`--ink-3` is the colour of the quietest text: captions, hints, inactive tab labels. Contrast against the three
surfaces, computed (WCAG 2.1; small text needs 4.5:1):

| Noir             | On canvas | On surface | On raised |
| ---------------- | --------- | ---------- | --------- |
| Before `#8f827e` | 5.33      | 4.93       | **4.43**  |
| After `#9c908c`  | 6.38      | 5.91       | 5.30      |

It stays clearly quieter than the second ink (`#b5a8a3`: 7.11 on raised), so three steps of text remain three
steps.

**It was a real fault on a real page, not only a number.** With the old value the Friends page failed the automated
contrast rule in Noir, on a phone and on a desktop: the line under the invitation code is third ink on a raised
panel, 4.42:1. The end-to-end suite had not seen it: no spec audited that page in Noir (the dark-theme sweep in `e2e/flows.spec.ts` covers Profile, Home, Cellar, Scan and the Sommelier). With the new value the same audit finds nothing on any
page (§4), and a new spec keeps it so: `e2e/a11y-themes.spec.ts` opens every page of a filled household, every
empty state and the signed-out page in Maison and in Noir and runs the rules on each, on a phone and on a desktop.

**No other token needed a correction.** Every text token was computed against every surface in both themes: the
three inks, the accent as text, danger, ok, bronze, the label on a primary button, and the four drink-stage words
on their tints. The lowest figure after this change is bronze on raised in Maison, 4.67:1. The computation is now a
unit test that reads the stylesheet itself (70 cases), so a future token that drops under 4.5:1 fails on the pull
request that introduces it. It also checks that the three inks keep their order, and that the figure in the
stylesheet's header is the one computed.

A correction to `PHASE-1D.md`: it said the header's "≥ 4.4:1" would become "≥ 5.3:1". 5.30 is the lowest figure in
Noir; across both themes the lowest is Maison on raised, 4.76, so the header now reads "≥ 4.7:1".

In the gallery, the two Motion tiles that phase 1b moved to the second ink (because the third failed there) are
back on the third ink, in both themes: the gallery's audit now proves the pair that used to fail.

## 3. The gate on `/design`

Until now `DESIGN_GALLERY=1` alone opened `/design` anywhere, a production deployment included. It now asks the
same rule as `/design/cellar-3d` and `/design/prototypes` (`lib/cellar-gallery-gate.ts`): open in local
development, or on a Vercel preview deployment that asked for it; closed on a production deployment whatever is
set, and closed on a production build that does not say where it runs. No gate in `server/env.ts` reads the flag
by itself any more; a test says so.

What followed from it:

- The ordinary end-to-end server is exactly "a production build that does not say where it runs", so `/design` is
  closed there. The gallery's specs in `e2e/smoke.spec.ts` now run against the server that declares itself a
  preview (the one the Smart Cellar gallery already uses), and a new spec proves the ordinary server shows the
  "not found" page. `e2e/storage-gallery.spec.ts` asserted the opposite ("open, as it always was") and is turned
  around. The weight measurement reaches `/design` on the preview server.
- **The new spec found a leak:** the closed page still answered with the title "Design system". The page's title
  is now only given where the page is open, as the two galleries under it already did.
- A closed `/design` answers with the "not found" page and a `noindex` tag, with status 200 because the page
  streams. That is how the two galleries behave today; it is not changed here.

Still not verified, as in the preflight (risk R25): that `VERCEL_ENV` reaches the app on the host. Without it the
page stays closed on a preview too, which blocks a reviewer and never a visitor.

## 4. What it does to the pages that exist

**Before and after, on identical test data.** The photographer (`BASELINE.md`) took every user-facing page twice:
once on a build with the old value, once on this pull request. 31 screens, English and Dutch, Maison and Noir, phone
(390 px) and desktop (1280 px): 289 pictures each time. The pictures were compared pixel by pixel.

| Theme  | Pictures | Identical | Differ | What differs                                                                              |
| ------ | -------- | --------- | ------ | ----------------------------------------------------------------------------------------- |
| Maison | 145      | 132       | 13     | Only what differs between any two runs (below). The control group: the token did not move |
| Noir   | 144      | 22        | 122    | 109 by the third ink alone; 13 are the Noir twins of the Maison pictures that differ      |

- The 13 Maison pictures are five screens that differ between any two runs, with or without this change. Two by
  content that is made anew each time: the invitation code on Friends and the account's address on Profile. Three
  by the moment of the picture: on Home and its empty state the round scan button of the tab bar sits a pixel or
  two higher or lower in the long picture, and behind the filter sheet two label photos had or had not loaded yet.
  Each was looked at.
- In the 109 Noir pictures the change is small text getting lighter: a median of 0.4% of a picture's pixels, at
  most 1.2%. The larger a pixel's change, the more surely it is lighter (97% of the pixels that moved by more than
  20 levels); what is darker is the picture format's ringing at the edge of a letter.
- The 22 identical Noir pictures are pages with no third-ink text in view (the "not found" page, several empty
  states on a desktop).

The pictures themselves are not in the repository (578 files); the comparison can be repeated with the commands in
§6.

**Accessibility, every page, both themes.** With `REDESIGN_AXE=1` the photographer ran the automated WCAG 2.1 A and
AA rules on each page as it stood: 240 page views (31 screens in two languages, two themes and two sizes, the
empty states and the signed-out page among them). **No violation on any of them.** As a control the Noir pages were
audited on the old value in Dutch: 60 page views, one failing page (Friends, phone and desktop, the fault of §2).
Automated rules find about a third of what an accessibility review finds; this is the automated part, and each
screen gets its own check in its own phase.

**The design system's own pictures.** 66 of the visual regression pictures were retaken: 64 in Noir (every section
and prototype with third-ink text, phone and desktop) and the Motion section in Maison (the two tiles of §2). Every
retaken picture was compared with the one before; four more that had changed only by rendering noise in one corner
were put back. Without retaking, the suite also passed: the change is under its 1% threshold, which is why the
pictures were retaken on purpose rather than left to drift.

**Weight.** Unchanged: JavaScript shared by every page 321,628 bytes; the stylesheet of every route 26,044 bytes
(two bytes more than in the preflight); no route's JavaScript moved. Raw figures: `phase-2a/weight.json`.

## 5. Checks

| Check                                                               | Result                                                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`     | passes: 2,824 unit tests in the web app, 79 of them new                              |
| Architecture: inventory, impact, `vitest run src/server/system`     | inventory unchanged; no structural change; 27 passed; register 1.23.4                |
| Production build                                                    | builds                                                                               |
| Design suite (pictures, accessibility, behaviour of the prototypes) | 156 passed, 14 skipped by design, before and after the pictures were retaken         |
| End-to-end, locally: `smoke`, `friends`, `flows`, the gallery gate  | 90 passed on phone and desktop; the Smart Cellar gallery's gate specs pass with them |
| The new sweep, `a11y-themes`: every page in both themes             | 4 passed (phone and desktop: a filled household, then the empty states and sign-in)  |
| The whole end-to-end suite in CI on this branch (by hand)           | green on `a299d48`: 1,522 passed, 223 skipped by design, 1 passed on its second try  |

The one test that needed its second try is `storage-gallery.spec.ts`, "a glass door does not get in the way of
choosing a bottle", on the phone project: it ran into its 30 second limit (30.9 s), then passed in 26.8 s. It draws
a 3D scene with software WebGL; on `main` the same test took 19 to 21 seconds in the two runs before this one. This
pull request changes neither that test nor the scene it draws (the two edits to that file are the gate tests for
`/design`). It is recorded here because a test with that little room will fail a run one day: the remedy is a
longer limit for the 3D specs on the phone project, which belongs to the Smart Cellar work, not to this phase.

## 6. Repeating the comparison

```bash
cd apps/web && pnpm build
REDESIGN_BASELINE=1 REDESIGN_AXE=1 SIZES=phone,desktop SHOTS_DIR=/some/dir \
  pnpm exec playwright test redesign-baseline --project=desktop --workers=1 --trace off
```

Once on the commit before a change and once after, with a different `SHOTS_DIR`; `axe.json` in that directory holds
what the accessibility rules found. Narrow it with `THEMES=dark`, `LOCALES=nl`, `SCREENS=friends`.

## 7. Open after 2a

- `VERCEL_ENV` on the host (R25): the owner can confirm it by opening `/design` on this pull request's preview
  while signed in to the host, without signing in to CELLR.
- Five screens photograph differently on every run (§4). Pinning the invitation code and the account's address,
  and waiting for the last picture, would make later before-and-after comparisons exact for them too: proposed
  for 2b, where the shell changes on every page.
- The new sweep was not run against the old value by itself (that needs another build). What shows it would have
  failed there is the control of §4: the same rules on the same page of the same household.
- The status of a closed gallery page is 200 with the "not found" page (§3). Harmless, but a plain 404 would be
  cleaner; it needs a change to how those pages are served and is not a presentation change.
