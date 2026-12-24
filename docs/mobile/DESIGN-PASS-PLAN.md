# The design pass for iPhone: plan

**Status:** a plan, 2026-12-24, read from `origin/main` after #331. Nothing is built by it. The gap list per screen
is in [WEB-LOOK.md](WEB-LOOK.md); the numbers below (G1, W4 …) point there.

The owner decided: all functionality first (now nearly complete), then one complete design pass that matches the web
app, then a public welcome page, quick intro screens in the app and, later, a simple public website. The welcome
page and the website are web work of their own; the app's intro screens share their words and pictures.

**Until the owner has finished testing this morning's build, nothing visual is merged.** Step 1 starts after that.

## 1. The parked branches

Each branch also carries old copies of #301 and #302, which main has in squashed form. **Do not merge a branch**:
take its own last commit onto a new branch from main. A test apply (`git merge-tree`) against main on 2026-12-24:

| Branch                     | Own commit                    | What it holds                                                                                                   | Verdict                                                                                                                                                                                                                                                                                                                                              |
| -------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feat/mobile-look-cellar`  | `27397575`                    | The grid of wine cards, with the list as the second view (C1); `wine-card.tsx`                                  | **Fits.** Two conflicts: `cellar-screen.tsx` (main changed two lines there since) and the register version                                                                                                                                                                                                                                           |
| `feat/mobile-look-places`  | `08953280`                    | The rack with round slots, the ring and the dot map (P1)                                                        | **Fits.** Main has not touched its three files since; only the register version conflicts. It does not open places in place (P2)                                                                                                                                                                                                                     |
| `feat/mobile-look-touches` | `09351aaa` (work in progress) | The found wine on its stage in the scan review (A3); a profile header with a letter; an onboarding welcome card | **Partly.** The scan review's stage fits and applies cleanly. The profile header's idea fits, but its letter avatar is overtaken by the photo avatar from #312 (`avatar-editor.tsx`), and it conflicts: redo it on that. The welcome card is overtaken: the web's onboarding is the sign-in shell (O1), and the intro screens replace a welcome card |

`feat/mobile-look-home` and `feat/mobile-look-wine` were merged as #301 and #302. All five branches can be deleted
once their parts are taken over; that is the owner's call.

## 2. Your choices

Six choices were open. Five are still needed; one is not. Each can be answered with a letter.

**1. Icons.** Should the app use iPhone's own icons, or the web's own drawn icons?

- A. iPhone's own icons, made as thin as the web's. A few hours.
- B. The web's own drawings, redrawn for the app. Several days.
- **Advice: A.** They look at home on an iPhone and come close to the web. B can follow later if they still stand out.

**2. "Saved" messages.** When you save or remove something, how should the app say so?

- A. A small banner that comes and goes at the bottom, as on the web.
- B. As now: a short line in the screen itself.
- **Advice: A.** It is what web users know, and VoiceOver still reads it out. A few hours.

**3. Light and dark.** Should you be able to choose light or dark in the app?

- A. No: the app follows the iPhone's own setting, as now.
- B. Yes: light, dark or automatic in Profile, kept on this phone only.
- **Advice: A for now.** Nothing new is stored, and iPhone users switch in Control Centre. B is about a day, later.

**4. The top of a wine's page.** Should back and the heart float as round buttons over the bottle, as on the web?

- A. Yes, as on the web. Swiping back still works.
- B. No: keep iPhone's usual bar at the top.
- **Advice: A.** The bottle on its stage is the page's best part, and the bar covers it. About a day.

**5. The heart on a wine's card.** In the cellar, may you tap the heart on a card to make it a favourite?

- A. Yes, as on the web.
- B. No: only on the wine's own page, as now.
- **Advice: A.** It saves a tap, and it uses the same save as the wine's page. A few hours.

**6. A profile button on Home.** Should Home get a round profile button at the top right, as on the web?

- **No longer needed.** Profile is a tab of its own in the app, so the button would lead to the same place twice.
  Unless you want it, it stays out.

## 3. The work, in small pull requests

Each step is one pull request that can be merged by itself, leaves every screen good to use, and goes to the owner
for a look on the phone. Shared parts come first, so every later screen starts closer to the web. Every step updates
the register (`apps/web/src/server/system/registry.ts`), changes no write, session or API, and adds no dependency.

| Step | Pull request                                                         | Rows (WEB-LOOK)                  | Size | Waits for                         |
| ---- | -------------------------------------------------------------------- | -------------------------------- | ---- | --------------------------------- |
| 1    | Cards, section headers and the phase pill                            | G16, G5, G6                      | S    | The owner's test of today's build |
| 2    | Buttons, chips, the switch and empty states                          | G7, G17, G10                     | S    |                                   |
| 3    | Sheets and page headers                                              | G8, G4                           | M    |                                   |
| 4    | The tab bar and the icons                                            | G1, G3                           | M    | Choice 1                          |
| 5    | "Saved" messages and loading shapes                                  | G11, G9                          | M    | Choice 2                          |
| 6    | Home                                                                 | H2, H5–H8                        | S    |                                   |
| 7    | The cellar: cards from the parked branch, then the header and switch | C1, C2, C3, C4                   | M    | Choice 5                          |
| 8    | A wine's page, the top                                               | W1, W2, W3, W4                   | M    | Choice 4                          |
| 9    | A wine's page, the rest                                              | W5, W7, W10, then W8 per section | L    | Split into two or three           |
| 10   | Taking a bottle out, and Places (the rack from the parked branch)    | T1, P1, P2                       | M    |                                   |
| 11   | Add, scan and Bulk Scan                                              | A2, A3, A4, A7, then A5, B1, B2  | M    |                                   |
| 12   | Insights, my ratings, taste, wishlist, history                       | I1–I5, Y1                        | M    |                                   |
| 13   | Profile, household and consent                                       | R1, R5, R7 (and G14 if 3 is B)   | S    | Choice 3                          |
| 14   | Friends and blocking                                                 | F1                               | S    | #314 merged                       |
| 15   | Onboarding, sign-in, the logo and the intro screens                  | G13, O1, O2, O3                  | M    | The intro screens' words agreed   |
| 16   | Motion, only if it is cheap                                          | G12, G15                         | L    | What Expo Go 58 can do            |

Not planned: H1 (needs a cut picture from the server), P4 and the Sommelier's tab (not v1), a real blur (a new
dependency).
