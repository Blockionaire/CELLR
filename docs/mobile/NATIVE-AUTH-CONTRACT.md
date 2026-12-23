# Native client authentication contract

**Status:** draft for the Phase 0 client comparison (APP). Written 2026-12-18 against `origin/main` at
`f839f46f`, plus the server changes in this pull request. Every statement about CELLR below points at the code it
was checked against. Statements about hosted Supabase settings are marked **unverified**: the repository only holds
the local configuration (`supabase/config.toml`).

This contract applies to both candidate iPhone clients (Capacitor and Expo). It does not choose between them; see
[`CLIENT-COMPARISON-PROTOCOL.md`](CLIENT-COMPARISON-PROTOCOL.md).

## 1. Decision in one paragraph

A native client signs in **with Supabase Auth itself**: it uses the email code flow, the project URL and the
publishable key, as the web app's server does. It keeps the resulting access and refresh tokens in the iOS
Keychain and renews them with Supabase Auth. It calls `/api/v1` with `Authorization: Bearer <access token>` and
never with cookies. CELLR gets **no new token endpoint**.

This does not bypass the sign-up allow-list. The allow-list is enforced by a trigger on `auth.users` in the
database ([migration 0007](../../supabase/migrations/20261010000007_signup_allowlist.sql)), not by the Next.js
routes. The server's own check ([`isSignupAllowed`](../../apps/web/src/server/privileged/signup.ts)) only improves
the error message and fails open by design.

It does change who holds the publishable key. Today the key is **server-only**: nothing creates a Supabase client
in the browser, [`public-env.ts`](../../apps/web/src/lib/public-env.ts) reads it from `process.env` at run time
(not as a literal `process.env.NEXT_PUBLIC_…` reference, so Next.js does not inline it into the browser bundle), and
only [`proxy.ts`](../../apps/web/src/proxy.ts) and `server/` use it. Every call to Supabase therefore goes through
CELLR's server today. A native client is the **first distribution** of the key: anyone can take it out of the app
and call Supabase Auth, PostgREST, RPC and Storage directly, with or without a signed-in token. From then on,
row-level security, grants and the hosted Auth settings are the boundary, not the `/api/v1` routes. That is why
§1.1 lists prerequisites that must be met before any native build is distributed.

Two server changes were needed and are in this pull request (§5). Sign-out and account deletion now end a native
session; before, they silently did nothing for a bearer caller. The origin-check exemption for a bearer token is now
granted only where the token itself resolves the request; a malformed bearer header no longer falls back to the
browser's cookie session. An owner decision is recorded as well: a native client may say "not on the list yet" as the
web does (S5). It says so from Supabase Auth's own refusal; a dedicated pre-check route is specified, not built,
because CELLR has no rate limit for anonymous callers yet.

### 1.1 Before any native build is distributed

A build installed on the owner's own test iPhone from E1 (local stack) carries a local key and is not a
distribution. Any other build (TestFlight, ad hoc to someone else's device, anything pointed at a hosted project)
waits until all three are done and recorded:

| #   | Prerequisite                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Who                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| P1  | **An owner decision to distribute the publishable key** of that environment, knowing it then counts as public.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Owner                                 |
| P2  | **An audit of direct client access.** Everything the `anon` and `authenticated` roles can reach without CELLR's server: each table, view and function exposed through PostgREST and RPC, each Storage bucket policy, Realtime. Until now the server's checks (body validation, the per-user rate limits of `consume_rate_limit`, image size and type checks, the service layer) could be relied on, because no client held the key. With the key, a signed-in person can skip them and use their own token against PostgREST and Storage. The audit records, per object, whether row-level security and grants alone are acceptable, and what must be revoked or moved behind a function first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | SEC, before P1 is taken               |
| P3  | **Hosted Auth must refuse a password sign-up that takes an address over.** Either email confirmation is on, or password sign-up is off. Otherwise `auth.signUp({ email, password })` with the key alone creates and signs in an account for any address that is on the allow-list but has no account yet, with a password the caller chose; the real person later signs in by code into an account someone else holds the password to. The local configuration showed exactly that before this pull request: `enable_signup = true`, `[auth.email] enable_confirmations = false`, `minimum_password_length = 6` ([`config.toml`](../../supabase/config.toml)). The hosted values are **unverified** (S7). With confirmation on, such a sign-up gets no session; the E2 run checks that, and that the password it set does not sign in even after the real person has signed in by code (protocol T2). If it does sign in then, confirmation alone is not enough, and the key stays undistributed until password sign-ups are refused another way that SEC has reviewed. With confirmation on, a new person's first code arrives in the **confirmation** email, so the hosted confirmation template must carry the code (`{{ .Token }}`) as the local one does, or their first sign-in breaks. | Owner (hosted setting), checked on E2 |

This pull request turns email confirmation on in the **local** configuration (`[auth.email] enable_confirmations =
true`). Nothing in the repository signs up by password: the real-stack smoke test creates confirmed users through the
admin API, and the e2e tests and the demo use the local stack's stand-in Auth. Sign-in by email code keeps working,
because the confirmation email uses the same code template (`otp.html`) as the sign-in email. The configuration file
has no setting that turns off password sign-up alone while sign-up by code stays on (`enable_signup` turns off
both), so P3 asks for confirmation, or for another hosted mechanism the owner chooses that refuses password sign-ups.

## 2. What the code does today (verified)

| Concern              | Where                                                                                                                                                                                                   | Native client with a bearer token                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session resolution   | [`resolveSession`](../../apps/web/src/server/db/session.ts)                                                                                                                                             | **Works.** A well-formed `Bearer` header is checked with `getClaims(token)`. A Supabase client is then built with that token ([`createBearerClient`](../../apps/web/src/server/db/clients.ts)), so row-level security applies as that user. Only `role = authenticated` counts. The server never refreshes a bearer token: an expired token reads as signed out (401).                                                                                                                                                                                                                                                                                                           |
| Route coverage       | [`authed` / `open`](../../apps/web/src/server/http.ts)                                                                                                                                                  | **Works for all 95 `/api/v1` routes.** 91 use `authed`, which passes the request to `requireContext(request)`. 3 are the `open` sign-in routes (cookies, not for native use; `pin` has a native branch, S4). Sign-out is `open` for a browser and `authed` for a bearer caller (S1). No route handler or server module reached from `/api/v1` reads cookies itself. `createCookieClient` is used only by the session resolver and the auth gateway. `getPageContext()` (cookie only) is used only by pages and the admin portal, not by any API route. Checked with a search of `server/` and `app/api/`.                                                                        |
| Household scope      | [`households/service.ts`](../../apps/web/src/server/households/service.ts)                                                                                                                              | **Works.** The active household is a column on the person's profile (`profiles.active_household_id`), not a cookie. It is set with `PUT /api/v1/households/active` and read with `GET /api/v1/me`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Per-user rate limits | [`ratelimit/`](../../apps/web/src/server/ratelimit/service.ts)                                                                                                                                          | **Works, same budget.** The server spends through `consume_app_rate_limit` (service role, migration 0070) for the verified session subject, so a bearer caller spends from the same per-user buckets (scans 40/h, uploads 60/h, …) as the browser; windows and budgets are fixed in the database.                                                                                                                                                                                                                                                                                                                                                                                |
| CSRF / origin check  | [`checkOrigin`](../../apps/web/src/server/http.ts)                                                                                                                                                      | **Exempt only where the token resolves the request.** A state-changing request needs a same-origin `Origin` header. Native HTTP stacks send none. `authed` skips the check for a well-formed bearer, because that request is then resolved by the token alone (`resolveSession` verifies it; `ctx.via === "bearer"`), never by cookies. `checkOrigin` itself exempts nobody: the sign-in routes and the admin upload forms stay origin-checked whatever the `Authorization` header says, because they write session cookies, send mail or act on the admin's cookie session (§5, S2).                                                                                            |
| CORS                 | none (no `Access-Control-*` header in `apps/web`)                                                                                                                                                       | **Not needed for native HTTP; blocks browser-style fetch.** Expo's `fetch` is native and not subject to CORS. A Capacitor WebView fetch runs from origin `capacitor://localhost` and would be blocked. The Capacitor client must send API calls through native HTTP (`CapacitorHttp`) instead, see "Transport per client" in §4. This pull request adds no CORS.                                                                                                                                                                                                                                                                                                                 |
| Sign-up allow-list   | [migration 0007](../../supabase/migrations/20261010000007_signup_allowlist.sql)                                                                                                                         | **Enforced in the database.** The trigger `a_enforce_signup_allowlist` refuses a new `auth.users` row whose email is not on the list, whoever calls Auth. Existing users are never affected (insert only). An empty list means sign-up is open. For a refused address, Supabase Auth answers the request for a code with a server error, from which a native client shows "not on the list yet" (§3.1, S5).                                                                                                                                                                                                                                                                      |
| Household invites    | `POST /api/v1/households/join`, `…/[id]/invites`                                                                                                                                                        | **Works.** These are ordinary `authed` routes. Membership is enforced by row-level security and the service, not by the transport.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| OTP send / verify    | [`otp/request`](../../apps/web/src/app/api/v1/auth/otp/request/route.ts), [`otp/verify`](../../apps/web/src/app/api/v1/auth/otp/verify/route.ts)                                                        | **Cookie only; not for native use.** Both routes go through the auth gateway's cookie client ([`gateway.ts`](../../apps/web/src/server/auth/gateway.ts)). On success, verify writes the session into `Set-Cookie` and returns only `{ ok, pin }`. A native client would have to scrape cookies, and iOS would keep them in the shared cookie store. The native client uses Supabase Auth directly instead (§3.1).                                                                                                                                                                                                                                                                |
| PIN sign-in          | [`auth/pin`](../../apps/web/src/app/api/v1/auth/pin/route.ts), [`privileged/pin.ts`](../../apps/web/src/server/privileged/pin.ts), [`auth/native-pin.ts`](../../apps/web/src/server/auth/native-pin.ts) | **Works, through its native branch (S4).** The PIN is checked with the service role, which makes a one-time magic-link token. A browser's request gets it exchanged for a cookie session, as before. A request with `x-cellr-client: native` and none of a browser's headers gets the same check, budgets and lockout (migration 0083), and the token is exchanged by a Supabase client with no cookie store: the session comes back in the body (`no-store`), never as a cookie. `GET`/`PUT`/`DELETE /api/v1/me/pin` and `POST /api/v1/me/pin/{code,confirm}` are `authed` routes and work with the bearer token; setting or changing a PIN needs a recent email code (§3.1.2). |
| Sign-out             | [`auth/sign-out`](../../apps/web/src/app/api/v1/auth/sign-out/route.ts)                                                                                                                                 | **Was a silent no-op for bearer callers; fixed here (S1).** It used the cookie client only, and supabase-js ends nothing when it holds no session, yet the route answered 204. Now a bearer caller goes through `authed`: the token is verified first, then its session is ended, and only a confirmed end is a 204.                                                                                                                                                                                                                                                                                                                                                             |
| Account deletion     | [`DELETE /api/v1/me`](../../apps/web/src/app/api/v1/me/route.ts)                                                                                                                                        | **Works.** It deleted the user, then signed out through cookies. Since S1 it ends the verified bearer's session instead, best effort. Deleting the user also removes their sessions in Supabase Auth.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Images               | `GET /api/v1/images/[id]`, `bottle-art/[id]`, `avatars/[userId]`, …                                                                                                                                     | **Works with the header.** These are `authed` routes, so the token must be sent: an `<img src>` in a WebView cannot do that. Capacitor fetches the bytes with the header and shows a blob URL. Expo passes `headers` in the image source. Responses are `private` or `no-store` ([`imageResponse`](../../apps/web/src/server/http.ts)).                                                                                                                                                                                                                                                                                                                                          |
| Token verification   | `getClaims(token)` in [`session.ts`](../../apps/web/src/server/db/session.ts)                                                                                                                           | **Revocation lag.** With asymmetric signing keys, `getClaims` verifies the JWT locally and cannot see that its session was ended. A revoked session's access token keeps working until `exp` (register risk R-NAT-1). With symmetric keys it asks the Auth server. Which kind the hosted project uses is **unverified**.                                                                                                                                                                                                                                                                                                                                                         |
| Anonymous sign-ins   | `supabase/config.toml` (`enable_anonymous_sign_ins = false`)                                                                                                                                            | **Must stay off.** An anonymous Supabase user also carries `role = authenticated`, which [`userIdFromClaims`](../../apps/web/src/server/db/session.ts) accepts. While the allow-list is non-empty, the trigger refuses such a user, because it has no email. The hosted setting is **unverified**.                                                                                                                                                                                                                                                                                                                                                                               |
| Auth rate limits     | `[auth.rate_limit]` in `supabase/config.toml`                                                                                                                                                           | **Different, not weaker.** The server path calls Supabase Auth from the host's address, so per-IP limits are shared by everyone behind it. The native path calls from the device's own address, so per-IP limits apply per device. Local values: sign-ins and sign-ups 30, verifications 30, refreshes 150, each per 5 minutes per IP. Hosted values are **unverified**.                                                                                                                                                                                                                                                                                                         |

The [browser API client](../../apps/web/src/lib/api.ts) is unchanged. It uses relative paths and
`credentials: "same-origin"` and never sends `Authorization`. Nothing in this contract changes the web app's
behaviour.

## 3. The flows

### 3.1 Sign in (email code)

1. The client calls `supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })`, the same call the
   server makes in [`gateway.ts`](../../apps/web/src/server/auth/gateway.ts). Supabase Auth sends the code with the
   project's template ([`otp.html`](../../supabase/templates/otp.html), `{{ .Token }}`). The template and the code
   length are shared with the web app. With email confirmation on (§1.1, P3), a brand-new account's first code comes
   in the confirmation email, which uses the same template.
2. The person types the code. The client calls `supabase.auth.verifyOtp({ email, token, type: "email" })`, the same
   call as the server. The answer is a session: access token, refresh token, `expires_at`, user.
3. Error mapping follows [`mapAuthError`](../../apps/web/src/server/auth/gateway.ts) so that the copy matches the
   web: a 429 or `over_*_rate_limit` is "try again later". A 4xx on verify means the code was wrong or has expired. A
   network failure (status 0) is retryable and never "wrong code".
   **"Not on the list yet" (S5, owner decision).** An address the allow-list refuses fails at step 1. The trigger
   refuses the new `auth.users` row, and Auth reports that as it reports any failed insert there: status `500`, code
   `unexpected_failure`, message `Database error saving new user`. The local stand-in answers the same
   ([`mock-supabase.mjs`](../../scripts/local-stack/mock-supabase.mjs)); that hosted Auth does is checked on E2
   (protocol T2). For exactly that answer, the client shows the web's `SIGNUP_CLOSED` copy ("CELLR is invite-only for
   now, and this email isn't on the list yet.", from `@cellr/domain`). Any other 5xx gets the general error. The
   answer cannot tell the allow-list apart from another database failure while a user is created; that is rare, and
   the web's wording is soft enough for it. The client calls no CELLR route for this. It reveals no more than Auth
   itself reveals to anyone who holds the publishable key, and Auth's own per-IP limits apply to it (§2, "Auth rate
   limits"; which hosted limit covers this request is **unverified**, S7).
4. The client reads `GET /api/v1/me` (households, active household) and `GET /api/v1/me/pin` (PIN status), both with
   the new bearer token.

The native client never calls `/api/v1/auth/otp/*`: those answer with cookies, and they refuse any request that does
not come from the web app's own origin, a bearer one included (S2). For a PIN it calls `/api/v1/auth/pin` with the
native header (§3.1.1).

### 3.1.1 Sign in (PIN)

For someone who has set a PIN on an earlier sign-in (with the code, on the web or in the app).

1. The client sends `POST /api/v1/auth/pin` with `{ email, pin }`, `content-type: application/json` and
   `x-cellr-client: native` (`NATIVE_CLIENT_HEADER` and `NATIVE_CLIENT_VALUE` in
   [`@cellr/domain`](../../packages/domain/src/auth.ts)). It sends no `Origin`, no cookie (`credentials: "omit"`), no
   `Authorization` and no `Sec-Fetch-*` header: a request with any of them, or with another value in the header, is
   refused with **403** before the body is read or a PIN is checked
   ([`nativePinCaller`](../../apps/web/src/server/auth/native-pin.ts)).
2. A right PIN answers **200** `{ access_token, refresh_token, expires_at }` (`NativePinSessionSchema`; `expires_at`
   in seconds since the epoch), with `Cache-Control: no-store` and no `Set-Cookie`. The client adopts it exactly like
   a session from the email code (§3.2 onwards): Keychain, renewal with Supabase Auth, sign-out.
3. Every other outcome is the web's: a wrong PIN, an address without a PIN, an unknown address and a PIN switched
   off after five wrong tries all answer the same **422** `PIN_INVALID`, a malformed body **422** `VALIDATION`, a used-up
   budget or Auth's rate limit on the exchange **429** `RATE_LIMITED`, our own failure, any database error included,
   **500** (retryable). Never a session without a confirmed right PIN.
4. How an attempt is counted ([`checkPin`](../../apps/web/src/server/privileged/pin.ts), migration 0083), the same for
   both clients:
   - **Budgets first**, before the address is looked up: 10 attempts per 15 minutes and 30 per UTC day per source, and
     1,000 per hour for all sources together. A refusal is decided before anything about the account is read, so it
     says nothing about it, and the email code stays available. The source is the address Vercel's edge saw
     (`x-vercel-forwarded-for`, read only when `VERCEL` is "1"; an IPv6 address counts as its /64;
     [`clientSource`](../../apps/web/src/server/auth/client-source.ts)). Off Vercel no header is trusted and only the
     global budget applies. It is stored only as `sha256(salt of the day | source)`; an hourly pg_cron job
     (`pin-attempts-purge`) deletes counts a day old and the salts of days that are over, so a pseudonym can be tied
     to an address only during its own UTC day and up to an hour after it.
   - **Counted before the check**: `pin_attempt_begin` locks the PIN and counts the attempt before the scrypt check;
     at five counted tries there is nothing to check. Parallel guesses cannot pass five, and an attempt that never
     finishes stays counted.
   - **Finished against the same PIN**: `pin_attempt_finish` says yes only for a right PIN whose hash is still the one
     checked. A PIN changed or removed during the check finishes nothing; a wrong one at five switches the PIN off.
     Only that yes makes the one-time token. An attempt interrupted after its fifth reservation leaves a PIN that can
     never be used: no attempt is checked while five are counted, and setting a new PIN replaces it.
   - **Known, display only: the status lags an abandoned fifth attempt.** `GET /api/v1/me/pin` reads the finished
     count (`account_pins.failed`), not the reservations. After four wrong tries and a fifth attempt that never
     finished, it still answers `enabled: true` (not `locked`) until that reservation is settled as a failure: once it
     is two minutes old, by the next attempt on the account or by the hourly `pin-attempts-purge` job, so for at most
     about an hour. The lock itself holds all the while (that next attempt is refused and settles it), and setting a
     new PIN or switching it off works as for a locked one. It is not corrected with what exists: `pin_attempt_begin`
     would spend budgets and reserve an attempt, `pin_attempt_finish` needs the attempt's id, and `pin_purge` acts
     for everyone. Migration 0083 is applied and does not change; a later migration may add a read of the open
     reservations.
   - **The same person**: the PIN is checked for a user id, but Supabase Auth makes a sign-in link by address. So the
     link is made for the address the person has now (read by id after the check), it must be Auth's link for that same
     id, and the session the token gives must be that id's too; otherwise it is ended at once, and the answer is the
     `PIN_INVALID` of a wrong PIN, with no session and no cookie. The web branch writes its cookies only after that
     check.
   - **Alike in time**: every attempt makes the same two database calls and one scrypt (a fixed decoy hash when there
     is nothing to check).
5. The PIN is never stored on the device. The client sends it once and forgets it.

### 3.1.2 Set, change or remove the PIN

`GET /api/v1/me/pin` answers `{ ready, enabled, locked?, confirmed }`. `confirmed`: may this session set or change the
PIN now. `locked`: there is a PIN, but five wrong tries finished and it no longer works; it stays locked until a new
PIN replaces it.

1. `PUT /api/v1/me/pin` `{ pin }` sets or changes it (a locked one too) only for a session that holds a proof of an
   email code. Otherwise **403** `REAUTH_REQUIRED`, and nothing changes. `pin_set` checks and writes in one
   transaction: it uses the proof up (one proof, one change), compares its expiry with the clock after the proof's row
   is locked, and requires the session to still exist in Supabase Auth (`auth.sessions`; a signed-out session's proof
   is worth nothing). **A lost answer** (the request was sent, no answer came) means the change may or may not have
   been saved, and the proof is gone either way: the next `PUT` answers `REAUTH_REQUIRED`. The client then asks for a
   new code and says plainly why: the last change may not have been saved, so a new code is needed to set the PIN.
2. A proof is a record this server made, for the session's `session_id` and the person, valid 10 minutes
   (`private.pin_proofs`): when it verified the code of a sign-in itself (`POST /api/v1/auth/otp/verify`, the web; for
   the session id of the token Auth issued for that code), or a step-up (3). It allows one change. Nothing is inferred
   from the token:
   Supabase Auth names an email-code sign-in and a PIN sign-in both `otp` in its `amr`. A session without a proof is
   asked for a code once more, which is always safe. The native app verifies its sign-in code with Supabase Auth
   itself (S1), so this server never sees it: a native session confirms a code once before its first PIN.
3. Otherwise the client asks for a code: `POST /api/v1/me/pin/code` emails one to the session's own address (3 per 15
   minutes; Auth's own limits apply too), and `POST /api/v1/me/pin/confirm` `{ code }` checks it with Supabase Auth
   (5 tries per 15 minutes, counted before the check). A right code of the caller's own records a proof for this
   session (its `session_id`) for 10 minutes; the session Auth makes for the code is ended at once, and its tokens never
   leave the server.
4. `DELETE /api/v1/me/pin` needs no code: removing a PIN only takes a way in away, and the email code always remains.
   Whoever holds a session gains nothing by it, while someone who fears their PIN is known can switch it off at once,
   from any session. It answers the status read back after the removal, `confirmed` included (removing uses no proof
   up). `PUT` answers `confirmed: false`: its proof is used up.

Why the header is enough: it is not CORS-safelisted, so a page on another site cannot send it without a preflight,
and CELLR grants none (no `Access-Control-*` header in `apps/web`). A page on CELLR's own origin could send it, but
its request carries an `Origin` and is refused, so the tokens never reach a script in a browser. A caller outside a
browser can send anything, but it could always forge an `Origin` for the browser flow as well: it gets the same
answers and the same five tries per account. What remains is in §5, S4, and the register's risks R-NAT-9 and R-NAT-10.

### 3.2 Store

- **Where:** the iOS Keychain only. Never `UserDefaults`, Capacitor Preferences (which is backed by UserDefaults),
  AsyncStorage, `localStorage`, IndexedDB, files or logs.
  - **Expo:** `expo-secure-store` with `keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY`.
  - **Capacitor:** a Keychain plugin (candidates in the protocol). There is no first-party Capacitor Keychain plugin
    open to new users.
- **What:** the access token, the refresh token, `expires_at`, the user id and the environment it belongs to. Do
  not store the whole supabase-js session object: with the user object included it can approach the roughly
  2048-byte value size that some iOS releases refused.
- **Install marker:** Keychain items can survive deleting the app. On the first launch after an install (no marker
  in the app's own sandbox), the client deletes every Keychain item it owns before it reads any.
- **Environment binding:** the Keychain key includes the environment (local / staging). A token is never sent to
  another environment's API.

### 3.3 Call the API

- `Authorization: Bearer <access token>` on every `/api/v1` call, to an absolute base URL that is fixed at build time
  per environment. No `Origin` is needed.
- **No cookies.** Expo: `credentials: "omit"`. Capacitor: send API calls through `CapacitorHttp` and keep
  `CapacitorCookies` disabled. The device tests check that no `sb-*` cookie ever appears (protocol T9).
- Writes that must not happen twice carry the API's own keys. A bottle add sends `idempotencyKey`, a UUID made once
  per add and reused on retry ([`AddBottlesSchema`](../../packages/domain/src/cellar.ts)). Scan photos in a session
  send `sessionItem`. This is how "one saved bottle after retry" is proven.
- Every write into the household (its wines, bottles, scans and places) carries `x-cellr-household`: the household
  the client believes is active. The server refuses it with a 409 `HOUSEHOLD_CHANGED` when that is not the active
  one, before it does anything (S8). The person's own writes and choosing, making, joining or leaving a household
  carry nothing.

### 3.4 Renew

- Supabase-js renews tokens itself (`autoRefreshToken: true`). Start and stop it with the app's foreground and
  background state, as Supabase's React Native guide does. Before a call, the client renews when fewer than 60
  seconds are left.
- On a 401 from `/api/v1`, the client renews once and retries once. That includes `POST /api/v1/auth/sign-out`
  (§3.5). Renewal is **single-flight**: one renewal at a time per app. Refresh tokens are single-use, with a
  10-second reuse interval. Supabase treats reuse outside that interval as a stolen token and ends the whole session.
- The new pair is written to the Keychain before it is used.
- A refused renewal (4xx, for example `refresh_token_not_found`) means the session is over: the client signs out
  locally (§3.5). A network failure or 5xx keeps the tokens; the client shows offline and retries later.

### 3.5 Sign out

1. End this session in Supabase Auth, so its refresh token stops working. Either call is enough; both end the same
   session:
   - `POST /api/v1/auth/sign-out` with the bearer token (S1). The server first verifies the token, as on every
     call. A well-formed bearer header with a rejected token (for example, expired or unknown) gets **401**.
     The client renews once and retries once (§3.4). A syntactically malformed bearer header still requires a
     valid origin. A missing or rejected origin gets **403** before authentication. With an accepted origin the
     malformed header gets **401**. Neither path uses cookies.
     A verified token's session is ended with Supabase Auth's logout. **204** means it was ended, or
     Auth no longer knows that session or user. Any other answer means the server could not confirm it: a 429 or
     a `retryable` 5xx may be retried, anything else is reported. The route never answers 204 while the session may
     still be alive.
   - or `supabase.auth.signOut({ scope: "local" })`, which renews an expired access token first.
2. **Always**, also when step 1 failed offline, the client wipes:
   - the Keychain items;
   - in-memory state;
   - cached API answers and images;
   - queued uploads;
   - the WebView's storage (Capacitor);
   - any file written for the household.

   Nothing of one account may be visible after the next account signs in (protocol T10).

3. The access token already issued stays valid until it expires (R-NAT-1). The client has deleted it, so only a
   copy taken earlier could still be used.

### 3.6 Delete the account

`DELETE /api/v1/me` with the bearer token and `{ email }`. The server deletes the account and then ends the token's
session, best effort: deleting the user already removes its sessions in Supabase Auth, so a failure there still
answers 204. The client then wipes as in §3.5. As after sign-out, an access token issued before stays verifiable
until it expires (R-NAT-1).

When it fails, only a 4xx with a known code is certain that the sign-in still exists: `VALIDATION`, `CONFLICT`,
`FORBIDDEN`, `RATE_LIMITED`, and **409 `ACCOUNT_NOT_DELETED`**, which the server sends only for an allowlist of
Supabase Auth refusals that delete nothing (400, 401, 403, 429; `server/privileged/account.ts`). Every 5xx, whatever
its sentence, a 404, any other code or status, and no answer at all may mean it was deleted: the client checks by
renewing the session (`apps/mobile-expo/src/features/account/delete-account.ts`).

### 3.7 Switch household

`PUT /api/v1/households/active { householdId }`. The client clears every household-scoped cache before it shows the
new household.

## 4. What may ship in a client

| Ships                                                         | Never ships                                                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| The Supabase project URL of the build's environment           | `SUPABASE_SERVICE_ROLE_KEY` or any `sb_secret_*` key                                                                     |
| That environment's publishable key, once P1–P3 are met (§1.1) | AI keys (`OPENAI_API_KEY`, `AI_API_KEY`), `CRON_SECRET`, `VAPID_PRIVATE_KEY`, health tokens, any other server variable   |
| That environment's API base URL                               | A production URL in this public repository. Build-time values come from the build environment, not from committed files. |

The secret patterns of [`check-bundle-secrets.sh`](../../scripts/check-bundle-secrets.sh) are run over each client's
built JavaScript bundle and app package before it is installed (protocol B3).

### Transport per client

- **Expo / React Native:** the platform `fetch` (native, no CORS, no `Origin`), with `credentials: "omit"`.
- **Capacitor:** the web bundle is packaged into the app (`webDir`). `server.url` is for development only:
  Capacitor's own documentation says it is "not intended for use in production", and Phase 0 forbids a live-site
  wrapper. With `CapacitorHttp` enabled, Capacitor overrides the global `fetch` and `XMLHttpRequest` with native
  HTTP. Its documentation does not say outright that this avoids CORS, so the device test checks it (T3). If it
  fails, the fallback is a CORS allowance for `capacitor://localhost` without credentials. That is server change S6
  and needs a security review.

## 5. Server changes, smallest first

| #   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Status                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| S1  | **Bearer-aware sign-out and account deletion.** With a bearer, `POST /api/v1/auth/sign-out` goes through `authed`: the token is verified first with the same `getClaims` check as every API call (`resolveSession`). A well-formed header with a rejected token gets 401, so the client renews and retries. A malformed bearer header gets 403 if the origin is missing or rejected and 401 if it is accepted. Neither case sends a logout. A verified token's session is then ended through Supabase Auth's logout (`/logout?scope=local`), authorised by the caller's own token; no service role is used. Only Auth's `session_not_found` or `user_not_found` counts as already signed out. `bad_jwt` (the token expired in between) is a 401. A rate limit or an unreachable Auth server is a retryable error, and any other refusal is an error: never a 204. `DELETE /api/v1/me` ends a bearer caller's verified session the same way, best effort, once the account is gone. Browser behaviour is unchanged (no bearer: the cookie path, origin-checked). Code: `server/auth/{service,gateway,types}.ts`, `server/http.ts` (`verifiedBearer`), both routes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **Done in this PR**, with tests.                                                                   |
| S2  | **The origin-check exemption is granted only where the token resolves the request.** Before, `checkOrigin` exempted any request whose `Authorization` header named a bearer, in every route that called it: the sign-in routes (`otp/verify` and `pin` write session cookies, `otp/request` sends mail) and the two admin upload forms, which act on the admin's cookie session. A malformed bearer even fell back to the cookie session in `resolveSession`. Browsers cannot send an `Authorization` header cross-site without a CORS preflight, which CELLR never grants, so none of this was reachable. It would have become reachable the moment anyone added CORS (S6): login CSRF, mail sent in someone's name, an upload in the admin's name. Now `checkOrigin` exempts nobody. `authed` alone skips it, for a well-formed bearer, and only when `resolveSession` resolved the request by that token (`ctx.via === "bearer"`, otherwise 403). A malformed bearer is origin-checked and resolves to nobody. Other schemes (`Basic`) are ignored as before.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | **Done in this PR**, with tests. **Needs independent security review** (authentication semantics). |
| S3  | A CELLR token endpoint (`/api/v1/auth/token`) issuing or proxying sessions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | **Rejected.** Not needed: the allow-list is enforced in the database (§1).                         |
| S4  | **Native PIN sign-in.** `POST /api/v1/auth/pin` with `x-cellr-client: native` checks the PIN as for the browser (same `checkPin`, same budgets and five-tries lockout per account, shared by both clients; §3.1.1) and exchanges the one-time token with a Supabase client that has no cookie store, no storage and no refresh timer. It answers `{ access_token, refresh_token, expires_at }` in the body with `no-store` and never sets a cookie (§3.1.1). The header is not CORS-safelisted, so a cross-site page cannot send it without a preflight, which CELLR never grants; a request that also carries `Origin`, `Cookie`, `Sec-Fetch-Site`, `Sec-Fetch-Mode` or `Authorization`, or the header with another value, is a 403 before any PIN is checked. A request without the header is the browser flow, unchanged. **Review fixes (0083):** attempts are counted before the check and finished against the same PIN; per-source and global budgets before the lookup; setting or changing a PIN needs a proof of an email code the server itself verified for that session (§3.1.2); the link and the session after a right PIN must be the same user id as the PIN; a PIN locked at five counted tries is shown as such; an hourly purge. **Remains:** anyone who knows an address can still switch its PIN off with five wrong tries (R-NAT-9, now within the budgets); the source is only as good as Vercel's header (documented, not observed on a deployment). The exchange runs from the server, so Supabase Auth's per-IP limits count it against the host's address, as for the browser. Code: `server/auth/{native-pin,service,gateway,types}.ts`, the route, `@cellr/domain` `auth.ts`. | **Done (WP1),** with route tests. **Needs independent security review.**                           |
| S5  | **A friendly "not on the list yet" message for native sign-up.** Owner decision: a native client may show it, and the owner accepted that it reveals whether an address is on the list (the web's `otp/request` already reveals the same through `SIGNUP_CLOSED`). It is built in the client, from Supabase Auth's own refusal (§3.1, step 3): no CELLR route, and nothing revealed beyond what Auth answers anyone who holds the key, within Auth's per-IP limits. A dedicated pre-check route (`POST /api/v1/auth/signup-check { email }` answering `{ allowed }` from `check_signup_allowed`, run with the service role) is **specified, not built**. It would be a cheaper oracle than Auth: silent (no code is mailed to a listed address, so nobody notices the probing) and outside Auth's limits, and every call would make the server run a service-role query. CELLR has no rate limit for anonymous callers: `consume_rate_limit` counts per signed-in user. Before it is built it needs: a budget per caller and a global one, kept server-side (a new migration; the caller's address taken only from a header the host sets and the caller cannot, stored hashed and briefly); a `429` once spent, which the client treats as "go on" because the check fails open; an answer that is never cached; tests for the budget, the fail-open path and validation; and a security review.                                                                                                                                                                                                                                                                                                           | **Specified, not built.** Owner decision recorded. Client: §3.1 step 3, no server change.          |
| S6  | CORS for `capacitor://localhost` (no credentials), only if `CapacitorHttp` fails T3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **Not built.** Security review required.                                                           |
| S7  | Hosted Auth settings to confirm (not change):<br>• asymmetric signing keys;<br>• JWT lifetime;<br>• refresh-token rotation on, with a 10 s reuse interval;<br>• anonymous sign-ins off;<br>• **confirm email on, or password sign-up off** (§1.1, P3), and a confirmation email template that carries the code (`{{ .Token }}`);<br>• per-IP rate limits, including the one on code requests (§3.1, S5);<br>• a non-empty allow-list on the test environment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **Owner, read-only check.** No setting is changed by this workstream.                              |
| S8  | **The household a write is meant for** (register risk R-NAT-7). No write names a household: the server writes into the caller's active household, which another device or the web can switch at any time; a native client learns of that only from its next `GET /me`. **Header:** `x-cellr-household: <uuid>`, optional. **Where:** `clientPreconditions` in `authed()` (`server/http.ts`), after the session is verified and before the route's handler runs, so a refusal comes before any side effect (a photo stored, a reading spent, a key recorded, a row written). The same step as the person check (`x-cellr-person`, 409 `PERSON_CHANGED`, `packages/domain/src/client-person.ts`), one check per header, the person first: a request for someone else is refused as that, whatever household it names. The header constant is `CLIENT_HOUSEHOLD_HEADER` (`packages/domain/src/client-household.ts`). **Check:** a malformed value is a 422 `VALIDATION`; otherwise the active household is resolved by the very rule the services use (`getActiveHousehold`: the profile's pointer, else the caller's first household) and compared; another one, or none, is a 409 with the new code `HOUSEHOLD_CHANGED` (not `CONFLICT`, which the app already reads as "that spot was just taken"). One extra read, only on requests that send the header; a failed read refuses the request (500), never runs it unchecked. **Not checked:** requests without it (the web, older clients) are unchanged; there is no migration. **Client:** the Expo app sends it with every write to `/wines`, `/bottles`, `/scans`, `/scan-sessions` and `/storage` (`api/household-header.ts`), from its latest `GET /me`; on the refusal it fetches `GET /me` again, which drops a scan of the other household (`scan/scope.ts`). **Accepted edge:** an add retried with its idempotency key after a switch is refused too, even when its first try went through in the old household; the person then sees that the household changed and finds the bottle there. | **Built** (app and server; route tests in `server/http.test.ts`).                                  |

The architecture register records the planned native client as `plan-native-client`, with planned edges to
`api-v1` and `supabase-auth`, risk R-NAT-1 (a revoked or deleted session's access token works until it expires,
after sign-out and after account deletion) and risk R-NAT-2 (anyone can learn whether an address is on the list:
without a budget through `otp/request`, and through Supabase Auth itself once the key is distributed; accepted by
the owner).

## 6. Evidence

**Automated, in this pull request:**

- [`session.test.ts`](../../apps/web/src/server/db/session.test.ts): which session a request resolves to (bearer,
  malformed bearer, cookie, other scheme).
- [`http.test.ts`](../../apps/web/src/server/http.test.ts): `checkOrigin` exempts no `Authorization` header; `authed`
  exempts a well-formed bearer only when the token resolved the request; `open` never does.
- [`auth/origin.test.ts`](../../apps/web/src/app/api/v1/auth/origin.test.ts): `otp/request`, `otp/verify` and `pin`
  refuse a cross-site or origin-less request with a bearer.
- [`admin/wines/[id]/origin.test.ts`](../../apps/web/src/app/admin/wines/[id]/origin.test.ts): both admin upload
  forms refuse a cross-site post with a bearer and upload nothing.
- [`gateway.test.ts`](../../apps/web/src/server/auth/gateway.test.ts): which of Supabase Auth's answers to a logout
  count as signed out, and which do not.
- [`service.test.ts`](../../apps/web/src/server/auth/service.test.ts): native sign-out never goes through cookies.
- [`sign-out/route.test.ts`](../../apps/web/src/app/api/v1/auth/sign-out/route.test.ts): the route for browser and
  native callers, with the session resolved for real. A rejected token gets 401. A malformed bearer header gets
  403 without an accepted origin and 401 with one.
- [`pin/route.test.ts`](../../apps/web/src/app/api/v1/auth/pin/route.test.ts): the PIN route for both clients, with
  the real service and gateway. Native gets the three fields and never a cookie; the browser flow is unchanged; the
  header on anything that looks like a browser, or with another value, is a 403 before any PIN is checked; unknown,
  without a PIN, wrong and locked answer alike; five wrong tries across both clients switch the PIN off; every answer
  is `no-store`; the source is the platform's header on Vercel only, the same for both clients.
- [`privileged/pin.test.ts`](../../apps/web/src/server/privileged/pin.test.ts): every attempt begins, hashes once and
  finishes; a token only after a finish that said yes, for the person's current address and only for Auth's link to
  that same user (an address changed, an account deleted in between); a budget refusal before any hash; every database
  error refuses; `setPin` only through `pin_set`, REAUTH_REQUIRED otherwise; a locked PIN in the status.
- [`client-source.test.ts`](../../apps/web/src/server/auth/client-source.test.ts): which header, and how an address is
  reduced (IPv6 to /64, unreadable values in one bucket).
- [`99_pin_attempts.test.sql`](../../supabase/tests/99_pin_attempts.test.sql) and
  [`db-pin-concurrency.sh`](../../scripts/db-pin-concurrency.sh) (CI, Postgres 16): who may call; the count, the
  lockout and a change or removal during a check; the budgets, with 20 or 30 sessions at once; the proof of an email
  code before a PIN is set; the locked PIN and its replacement; the hourly purge; the step-up budgets.
- [`me/route.test.ts`](../../apps/web/src/app/api/v1/me/route.test.ts): `DELETE /api/v1/me` ends the verified
  bearer's session, or the browser's, best effort.

Run against `main`'s code, every case that guards a change fails. The cases that pass there pin behaviour that was
already right: an own-origin request is still served, a cross-site post without a bearer is still refused, a
browser's sign-out and the best-effort end after deletion are unchanged. Run against this pull request's first
version, the cases for the security review's findings fail: a bearer header exempting the sign-in routes and the
admin forms, and sign-out without verifying the token or with Auth's refusals reported as 204.

**Not proven by these tests:** the real behaviour of Supabase Auth.

- The local stack's Auth stand-in ([`mock-supabase.mjs`](../../scripts/local-stack/mock-supabase.mjs)) answers
  `/logout` with 204 without ending anything. Its refresh tokens have no reuse interval.
- The error codes the revocation relies on (`session_not_found`, `user_not_found`, `bad_jwt`) are Supabase Auth's
  own; which one a real logout returns in each case is checked on E2.
- The answer to a code request for an address the allow-list refuses (`500 unexpected_failure`, §3.1 step 3) is what
  the stand-in gives and what Supabase Auth reports for a failed insert into `auth.users`; that the hosted project
  gives it is checked on E2.
- Renewal under rotation, revocation, the allow-list refusal and the hosted settings therefore need a run against a
  real Supabase Auth: protocol environment E2.
