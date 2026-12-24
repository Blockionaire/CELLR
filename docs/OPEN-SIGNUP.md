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
- **`CELLR_SIGNUP_TEXTS` changes words, never access.** `open` makes the welcome page, the terms and the support page
  say that anyone can create an account. Unset, or anything else, they say CELLR is invite-only. No code that lets
  somebody in reads it (`apps/web/src/lib/signup-texts.test.ts` checks that).

## 2. Before the day

All of this can be done, and checked, while CELLR is still invite-only.

- [ ] **E-mail.** Everybody who signs in with a code costs one e-mail. Look up the plan at Resend: the free plan
      stops at 100 e-mails a day and 3,000 a month
      ([quotas](https://resend.com/docs/knowledge-base/account-quotas-and-limits)), and over the limit an e-mail is
      not sent later either: people simply cannot sign in with a code. A larger plan costs money: the owner decides
      first.
- [ ] **Supabase → Authentication → Rate Limits.** Set _emails per hour_ to what the e-mail plan can carry (SETUP
      suggested 30, enough for a few friends). Raise the limits per address for sign-ups and sign-ins, for
      verifications and for token refreshes: everybody on the web comes from the web server's address and so shares
      them (gap 1). Write the old values down.
- [ ] **Supabase → Authentication → Emails:** the minimum interval per user is still 30 seconds or more.
- [ ] **One rate limit in Vercel's firewall** (gap 1): paths that start with `/api/v1/auth/otp`, counted per IP address,
      for example 20 requests in 10 minutes, then refuse. The free plan includes
      [one such rule](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) and a million counted
      requests a month. Try signing in afterwards.
- [ ] **AI budget.** `AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD` are set in Production. **Without them nothing
      limits the total.** `/admin/ai` shows them. OpenAI's own monthly limit is set as well.
- [ ] **Supabase spend cap** is on, or the owner has decided what storage and traffic may cost (gap 5).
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
4. **Change the texts.** In Vercel, Production only, set `CELLR_SIGNUP_TEXTS` to `open`, and redeploy.
5. **Check the texts** in both languages (`?lang=en`, `?lang=nl`): `/`, `/terms` and `/support` no longer say
   "invite-only".
6. **Watch.** The first day every few hours, the first week daily: `/admin` (new accounts, and how many finish),
   `/admin/ai` (spend against the budget), the e-mails sent at Resend, and Supabase's Auth log for `429`. Nothing
   warns you by itself.

Search engines and the App Store button are separate switches: `docs/PUBLIC-WEBSITE.md`.

### Going back

1. Put the saved addresses back. One row is enough to close sign-up, so the owner's own address first (lower case):
   `insert into private.allowed_signups (entry, note) values ('you@example.com', 'owner');`
2. Remove `CELLR_SIGNUP_TEXTS` in Vercel and redeploy.
3. Check with a new address: it is refused, and no e-mail arrives.

Everyone who made an account while it was open keeps it. So does an address that only asked for a code: its account
exists from that moment, and it can still finish signing in.

**In a hurry** (abuse, or a bill that runs up): step 1 alone, at once. If it is the AI: lower `AI_BUDGET_DAILY_USD` and
redeploy; scanning then keeps the photo and the person fills in the wine by hand.

## 4. What protects an open sign-up

Read from the code on 2026-12-24. Hosted settings are not visible from the repository: "hosted" means check it.

| What                            | The limit                                                                                                                                 | Where                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Codes to one e-mail address     | one per 30 seconds                                                                                                                        | hosted: Supabase, minimum interval per user    |
| Codes and checks per IP address | Supabase's own, by default 30 sign-ins and 30 checks per 5 minutes. On the web everybody shares them (gap 1); the app has its own address | hosted: Supabase, Rate Limits                  |
| E-mails in total                | per hour at Supabase, per day and month at Resend                                                                                         | hosted                                         |
| A code                          | 6 digits, valid 15 minutes                                                                                                                | hosted: Supabase, as in `docs/SETUP.md` §3     |
| PIN                             | five wrong tries lock it; per IP address 10 in 15 minutes and 30 a day; 1,000 an hour for everybody                                       | migration 0083                                 |
| AI per person per hour          | 200 labels, 40 wine profiles, 30 value estimates, 60 Sommelier questions                                                                  | `server/ratelimit/service.ts`                  |
| AI in total                     | dollars per UTC day and month, held before each call. **No limit while unset**                                                            | `AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD` |
| AI without a yes                | nothing goes to the AI before the person allowed it                                                                                       | `server/ai/consent.ts`                         |
| Photos per person per hour      | 500 uploads                                                                                                                               | `server/ratelimit/service.ts`                  |
| Households per person per hour  | 5 new, 20 invitations, 10 tries at an invitation code (48 random bits)                                                                    | migrations 0002 and 0085                       |
| Export, import, feedback        | 10, 6 and 10 per hour                                                                                                                     | `server/ratelimit/service.ts`                  |
| Finding people, friend requests | 60 and 30 per hour                                                                                                                        | migration 0086                                 |
| Other people's data             | row-level security: a person sees their own households only                                                                               | the permission suite in `supabase/tests`       |
| The shared wine list            | nothing is published without the owner's approval                                                                                         | `docs/CATALOG.md`                              |

## 5. What is missing

Found while writing this. None is built: the first five need a migration, a new service or a change to the privacy
policy. Size: S is up to a day, M a few days.

1. **Nobody's code requests are counted by CELLR itself** (register: R-AUTH-1). _Matters most._ The PIN has a budget per
   IP address; asking for a code, and trying one, does not. The web sends both to Supabase from the server's own
   address, so one script can use up the limit that everybody on the web shares, or all e-mails of the hour. Then nobody
   can sign in with a code. While CELLR is invite-only an unknown address is refused before an e-mail is sent.
   - For the day: the firewall rule and the higher limits in section 2. No code, no cost.
   - Properly, **S**: the PIN's budget per IP address (migration 0083) for codes too. The privacy policy must then say
     so, because it now names the PIN only.
   - Or, **M**: Supabase counts per visitor when the server
     [passes the visitor's address on](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding). That needs a
     secret key in the sign-in path, which now has none.
2. **Accounts that never finish stay for ever** (R-AUTH-2), **S**. Asking for a code makes the account before the code is
   typed, also for an address somebody else typed in. Nothing removes it. Proposal: a nightly job in the database that
   deletes accounts that were never confirmed and never signed in after 7 days, and a line in the privacy policy. To
   count them, read-only:
   `select count(*) from auth.users where email_confirmed_at is null and last_sign_in_at is null and created_at < now() - interval '7 days';`
3. **No AI limit in money per person** (R-AUTH-2), **S to M**. The limits per person are per hour, and there is no limit
   per day. A few busy accounts can use up the day's budget, and then the AI stops for everybody until midnight UTC. The
   bill stays bounded. Proposal: a limit per person per day beside the total, in the same database function.
4. **No check that a visitor is a person**, **M**, only if abuse shows. Supabase Auth can ask for a CAPTCHA (hCaptcha or
   Cloudflare Turnstile). It is a new service, the privacy policy has to name it, and an installed version of the app
   that does not send one can no longer ask for a code.
5. **No limit on photos in total**, **M**. 500 uploads an hour per person is generous on purpose, for somebody who
   digitises a cellar, and nothing limits the sum. It costs storage, not AI. Until then: Supabase's spend cap.
6. **Nobody is asked whether they are 18**, **S**. The terms and the welcome page say it; signing up does not ask. The
   owner decides whether it should.
7. **Nothing warns the owner** about many new accounts, or e-mails running out, **S**. `/admin` shows the numbers when
   somebody looks.
