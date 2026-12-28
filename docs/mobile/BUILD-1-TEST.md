# Build 1: what is new in a real build, and how to test it

Until now the app has only run inside **Expo Go**, Expo's own app, which loads our code from a computer. Build 1 is the
first time it runs as an app of its own. This page lists what that changes, from the code as of 2026-12-24, and gives a
short script for the phone. The steps before it are in [FIRST-BUILD.md](FIRST-BUILD.md).

## What differs

| Subject                                 | In Expo Go                                                            | In a real build                                                                                                                                                                                                                              | Test  |
| --------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Start-up and icon                       | Expo Go's icon, no splash of ours                                     | Our icon (light, dark, tinted), name and splash screen, for the first time                                                                                                                                                                   | 1, 2  |
| Settings of the build                   | `.env.local` on the computer                                          | Fixed in the app when it is built. A wrong one can only be put right by a new build, hence `pnpm build:check`                                                                                                                                | 3     |
| Camera question                         | iOS shows Expo Go's text                                              | Our own text, in the phone's language. A phone that refused once has to go through Settings                                                                                                                                                  | 4     |
| Photo library, file picker, share sheet | Work                                                                  | The same system screens. No permission is asked, and none is listed                                                                                                                                                                          | 5, 9  |
| Keychain (session)                      | In Expo Go's own part of the Keychain                                 | In our app's. Nobody is signed in at the first start; a deleted app leaves its Keychain item behind, and the install marker must wipe it (T0, T12)                                                                                           | 3, 10 |
| Files and caches                        | In Expo Go's folder for the project                                   | In our own folder, which iOS deletes with the app                                                                                                                                                                                            | 10    |
| Network                                 | http to a computer on the same Wi-Fi is possible; so is Expo's tunnel | **https only**, and no computer or tunnel is involved: the app must work on mobile data                                                                                                                                                      | 6     |
| Developer aids                          | Developer menu, reload, "Drop the next write's answer"                | None (`__DEV__` is false). A crash closes the app instead of showing a red screen                                                                                                                                                            | 11    |
| Native code                             | The versions inside Expo Go                                           | Exactly ours, compiled for the first time: gestures (dragging a bottle, stars), haptics, gradients, SF Symbols, image decoding. `react-native-reanimated` and `react-native-worklets` are built in as well, though the app does not use them | 7, 8  |
| Speed                                   | Development code, slow                                                | Compiled ahead of time. Only here can start-up be measured (T1)                                                                                                                                                                              | 2     |
| Fonts                                   | Loaded from the computer                                              | Packed in the app. If loading fails, the system font shows and nothing says so: look for it                                                                                                                                                  | 2     |
| Language                                | Follows the phone                                                     | The same, and iOS Settings can show a Language choice for the app itself                                                                                                                                                                     | 8     |
| Links into the app                      | None                                                                  | None. The app has a URL scheme because the router wants one, but nothing sends links to it, and no website is associated                                                                                                                     | –     |
| Notifications, background work          | None                                                                  | None: the app has no such code, so iOS never asks                                                                                                                                                                                            | –     |
| Updates                                 | Every reload                                                          | Only with a new build: updates over the air are not installed                                                                                                                                                                                | –     |

## The script

About 25 minutes, on staging, with accounts A and B from the README's device test and one paper wine label. Write down
"yes", or what you saw. Results stay private; only "passed" or "failed" goes into the repository.

1. **Icon.** After installing: our glass, not a grid of lines. Set the Home Screen to Dark and then to Tinted: it changes along.
2. **Start.** Open it from closed, three times. The splash shows the glass on the right background in light and in dark
   mode, with no white flash. Titles are in the serif typeface. Note roughly how many seconds until you can tap.
3. **Signed out first.** The first start shows the sign-in screen. Sign in as A with the code from the e-mail. If the app
   shows "configuration" problems instead, stop: the build has wrong settings. When staging has the robot check on, also do
   steps A2 and A7 of [OPEN-SIGNUP.md](../OPEN-SIGNUP.md) section 6 here: its web view is compiled for the first time in this build.
4. **Camera.** Scan › Take a photo. The question names our app and speaks of wine labels and a profile photo. **Refuse**:
   the app explains and offers Settings. Allow it there and take the photo of the label.
5. **A photo from the library.** Scan › Choose a photo. iOS asks for no permission.
6. **Mobile data.** Turn Wi-Fi off. Pull down in Cellar: it loads. Turn on airplane mode, close the app from the app
   switcher and open it: the saved cellar is there, says from when it is, and nothing can be changed. Turn everything
   back on: the line goes once the page on screen is fresh, and only then can you change something.
7. **Touch.** Give a tasting its stars by sliding (you feel ticks). In a rack, hold a bottle and drag it to another spot.
8. **Dutch.** iOS Settings › the app › Language › Dutch. The app is Dutch, and still signed in. No Language row? It may only
   appear when the phone has two or more preferred languages (not verified): add Dutch under General › Language & Region
   and look again.
9. **Files.** Profile › Download my data: the share sheet opens. If you have an old Wijnkelder backup, choose it in the
   import screen, look at the summary, and **cancel**.
10. **Nothing left behind.** Close the app and open it: still A. Restart the iPhone: still A. Delete the app and install it
    again from TestFlight: it must ask you to sign in. Sign in as B: nothing of A shows.
11. **Leave it running.** Use it normally for a day. TestFlight offers to send a report after a crash: do so.

If step 2, 3 or 10 fails, nobody else should get this build.

## What a build costs

Read on 2026-12-24 from Expo's own pages. Nothing here needs a paid plan.

- **The free plan has 15 iOS builds a month** ([pricing](https://expo.dev/pricing)), counted per calendar month. When they are used up, new builds
  wait for the first of the next month: "Free plan accounts do not incur overage charges"
  ([billing FAQ](https://docs.expo.dev/billing/faq/)). The command may then offer a paid plan (from $19 a month). Say no.
- **Whether a failed or cancelled build counts is not on those pages**, so treat it as if it does.
- **One iOS build runs at a time**, in the low-priority queue, and is stopped after **45 minutes** ([pricing](https://expo.dev/pricing)).
- **Time.** Expo gives no usual duration for a build like ours or for the free queue; the live queue is at
  [expo.dev/eas-build-status](https://expo.dev/eas-build-status). After the upload, Apple needs "usually 10-15 minutes"
  ([submit](https://docs.expo.dev/submit/ios/)). Build 1's own times are the first real figures: note them.
- A TestFlight build can be used for **90 days** ([Apple](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/)).
- Expo **plans** to move Expo Go to SDK 59 "in early January" ([SDK 59 beta](https://expo.dev/changelog/sdk-59-beta)); the date can shift. EAS is not
  tied to it: it has a build machine for SDK 58 ([list](https://docs.expo.dev/build-reference/infrastructure/)), so build 1 need not wait for the move.
