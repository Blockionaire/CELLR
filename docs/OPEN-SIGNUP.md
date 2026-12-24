# Opening sign-up to everyone

Until the owner opens it, CELLR is invite-only. The owner has decided that at launch everyone may create an account.
This is the runbook for that day, what protects an open sign-up, and what is still missing. Nothing in this document has
been carried out.

The repository is public: no e-mail address, project id or hosted value is written here or in a pull request.

## 1. How the gate works

- **The list decides, and only the list.** `private.allowed_signups` holds e-mail addresses and whole domains. A
  database trigger on `auth.users` refuses a **new** account whose address is not on it (migration 0007). It also holds
  for the iPhone app and for anyone who calls Supabase Auth directly.
- **An empty list means everyone may sign up.** There is no other switch. One row closes sign-up again for everybody
  who is not on the list.
- **Existing accounts never notice.** The trigger looks at new accounts only.
- On the web, `/api/v1/auth/otp/request` asks the same question first, so that a refused person reads "CELLR is
  invite-only for now, and this email isn't on the list yet" and gets no e-mail. The app shows the same sentence when
  Supabase Auth refuses. It is shown only after a refusal, so it needs no change on the day.
- **`CELLR_SIGNUP_TEXTS` changes words, never access.** `open` and the day it happens (`open 2027-01-31`) make the
  welcome page, the terms and the support page say that anyone can create an account; that day is then the "Last
  updated" of the terms and the support page. Unset, or anything else (`open` without a day too), they say CELLR is
  invite-only. No code that lets
  somebody in reads it (`apps/web/src/lib/signup-texts.test.ts` checks that).

## 2. Before the day

All of this can be done, and checked, while CELLR is still invite-only.

- [ ] **E-mail.** Everybody who signs in with a code costs one e-mail. Look up the plan at Resend: the free plan
      stops at 100 e-mails a day and 3,000 a month
      ([quotas](https://resend.com/docs/knowledge-base/account-quotas-and-limits)), and over the limit an e-mail is
      not sent later either: people simply cannot sign in with a code. A larger plan costs money: the owner decides
      first.
- [ ] **CAPTCHA: decide, and preferably have it on before or on the day.** It is the only thing here that also guards
      Supabase Auth itself (gap 1): with it on, Supabase sends no code without a solved check, whoever asks. Supabase
      Auth supports [Cloudflare Turnstile and hCaptcha](https://supabase.com/docs/guides/auth/auth-captcha), and both
      have a free variant ([Turnstile's](https://developers.cloudflare.com/turnstile/plans/)). It is **not built**: size
      **M**, about three to five days with testing. Section 6 compares the two and gives the advice. The iPhone app
      has to know it **before** it is switched on: a version without it can then no longer ask for a code. So it
      belongs in the version that goes to the App Store first. Opening without it is possible; it means accepting gap 1.
- [ ] **Supabase → Authentication → Rate Limits.** _Emails per hour_ is the one limit that holds whoever asks, so it is
      the brake on abuse as well as on growth: set it to what the e-mail plan can carry in an hour, not higher (SETUP
      suggested 30, enough for a few friends). **Leave the limits per IP address as they are.** Everybody on the web
      comes from the web server's address and shares them (section 6, "The visitor's address", has a possible way
      out), but a higher number is also a higher number for every stranger who calls Supabase directly. Raise one only when Supabase's Auth log shows `429` for real people on the
      web, in small steps, and preferably with CAPTCHA on. Write the old value down.
- [ ] **Supabase → Authentication → Emails:** the minimum interval per user is still 30 seconds or more.
- [ ] **Migration 0092 is applied** (`docs/MIGRATIONS.md` §2m), staging first, with the owner's yes. Until then the app
      counts no sign-in codes, knows no AI limit per person, and `/admin` has nothing to warn with.
- [ ] **One rate limit in Vercel's firewall** (optional since 0092): paths that start with `/api/v1/auth/otp`, counted per
      IP address, for example 100 requests in 10 minutes, then refuse. CELLR counts these itself now, more finely (section
      4); the rule only keeps a flood away from the server. It does **not** stop anyone who calls Supabase directly. The free
      plan includes
      [one such rule](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) and a million counted
      requests a month. Try signing in afterwards.
- [ ] **AI budget.** `AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD` are set in Production. **Without them nothing
      limits the total.** `/admin/ai` shows them. OpenAI's own monthly limit is set as well.
- [ ] **AI limit per person.** `AI_BUDGET_PERSON_DAILY_USD` in Production: the owner decides the amount. Suggested: `2`.
      A wine profile costs about 1 to 2 cents and a label a twentieth of a cent (`docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md`
      §9 and §11), so that is roughly 100 new wines in one day for one person, and a day like that is rare. The total
      per day should be several times higher, or a few busy people still use it up. Unset: no limit per person.
- [ ] **Supabase spend cap** is on, or the owner has decided what storage and traffic may cost (gap 4).
- [ ] **Vercel plan.** The free plan is for personal, non-commercial use (`docs/TOOLS.md`). The owner decides before
      the launch.
- [ ] `/privacy`, `/terms` and `/support` show no "Draft" notice.
- [ ] A recent backup (`docs/BACKUP-RECOVERY.md`).
- [ ] The owner has read section 4 and accepts what is open, or has it built first.

## 3. The day

In this order. Between steps 2 and 4 the pages still say "invite-only" while everyone can get in, which harms nobody;
the other way round they would promise something that is not true yet.

1. **Keep the list.** In the production project's SQL editor, run `select entry, note from private.allowed_signups
order by entry;` and save the result somewhere private. It holds people's addresses: never in the repository, an
   issue or a chat.
2. **Open.**
   ```sql
   delete from private.allowed_signups;
   select count(*) from private.allowed_signups;   -- 0: everyone may sign up
   ```
3. **Check, with an address that was never on the list** and has no account: ask for a code on the web, sign in, make
   a household. Do the same with a second address in the iPhone app. Then sign in with an account that existed already.
4. **Change the texts.** In Vercel, Production only, set `CELLR_SIGNUP_TEXTS` to `open` and
   today's date (`open 2027-01-31`), and redeploy.
5. **Check the texts** in both languages (`?lang=en`, `?lang=nl`): `/`, `/terms` and `/support` no longer say
   "invite-only", and `/terms` says it was last updated today.
6. **Watch.** The first day every few hours, the first week daily: `/admin` ("Sign-up and spending" warns
   when something is unusual: section 4), the e-mails sent at Resend, and Supabase's Auth log for `429`. The warnings are
   on that page only: nothing sends you a message.

Search engines and the App Store button are separate switches: `docs/PUBLIC-WEBSITE.md`.

### Going back

1. Put the saved addresses back. One row is enough to close sign-up, so the owner's own address first (lower case):
   `insert into private.allowed_signups (entry, note) values ('you@example.com', 'owner');`
2. Remove `CELLR_SIGNUP_TEXTS` in Vercel and redeploy.
3. Check with a new address: it is refused, and no e-mail arrives.

Everyone who made an account while it was open keeps it. So does an address that only asked for a code: its account
exists from that moment, and it can still finish signing in.

The terms then show their earlier date again, with the earlier text.

**In a hurry** (abuse, or a bill that runs up): step 1 alone, at once. If it is the AI: lower `AI_BUDGET_DAILY_USD` and
redeploy; scanning then keeps the photo and the person fills in the wine by hand.

## 4. What protects an open sign-up

Read from the code on 2026-12-24. Hosted settings are not visible from the repository: "hosted" means check it.

| What                             | The limit                                                                                                                                                                                      | Where                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Codes to one e-mail address      | one per 30 seconds                                                                                                                                                                             | hosted: Supabase, minimum interval per user    |
| Codes and checks per IP address  | Supabase's own, by default 30 sign-ins and 30 checks per 5 minutes. On the web everybody shares them (section 6); the app, and anyone who calls Supabase directly, has an address of their own | hosted: Supabase, Rate Limits                  |
| Codes through CELLR's own server | per visitor and address 5 per 15 minutes; per visitor 30 per 15 minutes and 200 a day; per address 100 an hour, from anywhere                                                                  | migration 0092                                 |
| Tries of a code, the same way    | 10 per 15 minutes; 60 per 15 minutes and 400 a day; 300 an hour                                                                                                                                | migration 0092                                 |
| E-mails in total                 | per hour at Supabase, per day and month at Resend                                                                                                                                              | hosted                                         |
| A code                           | 6 digits, valid 15 minutes                                                                                                                                                                     | hosted: Supabase, as in `docs/SETUP.md` §3     |
| PIN                              | five wrong tries lock it; per IP address 10 in 15 minutes and 30 a day; 1,000 an hour for everybody                                                                                            | migration 0083                                 |
| AI per person per hour           | 200 labels (the purchase check's label reading counts as one), 40 wine profiles, 30 value estimates, 60 Sommelier questions                                                                    | `server/ratelimit/service.ts`                  |
| Without AI, per person per hour  | 120 purchase check comparisons, 300 answers of the Sommelier's own engines                                                                                                                     | `server/ratelimit/service.ts`                  |
| AI in total                      | dollars per UTC day and month, held before each call. **No limit while unset**                                                                                                                 | `AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD` |
| AI per person                    | dollars per UTC day, inside the total. **No limit while unset**                                                                                                                                | `AI_BUDGET_PERSON_DAILY_USD`, migration 0092   |
| AI without a yes                 | nothing goes to the AI before the person allowed it                                                                                                                                            | `server/ai/consent.ts`                         |
| Photos per person per hour       | 500 uploads                                                                                                                                                                                    | `server/ratelimit/service.ts`                  |
| Households per person per hour   | 5 new, 20 invitations, 10 tries at an invitation code (48 random bits)                                                                                                                         | migrations 0002 and 0085                       |
| Export, import, feedback         | 10, 6 and 10 per hour                                                                                                                                                                          | `server/ratelimit/service.ts`                  |
| Finding people, friend requests  | 60 and 30 per hour                                                                                                                                                                             | migration 0086                                 |
| Other people's data              | row-level security: a person sees their own households only                                                                                                                                    | the permission suite in `supabase/tests`       |
| The shared wine list             | nothing is published without the owner's approval                                                                                                                                              | `docs/CATALOG.md`                              |
| 18 or older                      | asked once of a new person, on the web and in the app. A question, not a check; nothing is kept                                                                                                | onboarding                                     |

**Why these numbers for codes.** Somebody who mistypes needs two or three tries, and a new code perhaps twice: 10 tries and
5 codes in a quarter of an hour leave room, and after at most a quarter of an hour it goes on. A family, an office or a
mobile network can share one address on the internet: hence 30 different people in a quarter of an hour.

The limit per e-mail address, wherever the requests come from, is wide on purpose: whoever uses it up keeps that person
from a code on the web for the rest of the hour. The 100 codes take twenty internet addresses at once, or five that keep
at it for the hour; the 300 tries take thirty, or eight. `/admin` warns at 25 codes. Before that, a stranger's inbox is
protected by Supabase's own limit, one code per address per 30 seconds. A PIN, the app and a session that is open keep
working. The refusal is the same with or without an account.

A visitor's own limits are counted first. Past those, a request writes nothing new and uses up nothing of any address, so
a script that makes up a new address every time does not fill the database.

**An open option, not a decision: codes of 8 digits.** At 300 tries an hour somebody can guess one person's 6-digit code
with a chance of about 0.03% an hour, as long as a code is out. `/admin` warns about codes asked for, and about refusals,
but not about tries that stay under the limit. And `/verify` at Supabase can be called directly: per IP address it takes
30 tries per 5 minutes, about the same 0.03% an hour for each, and
[its code](https://github.com/supabase/auth/blob/master/internal/api/verify.go) shows no limit per e-mail address, so a
hundred addresses make it about 4%. CAPTCHA does not help here: `/verify` has no check. Two more digits make every one of
these chances a hundred times smaller, which would settle both. Supabase can send 6 to 10 digits, with one setting for the
web and the app. CELLR takes exactly six today (`packages/domain/src/auth.ts`, the fields and texts of the web and the
app), so as with CAPTCHA the app has to know it first: a version that takes only six could no longer sign in with a code.

**What does not pass our server, and so is not counted:** every code the iPhone app asks for or tries, and every call a
script makes to Supabase Auth directly (gap 1). Off Vercel, or when Vercel names no address, only the address counts.

**What `/admin` warns about** ("Sign-up and spending"; `WATCH` in `packages/domain/src/admin.ts`):

| Warning                    | From                                                                             | Why there                                                          |
| -------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Many sign-in codes         | 20 in an hour or 70 in 24 hours, on the web alone                                | under the 30 e-mails an hour and 100 a day of the free plan        |
| Many new accounts          | 10 in an hour, or 20 in 24 hours and three times the week before's daily average | growth is not a warning, a wave is                                 |
| Many codes for one address | 25 in one hour of the last 24, on the web alone; which address is not kept       | somebody who mistypes asks for two or three                        |
| Many refusals              | 25 in 24 hours                                                                   | one person gives a few                                             |
| AI close to its limit      | 80% of the day's or the month's total                                            | time to raise it, or to look who, before everybody goes without AI |
| No total for the AI set    | always, while the AI is on                                                       | with open sign-up nothing else bounds the bill                     |

## 5. What is missing

None of this is built. Closed since the first version of this document: codes counted on our own server, an AI limit per
person, warnings on `/admin` (section 4; these three work once migration 0092 is applied), and the age question on the
web. Size: S is up to a day, M a few days.

1. **Anyone can make CELLR send sign-in codes** (register: R-AUTH-1). _Matters most._ CELLR's own server
   counts them (section 4), but there is a second way in:
   - **Directly at Supabase Auth.** Its address and the public key are in the iPhone app, for anyone to read; that is how
     Supabase works, and the app needs it. So anyone can ask for codes there, past CELLR's server: no firewall rule
     and no count of CELLR's own sees it. With sign-up open, a script can **use up the hour's e-mails**, and then
     nobody can sign in with a code, and it can **send CELLR's e-mail to strangers**, which also harms how well CELLR's
     e-mail arrives. What limits it: _emails per hour_, one code per address per 30 seconds, and Supabase's limit per IP
     address (section 2). What stops a script: **CAPTCHA**.

   While CELLR is invite-only, an address that is not on the list gets no e-mail either way.
   - **CAPTCHA, M** (advised, before or on the day): section 6. It stops scripts, not a patient person: the limits stay.

2. **Accounts that never finish stay for ever** (R-AUTH-2), **S**. Asking for a code makes the account before the code is
   typed, also for an address somebody else typed in. `/admin` counts them ("Unfinished accounts"); nothing removes them.
   Proposal: a nightly job in the database (one migration, like the other purges) that deletes accounts that were never
   confirmed and never signed in after 7 days, a line in the privacy policy, and a test that it never touches an account
   that did sign in. Somebody who comes back later simply starts again. The owner decides, because it deletes accounts.
3. **No check that a visitor is a person**, **M**: CAPTCHA, under gap 1. Advised before or on the day, not only once abuse
   shows, because switching it on later locks out everybody whose version of the app does not know it.
4. **No limit on photos in total**, **M**. 500 uploads an hour per person is generous on purpose, for somebody who
   digitises a cellar, and nothing limits the sum. It costs storage, not AI. Proposal: count bytes per household where a
   photo is saved (one migration), refuse above a generous total (for example 5 GB, some thousands of photos) with a
   plain sentence on the web and in the app, and show the largest on `/admin`. The owner decides the total. Until then:
   Supabase's spend cap.
5. **Several accounts, several shares.** Somebody who makes ten accounts has ten times the limits per person. The totals
   (the AI budget, the e-mails per hour) still hold. CAPTCHA makes it more work; nothing prevents it.
6. **Nobody is told when the page is not open.** The warnings are on `/admin` only. A message by e-mail or push is **S to M**,
   and asks which channel the owner wants.

## 6. The robot check (CAPTCHA): comparison and advice

Read on 2026-12-24 from the services' own pages. A proposal: there is no account and no code, and the owner decides.

**Advice: Cloudflare Turnstile, free plan, in "managed" mode, and built into the first version in the App Store.** Supabase
Auth supports [two services](https://supabase.com/docs/guides/auth/auth-captcha), so the choice is between these:

|                     | Cloudflare Turnstile                                                                                                                        | hCaptcha                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Free plan           | [Unlimited checks](https://developers.cloudflare.com/turnstile/plans/), 20 widgets, 10 host names each                                      | [10,000 requests a month](https://www.hcaptcha.com/terms) (§7); above that they may end the service |
| Next plan up        | Enterprise, price on request                                                                                                                | [Pro, $139 a month, or $99 paid yearly](https://www.hcaptcha.com/pricing)                           |
| What a person sees  | Usually nothing to do; sometimes [a box to tick, never a picture puzzle](https://developers.cloudflare.com/turnstile/concepts/widget/)      | On the free plan a [traditional puzzle](https://www.hcaptcha.com/pricing); rarely one only from Pro |
| Role under the GDPR | [Processor](https://www.cloudflare.com/turnstile-privacy-policy/) for the check, but a controller of its own for improving the detection    | [Processor](https://docs.hcaptcha.com/faq)                                                          |
| Data to the US      | US company; [EU-US framework, standard clauses, and a processing agreement in its normal terms](https://www.cloudflare.com/trust-hub/gdpr/) | US company; [the same framework and clauses](https://www.hcaptcha.com/gdpr)                         |
| iPhone              | A page of ours in a [web view](https://developers.cloudflare.com/turnstile/get-started/mobile-implementation/)                              | A [ready-made part](https://github.com/hCaptcha/react-native-hcaptcha), a web view inside           |

The 10,000 stands in hCaptcha's terms, in the Customer Appendix, §7 "Overages", for the "Publisher (free) tier". Its pricing
page calls the free plan Basic and names no monthly limit for it. Ask hCaptcha before relying on either.

On paper hCaptcha's privacy role is a little simpler. Turnstile still fits better: no puzzle, and no monthly number that a
script can use up, after which nobody could sign in. Neither company is European; Supabase offers no other.

**What a person sees.** Under the e-mail field a small line, "Checking that you are not a robot", mostly for a moment. Now and
then a box to tick. If the check cannot load: "The check did not load. Try again, or sign in with your PIN." It is asked
only when a code is sent. Typing the code, the PIN and staying signed in ask nothing: in
Supabase's code `/verify` has no check ([api.go](https://github.com/supabase/auth/blob/master/internal/api/api.go)), and
the renewal of a session is exempt from it
([middleware.go](https://github.com/supabase/auth/blob/master/internal/api/middleware.go)).

**What the iPhone app needs.** `react-native-webview`, and a small page on our own website that holds the check and hands its
answer (valid for five minutes, once) to the app. [Expo Go contains that part](https://docs.expo.dev/versions/v58.0.0/sdk/webview/),
so it can be tried there. A real build has it only when it was made with it: a version without it cannot get it without
an update from the store. In the App Store,
[data collected in a web view must be declared](https://developer.apple.com/app-store/app-privacy-details/), so the App Privacy
answers are looked at again.

**What the web needs.** The check on the sign-in form, its answer passed on by `/api/v1/auth/otp/request`, and
`challenges.cloudflare.com` as a frame in the Content-Security-Policy (`apps/web/src/lib/csp.ts`). The code that confirms
setting a PIN goes through our server on both, and needs the check too. Cloudflare has
[test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) for the automatic tests.

**The visitor's address.** By default Supabase sees the address of our server for everything that comes through the web. It
uses that for its limits per IP address, and passes it to the check as `remoteip`. Cloudflare calls that field
[optional](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) and does not say that another
address fails the check. Supabase has a way to pass on the visitor's own address:
[IP address forwarding](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding), a setting, plus the header
`Sb-Forwarded-For` on requests made with a secret API key (`sb_secret_…`; not a publishable key, nor the older `anon` and
`service_role` keys). In [Supabase's code](https://github.com/supabase/auth/blob/master/internal/utilities/request.go) that
address then counts for the limits and goes to the check too. So visitors of the web would no longer share one limit. It
does not close gap 1: a script that calls Supabase directly stays as it is. An option, not advised or refused yet.
**Unverified**, and to be proved on staging before choosing it:

- **Whether the check still works.** Supabase's code skips CAPTCHA for a request with admin rights. A secret key stands for
  the `service_role` role, but what Supabase's own gateway makes of it before Auth sees it is not public. Test: switch on,
  a secret key, no check in the request. If a code is sent, the web would have to verify the check itself at Cloudflare,
  and our server would need Turnstile's secret as well.
- **Whether a stranger can use the header.** The page says a publishable key cannot; Auth's code does not look at the key,
  so something before it must. If not, a script could make up addresses and pass the limits per IP address.
- **What it costs in safety.** The sign-in route would hold a key that passes row-level security, where it now uses the
  public one: a separate key for each environment. The address would come from the header our own counts trust
  (`client-source.ts`), not from `x-forwarded-for` as in Supabase's example.

**The order, so that nobody is locked out.** Supabase has one switch, for the web and the app together:

1. The owner says yes and makes the account. The secret key goes into Supabase only (unless the web has
   to verify the check itself, see above), never into the repository.
2. The web and the app get the check and send its answer along. While the switch is off Supabase ignores it, and a check
   that does not load stops nobody.
3. **Staging: switch on, and prove** a code on the web, in Expo Go and in a real build; the PIN, setting a PIN, and
   staying signed in; a request without the check is refused. Also that a code asked for on the web passes, although
   by default Supabase tells the service our server's address and not the visitor's.
4. **The first version in the App Store has the check in it**, also if the switch stays off for now.
5. **Production: switch on** once no version without the check is in use, before or on the day sign-up opens. Watch `/admin`
   and Supabase's Auth log. Trouble: the same switch turns it off at once.

If version 1 goes out **without** it, switching on later stops everybody who has not updated from getting a code. They would
see a general error, because the app cannot tell them to update. Only their PIN and open sessions would go on working.

**The privacy text it asks for** (in both languages when it is built; the owner approves it, and
`docs/TOOLS.md` gets the service too):

> When you ask for a sign-in code, Cloudflare Turnstile checks that you are a person and not a script. For that, Cloudflare
> (an American company) receives your internet address and technical details of your browser or phone, not your e-mail
> address or anything in your cellar. It does this for us, and also uses these details to improve its detection of
> scripts. The basis is our legitimate interest in keeping CELLR safe and working. More: Cloudflare's Turnstile privacy
> addendum.

**Not certain.** Whether Dutch law wants consent for what the check reads from a device: Cloudflare calls it strictly
necessary, and a lawyer has not looked at it. Which App Privacy type covers it. And whether point 3, and what is
marked unverified under "The visitor's address", hold on the hosted Supabase: its code was read on the main branch, which
need not be the version that runs there. Only staging can show it.
