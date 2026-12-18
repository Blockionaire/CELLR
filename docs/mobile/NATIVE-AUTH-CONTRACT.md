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
the error message and fails open by design. The publishable key is public already (it ships in the web bundle as
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), so anyone can call Supabase Auth directly today. A native client adds no
new way in.

Two server changes were needed and are in this pull request (§5). Sign-out and account deletion now end a native
session; before, they silently did nothing for a bearer caller. A malformed bearer header no longer falls back to the
browser's cookie session.

## 2. What the code does today (verified)

| Concern              | Where                                                                                                                                            | Native client with a bearer token                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Session resolution   | [`resolveSession`](../../apps/web/src/server/db/session.ts)                                                                                      | **Works.** A well-formed `Bearer` header is checked with `getClaims(token)`. A Supabase client is then built with that token ([`createBearerClient`](../../apps/web/src/server/db/clients.ts)), so row-level security applies as that user. Only `role = authenticated` counts. The server never refreshes a bearer token: an expired token reads as signed out (401).                                                                                                   |
| Route coverage       | [`authed` / `open`](../../apps/web/src/server/http.ts)                                                                                           | **Works for all 95 `/api/v1` routes.** 91 use `authed`, which passes the request to `requireContext(request)`, and 4 are the `open` sign-in routes. No route handler or server module reached from `/api/v1` reads cookies itself. `createCookieClient` is used only by the session resolver and the auth gateway. `getPageContext()` (cookie only) is used only by pages and the admin portal, not by any API route. Checked with a search of `server/` and `app/api/`. |
| Household scope      | [`households/service.ts`](../../apps/web/src/server/households/service.ts)                                                                       | **Works.** The active household is a column on the person's profile (`profiles.active_household_id`), not a cookie. It is set with `PUT /api/v1/households/active` and read with `GET /api/v1/me`.                                                                                                                                                                                                                                                                       |
| Per-user rate limits | [`ratelimit/`](../../apps/web/src/server/ratelimit/service.ts)                                                                                   | **Works, same budget.** The `consume_rate_limit` RPC runs as the caller through `ctx.db`, so a bearer caller spends from the same per-user buckets (scans 40/h, uploads 60/h, …) as the browser.                                                                                                                                                                                                                                                                         |
| CSRF / origin check  | [`checkOrigin`](../../apps/web/src/server/http.ts)                                                                                               | **Exempt.** A state-changing request needs a same-origin `Origin` header, unless it carries a bearer token. Native HTTP stacks send no `Origin`, so the exemption is what lets them through. Since this pull request, only a **well-formed** token is exempt (§5, S2).                                                                                                                                                                                                   |
| CORS                 | none (no `Access-Control-*` header in `apps/web`)                                                                                                | **Not needed for native HTTP; blocks browser-style fetch.** Expo's `fetch` is native and not subject to CORS. A Capacitor WebView fetch runs from origin `capacitor://localhost` and would be blocked. The Capacitor client must send API calls through native HTTP (`CapacitorHttp`) instead, see "Transport per client" in §4. This pull request adds no CORS.                                                                                                         |
| Sign-up allow-list   | [migration 0007](../../supabase/migrations/20261010000007_signup_allowlist.sql)                                                                  | **Enforced in the database.** The trigger `a_enforce_signup_allowlist` refuses a new `auth.users` row whose email is not on the list, whoever calls Auth. Existing users are never affected (insert only). An empty list means sign-up is open.                                                                                                                                                                                                                          |
| Household invites    | `POST /api/v1/households/join`, `…/[id]/invites`                                                                                                 | **Works.** These are ordinary `authed` routes. Membership is enforced by row-level security and the service, not by the transport.                                                                                                                                                                                                                                                                                                                                       |
| OTP send / verify    | [`otp/request`](../../apps/web/src/app/api/v1/auth/otp/request/route.ts), [`otp/verify`](../../apps/web/src/app/api/v1/auth/otp/verify/route.ts) | **Cookie only; not for native use.** Both routes go through the auth gateway's cookie client ([`gateway.ts`](../../apps/web/src/server/auth/gateway.ts)). On success, verify writes the session into `Set-Cookie` and returns only `{ ok, pin }`. A native client would have to scrape cookies, and iOS would keep them in the shared cookie store. The native client uses Supabase Auth directly instead (§3.1).                                                        |
| PIN sign-in          | [`auth/pin`](../../apps/web/src/app/api/v1/auth/pin/route.ts), [`privileged/pin.ts`](../../apps/web/src/server/privileged/pin.ts)                | **Cookie only; missing for native.** The PIN is checked with the service role, which makes a one-time magic-link token. The server exchanges that token for a cookie session. There is no native equivalent, and the step 1 proof does not need one (§5, S4).                                                                                                                                                                                                            |
| Sign-out             | [`auth/sign-out`](../../apps/web/src/app/api/v1/auth/sign-out/route.ts)                                                                          | **Was a silent no-op for bearer callers; fixed here (S1).** It used the cookie client only, and supabase-js ends nothing when it holds no session, yet the route answered 204.                                                                                                                                                                                                                                                                                           |
| Account deletion     | [`DELETE /api/v1/me`](../../apps/web/src/app/api/v1/me/route.ts)                                                                                 | **Works.** It deleted the user, then signed out through cookies. Since S1 it ends the bearer's session instead. Deleting the user also removes their sessions in Supabase Auth.                                                                                                                                                                                                                                                                                          |
| Images               | `GET /api/v1/images/[id]`, `bottle-art/[id]`, `avatars/[userId]`, …                                                                              | **Works with the header.** These are `authed` routes, so the token must be sent: an `<img src>` in a WebView cannot do that. Capacitor fetches the bytes with the header and shows a blob URL. Expo passes `headers` in the image source. Responses are `private` or `no-store` ([`imageResponse`](../../apps/web/src/server/http.ts)).                                                                                                                                  |
| Token verification   | `getClaims(token)` in [`session.ts`](../../apps/web/src/server/db/session.ts)                                                                    | **Revocation lag.** With asymmetric signing keys, `getClaims` verifies the JWT locally and cannot see that its session was ended. A revoked session's access token keeps working until `exp` (register risk R-NAT-1). With symmetric keys it asks the Auth server. Which kind the hosted project uses is **unverified**.                                                                                                                                                 |
| Anonymous sign-ins   | `supabase/config.toml` (`enable_anonymous_sign_ins = false`)                                                                                     | **Must stay off.** An anonymous Supabase user also carries `role = authenticated`, which [`userIdFromClaims`](../../apps/web/src/server/db/session.ts) accepts. While the allow-list is non-empty, the trigger refuses such a user, because it has no email. The hosted setting is **unverified**.                                                                                                                                                                       |
| Auth rate limits     | `[auth.rate_limit]` in `supabase/config.toml`                                                                                                    | **Different, not weaker.** The server path calls Supabase Auth from the host's address, so per-IP limits are shared by everyone behind it. The native path calls from the device's own address, so per-IP limits apply per device. Local values: sign-ins and sign-ups 30, verifications 30, refreshes 150, each per 5 minutes per IP. Hosted values are **unverified**.                                                                                                 |

The [browser API client](../../apps/web/src/lib/api.ts) is unchanged. It uses relative paths and
`credentials: "same-origin"` and never sends `Authorization`. Nothing in this contract changes the web app's
behaviour.

## 3. The flows

### 3.1 Sign in (email code)

1. The client calls `supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })`, the same call the
   server makes in [`gateway.ts`](../../apps/web/src/server/auth/gateway.ts). Supabase Auth sends the code with the
   project's template ([`otp.html`](../../supabase/templates/otp.html), `{{ .Token }}`). The template and the code
   length are shared with the web app.
2. The person types the code. The client calls `supabase.auth.verifyOtp({ email, token, type: "email" })`, the same
   call as the server. The answer is a session: access token, refresh token, `expires_at`, user.
3. Error mapping follows [`mapAuthError`](../../apps/web/src/server/auth/gateway.ts) so that the copy matches the
   web: a 429 or `over_*_rate_limit` is "try again later". A 4xx on verify means the code was wrong or has expired. A
   network failure (status 0) is retryable and never "wrong code". An address that the allow-list refuses fails at
   the sending step with a server error from Auth. The client shows the general "can't sign in with this address
   yet" message, because it has no friendlier answer without a server pre-check (S5).
4. The client reads `GET /api/v1/me` (households, active household) and `GET /api/v1/me/pin` (PIN status), both with
   the new bearer token.

The native client never calls `/api/v1/auth/otp/*` or `/api/v1/auth/pin`: those answer with cookies.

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

### 3.4 Renew

- Supabase-js renews tokens itself (`autoRefreshToken: true`). Start and stop it with the app's foreground and
  background state, as Supabase's React Native guide does. Before a call, the client renews when fewer than 60
  seconds are left.
- On a 401 from `/api/v1`, the client renews once and retries once. Renewal is **single-flight**: one renewal at a
  time per app. Refresh tokens are single-use, with a 10-second reuse interval. Supabase treats reuse outside that
  interval as a stolen token and ends the whole session.
- The new pair is written to the Keychain before it is used.
- A refused renewal (4xx, for example `refresh_token_not_found`) means the session is over: the client signs out
  locally (§3.5). A network failure or 5xx keeps the tokens; the client shows offline and retries later.

### 3.5 Sign out

1. `supabase.auth.signOut({ scope: "local" })` ends this session in Supabase Auth, so its refresh token stops
   working. Supabase-js renews an expired access token first, so this works after a long pause.
   - `POST /api/v1/auth/sign-out` with the bearer token does the same since S1, but only with an unexpired access
     token. With an expired one, Auth refuses the logout and the route still answers 204, so the refresh token is
     not ended. Prefer the Supabase call.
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

`DELETE /api/v1/me` with the bearer token and `{ email }`. The server deletes the account and ends the token's
session; the client then wipes as in §3.5.

### 3.7 Switch household

`PUT /api/v1/households/active { householdId }`. The client clears every household-scoped cache before it shows the
new household.

## 4. What may ship in a client

| Ships                                                 | Never ships                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| The Supabase project URL of the build's environment   | `SUPABASE_SERVICE_ROLE_KEY` or any `sb_secret_*` key                                                                     |
| That environment's publishable key (public by design) | AI keys (`OPENAI_API_KEY`, `AI_API_KEY`), `CRON_SECRET`, `VAPID_PRIVATE_KEY`, health tokens, any other server variable   |
| That environment's API base URL                       | A production URL in this public repository. Build-time values come from the build environment, not from committed files. |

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

| #   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Status                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| S1  | **Bearer-aware sign-out and account deletion.** With a well-formed bearer, `POST /api/v1/auth/sign-out` ends that token's session through Supabase Auth's logout (`/logout?scope=local`). The call is authorised by the caller's own token; no service role is used. `DELETE /api/v1/me` does the same for a bearer caller. A session that is already gone (401/403/404) counts as signed out. A rate limit or an unreachable Auth server is a retryable error. Browser behaviour is unchanged (no bearer, so the cookie path). Code: `server/auth/{service,gateway,types}.ts`, both routes.                                        | **Done in this PR**, with tests.                                                                   |
| S2  | **A malformed bearer never falls back to cookies.** `checkOrigin` used to exempt any header beginning with `Bearer`, even one that `parseBearer` then rejected. `resolveSession` then fell back to the cookie session, so a request could be both exempt from the origin check and cookie-authenticated. Browsers cannot send such a header cross-site without a CORS preflight, which CELLR never grants, so this was not exploitable today. It becomes reachable the moment anyone adds CORS (S6). Now only a well-formed token is exempt, and a malformed one resolves to nobody. Other schemes (`Basic`) are ignored as before. | **Done in this PR**, with tests. **Needs independent security review** (authentication semantics). |
| S3  | A CELLR token endpoint (`/api/v1/auth/token`) issuing or proxying sessions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | **Rejected.** Not needed: the allow-list is enforced in the database (§1).                         |
| S4  | **Native PIN sign-in.** `POST /api/v1/auth/pin` for a native caller would check the PIN as today and exchange the one-time token with a cookie-free client. It would return `{ access_token, refresh_token, expires_at }` in the body (`no-store`) and never set cookies. It must be told apart from a browser call by something a cross-site page cannot send (a custom header that forces a preflight), and it keeps the existing five-tries lockout.                                                                                                                                                                             | **Not built.** Not needed for the step 1 proof. Needs security review before it is built.          |
| S5  | A friendly "not on the list yet" answer for native sign-up. That would need an unauthenticated pre-check, which reveals who is on the list. The web route `otp/request` already answers this differently for listed and unlisted addresses.                                                                                                                                                                                                                                                                                                                                                                                         | **Deferred;** owner decision.                                                                      |
| S6  | CORS for `capacitor://localhost` (no credentials), only if `CapacitorHttp` fails T3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | **Not built.** Security review required.                                                           |
| S7  | Hosted Auth settings to confirm (not change):<br>• asymmetric signing keys;<br>• JWT lifetime;<br>• refresh-token rotation on, with a 10 s reuse interval;<br>• anonymous sign-ins off;<br>• per-IP rate limits;<br>• a non-empty allow-list on the test environment.                                                                                                                                                                                                                                                                                                                                                               | **Owner, read-only check.** No setting is changed by this workstream.                              |

The architecture register records the planned native client as `plan-native-client`, with planned edges to
`api-v1` and `supabase-auth` and risk R-NAT-1.

## 6. Evidence

**Automated, in this pull request:**

- [`session.test.ts`](../../apps/web/src/server/db/session.test.ts): which session a request resolves to (bearer,
  malformed bearer, cookie, other scheme).
- [`http.test.ts`](../../apps/web/src/server/http.test.ts): only a well-formed token is exempt from the origin
  check.
- [`service.test.ts`](../../apps/web/src/server/auth/service.test.ts): native sign-out never goes through cookies,
  and revocation errors are mapped.
- [`sign-out/route.test.ts`](../../apps/web/src/app/api/v1/auth/sign-out/route.test.ts): the route for browser and
  native callers.

**Not proven by these tests:** the real behaviour of Supabase Auth.

- The local stack's Auth stand-in ([`mock-supabase.mjs`](../../scripts/local-stack/mock-supabase.mjs)) answers
  `/logout` with 204 without ending anything. Its refresh tokens have no reuse interval.
- Renewal under rotation, revocation, the allow-list refusal and the hosted settings therefore need a run against a
  real Supabase Auth: protocol environment E2.
