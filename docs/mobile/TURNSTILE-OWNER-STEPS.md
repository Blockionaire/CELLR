# The robot check: your steps

Cloudflare Turnstile checks that a person, and not a script, asks for a sign-in code. It is built into the web and the app, and
it is **off**. These are the steps to turn it on: first on staging, then for everybody.

It costs nothing. If Cloudflare asks for a payment, stop: you are in the wrong place.

The background, and the complete list of tests, are in [OPEN-SIGNUP.md](../OPEN-SIGNUP.md), section 6.

## Before you start

- Build 1 of the app does not need any of this. It can go to TestFlight while the check is off.
- The app on your phone must already have the check in it: build 1 or later, or Expo Go with the newest code.
- Never put the secret key in a chat, a mail or GitHub. Do not send it to Claude either; Claude does not need it.

## 1. Make the account

1. Make a free account at [Cloudflare](https://dash.cloudflare.com/sign-up). Turn on two-step sign-in.
2. Skip everything about adding a website or moving a domain. It is not needed.
3. Open **Turnstile** in the menu and choose **Add widget**. Make two:

   | Name             | Host name                                           | Mode    | Pre-clearance |
   | ---------------- | --------------------------------------------------- | ------- | ------------- |
   | CELLR staging    | the address of the staging site, without `https://` | Managed | No            |
   | CELLR production | the address of the live site, without `https://`    | Managed | No            |

Each widget has two values: a **site key**, which is public, and a **secret key**, which is not.

## 2. Turn it on for staging

Keep to this order. The other way round, nobody can get a code.

1. **Vercel**, the **staging** project, Settings, Environment Variables: add `CELLR_TURNSTILE_SITE_KEY` with the **site key** of
   "CELLR staging". Then redeploy, and **wait until the deployment shows Ready**.
2. **Look whether it is live.** Open the staging site's address with `/api/v1/auth/check` behind it.
   - You see `"kind":"turnstile"`: good, go on.
   - You see `{"check":null}`: the key is not live. **Stop here** and look at step 1 again.
3. Ask for a code on the staging website and in the app. Both arrive.
4. **Supabase**, the **staging** project: Authentication → Bot and Abuse Protection → Enable CAPTCHA protection. Choose Turnstile, enter
   the **secret key** of "CELLR staging", and save.
5. Ask for a code again at once, on the website and in the app. If one does not arrive, turn it off (section 5).

## 3. See that it works

- [ ] A code arrives on the website, on Wi-Fi and on mobile data, also on a phone with the keyboard open.
- [ ] A code arrives in the app, on Wi-Fi and on mobile data.
- [ ] Signing in with your PIN works. So does setting a new PIN.
- [ ] You stay signed in after more than an hour.
- [ ] Cloudflare's Turnstile page shows that checks were done.
- [ ] A request without the check is refused. Ask Claude to do this one with you (step A4 in OPEN-SIGNUP.md).

Usually you see nothing of the check except a button that waits a few seconds. Now and then there is a box to tick. That is normal.

Leave it on for a few days and use staging as usual.

## 4. Turn it on for everybody

Only when all of section 3 is good, and every version of the app that people use has the check in it. An older version could no longer
get a code.

Do section 2 again, with these differences:

- **Vercel:** the live project, for **Production** only, with the site key of "CELLR production".
- **Supabase:** the **production** project, with the secret key of "CELLR production".
- Open `/api/v1/auth/check` on the live site.

The two keys of staging never go to production, or the other way round.

If the live site ever gets another address, first add that address to the "CELLR production" widget at Cloudflare.

## 5. Turn it off

**Supabase first:** the same place as in section 2, step 4, and switch CAPTCHA protection off. It works at once, for the website and the app, and
needs no redeploy. Then look for the cause in peace.

The key in Vercel may stay where it is. If you want it gone too, remove `CELLR_TURNSTILE_SITE_KEY` **after** that and redeploy.

While the check is on and does not work, nobody can get a code. Signing in with a PIN goes on working, and nobody who is signed in is
signed out.
