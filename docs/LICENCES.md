# Licences of what CELLR ships

Every font, icon, picture, 3D model, sound, piece of code and wine data source that reaches people through the web app
or the iPhone app, its licence, whether that licence allows commercial use, and the attribution that is still missing.

**This is an inventory, not legal advice.** It records what the repository shows. **Unverified** means it could not be
proven from the repository. A lawyer, or the source itself, decides those. The owner decides what to do about a gap.

Refresh the code part with `pnpm --filter @cellr/web licenses list --prod` and
`pnpm --filter @cellr/mobile-expo licenses list --prod`. Those lists also include build tools that never reach a
device.

## 1. Summary of what is missing

| #   | Gap                                                                                                                                                                                                                                                                                                                                                                         | Where                       | Licences that ask for it                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------- |
| L1  | **No "Open-source licences" page or screen.** The web app and the iPhone app ship third-party code and fonts whose licences ask that their copyright notice and licence text go with every copy. Neither app shows them, and the web app serves no notices file either.                                                                                                     | Web app, iPhone app         | MIT, ISC, BSD-2/3-Clause, Apache-2.0, OFL-1.1 (fonts); not 0BSD |
| L2  | **The self-hosted OCR files are served without their licence.** `/ocr/<version>/` (copied by `apps/web/scripts/ocr-assets.mjs`) holds tesseract.js, its WebAssembly core and the English model, without a LICENSE or NOTICE file next to them.                                                                                                                              | Web app, label reading      | Apache-2.0 §4 (tesseract.js, tesseract.js-core)                 |
| L3  | **Origin of the CELLR logo unverified.** Who made it, and whether CELLR holds all rights to it (also for a trademark), is not recorded. The icons and launch screens are made from it.                                                                                                                                                                                      | Both apps, store listing    | —                                                               |
| L4  | **Label artwork in bottle pictures unverified.** People's own photos and shared 2D bottle pictures show producers' label designs and trademarks. Whether showing them to others needs more than the consent people give is not established.                                                                                                                                 | Shared bottle pictures (§5) | — (copyright and trademark of third parties)                    |
| L5  | **X-Wines: third-party rights.** CC0 waives the publishers' own rights in the dataset, their EU database right included (CC0 §1 and §2). §4(c) says the rights of other people are not cleared: those of the sites the data came from, their database rights among them. Whether the owner's written permission covers those is recorded only in the owner's own documents. | Catalogue, ratings (§6)     | — (`SOURCE_RIGHTS_REGISTER.md` §1, §1b)                         |

L1 and L2 are small, code-only fixes. One option is a generated notices file, served on the web and bundled in the
app, with a link from Profile and from `/about`. L3–L5 are for the owner.

## 2. Fonts

| Font                                                     | Where                                                                                             | Licence                                  | Commercial use                                | Attribution                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Geist** (Vercel)                                       | Web: `@fontsource-variable/geist`, self-hosted. iPhone: `@expo-google-fonts/geist`, in the bundle | OFL-1.1                                  | Allowed (the font may not be sold on its own) | The copyright notice and the OFL must go with the font files. Missing (L1)                      |
| **Instrument Serif** (Instrument)                        | Web: `@fontsource/instrument-serif`. iPhone: `@expo-google-fonts/instrument-serif`                | OFL-1.1                                  | Allowed (the font may not be sold on its own) | As above. Missing (L1)                                                                          |
| Geist and Instrument Serif on the promo website          | `apps/site`: the same two packages, self-hosted                                                   | OFL-1.1                                  | Allowed                                       | Served with the site at `/licences.txt`, together with three.js (MIT)                           |
| Georgia                                                  | Named in the iPhone app's SVG bottle (`apps/mobile-expo/src/ui/bottle.tsx`)                       | —                                        | —                                             | Not shipped: iOS draws it from its own system fonts                                             |
| Material Symbols (`@expo-google-fonts/material-symbols`) | Pulled in by an Expo package, not imported by CELLR                                               | Apache-2.0 (package: MIT and Apache-2.0) | Allowed                                       | Whether it ends up in the iPhone bundle is **unverified**. If it does, its notice belongs in L1 |

## 3. Icons

| Icons                                   | Where                                                               | Licence                                       | Commercial use                                                                                                                                             | Attribution                                       |
| --------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **Lucide** (`lucide-react`)             | Web app                                                             | ISC; part of the set comes from Feather (MIT) | Allowed                                                                                                                                                    | The licence notice goes with copies. Missing (L1) |
| **SF Symbols** (through `expo-symbols`) | iPhone app (tab bar, buttons); drawn by iOS, no image files shipped | Apple's SF Symbols licence                    | Allowed in apps for Apple platforms. Not allowed in logos or trademarks. Exact terms **unverified** here: read Apple's licence before the store submission | None required as far as known (**unverified**)    |
| CELLR's own app and PWA icons           | `apps/web/public/icons/`, `apps/mobile-expo/assets/icon*.png`       | Made from the CELLR logo                      | See L3                                                                                                                                                     | —                                                 |

## 4. Pictures, 3D and sound

| What                                                        | Where                                                                                               | Origin                                                                                                                                             | Licence or rights                               |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| CELLR logo                                                  | `brand/cellr-logo.png`, `apps/web/public/brand/`, `apps/mobile-expo/assets/brand/`                  | Added in October 2026 ("Brand: use the CELLR logo"). Maker **unverified** (L3)                                                                     | **Unverified** (L3)                             |
| Launch screens                                              | `apps/web/public/splash/`, `apps/mobile-expo/assets/splash-*.png`                                   | Made for CELLR from the logo; the filling glass in #411. How they were made is **unverified**                                                      | Follows the logo (L3)                           |
| Rack Builder card stills (14)                               | `apps/web/public/builder/templates/`                                                                | Rendered by CELLR's own 3D renderer (`docs/sprints/smart-cellar-3d/SPRINT-3-REPORT.md`)                                                            | CELLR's own work                                |
| 3D bottles, racks, fridges and rooms                        | `apps/web/src/features/cellar/three/`, `storage3d/`, `apps/mobile-expo/src/features/places/rack3d/` | **No model files.** Every shape is built in code with three.js. The lighting is three.js's procedural `RoomEnvironment`, with no image or HDR file | three.js: MIT (L1)                              |
| Sounds                                                      | —                                                                                                   | **None.** Neither app ships an audio file or plays sound. The iPhone app uses haptics only                                                         | —                                               |
| Screenshots and sprint images                               | `docs/`, `apps/web/e2e-design/__screenshots__/`                                                     | Pictures of CELLR itself, for development                                                                                                          | In the public repository, but not in either app |
| Test label `docs/mobile/fixtures/label-cuvee-protocole.svg` | `docs/`                                                                                             | A made-up label for tests                                                                                                                          | Not shipped                                     |

## 5. People's own content and shared pictures

| What                                                     | Rights CELLR has, as the texts say                                                                                                                                                                                                     | Open                                                                                                                                                       |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Label photos, notes and profile photos                   | The terms: what people add stays theirs. They allow CELLR to store it, show it to the people they share it with, and process it for the features they use (`legal.terms` in `apps/web/messages/`)                                      | The label design in a photo belongs to the producer (L4)                                                                                                   |
| Bottle photos shared for a 2D bottle picture             | Explicit consent per submission (migration 0028, `bottle_photo_submissions.consent_granted_at`): "CELLR may use these photos to make a 2D bottle picture of this wine and show that picture in the app, to everyone who has this wine" | The label design in the picture (L4). Whether the consent covers use outside the app (the store listing, the website) is **unverified**, and not as worded |
| AI output (wine profiles, valuations, Sommelier answers) | Generated by OpenAI for CELLR. Whose output it is, is set by OpenAI's terms for its API: **unverified** here                                                                                                                           | —                                                                                                                                                          |

## 6. Wine data

The source of truth for rights is `docs/sprints/wine-intelligence-mega/SOURCE_RIGHTS_REGISTER.md`. A provider's
records reach people only when its rights are verified, display and commercial use are allowed, and its search scope
is public (`catalog_providers`, `docs/CATALOG.md`). A wine page then credits it, with its licence and
attribution (`wine_source_notices`, migration 0040).

| Source                                             | Licence                                                                                                   | Commercial use                                                                            | Attribution                                                                                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **X-Wines** (de Azambuja, Morais and Filipe, 2023) | CC0 1.0, plus the owner's written permission for commercial use of the records and ratings (register §1b) | Allowed by the written permission, not by CC0 alone (register §1). Third-party rights: L5 | Not required by CC0. The citation is given on `/about/ratings` and next to search results. Its rollout state: `docs/sprints/ratings/ACTIVATION.md` |
| **LWIN** (Liv-ex)                                  | A CC BY page that conflicts with Liv-ex's website and membership terms                                    | **Blocked**: not imported, not shown (register §2)                                        | —                                                                                                                                                  |
| WineAPI.io                                         | Free tier non-commercial                                                                                  | Not used (`docs/sprints/sprint-004a/REPORT.md`)                                           | —                                                                                                                                                  |
| CELLR's own catalogue                              | CELLR's own data: wines admins verified, and labels and scans people added under the terms                | CELLR's own                                                                               | —                                                                                                                                                  |
| Test fixtures                                      | Made up for tests (register §3)                                                                           | Not shipped                                                                               | —                                                                                                                                                  |

## 7. Code that reaches a device

Below is what the production dependency lists name. Most packages are MIT. All of these licences allow commercial use,
and each asks that its notice go with copies (L1).

| Licence                                      | Notable packages                                                                                                                           | Where it runs                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| MIT                                          | React, Next.js, Expo and React Native, three.js, @react-three/fiber, motion, supabase-js, TanStack Query, next-intl, zod, clsx             | Both apps                         |
| ISC                                          | lucide-react                                                                                                                               | Web app                           |
| Apache-2.0                                   | tesseract.js and tesseract.js-core (served from `/ocr/`, L2), class-variance-authority, idb-keyval                                         | Web app                           |
| BSD-3-Clause, BSD-2-Clause                   | intl-messageformat, source-map-js, webidl-conversions and others                                                                           | Both apps                         |
| 0BSD                                         | tslib. 0BSD asks for no notice; listing it is a courtesy                                                                                   | Both apps                         |
| OFL-1.1                                      | The fonts (§2)                                                                                                                             | Both apps                         |
| English OCR model (`@tesseract.js-data/eng`) | The package says MIT. The model comes from the Tesseract project, whose model files are Apache-2.0 there (**unverified** from the package) | Web app, served from `/ocr/` (L2) |

These run on the server or at build time only. They are not handed to anyone, so they need nothing in the apps:

- web-push (MPL-2.0);
- sharp with libvips (Apache-2.0 and LGPL-3.0-or-later), which makes the small version of a bottle picture on our server
  (a dependency of `apps/web`) and comes with Next.js;
- caniuse-lite (CC-BY-4.0), the browser list used at build time;
- node-forge (BSD-3-Clause or GPL-2.0, at the user's choice), lightningcss (MPL-2.0) and argparse (Python-2.0) in the Expo build tools.

If one of them ever ships in a client bundle, it moves to the table above.
