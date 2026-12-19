# Client comparison protocol: Capacitor versus Expo on one iPhone

**Status:** draft for Phase 0, step 2 (APP), 2026-12-18. Nothing has been built or installed yet. This document
says what will be built, how both clients are tested and how the choice is made. It also says what each build path
needs, because that decision is the owner's (§7). Authentication follows
[`NATIVE-AUTH-CONTRACT.md`](NATIVE-AUTH-CONTRACT.md).

## 1. What is being compared

Two internal iPhone clients built from the same commit:

- **C — Capacitor.** A React client whose web bundle is packaged into the app (`webDir`). API calls go over native
  HTTP (`CapacitorHttp`). `server.url` stays out of every build that is tested: it is for development only, and
  Capacitor's own documentation says it is "not intended for use in production"
  ([config](https://capacitorjs.com/docs/config)).
- **E — Expo.** A React Native client built as a development build or an internal-distribution build. It is not run
  in Expo Go for the measurements (§7.1).

Both use `@cellr/domain` for shared rules and call the same `/api/v1` with bearer tokens. Neither may:

- wrap the live website;
- load remote code;
- ship a service credential (contract §4).

The question is not which is nicer to write. It is which one passes the hard gates (§5) at the lower delivery and
maintenance cost.

**A known cost difference, before any device test:** the web app is Next.js with server rendering and route
handlers. It cannot be exported as a static bundle as it stands. C therefore needs a separate static client shell
that reuses React components from `apps/web` where they do not depend on the server. E needs new React Native screens
and reuses `@cellr/domain`, but not the web components. The protocol records how much each client actually reused
(§4, M7).

## 2. Shared fixture (synthetic, invented)

Both clients are tested on exactly the same data. It follows the shape of the review cellars proposed in #215
(`docs/review-environment/REVIEW-DATASET.md` on that branch): households named `Review · …`, ids in the review
namespace `eeeeeeee-0000-4000-8000-…`, invented producers and wines, real regions only.

The fixture is new and much smaller. Its ids end in `…0000000a…` (household A) and `…0000000b…` (household B), so
they cannot collide with #215's five cellars. Agree the exact suffixes with INF before seeding.

| Item              | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts          | `native-a` and `native-b`, each the only member of one household. On E1 they use `.test` addresses. On E2 they use two test mailboxes the owner holds; the addresses are never committed. Both are on the environment's allow-list. A third address, `native-unlisted`, is **not** on the list. On E2 a fourth test mailbox, `native-listed-new`, is on the list but has no account yet (contract §1.1, P3); it stays without one until T2's password check has run.                                                                                                                                  |
| Household A       | `Review · Native A`. One storage place, **Proefrek**: a 3 × 4 rack (12 slots, rendered in 3D) holding 5 bottles, with slot row 2 / col 3 left empty for the placement test.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Wines in A        | 1 × Domaine des Essais "Cuvée Protocole" 2019, red, Côtes du Rhône (**the scan target**, not yet in the cellar)<br>2 × Château Fictif 2016, red, Bordeaux<br>1 × Weingut Beispiel Riesling Kabinett 2021, white, Mosel<br>1 × Bodega Prueba Crianza 2018, red, Rioja<br>1 × Tenuta Esempio Rosato 2023, rosé, Toscana                                                                                                                                                                                                                                                                                 |
| Household B       | `Review · Native B`: one shelf with 2 × Quinta do Teste Tinto 2020 and 1 × Clos Témoin 2015. Every name differs from A's, so residue from A is easy to see.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Label image       | [`fixtures/label-cuvee-protocole.svg`](fixtures/label-cuvee-protocole.svg), an invented label marked "synthetic test label". Print it at A6, or show it on a second screen at a fixed brightness, and photograph it from 25 cm.                                                                                                                                                                                                                                                                                                                                                                       |
| Model stub        | No paid model. On E1 the local stack's OpenAI-compatible stand-in ([`mock-supabase.mjs`](../../scripts/local-stack/mock-supabase.mjs), `POST /__test/openai`) is programmed to read the fixture as "Domaine des Essais, Cuvée Protocole, 2019". Program it by a text match on "PROTOCOLE", and by the JPEG size as a fallback. Delay is 0 ms, so the measurement is client plus network. The answer's format is copied from the e2e scan fixtures (for example `apps/web/e2e/acceptance.spec.ts`). On E2 the scan step is skipped unless the owner approves an environment whose AI points at a stub. |
| Debug build flags | Both clients carry the same development-only switches, removed from any later TestFlight build:<br>• **expire access token** (replaces the stored access token with an expired one);<br>• **drop next write response** (the request is sent, its answer thrown away);<br>• **frame recorder** (§4, M3);<br>• **storage dump** (lists cookie and non-Keychain storage keys, never values).                                                                                                                                                                                                             |

### Environments

| Env | What                                                                                                                                                                                                                                                                                                                                                                                                                              | Used for                                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | The repository's local stack (`scripts/local-stack`: real Postgres and PostgREST, fake Auth and AI, no Docker) plus `next start` on the owner's Windows machine. The phone reaches it on the same Wi-Fi through a local port forward, because the stack binds to 127.0.0.1. Plain HTTP to a LAN address needs App Transport Security's local-networking exception, in development builds only. Codes are read from `/__test/otp`. | The whole journey and every measurement. No cost and no hosted change. TST confirms the stack runs on Windows first (Phase 0 step 1).                                                                                                     |
| E2  | The approved non-production environment from INF (preview isolation, #214/#184), with real Supabase Auth.                                                                                                                                                                                                                                                                                                                         | The auth claims that the fake Auth on E1 cannot prove: rotation, revocation, allow-list refusal, "confirm email on / password sign-up off" (T2) and the other hosted settings (contract §1.1, §5 S7, §6). Only with the owner's approval. |

## 3. Device test script

Run it once per client, on the same iPhone with the same iOS, on the same day, with the same fixture freshly seeded.
Record the iPhone model, iOS version, battery level (above 50 %, Low Power Mode off), Wi-Fi network and client build
id. Every step has a pass condition; a failure is written down with a screen recording, never retried silently.

| #   | Step                                                                                                                                                                                                                                                                                                                                                                                          | Pass condition                                                                                                                                                                                                                                                                                                                                                               |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T0  | Fresh install (delete the app first). Seed the fixture and program the stub.                                                                                                                                                                                                                                                                                                                  | The app opens on sign-in with nothing cached.                                                                                                                                                                                                                                                                                                                                |
| T1  | **Cold start**, 10 times. Close from the app switcher, wait 30 s, tap the icon.                                                                                                                                                                                                                                                                                                               | Measured (M1). No crash.                                                                                                                                                                                                                                                                                                                                                     |
| T2  | **Sign in** as `native-a` with the email code. Also try `native-unlisted`. E2 also, **confirm email on / password sign-up off** (contract §1.1, P3): with the build's publishable key alone, call `auth.signUp({ email, password })` for `native-listed-new`; try to sign in with that password; then sign in as `native-listed-new` by email code, sign out, and try the password once more. | Lands in `Review · Native A`. `native-unlisted` gets the "not on the list yet" message, from Auth's refusal (contract §3.1 step 3, S5), and no code is sent. E2: Auth's answer for it is `500 unexpected_failure` as on E1, and no account is created. The password sign-up gets **no session**, and the password never signs in, neither before nor after the code sign-in. |
| T3  | **Transport.** Open the cellar, a wine and an image.                                                                                                                                                                                                                                                                                                                                          | Every call carries `Authorization: Bearer`. No CORS or origin error. Images show through the header path (contract §2).                                                                                                                                                                                                                                                      |
| T4  | **Token renewal.**<br>(a) Use _expire access token_, then open a screen.<br>(b) Repeat with 5 parallel calls.<br>(c) Leave the app in the background past the token lifetime and return. E2 also: after 10 s, present the old refresh token again.                                                                                                                                            | (a) One 401, one renewal, the screen loads.<br>(b) Exactly **one** renewal request in the Auth log.<br>(c) Still signed in.<br>E2: the old refresh token is refused and the client signs out cleanly, never into a half-signed-in state.                                                                                                                                     |
| T5  | **Scan** the fixture label, 10 times.                                                                                                                                                                                                                                                                                                                                                         | The proposal names Domaine des Essais "Cuvée Protocole" 2019 every time. Latency is measured (M2). The camera permission prompt appears only on the first scan.                                                                                                                                                                                                              |
| T6  | **One saved bottle after retry.** Use _drop next write response_, then save the scanned wine as 1 bottle. The client shows a failure; tap retry.                                                                                                                                                                                                                                              | Exactly **one** new bottle on the server (`GET /api/v1/cellar` and a server-side count). The retry carried the same `idempotencyKey`, and the answer says `replayed`.                                                                                                                                                                                                        |
| T7  | **Placement.** Place that bottle at Proefrek row 2 / col 3 in the 3D rack, then run the frame recorder during a 10 s orbit (one finger, one full turn and back).                                                                                                                                                                                                                              | The slot is stored (`GET` shows it) and the 3D rack shows the bottle there. Frames are measured (M3).                                                                                                                                                                                                                                                                        |
| T8  | **Restart.** Force-quit and relaunch. Then reboot the phone and launch again.                                                                                                                                                                                                                                                                                                                 | Still signed in, the bottle is still in its slot, no duplicate, no second sign-in.                                                                                                                                                                                                                                                                                           |
| T9  | **Storage audit.** Use _storage dump_.                                                                                                                                                                                                                                                                                                                                                        | No `sb-*` cookie in any cookie store. No token-like value (`eyJ…`, the refresh token) outside the Keychain. No secret patterns (B3).                                                                                                                                                                                                                                         |
| T10 | **Sign out, then sign in as `native-b`.** Note one of A's image ids first.                                                                                                                                                                                                                                                                                                                    | After sign-out, sign-in shows. As B, nothing of A appears anywhere: households, cellar, rack, search, images, queued uploads. A's image id with B's token is not found. E2: A's refresh token is refused. A's access token still works until `exp`; record how long it stayed valid (R-NAT-1).                                                                               |
| T11 | **Offline.** (a) Launch in flight mode with a valid session. (b) Try to save a bottle offline. (c) Reconnect.                                                                                                                                                                                                                                                                                 | (a) An offline state, not a sign-out. (b) A clear outcome (queued, or "not saved"), never a silent loss. (c) After reconnecting, no lost and no duplicated bottle (M4).                                                                                                                                                                                                      |
| T12 | **Reinstall.** Delete the app, install it again, launch.                                                                                                                                                                                                                                                                                                                                      | Signed out. The install marker wiped the Keychain items (contract §3.2).                                                                                                                                                                                                                                                                                                     |
| T13 | **Crash and hang logs.** After the run: Settings › Privacy & Security › Analytics & Improvements › Analytics Data.                                                                                                                                                                                                                                                                            | Count the entries for the app (crashes, hangs, `JetsamEvent`) (M5). No crash-reporting SDK is added for this proof.                                                                                                                                                                                                                                                          |

## 4. Measurements

| #   | Measure                 | Method (the same for both clients)                                                                                                                                                                                                                                                                                                     | Reported                                             |
| --- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| M1  | Cold start              | iOS screen recording at 60 fps. Count frames from the icon tap to the household's cellar list showing data (signed in).                                                                                                                                                                                                                | Median and slowest of 10 (ms)                        |
| M2  | Scan latency            | A client timestamp at the shutter, then one when the proposal is shown, plus the server's own time for the request from the local server log. Client overhead = total minus server time.                                                                                                                                               | Median and p90 of 10: total and client overhead (ms) |
| M3  | Dropped frames, 3D rack | An in-app frame recorder logs frame intervals during the 10 s orbit. C uses the WebGL render loop; E uses the GL view's loop. A frame longer than 1.5 × the display interval counts as dropped. The summary is exported through the share sheet. Instruments and Safari's Web Inspector need a Mac, so they are not the shared method. | Frames, dropped frames (%), longest frame (ms)       |
| M4  | Offline behaviour       | T11 outcomes, against the pass conditions.                                                                                                                                                                                                                                                                                             | Pass or fail per sub-step, with notes                |
| M5  | Crash logs              | T13 entries over the whole run.                                                                                                                                                                                                                                                                                                        | Count per kind                                       |
| M6  | Build reproducibility   | B1–B3 below.                                                                                                                                                                                                                                                                                                                           | Pass or fail, plus the recorded fingerprints         |
| M7  | Delivery cost           | • Lines of client code written<br>• Share of code reused from `apps/web` and `@cellr/domain`<br>• Native dependencies added<br>• Hours spent<br>• Accounts and money needed (§7)<br>• Steps per build that need a Mac or a cloud runner                                                                                                | A table                                              |

**Build reproducibility:**

- **B1.** Build twice from a clean checkout of the pinned commit, on two different days (or two runners). Record:
  - the commit SHA;
  - the Node and pnpm versions;
  - the lockfile hash;
  - the Xcode or build-image version;
  - the Capacitor or Expo SDK version;
  - the SHA-256 of the JavaScript bundle;
  - the app's size.

  Pass: the JavaScript bundles are byte-identical, and both builds succeed without an undocumented manual step.

- **B2.** Every native project setting the build depends on is in the repository or generated from it; nothing lives
  only on one machine.
- **B3.** The secret patterns of [`check-bundle-secrets.sh`](../../scripts/check-bundle-secrets.sh) are run over the
  built JavaScript bundle and the unpacked app. Pass: no hit.

**Proposed thresholds** (for the owner to confirm; they inform the choice, they are not hard gates):

- cold start median ≤ 3 s;
- scan client overhead median ≤ 1.5 s;
- dropped frames ≤ 5 % in the 3D orbit;
- zero crashes over the run.

## 5. Pass and fail

An option **fails** outright (Phase 0: "reject any option that fails isolation, requires a live-site wrapper or loses
data") if any of these happens:

- **Isolation:** T9 or T10 fails (cookie, token outside the Keychain, any residue of A after B signs in), T12 leaves a
  session behind, or B3 finds a secret.
- **Live-site wrapper:** a tested build loads the app from a remote URL (`server.url`, a remote bundle or an
  over-the-air update) or needs the live website to work.
- **Data loss:** T6, T8 or T11 loses a bottle or adds it twice.
- **Auth contract:** T2 or T4 fails, or on E2 an unlisted address gets an account.

An option **passes** when it clears every hard gate. The thresholds in §4 and any remaining work are recorded as
evidence, not as failures.

## 6. Decision rule

This is the rule from Phase 0, step 3:

1. Reject every option that fails §5.
2. If both pass, choose the one with the **lower delivery and maintenance cost** (M7 and §7). Missed thresholds count
   as remaining work in that cost.
3. If only one passes, it is the recommendation, with its remaining work.
4. If neither passes, **stop** and ask the owner for a scope decision.

INF checks the permission boundaries of the result and TST reviews regressions before the recommendation goes to the
owner. Device evidence (recordings, logs, fingerprints) is kept privately, and only the abstract outcome is
committed.

## 7. Building and installing on an iPhone from Windows

Facts checked on 2026-12-18 against the linked official pages. Prices change, so check them again before paying.

### 7.1 Expo

| Path                                                         | Needs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Cost                                                                                                                                                                                                                                                                    | Fit for the comparison                                                                                                                  |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Expo Go**                                                  | • The store app and an Expo account signed in on both sides ([setup](https://docs.expo.dev/get-started/set-up-your-environment/?platform=ios&device=physical&mode=expo-go)).<br>• Only libraries bundled in Expo Go (camera, secure store and GL are; custom native modules are not) ([Expo Go](https://docs.expo.dev/workflow/expo-go/)).<br>• The store version is on SDK 58 until early January ([SDK 59 beta](https://expo.dev/changelog/sdk-59-beta)). **Sources disagree on Apple membership:** the setup docs say a paid membership is needed, an Expo blog of 2026-11-02 says no Apple account is needed for the store app ([blog](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid)).                  | Free (if the blog holds)                                                                                                                                                                                                                                                | **Development aid only.** It runs JavaScript from the developer's machine, not a packaged build, so it fails "locally packaged" and B1. |
| **Development build or internal distribution via EAS Build** | • A paid Apple Developer Program membership: "All builds that run on an iPhone device require a paid Apple Developer account" ([create a build](https://docs.expo.dev/develop/development-builds/create-a-build/)).<br>• The iPhone registered for ad hoc signing (`eas device:create`; adding a device later means rebuilding) ([internal distribution](https://docs.expo.dev/build/internal-distribution/)).<br>• Developer Mode on the iPhone for development builds.<br>• Builds run on Expo's macOS cloud, started from Windows. Local `eas build --local` is not supported on Windows ([local builds](https://docs.expo.dev/build-reference/local-builds/)).<br>• EAS keeps the signing credentials unless they are supplied. | • Apple: $99 a year ([programs](https://developer.apple.com/programs/)).<br>• EAS Free: up to 15 iOS builds a month, low priority, 45-minute timeout, no overage.<br>• Starter: $19 a month plus usage, about $2–4 per iOS build ([pricing](https://expo.dev/pricing)). | **Yes.** A packaged, signed build on the iPhone from Windows only. B1 is checked by building twice.                                     |

### 7.2 Capacitor

The current Capacitor 9 needs Xcode 27, iOS 16 and **Node 24** ([update to 9](https://capacitorjs.com/docs/updating/9-0)).
Capacitor 8 needs Xcode 26 and Node 22 ([update to 8](https://capacitorjs.com/docs/updating/8-0)), which matches this
repository's Node 22.18 floor. "To build iOS apps, you will need macOS"
([environment setup](https://capacitorjs.com/docs/getting-started/environment-setup)).

| Path                                     | Needs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Cost                                                                                                                      | Fit                                                                                                                                                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A Mac with Xcode** (owned or borrowed) | A Mac that runs the required Xcode. Signing is either a free Apple ID Personal Team (in Xcode: up to 3 devices, app IDs expire after 7 days ([memberships](https://developer.apple.com/support/compare-memberships/))) or the paid membership.                                                                                                                                                                                                                                                                                   | A Mac. Personal Team free, or $99 a year.                                                                                 | **Yes.** It is also the only path where Safari's Web Inspector and Instruments are available.                                                                                                                  |
| **GitHub Actions macOS runner**          | • Standard runners are "free and unlimited on public repositories" ([runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)); `macos-26` and `xcode-27` images exist.<br>• Signing needs a certificate, a provisioning profile and an App Store Connect API key from the paid membership, stored as environment secrets.<br>• **This repository is public, so its logs are public, and an uploaded build would expose its environment's URL. Upload no artifact; install from a private channel.** | Runner free. $99 a year for Apple.                                                                                        | **Possible, with care.** Signing credentials in CI are an owner decision (OD-APP-11), and the workflow would need review by INF.                                                                               |
| **Codemagic**                            | An account, plus the signing credentials uploaded to a third party.                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 250 free macOS M2 minutes a month, then $0.095 a minute ([pricing](https://codemagic.io/pricing/)). $99 a year for Apple. | Possible. It adds another processor of credentials.                                                                                                                                                            |
| **Ionic Appflow**                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | —                                                                                                                         | **Not available.** New sales stopped on 2025-02-11 ([announcement](https://ionic.io/blog/important-announcement-the-future-of-ionics-commercial-products)), although Capacitor's setup page still mentions it. |

**Secure storage** for C has no first-party option open to new users. Capacitor's security guide points to Keychain
Services ([security](https://capacitorjs.com/docs/guides/security)). Candidates are `@capgo/capacitor-secure-storage`
(maintained for Capacitor 9) and `@aparajita/capacitor-secure-storage` (documents Capacitor 8). Capacitor
Preferences uses UserDefaults ([preferences](https://capacitorjs.com/docs/apis/preferences)) and is not an option.

For E, `expo-secure-store` uses the Keychain. Expo now calls the roughly 2048-byte limit historical, but still
advises handling errors for large values ([SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/)).
Supabase's React Native guides use AsyncStorage
([quickstart](https://supabase.com/docs/guides/auth/quickstarts/react-native)), which the contract does not allow
for tokens.

### 7.3 Common to both

- **TestFlight** (Phase 0, step 4) needs the paid membership. Builds expire after 90 days
  ([TestFlight](https://developer.apple.com/testflight/)).
- Ad hoc and development profiles need the device registered, and the limit is 100 iPhones per membership year
  ([devices](https://developer.apple.com/help/account/devices/devices-overview/)).
- Apple membership is owner-reported and not verified (Phase 0, "Conflicting evidence").

### 7.4 What this means for a fair comparison

From Windows alone, only E can be built and installed: EAS Build plus the Apple membership. C needs a Mac or a
macOS cloud runner holding signing credentials. That is part of C's delivery cost (M7), but it is not a reason to
skip C: Phase 0 asks for both on the same iPhone. The owner chooses the path for C in §8.

## 8. Open questions for the owner

1. **The macOS path for Capacitor:** a Mac you have or can borrow, a GitHub Actions macOS runner with signing secrets
   (public repository: no artifacts, logs reviewed), or Codemagic? Or do you accept that C is built last, once one of
   these exists?
2. **Apple Developer Program:** is the membership active, under which team, and may it be used for ad hoc signing of
   this proof? Who registers the iPhone (OD-APP-11)?
3. **Expo account and EAS Free:** may an Expo account be created for this proof, and may EAS hold the signing
   credentials, or should they be supplied? The free tier's 15 iOS builds a month should be enough for the proof.
4. **E2:** which approved non-production environment (from INF) may the auth checks run against, with which three
   test mailboxes (`native-a`, `native-b`, `native-listed-new`) and allow-list entries? Is a scan stub there in
   scope, or is the scan step left to E1?
5. **Capacitor 8 or 9:** stay on Node 22 (Capacitor 8, Xcode 26), or move the client to Node 24 for Capacitor 9?
6. **Thresholds** in §4: confirm or change them.
7. ~~**S5:** should a native sign-up attempt get the friendly "not on the list yet" message, given that the check also
   reveals who is on the list?~~ **Answered:** yes; the owner accepted that it reveals list membership. The client
   shows it from Supabase Auth's own refusal (contract §3.1 step 3). A dedicated pre-check route is specified, not
   built, until CELLR has a rate limit for anonymous callers (contract S5).
8. **Distributing the publishable key** (contract §1.1, P1): before any build leaves E1, will you decide to
   distribute the key, after the direct-access audit (P2) and with "confirm email on / password sign-up off" in place
   on the hosted project (P3)?
