# CELLR for iPhone: store submission pack (WP9)

Everything App Store Connect asks for that can be prepared without an Apple account or a build. It extends
[NATIVE-APP-PLAN.md](NATIVE-APP-PLAN.md) §4 (requirements), §5 (the TestFlight path) and §6 (owner decisions); it
does not repeat them. Checked 2026-12-23 against Expo SDK 58 and Apple's pages linked in each section, and
2026-12-24 against the code on `main` (§9; Apple's pages were not read again).

Rules this file keeps: the repository is public, so it names no team, account, address, host, project or price. The
reviewer's e-mail address and PIN go only into App Store Connect, never here. Store texts describe only what the
iPhone v1 does: no Sommelier, no Friends, no Premium, no analytics. EU stores only (D3).

**The name and the bundle identifier are not final.** `CELLR` stands in every text below as a working name, and the
identifier in `app.config.ts` is a working value that is to be replaced. Nothing is registered under the name, and no app
record is made, until the owner confirms both. If the name changes: `src/config/app-name.json`, §2 and §5 here, the
counts in §2, and the web's texts.

Status words: **done** (in the code on `main` or in this pull request), **open** (agent work still to do), **needs
owner**, **needs build** (only a signed build or an App Store Connect upload can prove it), **unverified** (not
provable from the code).

## 1. The app's configuration (`apps/mobile-expo/app.config.ts`)

| Item                                   | What the config says                                                                                                                   | Why                                                                                                                                                                                                     | Source                                                                                                                                                                                                                             | Status                      |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Bundle identifier                      | A placeholder in `src/config/app-name.json`; no build starts with it (`build-check.ts`). `.dev` and `.preview` variants                | The owner decides it before the app record is made: after the first upload it can never change (D3)                                                                                                     | NATIVE-APP-PLAN.md §6                                                                                                                                                                                                              | needs owner                 |
| Devices                                | iPhone only (`supportsTablet: false`), portrait                                                                                        | The plan's v1 is an iPhone app                                                                                                                                                                          | [Expo config: `ios.supportsTablet`](https://docs.expo.dev/versions/v58.0.0/config/app/#supportstablet)                                                                                                                             | done                        |
| Camera permission                      | One sentence that says when and why, in English and Dutch (`CAMERA_TEXT`, written per language through `locales`)                      | Guideline 5.1.1(ii); the system shows the phone's own language                                                                                                                                          | [Expo localization](https://docs.expo.dev/guides/localization/), [App Review Guidelines 5.1.1](https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage)                                               | done; strings need build    |
| Photo library permission               | Removed (`photosPermission: false` deletes the key)                                                                                    | The app picks one image with the system picker, which needs no permission (`src/device/camera.ts`); guideline 5.1.1(iii) prefers it                                                                     | [Expo ImagePicker](https://docs.expo.dev/versions/v58.0.0/sdk/imagepicker/): "No permissions request is necessary for launching the image library"; `@expo/config-plugins` `applyPermissions` deletes a key whose value is `false` | done; picker needs device   |
| Microphone, Face ID                    | Removed (`microphonePermission: false` for the picker and for `expo-camera`, whose default would write one; `faceIDPermission: false`) | The app records no sound and uses no biometrics                                                                                                                                                         | Plugin sources in `node_modules`                                                                                                                                                                                                   | done                        |
| Name under the icon                    | `CFBundleDisplayName` from `src/config/app-name.json`, per language                                                                    | One source for the name, which is not final                                                                                                                                                             | Expo localization                                                                                                                                                                                                                  | done; name needs owner      |
| Mixed localisations                    | `CFBundleAllowMixedLocalizations: true`                                                                                                | Lets iOS use the Dutch InfoPlist.strings                                                                                                                                                                | Expo localization                                                                                                                                                                                                                  | done                        |
| Export compliance                      | `usesNonExemptEncryption: false`, so `ITSAppUsesNonExemptEncryption` is `NO`                                                           | HTTPS, the system keychain and, for the saved cellar, AES from iOS's own CryptoKit: encryption within the operating system, which Apple exempts; without the key App Store Connect asks on every upload | [ITSAppUsesNonExemptEncryption](https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption)                                                                                 | done                        |
| Icon                                   | `assets/icon.png` (light), `icon-dark.png`, `icon-tinted.png`: 1024 px, square, no transparency, from `pnpm icons`                     | iOS 18 Home Screen states                                                                                                                                                                               | [Expo app icons](https://docs.expo.dev/develop/user-interface/app-icons/)                                                                                                                                                          | done; rendering needs build |
| Splash                                 | The glass in ink on Maison's canvas, in bone on Noir's when the phone is dark (`splash-icon.png`, `splash-icon-dark.png`, 100 pt wide) | Matches the app's light and dark themes (`src/ui/theme.ts`)                                                                                                                                             | [Expo SplashScreen](https://docs.expo.dev/versions/v58.0.0/sdk/splash-screen/)                                                                                                                                                     | done; needs build           |
| Privacy manifest: tracking             | `NSPrivacyTracking: false`, no tracking domains                                                                                        | No tracking SDK and no advertising (`package.json`)                                                                                                                                                     | [Expo Apple privacy](https://docs.expo.dev/guides/apple-privacy/)                                                                                                                                                                  | done                        |
| Privacy manifest: required-reason APIs | UserDefaults `CA92.1`, FileTimestamp `C617.1` and `3B52.1`, SystemBootTime `35F9.1`, DiskSpace `E174.1`                                | See below                                                                                                                                                                                               | Apple's [reason codes](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitypereasons)                                                              | done; needs first upload    |
| Privacy manifest: collected data       | The nine types of §3, linked, not tracking, app functionality                                                                          | Matches the App Privacy answers                                                                                                                                                                         | Apple's [collected data types](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacycollecteddatatypes/nsprivacycollecteddatatype)                                                         | done                        |

**Where the reasons come from.** Expo's guide says App Store Connect does not read every `PrivacyInfo.xcprivacy` of a
static CocoaPods dependency, so the app repeats them. The dependencies' own manifests in `node_modules` declare:

| Dependency                            | API category                | Reasons it declares | In the app's manifest                                                                                                                       |
| ------------------------------------- | --------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `expo-constants`, `expo-localization` | UserDefaults                | CA92.1              | CA92.1                                                                                                                                      |
| `react-native` (React, cxxreact)      | FileTimestamp, UserDefaults | C617.1, CA92.1      | both                                                                                                                                        |
| `react-native` (timing)               | SystemBootTime              | 35F9.1              | 35F9.1                                                                                                                                      |
| `expo-file-system`                    | FileTimestamp               | 0A2A.1, 3B52.1      | 3B52.1, for the size of a backup file the person picks (`src/device/backup-file.ts`, since #351); not 0A2A.1, which only an SDK may declare |
| `expo-file-system`                    | DiskSpace                   | E174.1, 85F4.1      | E174.1 only: 85F4.1 is for showing free space to the person, which the app never does                                                       |

From outside npm come the pods of `expo-image`: `SDWebImage` declares FileTimestamp C617.1, and its AVIF, SVG and WebP
coders have no manifest (their repositories, read 2026-12-24). The other native packages declare nothing. That includes
`react-native-reanimated` and `react-native-worklets`, which are built in as peers though the app uses neither.
`src/config/privacy-manifest.test.ts` holds this list: a new native package, a changed manifest or a new file in `src/api`
fails there until somebody has looked.

**Unverified until a build:** App Store Connect's own verdict. It e-mails a missing reason after the upload; the plan's
acceptance asks for no such e-mail.

**Proven without a build** (2026-12-24, `pnpm --filter @cellr/mobile-expo exec expo config --type introspect`): the
resolved Info.plist has `NSCameraUsageDescription` with the English text, `CFBundleDisplayName`,
`CFBundleAllowMixedLocalizations`, `CFBundleLocalizations` (`en`, `nl`), `ITSAppUsesNonExemptEncryption: false`, https alone
(`NSAllowsArbitraryLoads: false`), no background modes, no entitlements and no associated domains, and **no** photo library, microphone or Face
ID key; the splash storyboard has the glass at 100 pt; `locales` has `en` and `nl`. The InfoPlist.strings files, the
asset catalogue and the aggregated `PrivacyInfo.xcprivacy` are written by prebuild, so only a build shows them.

## 2. Store texts

Limits from Apple's [platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information)
and [app information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information):
name 2 to 30 characters, subtitle 30, promotional text 170, description 4,000, what's new 4,000, keywords 100 bytes
(comma separated). Counts below were made with `String.length` and, for keywords, UTF-8 bytes.

Keywords follow [Apple's advice on search](https://developer.apple.com/app-store/search/) (read 2026-12-28): commas without
spaces, a space only inside a phrase ("op dronk"), no word of the name or the subtitle again ("wine", "cellar" and
"wijnkelder" are in the subtitle and count from there), and no other app's name. "op" also stands in the Dutch subtitle: the
phrase is kept whole, because that is how people say it.

The name is a working name (see the top of this file). The texts promise only what v1 does today. The label reading is described as reading, not as "AI identifies any wine",
and the consent step is mentioned because the code asks (#298, merged).

### Categories

Primary **Food & Drink**, secondary **Lifestyle** ([categories](https://developer.apple.com/app-store/categories/)).
Owner confirms.

### English (U.K. or U.S., owner's choice of primary language, D3)

| Field            | Text                                                                                                                                                  | Count     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Name             | CELLR                                                                                                                                                 | 5         |
| Subtitle         | Your wine cellar, in order                                                                                                                            | 26        |
| Promotional text | Photograph a label to add a wine, see which bottles are ready to drink, and know where every bottle is: on your own, or together with your household. | 149       |
| Keywords         | inventory,bottles,label,scanner,vintage,tasting,notes,collection,storage,rack,household,fridge,stock                                                  | 100 bytes |
| What's new       | The first version of CELLR for iPhone.                                                                                                                | 38        |

Description (1,484 characters):

```text
CELLR keeps your wine cellar in order: what you have, where it is, and when to open it.

ADD A WINE IN SECONDS
Photograph the front label and CELLR reads it and suggests the matching wine, from your own cellar or the catalogue. Check the details, say how many bottles, and save. No label at hand? Search the catalogue or add the wine by hand.

SEE WHAT TO OPEN
Home suggests a bottle for tonight and lists the ones to open first, from each wine's drinking window.

KNOW WHERE EVERY BOTTLE IS
Describe your places, from a wine fridge to a rack in the cellar, with their spots. See each place as a list or as a map, and move bottles between spots.

YOUR WHOLE CELLAR
Search by name, and filter by type, country, vintage, place, or what is ready to drink. Each wine has its own page with its bottles, where they are, and what you paid.

OPEN, TASTE, REMEMBER
Mark a bottle as opened and write a tasting note with a star rating. Your history keeps every bottle you opened.

SHARE WITH YOUR HOUSEHOLD
Invite the people you live with by a code, and keep one cellar together. You can belong to more than one household.

YOURS TO KEEP OR DELETE
Sign in with a code sent to your e-mail address. Choose English or Dutch. Light and dark appearance follow your iPhone. You can delete your account in the app.

Label photos are sent to an AI service to be read, and a wine's details when you ask for its profile or value. CELLR asks for your permission first. You must be 18 or older to use CELLR.
```

### Dutch

| Field            | Text                                                                                                                                               | Count    |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Name             | CELLR                                                                                                                                              | 5        |
| Subtitle         | Je wijnkelder op orde                                                                                                                              | 21       |
| Promotional text | Fotografeer een etiket om een wijn toe te voegen, zie welke flessen op dronk zijn en weet waar elke fles ligt: alleen, of samen met je huishouden. | 146      |
| Keywords         | wijn,wijnklimaatkast,klimaatkast,wijnvoorraad,op dronk,flessen,etiket,scanner,jaargang,wijnrek                                                     | 94 bytes |
| What's new       | De eerste versie van CELLR voor iPhone.                                                                                                            | 39       |

Description (1,617 characters):

```text
CELLR houdt je wijnkelder op orde: wat je hebt, waar het ligt en wanneer je het opent.

EEN WIJN TOEVOEGEN IN SECONDEN
Fotografeer het voorste etiket en CELLR leest het en stelt de passende wijn voor, uit je eigen kelder of de catalogus. Controleer de gegevens, kies het aantal flessen en bewaar. Geen etiket bij de hand? Zoek in de catalogus of voeg de wijn met de hand toe.

ZIEN WAT JE OPENT
Thuis stelt een fles voor vanavond voor en toont welke je het eerst opent, op basis van het drinkvenster van elke wijn.

WETEN WAAR ELKE FLES LIGT
Beschrijf je plekken, van een wijnklimaatkast tot een rek in de kelder, met hun vakken. Bekijk elke plek als lijst of als plattegrond en verplaats flessen tussen vakken.

JE HELE KELDER
Zoek op naam en filter op soort, land, jaargang, plek of wat op dronk is. Elke wijn heeft een eigen pagina met de flessen, waar ze liggen en wat je betaalde.

OPENEN, PROEVEN, ONTHOUDEN
Markeer een fles als geopend en schrijf een proefnotitie met sterren. Je geschiedenis bewaart elke fles die je opende.

DELEN MET JE HUISHOUDEN
Nodig de mensen met wie je woont uit met een code en houd samen één kelder bij. Je kunt bij meer dan één huishouden horen.

VAN JOU, OM TE HOUDEN OF TE WISSEN
Log in met een code die naar je e-mailadres wordt gestuurd. Kies Nederlands of Engels. Licht en donker volgen je iPhone. Je kunt je account in de app verwijderen.

Etiketfoto's worden naar een AI-dienst gestuurd om ze te lezen, net als de gegevens van een wijn als je om het profiel of de waarde ervan vraagt. CELLR vraagt je eerst om toestemming. Je moet 18 jaar of ouder zijn om CELLR te gebruiken.
```

**Claims to check on the release candidate before entering them** (each is in v1's code today, but the owner sees them
on a device first):

- "reads it and suggests the matching wine": `src/features/add/scan-review.tsx`, `POST /scans` ranks the household's
  wines and the catalogue (`src/api/scan.ts`).
- "a bottle for tonight and the ones to open first, from each wine's drinking window": Home's "Tonight" and "Time
  to open" (`src/features/home/model.ts`, from `GET /home`, which makes no AI call).
- "as a list or as a map": `src/features/places/view-toggle.tsx`, `spot-map.tsx`.
- "filter by type, country, vintage, place, or what is ready to drink": `src/features/cellar/filter-sheet.tsx`
  (favourites too); a facet shows only when the cellar has more than one value of it.
- "what you paid": shown on the wine page only if the bottle has a price.
- "asks for your permission first": `src/scan/consent-gate.ts` before a photo, `src/features/cellar/ai-ask.tsx` before a
  profile or a value. One permission covers all three (`aiConsent.wine`).
- "write a tasting note with a star rating": `src/features/cellar/tasting-sheet.tsx`; stars go in tenths (#349).
- "move bottles between spots": by choosing the new spot (`src/features/places/move-screen.tsx`) or by dragging (#363).
- "you can delete your account in the app": Profile > Delete my account, and during onboarding (#343).
- "sign in with a code sent to your e-mail address": true for a stranger only when sign-up is open. The owner has
  decided that it opens at the public release ([OPEN-SIGNUP.md](../OPEN-SIGNUP.md)). Until that day the app says that
  the address is not on the list yet (§9).

The texts make no claim about accuracy, the size of the catalogue or how good a value or a suggestion is.

## 3. App Privacy answers (App Store Connect, "App Privacy")

Source: [App privacy details](https://developer.apple.com/app-store/app-privacy-details/). Every type below is
**linked** to the person (stored under their account id or their household; for the last, see its row), used for **App
Functionality** only, and **not used for tracking**. None meets all four criteria for optional disclosure, because each is kept beyond the
request that sends it.

| Data type (Apple's name)         | What, in CELLR                                                                                                                                                                                                                                                                                                                                                                                                                                     | Linked | Purpose           | Proof in the code                                                                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contact Info: Email Address      | The sign-in address; the e-mail with the code                                                                                                                                                                                                                                                                                                                                                                                                      | Yes    | App Functionality | `apps/mobile-expo/src/auth/supabase-gateway.ts` (`signInWithOtp`), `src/api/me.ts` (`DELETE /me { email }`)                                               |
| Contact Info: Name               | The display name the person types in onboarding or Profile                                                                                                                                                                                                                                                                                                                                                                                         | Yes    | App Functionality | `src/api/me.ts` (`PATCH /me { displayName }`); `profiles` (migration `20261010000002`)                                                                    |
| User Content: Photos or Videos   | Label photos and their small copies, kept for the household, also when reading fails; a profile photo, when the person sets one                                                                                                                                                                                                                                                                                                                    | Yes    | App Functionality | `src/api/scan.ts` (`POST /scans`), `src/api/photos.ts` (`POST /images`), `src/api/me.ts` (`PUT /me/avatar`); private buckets (migration `20261010000005`) |
| User Content: Customer Support   | Feedback the person sends, with an optional coarse device line they tick; a report of someone else's content, with a reason and optional words                                                                                                                                                                                                                                                                                                     | Yes    | App Functionality | `src/api/feedback.ts`, `src/api/safety.ts`, `src/features/account/feedback-screen.tsx`, `apps/web/src/app/api/v1/feedback/route.ts`                       |
| User Content: Other User Content | Wines and bottles, places and spots, tasting notes and scores, wishlist and favourites, taste preferences, gifts and occasions, one's own value for a wine, households and invite codes; whether the wines they add may help the shared wine list                                                                                                                                                                                                  | Yes    | App Functionality | `src/api/bottles.ts`, `places.ts`, `tastings.ts`, `households.ts`, `wines.ts`, `wishlist.ts`, `taste.ts`, `extras.ts`, `insight.ts`, `contribution.ts`    |
| Purchases: Purchase History      | What a bottle cost, when and where it was bought (`purchase_price_cents`, `purchased_at`, `purchased_from`), which the person types                                                                                                                                                                                                                                                                                                                | Yes    | App Functionality | `src/api/bottles.ts` (add and edit a bottle); `bottles` (migration `20261010000004`)                                                                      |
| Identifiers: User ID             | The account's id, which every row is keyed on                                                                                                                                                                                                                                                                                                                                                                                                      | Yes    | App Functionality | `src/auth/session.ts`, `src/api/client.ts` (bearer token)                                                                                                 |
| Usage Data: Product Interaction  | One row per AI call (task, outcome, size, cost), with the user and household id, for the AI budgets; and one row per limited action, with the account id, against abuse                                                                                                                                                                                                                                                                            | Yes    | App Functionality | `apps/web/src/server/privileged/ai-usage.ts`; `ai_usage` (migration `20261010000006`); `private.rate_events` (migration `20261010000002`)                 |
| Other Data: Other Data Types     | The robot check before a sign-in code (Cloudflare Turnstile): the internet address and technical details of the phone, which Cloudflare reads in a web view. Only when the check is on; declared from the first version, so that switching it on needs no new answers. Declared as linked to be safe: an internet address is personal data, although CELLR does not tell Cloudflare who it is. That this is the type Apple means is **unverified** | Yes    | App Functionality | `src/ui/robot-check-view.tsx`, `src/auth/robot-check.ts`; `apps/web/src/server/auth/robot-check-page.ts`                                                  |

**Not collected by the iPhone app** (from the code): location, contacts, health, financial info (a bottle's price is
Purchase History, above: the person's own purchases of wine, not payment details), browsing or search history,
advertising data, diagnostics, device id. The app sells nothing itself (no in-app purchases). The app has no analytics or crash SDK (`apps/mobile-expo/package.json`) and sends no
`/events` (`src/api/`). Whether server logs count as Diagnostics is **unverified**: the server writes errors to its
log (`apps/web/src/server/log.ts`); the owner decides with the privacy policy (WP2). The same question for PIN sign-in:
the server counts attempts per internet address, kept as a hash with a value that changes every day and not linked to
an account (migration `20270102000083`).

**Third parties that receive data** (Apple counts their collection as the app's):

| Who                      | What                                                                                                                                                                               | Status                                                                                                                                                                                                                                                           | Proof                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| The AI provider (OpenAI) | The label photo, to read it                                                                                                                                                        | Sent only with the person's consent for label reading: the app asks before a photo is sent (the scan consent gate, from `GET /me`'s `aiConsent`; a production build takes a missing answer as no consent, #298), and the server reads no label without it (#294) | `apps/web/src/server/scans/service.ts`; `apps/mobile-expo/src/scan/consent-gate.ts`              |
| The e-mail provider      | The e-mail address, to send the sign-in code                                                                                                                                       | **unverified**: configured in the auth service, not in the code (`docs/TOOLS.md`)                                                                                                                                                                                | —                                                                                                |
| The AI provider (OpenAI) | For a wine profile or a value, on a tap: the wine's producer, name, vintage, type, region, country and appellation, the currency and language; not what was paid                   | Only with a current AI consent, asked on the wine's page                                                                                                                                                                                                         | `apps/web/src/server/insights/service.ts`; `apps/mobile-expo/src/features/cellar/insight-ask.ts` |
| Cloudflare               | The internet address and technical details of the phone, when a code is asked for; not the e-mail address, nothing from the cellar. It also uses them to improve its own detection | **Off** until the owner switches the robot check on (`docs/OPEN-SIGNUP.md` §6). That **Other Data** is the type Apple means is our reading: **unverified**                                                                                                       | `apps/mobile-expo/src/auth/robot-check.ts`; `apps/web/src/server/auth/robot-check-page.ts`       |
| Hosting and database     | Everything above, as processors                                                                                                                                                    | **unverified** beyond `docs/TOOLS.md`                                                                                                                                                                                                                            | —                                                                                                |

## 4. Age rating

Source: [Age ratings values and definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions).
Apple's bands are 4+, 9+, 13+, 16+ and 18+. The answers below follow the page's groups; the exact wording of each
question in App Store Connect is **unverified** until the owner opens the form.

| Group                   | Question                                           | Answer                          | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------- | -------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| In-App Controls         | Parental Controls                                  | No                              | None in the app                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| In-App Controls         | Age Assurance                                      | No                              | Onboarding asks "I am 18 or older" (`src/features/onboarding/steps.ts`), a self-declaration that is not stored; that is not age assurance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Capabilities            | Unrestricted Web Access                            | No                              | No address bar and no search. The one web view inside the app shows only the robot check and can go nowhere else (`src/ui/robot-check-view.tsx`). The system's in-app browser opens CELLR's privacy, terms and support pages, and the pages a wine's value, sources and ratings come from, shops among them (`ai-ask.tsx`, `sources-section.tsx`, `ratings-section.tsx`). From there a person can follow links, so the owner reads Apple's question before answering                                                                                                                                                                                                                               |
| Capabilities            | User-Generated Content                             | **needs owner**: recommended No | Notes and photos are seen only by people the person invites to their household by code; nothing is public. Another member's tasting or label photo has **Report** with a reason (`src/features/report/`): a written tasting goes to `POST /reports`, a photo and a tasting without a note go through `POST /feedback` with ids; an owner can remove a member; a member can leave a household (the only owner of a household others are still in, only after removing them or by deleting it). Blocking a person comes with the friends area. Not filtered: tasting notes and photos in a household (`docs/SOCIAL-SAFETY.md`, section 3). Open: who reads the reports and how soon (owner decision) |
| Capabilities            | Social Media; Messaging and Chat                   | No                              | None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Capabilities            | Shared Location                                    | No                              | No location                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Capabilities            | Advertising                                        | No                              | None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Mature Themes           | Alcohol, Tobacco, or Drug Use or References        | **Frequent**                    | The app is about wine                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Mature Themes           | Profanity or crude humour; horror or fear themes   | None                            | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Medical or Wellness     | All                                                | None                            | No health claims                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Sexuality or Nudity     | All                                                | None                            | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Violence                | All                                                | None                            | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Chance-Based Activities | Gambling; Simulated Gambling; Contests; Loot Boxes | No / None                       | None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

The User-Generated Content answer is for a build without the friends area, as production is today (§7, gate 28). With
it on, people see what others wrote, and the answer is Yes.

Expected rating: **18+** (frequent alcohol references). The plan's note stands: the Dutch legal reading is
**unverified**.

## 5. Notes for App Review

Entered by the owner in App Store Connect, "App Review Information". Placeholders only; the values never go into
Git. Sign-in for review depends on WP1 (native PIN, #282) and the reviewer account (plan §4, "Reviewer account").

```text
Sign-in
CELLR signs in with a one-time code sent by e-mail. For review, use the demo account with its PIN:
  E-mail: <DEMO_EMAIL>
  PIN: <PIN>
On the sign-in screen, enter the e-mail address, tap "Sign in with my PIN", then type the PIN.
The account belongs to a made-up household with sample wines and places.

What to try
1. Home: tonight's suggestion and the bottles to open first.
2. Cellar: search and filters; open a wine to see its bottles and where they are.
3. Scan: photograph any wine label, or pick a label photo. The app first asks permission to send it to OpenAI, the AI
   service that reads the label; choose "Allow". It then suggests matching wines to save. "Not now" leads to adding
   by hand, which needs no photo. The permission can be withdrawn under Profile > Label reading.
4. Places: a place's spots as a list or a map; move a bottle.
5. Profile: language (English, Dutch), household and invite code, feedback, privacy policy, terms, support,
   and account deletion (Profile > Delete my account; also on every onboarding screen, before there is a household).
6. Another member's tasting or label photo on a wine's page has "Report"; own content has none.

Notes
- The camera is used only to photograph a wine label and, when the person wants one, to take a profile photo.
  Choosing a photo uses the system photo picker; the app asks no permission for it.
- The app is for adults: onboarding asks the person to confirm they are 18 or older.
- No purchases, no subscriptions, no advertising, no tracking.
- Please do not delete the demo account: it is reset after each review.
```

Fill in, owner: contact name and phone for App Review, and whether "Delete account" may be tried (the reset procedure in
`docs/review-environment/REVIEW-DATASET.md` must then recreate the account).

## 6. Screenshot plan

Source: [Screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications),
read 2026-12-23: one to ten screenshots per size, PNG or JPEG, no transparency. The page lists the iPhone sets by
display kind and asks for at least one set; App Store Connect scales it to the other sizes.

| Set                                               | Pixel sizes Apple accepts (portrait)  | Plan                              |
| ------------------------------------------------- | ------------------------------------- | --------------------------------- |
| Dynamic Island, large display                     | 1320 × 2868, 1290 × 2796, 1260 × 2736 | **Delivered**, at 1320 × 2868     |
| Dynamic Island, medium display (6.1 and 6.3 inch) | 1206 × 2622, 1179 × 2556              | **Delivered too**, at 1206 × 2622 |
| Face ID, large display                            | 1284 × 2778, 1242 × 2688              | Not needed                        |

Both sets are delivered: the 6.1 and 6.3 inch size is needed as well as the large one (the coordinator's reading of
Apple's page; not re-read for this change, so **check the page again before submitting**, as it also announces new
required sizes for a later SDK).

Screens, in this order, each in English and in Dutch, from the reviewer household's made-up data
(`docs/review-environment/REVIEW-DATASET.md`), never from a real cellar:

| #   | Screen                                   | Data on it                                                      | Caption (EN / NL), optional                        |
| --- | ---------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------- |
| 1   | Home                                     | A bottle for tonight, four or more to open, one past its window | Know what to open / Weet wat je opent              |
| 2   | Scanner, then the review of a read label | A made-up label photographed by the owner; the suggested wine   | Photograph a label / Fotografeer een etiket        |
| 3   | Cellar list with one filter on           | Twenty or more wines across colours and countries               | Your whole cellar / Je hele kelder                 |
| 4   | A wine's page                            | Bottles in two places, drinking window, one tasting note        | Every bottle, every detail / Elke fles, elk detail |
| 5   | A place as a map                         | A rack with filled and empty spots                              | Know where it is / Weet waar het ligt              |
| 6   | Household                                | Two members with made-up names, an invite code that has expired | Share your cellar / Deel je kelder                 |

Light appearance for all six, plus screen 1 in dark as an optional seventh. Status bar: full battery, a fixed time,
no carrier name. No personal photos, real names, e-mail addresses or locations in any capture. The owner captures them
on a TestFlight build (needs build); the agent lays them out at 1320 × 2868 and at 1206 × 2622.

## 7. Release gates

One row per step from this file and plan §4 to §6. Owner: **A** = agent, **O** = owner.

| #   | Gate                                                                   | State                                | Owner     | Next step                                                                                                                                                                                                                                                                                                                                                         |
| --- | ---------------------------------------------------------------------- | ------------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Name and bundle identifier confirmed                                   | needs owner                          | O         | The name is a working value, the identifier a placeholder; decide them before the app record (D3, [FIRST-BUILD.md](FIRST-BUILD.md))                                                                                                                                                                                                                               |
| 2   | Primary store language                                                 | needs owner                          | O         | Decide (D3); both texts are ready                                                                                                                                                                                                                                                                                                                                 |
| 3   | Permission texts in English and Dutch, unused keys removed             | done (config), needs build           | A, then O | Check Settings > CELLR and the camera prompt in both languages on build 1                                                                                                                                                                                                                                                                                         |
| 4   | Photo picker without a library permission                              | needs build                          | O         | Pick a photo on build 1; if iOS asks for access, put a text back in `photosPermission`                                                                                                                                                                                                                                                                            |
| 5   | Privacy manifest                                                       | done (config), needs build           | A, then O | Owner: no App Store Connect e-mail about missing reasons after the first upload                                                                                                                                                                                                                                                                                   |
| 6   | Export compliance                                                      | done                                 | —         | —                                                                                                                                                                                                                                                                                                                                                                 |
| 7   | iPhone only, portrait                                                  | done                                 | —         | —                                                                                                                                                                                                                                                                                                                                                                 |
| 8   | Icon (light, dark, tinted) and splash (light, dark)                    | done (assets), needs build           | A, then O | Look at the Home Screen in light, dark and tinted, and at a cold start in both themes                                                                                                                                                                                                                                                                             |
| 9   | Store texts EN and NL                                                  | done (draft), name open              | A, then O | Owner confirms the name, reads the Dutch, trims claims per §2, enters them                                                                                                                                                                                                                                                                                        |
| 10  | Categories                                                             | done (draft)                         | O         | Confirm Food & Drink and Lifestyle                                                                                                                                                                                                                                                                                                                                |
| 11  | App Privacy answers                                                    | done (draft)                         | O         | Enter §3; decide on Diagnostics with the privacy policy                                                                                                                                                                                                                                                                                                           |
| 12  | AI consent before the first scan                                       | done (#276, #294, #298)              | A         | In the descriptions since 2026-12-24; §3 re-checked                                                                                                                                                                                                                                                                                                               |
| 13  | Privacy policy and support pages, URLs                                 | done (code, #278, #340), needs owner | O         | `CELLR_LEGAL_NAME` and `CELLR_CONTACT_EMAIL` in production, else the pages call themselves a draft; approve the texts about the iPhone app; then the URLs (D4)                                                                                                                                                                                                    |
| 14  | Age rating                                                             | done (draft)                         | O         | Answer §4; decide User-Generated Content                                                                                                                                                                                                                                                                                                                          |
| 15  | Reviewer sign-in (native PIN)                                          | done (#282)                          | A         | The reviewer's PIN: gate 16                                                                                                                                                                                                                                                                                                                                       |
| 16  | Reviewer account and household                                         | needs owner                          | O         | Make the account, set its PIN, fill the household; values only in App Store Connect                                                                                                                                                                                                                                                                               |
| 17  | Review notes                                                           | done (draft)                         | O         | Fill the placeholders and the contact in App Store Connect                                                                                                                                                                                                                                                                                                        |
| 18  | Screenshots                                                            | needs build                          | O, then A | Capture per §6 on a TestFlight build; agent lays out                                                                                                                                                                                                                                                                                                              |
| 19  | Production environment in the app                                      | done (config), needs build           | A, then O | `src/config/env.ts` accepts a `production` build held to production's own hosts (by hash); a production build needs the owner's approval                                                                                                                                                                                                                          |
| 20  | Expo SDK 59                                                            | open                                 | A         | Plan §5, step 3, when 59 is stable. The app is on SDK 58                                                                                                                                                                                                                                                                                                          |
| 21  | Publishable key distribution (OD-017)                                  | needs owner                          | O         | Plan §4, last row                                                                                                                                                                                                                                                                                                                                                 |
| 22  | App record, EU countries only, free, no purchases                      | needs owner                          | O         | Plan §5, step 4                                                                                                                                                                                                                                                                                                                                                   |
| 23  | EU trader status                                                       | needs owner                          | O         | D4                                                                                                                                                                                                                                                                                                                                                                |
| 24  | Copyright line and content rights                                      | needs owner                          | O         | The rights holder's name; whether the catalogue's data needs a content-rights answer                                                                                                                                                                                                                                                                              |
| 25  | EAS project and each build                                             | needs owner                          | O         | Plan §5, steps 5 to 8; every build approved beforehand                                                                                                                                                                                                                                                                                                            |
| 26  | Device run on the build                                                | needs build                          | O         | Plan §5, step 9                                                                                                                                                                                                                                                                                                                                                   |
| 27  | Production reads no `aiConsent` as no consent, and the server sends it | done (code, #298), needs build       | A, then O | A production build (`EXPO_PUBLIC_CELLR_ENV=production`) sends no label photo when `GET /me` has no or an unreadable `aiConsent`, and offers adding by hand (`apps/mobile-expo/src/api/consent.ts`, `wineConsentOf`); only other builds keep the pre-#294 behaviour. Before a release: #294 deployed to production, and on build 1 the first scan asks for consent |
| 28  | Friends area off in production until the owner switches it on          | done (off); not in version 1         | O, then A | Decided: a later version. The app and the server have what guideline 1.2 asks of them (#343; "Friends", below). Before it goes on: someone who reads `/admin/reports` every day, the support page with contact details (gate 13), the device test, and the owner's decision                                                                                       |
| 29  | Sign-up open to everyone                                               | decided, needs owner                 | O         | [OPEN-SIGNUP.md](../OPEN-SIGNUP.md): empty the guest list and set `CELLR_SIGNUP_TEXTS` on the same day, after the protections (#361, draft, migration 0092)                                                                                                                                                                                                       |
| 30  | Migrations 0085, 0086 and 0087 on staging and production               | done, 2026-12-24                     | —         | What #343 needs for deleting an account, reports, and AI profiles and values                                                                                                                                                                                                                                                                                      |

### Friends (gate 28): why it is off, and what turns it on

The friends area (`apps/mobile-expo/src/features/friends`) shows a person what other people wrote: account names,
display names, tasting notes and a word with a recommendation. That is user-generated content, for which
[guideline 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content) asks four things.
State of the code on 2026-12-24. The server's half (migration 0086, `docs/SOCIAL-SAFETY.md`) and the app's
(`features/friends/safety-sheet.tsx`, `features/report`) are merged (#343), and the migration is applied. Without it
the app says that reporting and blocking are not available yet:

| Guideline 1.2 asks for                                | Today                                                                                                                                                                                                                                                                                       | Missing                                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A method for filtering objectionable material         | The server refuses slurs and clearly abusive words in account names, display names and the text with a recommendation. The app shows its sentence for a refusal                                                                                                                             | Nothing. Tasting notes are not filtered, on purpose (`docs/SOCIAL-SAFETY.md`, section 3) |
| A way to report offensive content, and timely answers | **Report or block** on a friend's page, on each note they share, on a found person, a request and a recommendation: a reason and optional words to `POST /reports`, for the queue `/admin/reports`. 20 a day; the app says so when that is reached, and that something was reported already | Someone who looks at the queue within 24 hours: nobody is alerted (owner)                |
| The ability to block abusive users                    | The same sheet blocks, and says beforehand what ends and that the other is not told. It goes through `/blocks`: neither can find, ask or recommend to the other, and the app forgets what it held of them at once. **Blocked people** under Friends has **Unblock**                         | Nothing: migration 0086 is on production                                                 |
| Published contact information                         | The web's support page, linked from Profile                                                                                                                                                                                                                                                 | Live, with contact details (gate 13)                                                     |

The switch is `EXPO_PUBLIC_CELLR_FRIENDS` (`apps/mobile-expo/src/config/env.ts`): unset, it is off in a production
build and on in every other; `eas.json` writes `off` in the production profile and `on` in the preview one, and
`src/config/env.test.ts` fails when either changes. Off, the screens are not in the app's stack, nothing leads to
them and none of their requests is made. Before it goes on: the owner decides, everything in the missing column is done, the device test of Friends
(`apps/mobile-expo/README.md`) has passed, the age rating's User-Generated Content (§4) and App Privacy (§3: other user
content now reaches friends) are answered again, and the review notes (§5) get these lines under point 6:

```text
   Profile > Friends: "Report or block" is on a friend's page and under each note they share, on a found person, a
   friend request and a received recommendation. "Blocked people" at the bottom of Friends has "Unblock".
```

## 8. What only a build or the owner can settle

- **Build:** InfoPlist.strings in both languages; the aggregated privacy manifest and App Store Connect's verdict on it;
  the icon's three states and the splash in both themes; the picker working without the photo library key; the pods'
  own manifests (for example `expo-image`'s image library).
- **Owner:** the name, the bundle identifier, the primary language, the categories, the Dutch wording, the App Privacy and
  age-rating answers as entered (User-Generated Content, Diagnostics), the reviewer account and its values, the legal
  identity, the trader status, copyright and content rights, every build.

## 9. Checked against the code on 2026-12-24

First at `4a1f251c`, and again at `98027217` after that day's merges. What was wrong in the sections above is corrected;
what remains is listed here. Nothing hosted was looked at.

| Subject                      | In the code                                                                                                                                                                                                                      | Result                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Permission texts             | One permission, the camera, in both languages: labels, and a profile photo if wanted. The app uses it for exactly these (`src/device/camera.ts`)                                                                                 | True                                                                                           |
| Privacy answers              | The same nine types as the manifest in `app.config.ts` (the ninth, Other Data, came with the robot check). The wishlist, taste preferences, gifts and one's own value were not named; they fall under the types already declared | Corrected in §3; no new type                                                                   |
| AI consent                   | Asked before a photo, a profile or a value; a production build takes a missing answer as no                                                                                                                                      | True. The descriptions now say so, and that a wine's details are sent too                      |
| Age rating                   | The app also opens pages that are not CELLR's                                                                                                                                                                                    | The reason in §4 is corrected; the answer is the owner's                                       |
| 18 or older                  | Onboarding asks everyone for 18. The descriptions said "legal drinking age", which is lower in some EU countries                                                                                                                 | Corrected in both languages                                                                    |
| Account deletion             | In the app, from Profile and from onboarding, at once. The person's label photos and the notes only they wrote go from shared households too, and the screen says what stays                                                     | True (#343, migration 0085). A profile photo put on during a deletion: #347 (open)             |
| Reporting                    | Another member's tasting or label photo, in the app and on the web (#334). A written tasting goes to the report queue with a reason, a photo through feedback                                                                    | True (#343, migration 0086). Blocking a person is part of Friends, which is off                |
| Review notes                 | The PIN button has another name and comes after the e-mail address; the consent question was missing                                                                                                                             | Corrected in §5                                                                                |
| Friends, Sommelier           | Friends is off in the production profile of `eas.json`; the app has no Sommelier screens                                                                                                                                         | Not in the store texts. The line about Friends is out of the review notes (§5) and waits in §7 |
| Privacy policy, support page | Both have a part about the iPhone app, in both languages                                                                                                                                                                         | Done (#340); the owner approves the texts                                                      |
| Version                      | `1.0.0` in `app.config.ts`                                                                                                                                                                                                       | Done (#340)                                                                                    |

**Not true, or not certain, until somebody acts:**

- **"Sign in with a code sent to your e-mail address"** (descriptions). While the guest list has entries, a stranger is
  refused. Decided: sign-up opens at the public release (gate 29). Owner, on the day.
- **The terms and the support page** say that CELLR is invite-only, and the terms that it is still being built. Both
  change with one setting, `CELLR_SIGNUP_TEXTS` (#356), and the open texts say neither. Set it before review: Apple also
  refuses apps that present themselves as a beta (guideline 2.2). Owner, with gate 29.
- **The name** in every text (top of this file). Owner.
- **"A reviewer sees Report"** (review notes, point 6) needs a second member in the reviewer's household who added a
  tasting and a label photo. Owner, with gate 16.
- **A profile and a value** (descriptions) need the AI to be configured in production (its key and budget;
  the names are in `apps/web/src/server/env.ts`). **Unverified** here.
