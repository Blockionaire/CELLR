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
   `.preview` at the end**. Tick no capabilities.
6. [App Store Connect](https://appstoreconnect.apple.com) › Apps › **+** › New App: iOS, a test name (for example the name followed by "Preview"), the
   main language, the identifier from step 5, and any SKU (for example `cellar-preview`).

## At Expo

7. In PowerShell, in the CELLR folder on the newest `main`: `pnpm install`, then `cd apps/mobile-expo`.
8. `npx eas-cli@latest login`, then `npx eas-cli@latest init`. Say **yes** to creating the project. It then warns that it cannot write
   the project id into the app's settings: that is right. Copy the id.
9. In the same window: `$env:CELLR_EAS_PROJECT_ID = "the id"`. A new window needs this line again.
10. On [expo.dev](https://expo.dev) › the project › Environment variables, add these three to **preview** only, visibility **Sensitive**. The values
    are the staging ones already in your `.env.local`:
    `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
11. Check it, which builds nothing: `npx eas-cli@latest env:exec preview "pnpm build:check preview"`. It must say **Ready for a preview
    build**. If not, it names what is missing.

## Build

12. Tell Claude you approve build 1. Then: `npx eas-cli@latest build --platform ios --profile preview --auto-submit`
    - Sign in to Apple when asked. Say **yes** to making a certificate, a profile and an App Store Connect key.
    - If it offers a **paid plan**, say **no** and stop.
13. Wait. You may close the window: Expo's website shows the progress.
14. In App Store Connect › the test app › TestFlight, check that you are an internal tester. Install the app with **TestFlight** on
    your iPhone, and follow [BUILD-1-TEST.md](BUILD-1-TEST.md). If Apple e-mails about "missing reasons", send Claude that text.

## Do not

- Do not run `npx testflight`: it makes a **production** build.
- Do not run `eas submit` on its own: it uses the real app's identifier. Step 12 submits by itself.
- Do not start another build to try something. Each one needs your approval.
