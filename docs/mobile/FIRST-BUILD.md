# The first TestFlight build: the owner's checklist

For the day the name is confirmed. Everything else is ready in the code. Set aside about an hour, plus waiting. It costs
nothing beyond the Apple membership you already pay for. What to test afterwards: [BUILD-1-TEST.md](BUILD-1-TEST.md).

Build 1 is a **private test app on staging**. It has its own identifier (yours, ending in `.preview`), so the real
app's name and place in the store stay untouched.

**Never paste a value from this page into the repository, an issue or a chat.** It is public.

## Decide, and tell Claude

1. **The name**: 2 to 30 characters, not in use in the App Store. It can still change later.
2. **The bundle identifier**: like `eu.something.winecellar`, without "blockionaire" and best without the app's name. **It
   can never change after the first upload.**
3. **The main language** of the store page (the plan says English).
4. That the condition for giving the staging key to a test app is met (OD-017; [NATIVE-APP-PLAN.md](NATIVE-APP-PLAN.md) §5, step 7).

Claude puts 1 and 2 in one file (`apps/mobile-expo/src/config/app-name.json`) through a pull request. Wait until it is merged.

## At Apple

5. [developer.apple.com](https://developer.apple.com/account) › Identifiers › **+** › App IDs › App. Enter your identifier **with
   `.preview` at the end**. Tick no capabilities. It is permanent once a build is uploaded.
6. [App Store Connect](https://appstoreconnect.apple.com) › Apps › **+** › New App: iOS, a **test name** (for example the name followed by
   "Preview"), the main language, the identifier from step 5, and a SKU (a code only you see, for example `cellar-preview`).
   - **Do not skip this step.** Without it, the build command makes the record itself, **with the app's real name**.
   - The test name is held as long as this record exists. The SKU can never be used again, not even after
     [removing the app](https://developer.apple.com/help/app-store-connect/create-an-app-record/remove-an-app/).
7. App Store Connect › Users and Access › Integrations. If it shows **Request Access**, ask for it now: step 13 needs it, and
   Apple [reviews the request](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/).

## At Expo

8. In PowerShell, in the CELLR folder on the newest `main`: `pnpm install`, then `cd apps/mobile-expo`.
9. `npx eas-cli@latest login`, then `npx eas-cli@latest init`. Say **yes** to creating the project. It shows the project id and
   then **ends with a red error, "Cannot automatically write to dynamic config". That is expected.** Copy the id.
10. In the same window: `$env:CELLR_EAS_PROJECT_ID = "the id"`. A new window needs this line again.
11. On [expo.dev](https://expo.dev) › the project › Environment variables, add these three to **preview** only, visibility **Sensitive**. The values
    are the staging ones already in your `.env.local`:
    `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
12. Check it, which builds nothing: `npx eas-cli@latest env:exec preview "pnpm build:check preview"`. It must say **Ready for a preview
    build**. If not, it names what is missing.

## Build

13. Tell Claude you approve build 1. Then: `npx eas-cli@latest build --platform ios --profile preview --auto-submit`
    - **"Commit changes to git?"** Answer **no**, stop, and tell Claude: something in the folder differs from `main`.
    - Sign in to Apple when asked. Say **yes** to making a certificate, a profile and an App Store Connect API key.
    - **"Select role for the generated API key"**: choose **APP_MANAGER**, not the default ADMIN. If it does not ask, stop and
      tell Claude. What you grant here is explained below.
    - If it offers a **paid plan**, say **no** and stop.
14. Wait. You may close the window once the upload to TestFlight is scheduled: Expo's website shows the progress.
    - Apple may e-mail **ITMS-90683**, "Missing purpose string in Info.plist", about `NSMicrophoneUsageDescription`: the
      camera package mentions the microphone in its code. CELLR never uses it. Send Claude the mail: only then does the
      next build get a text for it, one that says just that. Nothing is added beforehand.
15. App Store Connect › Apps › the test app › **TestFlight**. The build command normally makes a group "Team (Expo)" under
    Internal Testing with you in it. If you are not in one:
    1. **+** next to Internal Testing, name the group, tick **Enable automatic distribution**, **Create**.
    2. Open the group › **Invite Testers** › tick yourself › **Add**.
    3. If the build is not listed in the group: **Add Builds** › choose it › **Next**.
16. Open the invitation on your iPhone, install the app with **TestFlight**, and follow [BUILD-1-TEST.md](BUILD-1-TEST.md). If Apple e-mails
    about "missing reasons", send Claude that text.

## What you give Expo in step 13

- **An App Store Connect API key.** With it, Expo can upload builds without you. Apple applies such a key to **all your
  apps**; it cannot be limited to one. The role is what you can limit. An ADMIN key could also manage users.
  **App Manager is enough**: Apple allows it to [upload builds](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/).
- **The distribution certificate and profile**, which sign the app.

Expo **keeps both on its servers**, encrypted, for the next builds ([Expo on security](https://docs.expo.dev/app-signing/security/)). To take them back, do both:

- **At Apple, which is what really ends it.** The key: App Store Connect › Users and Access › Integrations › Team Keys › Edit ›
  Revoke Key. The certificate: developer.apple.com › Certificates › Revoke.
- **At Expo, which removes its copy:** the project's Credentials page on expo.dev, or `npx eas-cli@latest credentials`.

## Do not

- Do not run `npx testflight`: it makes a **production** build.
- Do not run `eas submit` on its own: it uses the real app's identifier. Step 13 submits by itself.
- Do not start another build to try something. Each one needs your approval.

## Before build 1

- **The robot check at sign-in** (Cloudflare Turnstile, [OPEN-SIGNUP.md](../OPEN-SIGNUP.md) section 6). Decided on 2026-12-24: it is in the first
  version. The change that adds it (`react-native-webview`) **must be on `main` before build 1 is made**: it is native code, so a build without
  it can never get it later. It is off, and build 1 needs no Cloudflare account. The keys can come afterwards, without a new build: [your steps](TURNSTILE-OWNER-STEPS.md).
