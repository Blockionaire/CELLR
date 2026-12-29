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
- [ ] **The robot check (CAPTCHA) is on.** It is the only thing here that also guards Supabase Auth itself (gap 1): with it on,
      Supabase sends no code without a solved check, whoever asks. It is built, for the web and the app, and off. Section 6
      has the owner's steps, the proof on staging and the order. Opening without it is possible; it means accepting
      gap 1.
- [ ] **Supabase → Authentication → Rate Limits.** _Emails per hour_ is the one limit that holds whoever asks, so it is
      the brake on abuse as well as on growth: set it to what the e-mail plan can carry in an hour, not higher (SETUP
      suggested 30, enough for a few friends). **Leave the limits per IP address as they are.** Everybody on the web
      comes from the web server's address and shares them (gap 1 has a possible way out), but a higher number is also a higher number for every
      stranger who calls Supabase directly. Raise one only when Supabase's Auth log shows `429` for real people on the
      web, in small steps, and preferably with the robot check on. Write the old value down.
- [ ] **Supabase → Authentication → Emails:** the minimum interval per user is still 30 seconds or more.
- [ ] **Migration 0092 is applied and its clean-up job has run on both databases, before the app that uses it was deployed**
      (`docs/MIGRATIONS.md` §2m, the gate of step 2), staging first, with the owner's yes. The job can be missing with only a
      warning; until it has run once the database counts no sign-in codes and refuses nobody. **On the day itself the gate is asked again, on staging and on production; anything but `t` twice: sign-up stays
      closed.** Without 0092 the app counts no sign-in codes, knows no AI limit per person, and `/admin` has nothing to warn with.
- [ ] **One rate limit in Vercel's firewall** (optional since 0092): paths that start with `/api/v1/auth/otp`, counted per
      IP address, for example 100 requests in 10 minutes, then refuse. CELLR counts these itself now, more finely (section
      4); the rule only keeps a flood away from the server. It does **not** stop anyone who calls Supabase directly. The free
      plan includes
      [one such rule](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) and a million counted
      requests a month. Try signing in afterwards.
- [ ] **AI budget.** `AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD` are set in Production. **Without them nothing
      limits the total.** `/admin/ai` shows them. OpenAI's own monthly limit is set as well, and stays: when CELLR cannot check its own limits, the AI goes on without them.
- [ ] **AI limits per person.** Three amounts in Production; the owner decides them: `AI_BUDGET_PERSON_DAILY_USD`,
      `AI_BUDGET_PERSON_MONTHLY_USD` and `AI_BUDGET_PERSON_START_USD` (used first, once per account: enough to add a whole
      cellar; section 4). The total per day should be well above one person's start, or a few people who fill their cellar on
      the same day use it up for everybody. With neither a day nor a month set there is no limit per person, and the start
      means nothing.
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
   when something is unusual: section 4), the e-mails sent at Resend, and Supabase's Auth log for `429`. Every
   warning except "codes are not counted" also reaches you as an alert once Better Stack's monitors E (activity) and F (all AI spending, needed whenever AI is on) are set up
   (`docs/sprints/system-health/OPERATIONS.md` §3): the health round judges them every 10 minutes and
   `/api/health/watch` turns to `look`. Until E exists, the warnings are on that page only.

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

| What                             | The limit                                                                                                                                                                                  | Where                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Codes to one e-mail address      | one per 30 seconds                                                                                                                                                                         | hosted: Supabase, minimum interval per user    |
| Codes and checks per IP address  | Supabase's own, by default 30 sign-ins and 30 checks per 5 minutes. On the web everybody shares them (gap 1); the app, and anyone who calls Supabase directly, has an address of their own | hosted: Supabase, Rate Limits                  |
| Codes through CELLR's own server | per visitor and address 5 per 15 minutes; per visitor 30 per 15 minutes and 200 a day; per address 100 an hour, from anywhere                                                              | migration 0092                                 |
| Tries of a code, the same way    | 10 per 15 minutes; 60 per 15 minutes and 400 a day; 300 an hour                                                                                                                            | migration 0092                                 |
| A robot check before a code      | off until it is switched on (section 6)                                                                                                                                                    | hosted: Supabase, CAPTCHA, and Vercel          |
| E-mails in total                 | per hour at Supabase, per day and month at Resend                                                                                                                                          | hosted                                         |
| A code                           | 6 digits, valid 15 minutes                                                                                                                                                                 | hosted: Supabase, as in `docs/SETUP.md` §3     |
| PIN                              | five wrong tries lock it; per IP address 10 in 15 minutes and 30 a day; 1,000 an hour for everybody                                                                                        | migration 0083                                 |
| AI per person per hour           | 200 labels (the purchase check's label reading counts as one), 40 wine profiles, 30 value estimates, 60 Sommelier questions                                                                | `server/ratelimit/service.ts`                  |
| Without AI, per person per hour  | 120 purchase check comparisons, 300 answers of the Sommelier's own engines                                                                                                                 | `server/ratelimit/service.ts`                  |
| AI in total                      | dollars per UTC day and month, held before each call. **No limit while unset**                                                                                                             | `AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD` |
| AI per person                    | dollars per UTC day and month, inside the total, after an amount to start with. **No limit while unset**                                                                                   | `AI_BUDGET_PERSON_…`, migration 0092           |
| AI without a yes                 | nothing goes to the AI before the person allowed it                                                                                                                                        | `server/ai/consent.ts`                         |
| Photos per person per hour       | 500 uploads                                                                                                                                                                                | `server/ratelimit/service.ts`                  |
| Households per person per hour   | 5 new, 20 invitations, 10 tries at an invitation code (48 random bits)                                                                                                                     | migrations 0002 and 0085                       |
| Export, import, feedback         | 10, 6 and 10 per hour                                                                                                                                                                      | `server/ratelimit/service.ts`                  |
| Finding people, friend requests  | 60 and 30 per hour                                                                                                                                                                         | migration 0086                                 |
| Other people's data              | row-level security: a person sees their own households only                                                                                                                                | the permission suite in `supabase/tests`       |
| The shared wine list             | nothing is published without the owner's approval; only a missing year of a listed wine is added by use (gap 7)                                                                            | `docs/CATALOG.md`                              |
| 18 or older                      | asked once of a new person, on the web and in the app. A question, not a check; nothing is kept                                                                                            | onboarding                                     |

**Why these numbers for codes.** Somebody who mistypes needs two or three tries, and a new code perhaps twice: 10 tries and
5 codes in a quarter of an hour leave room, and after at most a quarter of an hour it goes on. A family, an office or a
mobile network can share one address on the internet: hence 30 different people in a quarter of an hour.

The limit per e-mail address, wherever the requests come from, is wide on purpose: whoever uses it up keeps that person
from a code on the web for the rest of the hour. The 100 codes take twenty internet addresses at once, or five that keep
at it for the hour; the 300 tries take thirty, or eight. `/admin` warns at 25 codes. Before that, a stranger's inbox is
protected by Supabase's own limit, one code per address per 30 seconds. A PIN, the app and a session that is open keep
working. The refusal is the same with or without an account.

A visitor's own limits are counted first. Past those, a request writes nothing new and uses up nothing of any address, so
a script that makes up a new address every time does not fill the database. A request that the robot check refuses counts like any
other: our server counts before it asks Supabase for a code.

**An open option, not a decision: codes of 8 digits.** At 300 tries an hour somebody can guess one person's 6-digit code
with a chance of about 0.03% an hour, as long as a code is out. `/admin` warns about codes asked for, and about refusals,
but not about tries that stay under the limit. And `/verify` at Supabase can be called directly: per IP address it takes
30 tries per 5 minutes, about the same 0.03% an hour for each, and
[its code](https://github.com/supabase/auth/blob/master/internal/api/verify.go) shows no limit per e-mail address, so a
hundred addresses make it about 4%. The robot check does not help here: `/verify` has no check. Two more digits make every one of
these chances a hundred times smaller, which would settle both. Supabase can send 6 to 10 digits, with one setting for the
web and the app. CELLR sends six today and already accepts 6 to 8, on the web and in the app (#371). What is left: every version of the app in
use accepts eight, one line in `packages/domain/src/auth.ts` (`SIGN_IN_CODE.sent`) and in `supabase/config.toml`, and then the setting.

**AI per person.** Somebody first uses their start, once; until it is used up neither the day nor the month counts. After
that both do. Tasks other than reading a label stop at four fifths of the day and the month, so scanning is the last thing
to stop. The person reads that the limit of today or of this month is reached, and when it works again, in both languages;
everything without AI goes on. The total holds at all times, also during a start. What a deleted account had used stays in
the total until the month is over, as one amount per day and task that names nobody. The rules: `docs/METRICS.md`, "Platform AI budget".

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
| Codes are not counted      | always, until the clean-up job has run once on the database                      | no codes then means nobody counts, not that all is quiet           |
| No total for the AI set    | always, while the AI is on                                                       | with open sign-up nothing else bounds the bill                     |

The health round judges the same warnings in two checks (Admin › System › Health, "Unusual activity"): `watch.activity`
for what comes and goes within hours (monitor E) and `watch.budget` for all AI spending, the day's and the month's, and a
missing budget (monitor F).
All but "codes are not counted" fail them (OPERATIONS.md §3).

## 5. What is missing

Of this only the robot check is built, and it is off (gap 3, and part of gap 1). Closed since the first version of this document: codes
counted on our own server, an AI limit per person, warnings on `/admin` (section 4; these three work once migration 0092 is
applied), and the age question on the web. Size: S is up to a day, M a few days.

1. **Anyone can make CELLR send sign-in codes** (register: R-AUTH-1). _Matters most._ CELLR's own server
   counts them (section 4), but there is a second way in:
   - **Directly at Supabase Auth.** Its address and the public key are in the iPhone app, for anyone to read; that is how
     Supabase works, and the app needs it. So anyone can ask for codes there, past CELLR's server: no firewall rule
     and no count of CELLR's own sees it. With sign-up open, a script can **use up the hour's e-mails**, and then
     nobody can sign in with a code, and it can **send CELLR's e-mail to strangers**, which also harms how well CELLR's
     e-mail arrives. What limits it: _emails per hour_, one code per address per 30 seconds, and Supabase's limit per IP
     address (section 2). What stops a script: **the robot check** (section 6), once it is on.

   While CELLR is invite-only, an address that is not on the list gets no e-mail either way.
   - **The robot check** (advised, before or on the day). Built, and off: section 6. It stops scripts, not a patient person: the limits
     stay.
   - An option, not advised or refused yet, for the limit everybody on the web shares at Supabase: our server
     [passes the visitor's address on](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding). The sign-in route would then hold a
     secret key where it now uses the public one, and such a key may skip the robot check: to be proved on staging first. It does
     not stop a script that calls Supabase directly.

2. **Accounts that never finish stay for ever** (R-AUTH-2), **S**. Asking for a code makes the account before the code is
   typed, also for an address somebody else typed in. `/admin` counts them ("Unfinished accounts"). **Installed, switched off:** migration 0093 holds a job in the
   database that deletes such an account 7 days after its last code, when it was never confirmed, never signed in, not
   invited, its address may still sign up, its profile is untouched and it holds nothing, whoever made it (in doubt it is kept). The privacy policy
   says so only once the job is switched on: that line is a pull request of its own. It is switched on by hand, a step of its own after its counts were compared. Until then, nothing removes
   them. Its release, with a
   read-only count by reason beforehand: `docs/MIGRATIONS.md`, "Release 0093".
3. **No check that a visitor is a person** until the robot check is switched on (section 6).
4. **No limit on photos in total**, **M**. 500 uploads an hour per person is generous on purpose, for somebody who
   digitises a cellar, and nothing limits the sum. It costs storage, not AI. Proposal: count bytes per household where a
   photo is saved (one migration), refuse above a generous total (for example 5 GB, some thousands of photos) with a
   plain sentence on the web and in the app, and show the largest on `/admin`. The owner decides the total. Until then:
   Supabase's spend cap.
5. **Several accounts, several shares.** Somebody who makes ten accounts has ten times the limits per person, and ten times
   the start. So has somebody who deletes their account and makes it again: the account is new, and nothing is kept that could
   say otherwise. The limits on codes slow this down and do not make it dear: one visitor on the web can ask for 200 codes a
   day, so for at most 200 new starts, and the e-mails per hour and day allow fewer. What bounds the money is the total per day
   and month, and then everybody goes without AI. What limits it: every new account takes a code by e-mail and, once it is on, the robot check; the totals
   (the AI budget, the e-mails per hour) hold, also over accounts that were deleted; and `/admin` shows what deleted accounts
   used this month, so that it is seen. Without personal data nothing more is possible than making it smaller:
   - a start in steps (a part at once, the rest after the first week, say): a new account is then worth less. **S**, no
     migration; it slows down somebody who adds a whole cellar on the first day;
   - a lower start, or a total per day that leaves room for fewer of them.

   To refuse the second start itself, CELLR would have to recognise the address: a scrambled form of it, kept for a while
   after the deletion (a month, say) and used for nothing else. That **is** personal data, needs a sentence in the privacy
   policy and a migration, and does not stop a second address. **S to M.** Not built: the owner decides.

6. **Nobody is told when the page is not open.** The warnings are on `/admin` only. A message by e-mail or push is **S to M**,
   and asks which channel the owner wants.
7. **No budget per day for years added to the shared wine list**, **S**, before the day. A year the list does not have of a
   wine it has is added when somebody adds a bottle of it (no limit at all) or brings a Wijnkelder file over (at most 150 in
   one import and six imports an hour, so up to 900 an hour for one person). It is only a year from 1800 to next year,
   of a wine that exists; but taking one out again also takes the tastings and values anyone has of it, and a script could fill the list with years nobody has. Proposal: a
   count per person per day (say 300) in the database's own step (`catalog_vintage_as_user`), so that both ways share it.
   It takes a migration: the names of the budgets are fixed in the database (`private.app_rate_limits`).

## 6. The robot check (Cloudflare Turnstile)

Decided by the owner on 2026-12-24: it goes into the first version in the App Store. It is **built, and off**. Nobody has made
an account or a key yet, and nothing here has been tried on staging or in a real build.

### How it works

- **Two switches.** The **site key** in Vercel (`CELLR_TURNSTILE_SITE_KEY`) makes the web and the app do the check. The **CAPTCHA
  setting in Supabase** makes the check compulsory. Only the second one stops a script.
- **Without a site key, nothing of Cloudflare is loaded or contacted,** on the web or in the app. The web asks for a code as it did
  before. The app does one thing more: before every code it asks our own server whether there is a check. When that server does not
  answer, the app goes on after at most eight seconds.
- **When it is asked.** Only when somebody asks for a code: to sign in or sign up, to have the code sent again, and to set or
  change a PIN. Typing a code, signing in with a PIN and staying signed in ask nothing. Deleting an account asks no code.
- **What a person sees.** Usually only the button that waits a few seconds. Now and then a box to tick. If Cloudflare does not
  answer, the code is asked for without the check: while Supabase's setting is off that simply works, and once it is on
  the person reads that the check did not work and can try again. Every try does a new check, because an answer of
  Cloudflare's works once and for five minutes.
- **Where it runs.** In one small page of ours (`/api/v1/auth/robot-check`), which the web shows in a frame and the app in a web
  view. Only that page loads Cloudflare's script, and the content security policy of the rest of CELLR is unchanged.
- **What that does not protect.** With the check on, the web trusts Cloudflare's script as its own code: the frame has the same
  address as CELLR, so the script could reach the sign-in or PIN page around it. That is so on every site that uses Turnstile in its
  own pages. A real wall needs another address for that page, which is later work. In the app the wall is real: the web view has no
  session and nothing of CELLR's.
- **The app gets the key from our server,** so turning it on, off or changing the key needs no new version of the app. If our
  server ever asks for a kind of check the app does not know, the app says "please update".

### What the owner does

The same steps on one page, without the background: [TURNSTILE-OWNER-STEPS.md](mobile/TURNSTILE-OWNER-STEPS.md).

One account and two "widgets" (Cloudflare's word for a pair of keys): one for staging, one for production. It is free: the
[free plan](https://developers.cloudflare.com/turnstile/plans/) has unlimited checks and asks for no paid product. Stop if
Cloudflare asks for a payment.

1. Make a free account at [Cloudflare](https://dash.cloudflare.com/sign-up), with two-step sign-in. No domain has to be moved to
   Cloudflare.
2. Open **Turnstile** and choose **Add widget**. Name it "CELLR staging". Under host names, add the staging site's address,
   without `https://`. Mode: **Managed**. Pre-clearance: **No**.
3. Do the same for "CELLR production", with the production site's address. If the site gets its own domain later, add that
   address here **before** the change, or nobody can get a code.
4. Each widget shows two keys. They are entered in two places:

   | Key            | Secret? | Where it goes                                                                                                                                           | Never                                  |
   | -------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
   | **Site key**   | No      | Vercel, `CELLR_TURNSTILE_SITE_KEY`: the staging widget's in the staging project (`cellr-staging`), the production widget's in Production. Then redeploy | One entry for both environments        |
   | **Secret key** | **Yes** | Supabase, in the project of the same environment: **Authentication → Bot and Abuse Protection → Enable CAPTCHA protection**, Turnstile                  | Vercel, the repository, a chat, a mail |

   Our server refuses a secret key that is put in the site key's place by mistake: it then behaves as if no key were set.

**Always in this order:**

- **On:**
  1. The site key in Vercel, and redeploy. **Wait until the deployment shows Ready**: until then the site still runs without the key.
  2. **Look whether the key is live:** open `<site>/api/v1/auth/check` in a browser. It must show `"kind":"turnstile"`. If it shows
     `{"check":null}`, the key is not live (no redeploy, the wrong environment, a typing error, or the secret key in its place):
     **leave Supabase off** and correct that first. A code that arrives proves nothing here, because it also arrives without a check.
  3. Ask for a code on the web and in the app: it arrives.
  4. Only now the setting in Supabase.
  5. At once, ask for a code on the web and in the app again. If one fails, **switch Supabase off first** and look for the cause
     afterwards. Until then nobody can get a code; signing in with a PIN and open sessions go on working.
- **Off, or trouble:** the setting in Supabase first. That works at once, for everybody, without a deploy. The site key may stay.
- **Production's Supabase setting goes on only when** staging has proved everything below **and** every app version in use has the
  check in it. An app from before this change would show only a general error. No such version has been handed out, as
  long as **build 1 is made after this change**.

### Proof on staging, part A: without an account

Cloudflare has [public test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) that give a fixed answer. They
work on every host name and protect nothing, so they are for staging only. The secret ones are public as well.

Put the site key in the staging site's Vercel project (`cellr-staging`) and redeploy; put the secret key in **staging's** Supabase.

| Step | Site key                   | Secret key in Supabase                | Do this                                                                                       | Good is                                                                                                                            |
| ---- | -------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| A1   | `1x00000000000000000000AA` | setting still **off**                 | Open `<site>/api/v1/auth/check`. Then ask for a code, on the web and in the app               | It shows `"kind":"turnstile"` (with `{"check":null}` stop: the key is not live, and Supabase stays off). The code arrives, on both |
| A2   | the same                   | `1x0000000000000000000000000000000AA` | The same, with the setting **on**. Also "send again", and a new address                       | The code arrives every time                                                                                                        |
| A3   | the same                   | the same                              | Sign in with a PIN. Set a new PIN with a code. Leave both open for over an hour and come back | All work; nobody is signed out                                                                                                     |
| A4   | the same                   | the same                              | Ask Supabase directly, without a check (below)                                                | `400` with `captcha_failed`, and no e-mail                                                                                         |
| A5   | the same                   | `2x0000000000000000000000000000000AA` | Ask for a code, on both                                                                       | "We couldn't check that you're not a robot…", and trying again is possible                                                         |
| A6   | the same                   | `3x0000000000000000000000000000000AA` | The same: Cloudflare now says "already used"                                                  | The same sentence                                                                                                                  |
| A7   | `3x00000000000000000000FF` | `1x0000000000000000000000000000000AA` | Ask for a code: the box shows. Light and dark, English and Dutch, once with **VoiceOver**     | The box is read out and can be ticked; the code arrives. Cancel works                                                              |
| A8   | `2x00000000000000000000AB` | the same as A7                        | Ask for a code: the check itself fails                                                        | The sentence of A5 within about 20 seconds, not an endless wait                                                                    |
| A9   | no key                     | the same as A7                        | Ask for a code: what a forgotten site key looks like                                          | The sentence of A5. Then turn the Supabase setting off: codes come again                                                           |

For A4, with staging's own address and public key filled in (never paste the result anywhere public):

```bash
curl -i "$STAGING_SUPABASE_URL/auth/v1/otp" \
  -H "apikey: $STAGING_PUBLISHABLE_KEY" -H "content-type: application/json" \
  -d '{"email":"you@example.com","create_user":false}'
```

"The app" is Expo Go first, and then the TestFlight build: the web view is compiled into it for the first time there.

A wrong try counts as a try. Three in a quarter of an hour use up the codes for setting a PIN; wait, or use another account.

### Proof on staging, part B: with the staging widget's real keys

Test keys always give the same answer, so they cannot show what Cloudflare thinks of a real visitor.

- [ ] **B1.** Enter the staging widget's site key and secret key, in the order above.
- [ ] **B2. The visitor's address.** Ask for a code on the web, on Wi-Fi and on mobile data, five times each, in two browsers. This is
      the point that no document settles (below). On a phone, also ask **with the keyboard open**: the check is then partly off the screen,
      and a browser may slow it down. Good is: the code arrives every time, within a few seconds.
- [ ] **B3.** The same in the app, on Wi-Fi and on mobile data.
- [ ] **B4.** Repeat A4. Then use one answer twice: that must be refused too. (Take `captchaToken` from the request `otp/request` in the
      browser's developer tools, **wait ten seconds**, and send it again: Cloudflare may still let a repeat within the first seconds through.)
- [ ] **B5.** Cloudflare's Turnstile page shows the checks, and Supabase's Auth log no unexplained `captcha_failed`. Our own log says
      `robot_check_refused`, with "missing" (the check did not run) or "sent" (Cloudflare refused it).
- [ ] **B6.** Leave it on for a few days of normal use before production.

If B2 fails, turn the setting off. The web then needs one of two changes first, and the app needs none: pass the visitor's
address on ([IP address forwarding](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding)), or verify the web's
check on our own server.

While staging's setting is on, a preview without the staging site key cannot get a code. Sign in there with a PIN.

### What the source settles, and what it does not

Read on 2026-12-24 in Supabase Auth's public code
([middleware.go](https://github.com/supabase/auth/blob/master/internal/api/middleware.go),
[api.go](https://github.com/supabase/auth/blob/master/internal/api/api.go)). The hosted version can differ from it.

- **Do admin credentials skip the check? Yes, and that does not help or hurt us.** The check is skipped only for a request that
  carries an admin key. CELLR asks for codes with the public key, on the web and in the app, so its requests are checked
  like a stranger's. The admin key is used only to make the one-time link after a right PIN, which is why a PIN needs no
  check. **A4 proves the first half, A3 the second.**
- **The visitor's address.** For a code asked for on the web, Supabase sees our server's address, and passes that to Cloudflare. Cloudflare
  calls the field [optional](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) and does not
  say that a different address makes the check fail. So it should work, and **only B2 proves it.** The app asks Supabase
  itself, with the phone's own address.
- **Not certain:** whether Dutch law wants consent for what the check reads from a device (Cloudflare calls it strictly necessary;
  no lawyer has looked), and whether "Other Data" is the App Privacy type Apple means (`docs/mobile/STORE-SUBMISSION.md` §3).

The privacy policy already says what happens when the check is on, in words that are also true while it is off. The check
stops scripts, not a patient person: the limits in sections 2 and 4 stay.
