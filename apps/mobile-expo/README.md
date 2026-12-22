# CELLR Expo proof client

The Expo (React Native) candidate of the client comparison in
[`docs/mobile/CLIENT-COMPARISON-PROTOCOL.md`](../../docs/mobile/CLIENT-COMPARISON-PROTOCOL.md). It is a proof, not a
product: it shows that the native auth contract
([`docs/mobile/NATIVE-AUTH-CONTRACT.md`](../../docs/mobile/NATIVE-AUTH-CONTRACT.md)) and the `/api/v1` data path work
from React Native, with as little else as possible.

**Status:** unit-tested, and its iOS JavaScript bundle builds. It covers the whole Phase 0 demonstration
([`docs/ultra-sprint/PHASE-0.md`](../../docs/ultra-sprint/PHASE-0.md), step 2): sign-in, renewal, scan, one bottle
saved once after a retry, placement, restart, sign-out and no residue of the previous account. It has **not** run on a
device, against a real Supabase Auth or against a real `/api/v1` yet: the tests use stand-ins. Nothing here was built
with EAS, and no Expo project, account or credential belongs to it.

## What it does

| Step                  | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Where                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Sign in               | The e-mail code, straight against Supabase Auth with the publishable key: `signInWithOtp`, then `verifyOtp`. Never through `/api/v1/auth/otp/*`, which answer with cookies.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `src/auth/supabase-gateway.ts`, `src/app/sign-in.tsx`                 |
| Keep the session      | Access token, refresh token, expiry and user id in the iOS Keychain (`expo-secure-store`, readable only while the phone is unlocked, never copied to another device). Bound to the environment it was issued for. Never AsyncStorage, a file or a log. Every Keychain access of the session manager (the fresh-install wipe included) goes through one queue, one at a time, and a session is handed out only if it is still current after its write. Sign-ins run one at a time. Every wipe first takes the install marker away (a sign-out already when it starts, before it asks the server), so a launch that comes before its delete has run (the app was killed) deletes every item before reading one; the marker comes back once the Keychain holds nothing old, and is written and checked before a sign-in writes. A sign-in is cancelled by a wipe asked after it. An item the Keychain will not delete is overwritten with a tombstone that is never loaded; when that fails too, or a cleaner failed, also after a session that ended by itself, the signed-out screen says so and offers to try again, and nobody can sign in until it has been done. When a launch's fresh-install delete fails, nothing is read, the screen says so, and a sign-in waits until that delete has been done. A sign-in waits at most 15 seconds for all of this, then fails and can be tried again. "Try again", a sign-out, a sign-in and the session ending by itself share one retry, which never clears anything once a new session is in. | `src/device/secure-storage.ts`, `src/auth/token-store.ts`             |
| First launch          | Keychain items can survive deleting an app. A marker file in the app's own sandbox does not, so when it is missing every Keychain item of the app is deleted before any is read.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `src/auth/install-marker.ts`                                          |
| Renew                 | One renewal at a time, however many callers ask (refresh tokens are single-use). Before a call when fewer than 60 seconds are left, and once more after a 401. The new pair is written to the Keychain before it is used. A refused renewal ends the session.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `src/auth/session.ts`                                                 |
| Call the API          | `Authorization: Bearer` on every `/api/v1` call, `credentials: "omit"`, no cookies. On a 401: renew once, retry once. A request belongs to the session it started in: an answer (its body included, which is read within the same deadline) that arrives after the session changed hands on this device is not retried or used. A success whose body cannot be read is a retryable network failure.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `src/api/client.ts`                                                   |
| Show the cellar       | `GET /api/v1/me`, then `GET /api/v1/cellar`: a list of the active household's wines. The types come from `@cellr/domain`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `src/api/cellar.ts`, `src/app/index.tsx`                              |
| Scan                  | iOS's own camera, or one photo picked from the library (`expo-image-picker`). Made into the web's two JPEGs (1600 and 480 px, `expo-image-manipulator`) and sent as multipart to `POST /api/v1/scans`, the web scanner's route. Shows the wine it found.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `src/device/camera.ts`, `src/api/scan.ts`, `src/app/scan.tsx`         |
| Save one bottle, once | `POST /api/v1/bottles` for one bottle, with an `idempotencyKey` made once per add and sent unchanged with every retry. A wine the household lacks is created first (`POST /api/v1/wines`, which answers the existing one when it is there).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `src/scan/flow.ts`, `src/api/bottles.ts`                              |
| Place it              | `GET /api/v1/racks`, then `PATCH /api/v1/bottles/:id { action: "move" }` to the free spot tapped. The plain placement every household has, not the Smart Cellar route.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `src/api/bottles.ts`, `src/app/scan.tsx`                              |
| Drop an answer        | Development builds only: a switch that lets the next write reach the server and then throws its answer away, as a dropped connection does (protocol T6).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `src/api/faults.ts`                                                   |
| Sign out              | `POST /api/v1/auth/sign-out` with the bearer token. On a 401 (the server could not verify the token and ended nothing) it renews once and asks once more. Then it **always** wipes: the Keychain item, the tokens in memory and every cached API answer. Unless that session already ended meanwhile (and was wiped then): a late sign-out never wipes the next person's session. If that earlier wipe could not reach the Keychain, sign-out tries the delete again and says so on the screen when it still cannot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `src/auth/sign-out.ts`, `src/wipe.ts`                                 |
| Leave nothing behind  | On every sign-out, on a session that ends by itself and before another account is taken on: the scan in progress (with its pending add), every photo file the camera wrote, expo-image's caches and the in-memory cache of API answers, whose keys start with the person and the household.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `src/wipe.ts`, `src/scan/photo-files.ts`, `src/device/image-cache.ts` |
| Configuration problem | A build without valid configuration shows which variables are wrong, by name, and does nothing else. A value that looks like a secret or service-role key is refused.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `src/config/env.ts`                                                   |

Out of scope, on purpose: the 3D rack (placement is a flat grid of spots), the web's guided scanner (framing, batches,
the back label, reading text on the phone), more than one bottle per add, push notifications and the PIN.

The boundaries are lint errors, not guidelines (`eslint.config.js`): only one file may import Supabase, only one the
Keychain, only one the camera modules, only one reads the build-time configuration; AsyncStorage, the domain's
server-only engines, anything from `apps/web` and `console` are refused.

### Scan, save and place: the choices

- **Camera: `expo-image-picker`, not `expo-camera`.** The proof needs one still photo. The picker opens iOS's own
  camera, with its focus, exposure and permission prompt, and runs inside Expo Go as it is. `expo-camera` gives a live
  viewfinder in the app: the step for a framed, guided scanner like the web's, or for reading text on the phone, and
  not needed to prove the data path. "Choose a photo" is there so that the synthetic label photo can be used.
- **The photo:** at most 1600 px and a 480 px copy, both JPEG, as the web sends them. A phone photo as it comes is 12
  megapixels or more, may be HEIC, and the server takes JPEG only and at most 4 MB a request (`readForm`). The
  original is deleted at once; the copies are deleted when the scan ends, and on every wipe.
- **The multipart body is built as bytes** (`src/api/multipart.ts`): the files' contents are read (`expo-file-system`)
  and sent as one `Uint8Array` with its `Content-Type` and `Content-Length`. Not a `FormData`: Expo SDK 58 installs
  `expo/fetch` as the global `fetch`, and its FormData conversion refuses React Native's `{ uri, name, type }` parts
  ("Unsupported FormDataPart implementation"); and the server refuses a body that does not declare its length
  (`readForm`). `src/api/multipart.test.ts` runs the installed `expo/fetch` body code on what we send (passed through
  unchanged, no header of its own) and on a `{ uri }` part (refused), and parses our body with the platform's own
  multipart parser, as the server does. A photo over the server's 4 MB is refused before anything is sent. That the
  native side sends the declared length as it is remains to be seen in the device run.
- **Leaving keeps an uncertain save.** While a save may have gone through (it is running, or an attempt failed), the
  way out is labelled "Leave (saving continues)" or "Leave (the scan is kept)", not "Cancel": it keeps the scan and its key,
  and a running request goes on: coming back shows it, "Try saving again" can only answer the first add, and a new scan
  is refused until it is finished or discarded. "Discard this scan" drops the key only after a confirmation that says
  the bottle may already be saved. A step whose scan was discarded (or wiped) meanwhile sends nothing more: no
  `POST /bottles` after a `POST /wines`.
- **What was saved** is shown from the server's answer: after a replay that asked for something else
  (`replayedDifferent`), the first add's wine and year, not the last choice.
- **A success that cannot be read** (a body cut off on the way) is a retryable network failure, not a success: the
  write may have happened, and the retry carries the same key.
- **A scan read once per session, and once per answer.** The session generation is taken before the photo's files are
  read and the upload belongs to it: a photo read for A is never sent after the session changed hands, and a scan left
  or wiped while its files were being read, or while its request waited for a renewed token (also before the retry
  after a 401), sends nothing; the same holds for a save's `POST /wines` and `POST /bottles`. After a reading failed in a way that may have reached the
  server (no answer, a server error), the photo is not read again by a plain "Try again": the server may have kept
  the photo and spent a reading already, so reading it again only follows a confirmation that it can count twice.
  The phone cannot tell "never sent" from "answer lost", so an offline failure asks too. The server's way to get a
  lost answer back without a second reading is a scan session (`sessionItem`, `GET /scan-sessions/:id/items`), but
  a session counts as a Scanner 2.0 batch; using it for a single scan is a product decision, left open (register risk
  R-NAT-6).
- **Cancel while the photo is being taken or prepared** (before there is a scan to cancel) ends that preparation: its
  photo is deleted when it comes, and nothing is sent. The same holds for the iOS swipe that dismisses the scanner
  modal: the scanner leaves the scan whenever its screen goes away (`leaveWhenGone`), not only from its button.
- **Photo files on a failure:** when making a copy fails, the camera deletes what it made; a camera error is shown, and
  leaves no draft; copies made while a wipe ran are deleted and handed to nobody.
- **Saved once.** The key is made with the draft, not with the attempt: every "Try saving again" sends the same one,
  also after another wine was picked (the server then answers what was added the first time, `replayedDifferent`).
  Nothing is retried behind the person's back. The key lives in memory only, so an add that was interrupted by
  closing the app is not resumed after the restart (register risk R-NAT-5).
- **Placement** is the plain `PATCH /api/v1/bottles/:id { action: "move" }`, not the Smart Cellar route
  `/smart-cellar/bottles/:id/move`: that one answers 404 unless the placement feature is switched on and 403 in
  production. Moving a bottle to where it already is answers it as it is, so tapping the spot again after a lost
  answer is harmless. A spot taken meanwhile (409) is certain: the places are reloaded and the person picks another;
  "tap the same spot again" is said only after an uncertain network answer. The bottle is added without a place and
  placed in a second step, so that the two steps can be shown and retried apart. A save or placement that
  succeeds refreshes the cellar's and the places' answers directly (`refreshAfterChange` in `src/api/query-cache.ts`,
  called from the flow's `changed`), within the session that made it: also one that finishes after the scanner was
  left. A request already in flight is cancelled first, for both at once before either is fetched again: TanStack
  Query 5.104 would otherwise hand out that older answer as the refetch when nothing was cached yet.
- **No server change** was needed: every route used is an `authed` route that takes the bearer token.

### Against the contract as written

- **Renewal** is done by this client's session manager, not by supabase-js. Two renewers for one single-use refresh
  token is how a session gets ended by accident. `autoRefreshToken: false` stops only supabase-js's timer: a client
  that kept a session would still renew it by itself inside `refreshSession` when it is within 90 seconds of expiry,
  and then renew the token it was given as well. So every Auth call gets a fresh supabase-js client that holds no
  session (`src/auth/supabase-gateway.ts`), and `supabase-gateway.renewal.test.ts` runs the real supabase-js against a
  fake Auth to prove one `/token` call per renewal. The contract's rules are kept: renew before a call inside the
  last minute, once more on a 401, single-flight, Keychain first.
- **Sign-out** goes through the API route, as the revision of the contract asks, and handles its 401.
- `GET /api/v1/me/pin` is not called: the PIN is out of scope.
- **"Not on the list yet"** is as the contract says (§3.1 step 3, S5): it is shown for exactly the answer Supabase
  Auth gives when the sign-up allow-list refuses a new address (`500`, `unexpected_failure`,
  `Database error saving new user`), with the web's own wording from `@cellr/domain`. Any other failure to send a code
  gets the general error, and no CELLR route is called. That the hosted Auth gives this answer is unverified until E2.

## Configuration

Four build-time variables, named here and never valued in the repository. Everything prefixed `EXPO_PUBLIC_` is
inlined into the bundle and readable by anyone who has the app, so only public values belong in them.

| Variable                               | What                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_CELLR_ENV`                | `local` or `staging`. Production is deliberately not accepted.                                                                        |
| `EXPO_PUBLIC_API_BASE_URL`             | The origin of the CELLR API of that environment (no path). `https`, except for `local`                                                |
| `EXPO_PUBLIC_SUPABASE_URL`             | The Supabase project of the same environment                                                                                          |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | That project's publishable key (public by design): `sb_publishable_…`, or a legacy key whose role is `anon`. Anything else is refused |

Production is kept out twice. `production` is not an accepted environment name, and, whatever the name says, a host
whose SHA-256 is in `FORBIDDEN_HOST_SHA256` (`src/config/env.ts`) is refused for either URL. That list holds hashes
only, so no production host appears in this public repository, and it is **empty for now**. That is safe only while
builds point at the local stack (protocol §1.1, E1).

Copy [`.env.example`](.env.example) to `.env.local` in this directory and fill it in. `.env*` files are ignored by
Git. Never put a service-role key, an `sb_secret_` key, any other server variable or a production URL in it: the
repository is public and so is the bundle.

## Run it on an iPhone with Expo Go (free)

Expo Go is a development aid: it runs the JavaScript from your computer inside Expo's own app. The App Store version
is free and needs no Apple Developer membership, no EAS build and no `eas` command
([Expo's own account of free and paid](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid)). It is
**not** the packaged build the device comparison measures (protocol §7.1). These steps were run on a physical iPhone on
2026-12-21 (see "Device test" below).

1. On the iPhone, install **Expo Go** from the App Store and sign in to it with your Expo account.
2. On the computer, in `apps/mobile-expo`, run `npx expo login` once and sign in with the **same** Expo account.
   Expo requires this for a physical iPhone: "Expo Go opens your project only when Expo CLI and Expo Go are signed
   in to the same Expo account" ([Start developing](https://docs.expo.dev/get-started/start-developing/)). This
   signs the computer in; it creates no project and starts no build. Do not run `eas` commands: linking the app to
   the account is a later step.
3. Put the computer and the iPhone on the same Wi-Fi network.
4. In the repository root: `pnpm install`.
5. Create `apps/mobile-expo/.env.local` (see above). Without it the app still opens and shows which variables are
   missing, which is enough to see that the toolchain works.
6. Start the development server: `pnpm --filter @cellr/mobile-expo start`. Allow Node through the Windows firewall
   for private networks when Windows asks.
7. Scan the QR code in the terminal with the iPhone's Camera app, or pick the project from the list in Expo Go. The
   app loads over the local network. Prefer that to `--tunnel`, which serves the app from a public URL through a
   third party; when the local network does not work, see "Troubleshooting" under the device test below.
8. Sign in with an e-mail address that is on the environment's list, type the code from the e-mail, and the active
   household's cellar appears. Pull down to refresh; **Scan** opens the scanner; **Sign out** returns to the
   sign-in screen. The whole Phase 0 run, step by step, is under "Device test (Phase 0, step 2)" below.

Which environment the phone can reach is the open part:

- **Local stack (protocol E1).** `scripts/local-stack` binds to `127.0.0.1`, so the phone cannot reach it as it is:
  the API port and the fake Auth port have to be forwarded to the computer's LAN address, and the stack has to run
  on Windows at all. Neither has been tried from this app, and neither has a plain `http://` call to a LAN address
  from inside Expo Go.
- **An approved non-production environment (protocol E2).** Its URL and publishable key go into `.env.local` on your
  machine only. Using one is the owner's decision. **Gate (in place):** `FORBIDDEN_HOST_SHA256` in
  `src/config/env.ts` holds the hashes of production's API host and production's Supabase project host, so a build
  configured with either refuses to start, whatever `EXPO_PUBLIC_CELLR_ENV` says. The host is compared as DNS
  names it (lowercase, trailing dots dropped, a dot written as `%2e` or as a Unicode full stop included), and a host
  written with a trailing dot is refused anyway. It is a guard against a mistake in `.env.local`, not against
  someone who wants to get round it: another name for the same server (a CNAME, an IP address) is not on the list.
  Only the hashes are in the repository, never the host names.
- **The staging deployment for the phone.** A Vercel preview cannot be called from the app: Vercel Authentication
  guards every preview URL. The one fixed staging API the phone can call is the Production target of the second
  Vercel project, `cellr-staging` (`docs/TOOLS.md`): it builds `main`, is connected to the staging Supabase project,
  and the web app treats it as a preview, Smart Cellar writes to staging included
  (`apps/web/src/lib/staging-deployment.ts`). For it, `.env.local` holds `EXPO_PUBLIC_CELLR_ENV=staging`,
  `EXPO_PUBLIC_API_BASE_URL` = that project's production address (from the Vercel dashboard), and the staging
  Supabase project's URL and publishable key. That address goes **only in `.env.local`**, never in the repository,
  an issue or a pull request.

The App Store version of Expo Go runs one SDK. It is on SDK 58, which this app uses, and "will update to SDK 59 in
early January" ([SDK 59 beta](https://expo.dev/changelog/sdk-59-beta)). From then on the app has to move to SDK 59
before it opens in Expo Go again (`npx expo install expo@^59 --fix`, then the checks below). The other route to an
iPhone, `eas go`, builds Expo Go through EAS and needs the paid Apple membership: it is not used here.

## Versions, and why

| Package                                                                                                                    | Version                   | Why                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `expo`                                                                                                                     | 58.1.4 (SDK 58)           | The current stable SDK on 2026-12-18 (`docs.expo.dev/versions/latest` is v58; SDK 59 is in beta), and the one Expo Go runs. |
| `react-native`, `react`                                                                                                    | 0.88.2, 19.3.0            | The versions SDK 58 is built for. `react` is the same version as the web app, so the workspace holds one copy.              |
| `expo-router`                                                                                                              | 58.1.1                    | File-based routes in `src/app`, with protected routes for the signed-in / signed-out split.                                 |
| `expo-secure-store`                                                                                                        | 58.0.4                    | The iOS Keychain.                                                                                                           |
| `expo-file-system`                                                                                                         | 58.0.18                   | The install marker (an empty file), and deleting photo files.                                                               |
| `expo-image-picker`                                                                                                        | 58.0.10                   | The system camera and the photo picker.                                                                                     |
| `expo-image-manipulator`                                                                                                   | 58.0.16                   | Shrinks a photo to the web's two JPEGs.                                                                                     |
| `expo-image`                                                                                                               | 58.0.19                   | Shows the photo, with caches the wipe can clear.                                                                            |
| `expo-crypto`                                                                                                              | 58.0.9                    | `randomUUID` for the idempotency key (Hermes has no `crypto.randomUUID`).                                                   |
| `expo-constants`, `expo-linking`, `react-native-screens`, `react-native-safe-area-context`, `react-native-gesture-handler` | the versions SDK 58 names | Peer dependencies Expo Router requires. Declared here so that pnpm does not pick a newer one than Expo Go carries.          |
| `@supabase/supabase-js`                                                                                                    | 2.117.3                   | The same version as the web app. Used for Supabase Auth only.                                                               |
| `@tanstack/react-query`                                                                                                    | 5.104.1                   | The same version as the web app. In memory only; nothing is persisted.                                                      |
| `vitest`                                                                                                                   | 5.0.3                     | The same test runner and version as the rest of the repository. See "Checks" for why not Expo's Jest preset.                |
| `typescript`, `eslint`                                                                                                     | 6.0.3, 9.39.5             | The same versions as the rest of the workspace.                                                                             |

All versions are exact, as everywhere in this repository. `pnpm --filter @cellr/mobile-expo doctor` (`expo install
--check`) says whether they still match the SDK.

## Monorepo setup

Followed from Expo's own documentation:

- [Work with monorepos](https://docs.expo.dev/guides/monorepos/). The app is a workspace package under `apps/*` and is
  installed from the repository root. There is **no `metro.config.js`**: "Expo configures Metro automatically for
  monorepos" since SDK 52. pnpm's default isolated `node_modules` is kept (no `nodeLinker: hoisted`): "Starting with
  SDK 54, Expo supports isolated dependencies". One version of `react` and of `react-native` in the workspace, as that
  page requires.
- [Expo Router, manual installation](https://docs.expo.dev/router/installation/): `"main": "expo-router/entry"`, a
  deep-linking `scheme` and the `expo-router` plugin in `app.json`. Routes live in `src/app`
  ([top-level src directory](https://docs.expo.dev/router/reference/src-directory/)), and the signed-in and
  signed-out screens are [protected routes](https://docs.expo.dev/router/advanced/protected/) (`Stack.Protected`).
- [Environment variables](https://docs.expo.dev/guides/environment-variables/): `EXPO_PUBLIC_` names, read with
  plain dot notation (anything else "will not be inlined"), from `.env.local`, and "never store sensitive secrets"
  in them.
- [SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/): the Keychain, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`,
  and the fact that its data can "persist across app uninstallations", which is why the install marker exists.
- [ESLint](https://docs.expo.dev/guides/using-eslint/): the flat config with `eslint-config-expo/flat`.

Not followed, on purpose: Supabase's React Native quickstart keeps the session in AsyncStorage, which the contract
forbids for tokens. This client gives supabase-js no storage at all. That guide's URL polyfill is not installed
either: Expo provides `URL` on native itself.

Three things in the repository root exist because of this app:

- `pnpm.overrides` in the root `package.json`, in three groups:
  - Three pins: `react-native-reanimated`, `react-native-worklets` and `@react-native/metro-config`. The app does
    not use them itself. They are peer dependencies that pnpm installs on its own (`autoInstallPeers`), and the pins
    keep them on the versions that belong to SDK 58 and React Native 0.88.
  - Seven removals (`"-"`), so that the web app and the tools install exactly what they installed before this app
    existed. pnpm links an **optional** peer dependency as soon as any package in the workspace brings it in. With
    Expo in the workspace, that gave `@react-three/fiber` in the web app `expo` and `react-native`, gave `next`
    the React Compiler plugin and gave `vite` `terser`. None of them is used there. If the web app ever needs one
    of these (the React Compiler, for example), remove its line.
  - A security pin: `cross-spawn` on its patched 7.x release. The Expo CLI brings it in as a production
    dependency, where the dependency audit in CI blocks the advisories against the older 7.0 line. Remove the pin
    once Expo's own packages ask for a fixed version.
  - A second one: `plist` 5.0.1, only where `simple-plist` (under Expo's config tools) asks for it, for
    GHSA-rwwr-mcmf-whxp. The version it replaces has no binary parser, so it was never exposed, but the advisory covers
    it. 5.x is an ES module: `simple-plist` loads it through `require`, which needs Node 22.12 or newer. Remove the pin
    once `simple-plist` asks for a fixed version.
  - Keep the lockfile's other entries as they are when you change these: resolve from the existing `pnpm-lock.yaml`
    and check that only this app's part of it moved.
- `.expo/` and `expo-env.d.ts` in the root `.gitignore`, because Prettier reads only that file.
- The architecture inventory reads this app's environment variable names and runtime dependencies
  (`apps/web/scripts/architecture/inventory-builder.ts`); the register's component is `app-expo-proof`.

## Checks

From the repository root, `pnpm lint`, `pnpm typecheck` and `pnpm test` include this app. On its own:

```bash
pnpm --filter @cellr/mobile-expo lint
pnpm --filter @cellr/mobile-expo typecheck
pnpm --filter @cellr/mobile-expo test
pnpm --filter @cellr/mobile-expo bundle:ios   # expo export --platform ios: the JavaScript bundle, into dist/
```

CI runs the same four in a job of its own, `mobile-expo` (_Expo proof client · types · tests · iOS bundle_), which
installs only this app and its workspace dependencies, and then runs the secret patterns of
`scripts/check-bundle-secrets.sh` over a plain export (`pnpm --filter @cellr/mobile-expo bundle:ios:plain`, into
`dist-plain/`). No EAS and no Expo account; not a required check.

The unit tests run under Vitest, like the rest of the repository, not under Expo's documented `jest-expo` preset.
They cover plain TypeScript and load no React Native module, so they do not need it. And `jest-expo` brings jsdom's
type definitions into the workspace, where they reach every package that uses Vitest and add browser types to code
that is checked as Node only (`scripts/storage-backup` stopped type-checking). A test that renders a screen will
need [`jest-expo`](https://docs.expo.dev/develop/unit-testing/) after all, together with a fix for that.

The tests cover the token store, the single-flight renewal, sign-out and what it leaves behind, the API client's
401 handling, the configuration and the error mapping, and for step 2:

| What                     | Test                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scan                     | `scan/flow.test.ts`: the photo and its small copy go to `POST /scans` with the bearer, as their own bytes with a declared length; a failed read (network or file) keeps the photo; a cancelled camera, a camera error or a photo taken while the session changed hands sends nothing. `api/multipart.test.ts`: the body through the installed `expo/fetch` and a standard multipart parser. `device/camera.test.ts`: the two JPEGs, the original deleted, every file deleted when a copy fails or a wipe ran meanwhile. `api/scan.test.ts`, `residue.test.ts`: the upload is bound to the session generation of before the file reads; A's photo, read slowly while A signs out and B signs in, is never sent. `scan/flow.test.ts`: a scan left while its files are read sends nothing; after an answer that may have reached the server the photo is read again only on confirmation. |
| One bottle after a retry | `scan/flow.test.ts`: the debug switch drops the add's answer after the server did it; the retry sends the same key and there is one bottle; also several lost answers, an unreadable success, a request that never left, a lost wine creation, another wine picked after an uncertain attempt (the first add's wine shown), a double tap; leaving during a save keeps the key, discarding sends no `POST /bottles`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Placement                | `scan/flow.test.ts`: `PATCH /bottles/:id`, never `/smart-cellar`; a lost move answer, then the same move again; a spot taken meanwhile. The cellar is told about a save and a placement, also a slow placement that lands after Done, and not after the session changed hands.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Restart                  | `residue.test.ts`: a second launch that shares only the Keychain with the first is signed in and reads the cellar with the stored token; no token in the caches, the scan, the files or a request body; a renewed pair survives the restart.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| No residue               | `residue.test.ts`: after A signs out (also offline) the Keychain, the answers, the scan, the photo files and the image caches are empty, and B sees nothing of A; a late answer for A lands nowhere; a failed file delete is reported and retried.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

They use stand-ins for the Keychain, the files, Supabase Auth and CELLR's `/api/v1` (`src/test/fake-cellr.ts`, which
keeps the server rules the client depends on: the bearer, one add per key, an existing wine, a harmless repeated
move). So they prove this client's rules, not the server's: that `add_bottles_once` keeps its promise is the server's
own tests' job (`server/cellar/service.test.ts`, `supabase/tests/99_scan_sessions.test.sql`), and the device run's.

## Not done yet, by protocol step

| Step | Protocol asks                          | This proof                                                                                                                                                                                                                                                                                                                                           | To do                                                                                                                      |
| ---- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| T0   | Fresh install opens on sign-in         | Sign-in is what a device without a session shows; the install marker wipes old Keychain items first.                                                                                                                                                                                                                                                 | Run on a device with a packaged build.                                                                                     |
| T1   | Cold start, measured                   | Nothing.                                                                                                                                                                                                                                                                                                                                             | A development or internal-distribution build (EAS, with the owner), then the measurement. Not possible in Expo Go.         |
| T2   | Sign in with the e-mail code           | Built. Error mapping follows the web's.                                                                                                                                                                                                                                                                                                              | Run it. On E2: the unlisted address, and that the hosted Auth answers it as the local stand-in does.                       |
| T3   | Bearer on every call, images by header | Bearer and no cookies on every call, the photo upload included. The only image shown is the photo just taken, from its own file.                                                                                                                                                                                                                     | An image from `/api/v1/images/:id` with the `Authorization` header in its source.                                          |
| T4   | Token renewal, one at a time           | Built and unit-tested: one renewal for parallel 401s, Keychain first, a refused renewal signs out cleanly.                                                                                                                                                                                                                                           | The debug switch _expire access token_. Device runs (a) to (c). On E2: the reused refresh token.                           |
| T5   | Scan                                   | Built and unit-tested: the system camera or a picked photo, `POST /api/v1/scans`, the wine shown, a choice when the server is not sure, a new wine when it knows none.                                                                                                                                                                               | Run it against the model stub; measure the latency.                                                                        |
| T6   | One saved bottle after a retry         | Built and unit-tested: `idempotencyKey` once per add, the same key on every retry, the debug switch _drop next write's answer_.                                                                                                                                                                                                                      | Run it on a device against a real `/api/v1` and count the bottles.                                                         |
| T7   | Placement in the 3D rack, frames       | A flat grid of the place's spots; tap a free one (`PATCH /bottles/:id`, move). No 3D.                                                                                                                                                                                                                                                                | The rack in a GL view, the frame recorder.                                                                                 |
| T8   | Still signed in after a restart        | The session is restored from the Keychain at launch, and the cellar read again from the API; unit-tested over a simulated restart.                                                                                                                                                                                                                   | Run it, including a reboot.                                                                                                |
| T9   | Storage audit                          | No cookie is sent or stored by this client's calls; tokens are written to the Keychain only. CI runs the secret patterns of `scripts/check-bundle-secrets.sh` over the bundle (B3), over a plain export (`bundle:ios:plain`, `--no-bytecode`), because Hermes bytecode packs its strings end to end and one pattern then matches across two of them. | The debug switch _storage dump_.                                                                                           |
| T10  | Sign out, then the other account       | Built and unit-tested: after sign-out the Keychain, memory, the scan in progress, the photo files, the image caches and the answer cache hold nothing of the first account.                                                                                                                                                                          | Run it with both fixture households. On E2: the refused refresh token and how long the access token stays valid (R-NAT-1). |
| T11  | Offline                                | (a) without a network the session is kept and the screen says it is offline; (b) a write that failed offline is retried by the person with the same key.                                                                                                                                                                                             | (c) a queue of writes for later: not built (R-NAT-5).                                                                      |
| T12  | Reinstall is signed out                | The install marker, unit-tested.                                                                                                                                                                                                                                                                                                                     | Run it with a packaged build. Expo Go cannot show it: the sandbox belongs to Expo Go, not to this app.                     |
| T13  | Crash and hang logs                    | Nothing.                                                                                                                                                                                                                                                                                                                                             | After a device run.                                                                                                        |

Also open: Dutch copy (the proof is English only), a retry of a sign-out the server never heard of (register risk
R-NAT-4), resuming an add interrupted by closing the app (R-NAT-5) and linking the app to the owner's Expo account.

### Before a public release

- **Remember a failed cleaner across a restart.** A sign-in is refused while a cleaner of the last wipe has failed,
  but only until the app restarts (`src/auth/session.ts`, "What these rules do not cover"). After a restart the next
  person can sign in, and any file that cleaner could not delete (a photo, the image cache) is still in the app's
  cache folder. No screen shows it, but it is the previous account's data. Required before a public release.

## Device test (Phase 0, step 2)

Against the local stack or an approved non-production environment only (see above), with Expo Go, in a development
build (`pnpm --filter @cellr/mobile-expo start`; the debug switch exists only there). You need two accounts on the
environment's list, A and B, in different households; A's household with one place (a small rack). Have the synthetic
label photo in the iPhone's Photos, or print it.

1. **Login.** Open the app, sign in as A with the e-mail code. A's cellar appears; note the bottle count.
2. **Renewal.** Leave the app open past the access token's lifetime (an hour by default, shorter if the environment
   sets it), then pull down to refresh: the cellar loads without a new sign-in.
3. **Scan.** Tap **Scan**, then **Take a photo** (allow the camera) or **Choose a photo**. The photo shows, then the
   wine: "Recognised", a choice ("Which wine is it?") or "A wine you do not have yet", with the vintage.
4. **One bottle after a retry.** Switch on **Drop the next write's answer**, then tap **Save one bottle**. The screen
   says you seem to be offline and that trying again cannot add a second bottle; the switch has turned itself off.
   Tap **Try saving again**: "Saved. The first try had gone through; trying again added no second bottle." Back in the
   cellar (Done), the count went up by exactly one. (A new wine also needs `POST /wines` first: with the switch on,
   that is the answer dropped; the second try then adds the bottle, still exactly one.)
5. **Placement.** On the same screen, under "Put it in a place", tap a free (open) spot of the rack. "Placed in …,
   shelf …, spot …". To see a lost move: before tapping, switch the debug switch on again; tap the spot, then tap it
   again after the error. The cellar shows the place's name for that wine.
6. **Restart.** Close the app from the app switcher (and for T8 in full, restart the iPhone). Open Expo Go and the
   project again: still signed in as A, and the cellar shows the bottle, placed.
7. **Sign-out.** Tap **Sign out**: the sign-in screen. Optional, offline: switch on airplane mode first; sign-out
   still returns to the sign-in screen.
8. **No residue.** Sign in as B. B's household name and cellar appear, and nothing of A's: not the wine, not the
   bottle count, not the place. Open **Scan**: no photo or result of A's scan is shown.

Write down per step: worked or not, the time it took, and anything unexpected. Expo Go cannot show T12 (reinstall)
or measure T1, and the camera's original and copies sit in Expo Go's own cache folder for this project.

**Run on 2026-12-21:** a physical iPhone, Expo Go, the staging environment. All 8 steps passed
(`docs/ultra-sprint/PHASE-0.md`, "Progress").

### Troubleshooting

- **Expo Go cannot reach the development server over Wi-Fi** (the project does not load, or times out). On that run,
  Windows had classified the Wi-Fi as a **Public** network, and the firewall rule for Node that Windows offers covers
  private networks only. Either mark that network as Private in Windows' network settings (only on a network you
  trust), or use Expo's tunnel: sign in once with `npx expo login`, then start with `npx expo start --tunnel` in
  `apps/mobile-expo`. The tunnel worked on that run. It serves the development bundle from a public address through
  Expo's tunnel service for as long as it runs, so stop it when you are done and keep using a non-production
  environment.
